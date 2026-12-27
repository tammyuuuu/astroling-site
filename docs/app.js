import {
  fresh,
  words,
  parseSubs,
  clean,
  asset,
  choose,
  roundSizes,
  roundSize,
  isShadowingTurn,
  learningOverview,
  sentenceProgress,
  nextStudyItem,
  studyItems,
  studySeries,
  improveWords,
  wordMeaning,
  TEXT_FIXES
} from './core.mjs'
const $ = s => document.querySelector(s),
  app = $('#app'),
  esc = v => String(v ?? '').replace(/[&<>"']/g, x => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  } [x]))
const btn = (id, t, cls = '') => '<button id="' + id + '" class="' + cls + '">' + t + '</button>',
  card = t => '<section class="card">' + t + '</section>',
  title = (t, back = '日语', extra = '') => '<div class="page-heading subpage-head"><button type="button" class="back-button" data-back="' + esc(back) + '" aria-label="返回" title="返回"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg><span>返回</span></button><h1>' + t + '</h1>' + extra + '</div>'
const on = (id, fn) => document.getElementById(id)?.addEventListener('click', async e => {
  try {
    await fn(e)
  } catch (err) {
    msg(err.message)
  }
})
let noticeTimer;

function msg(t) {
  $('#notice').textContent = t;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => $('#notice').textContent = '', 5500)
}
const db = await new Promise((ok, no) => {
  const r = indexedDB.open('kotoba-local', 1);
  r.onupgradeneeded = () => {
    r.result.createObjectStore('data');
    r.result.createObjectStore('media')
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error)
})

function read(store, key) {
  return new Promise((ok, no) => {
    const r = db.transaction(store).objectStore(store).get(key);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error)
  })
}
let s = (await read('data', 'book')) || fresh()
async function save(next, media) {
  const previousRevision = s.revision || 0
  await new Promise((ok, no) => {
    const tx = db.transaction(['data', 'media'], 'readwrite'),
      data = tx.objectStore('data')
    tx.oncomplete = ok
    let conflict = false
    tx.onabort = () => no(conflict ? Error('另一窗口已更新记录，请刷新后继续') : tx.error || Error('保存失败，请检查存储空间'))
    const check = data.get('book')
    check.onsuccess = () => {
      if ((check.result?.revision || 0) !== previousRevision) {
        conflict = true;
        tx.abort();
        return
      }
      next.revision = previousRevision + 1;
      data.put(next, 'book')
      if (media) {
        const store = tx.objectStore('media');
        if (media.blob) store.put(media.blob, media.id);
        else store.delete(media.id)
      }
    }
  });
  s = next
}
function migrateBook(book) {
  let changed = false
  if (!Array.isArray(book.folders) || !book.folders.length) {
    book.folders = [{id: 'kaguya', name: 'kaguya'}];
    changed = true
  }
  if (!book.learned) { book.learned = {}; changed = true }
  if (!Array.isArray(book.reviewQueue)) { book.reviewQueue = []; changed = true }
  for (const m of book.materials) if (!m.folder) { m.folder = book.folders[0].id; changed = true }
  if (!book.folders.some(f => f.id === book.activeFolder)) { book.activeFolder = book.folders[0].id; changed = true }
  for (const m of book.materials) for (const c of m.cues) {
    for (const [bad, good] of TEXT_FIXES) {
      if (!c.text.includes(bad)) continue
      c.text = c.text.split(bad).join(good)
      if (bad.length === good.length) for (let k = 0; k < bad.length; k++) if (bad[k] !== good[k]) for (const w of c.words) if (w.form === bad[k]) { w.form = good[k]; w.lemma = good[k] }
      changed = true
    }
    const improved = improveWords(c.words)
    if (JSON.stringify(improved) !== JSON.stringify(c.words)) { c.words = improved; changed = true }
  }
  return changed
}
if (migrateBook(s)) await save(s)
let page = '日语',
  current, mode, selected = new Set(),
  url, activeRound, epoch = 0
let expandedFolders = new Set()
let chartRange = '7天'
const navTabs = ['日语', '法语']

function cleanup() {
  epoch++;
  $('video')?.pause()
  if (url) URL.revokeObjectURL(url)
  url = null
}

function nav(p) {
  cleanup();
  activeRound = null;
  page = p;
  current = null;
  const tab = p === '法语' ? '法语' : '日语';
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.dataset.tab === tab));
  ({
    日语: japanese,
    法语: french,
    训练: training,
    素材: library,
    词汇: vocabulary,
    设置: settings
  })[p]();
  scrollTo(0, 0)
}
$('nav').innerHTML = navTabs.map(name => '<button type="button" data-tab="' + name + '">' + name + '</button>').join('')
document.querySelectorAll('nav button').forEach(b => b.onclick = () => nav(b.dataset.tab));

function goBack() {
  const target = document.querySelector('[data-back]')?.dataset.back
  if (target) nav(target)
}

document.addEventListener('click', e => {
  const button = e.target.closest?.('[data-back]')
  if (button) nav(button.dataset.back)
});

let swipeStart = null
document.addEventListener('touchstart', e => {
  if (e.touches.length !== 1 || page === '日语' || page === '法语' || e.touches[0].clientX > 36) return
  swipeStart = {x: e.touches[0].clientX, y: e.touches[0].clientY}
}, {passive: true})
document.addEventListener('touchmove', e => {
  if (!swipeStart) return
  const touch = e.touches[0], dx = touch.clientX - swipeStart.x, dy = touch.clientY - swipeStart.y
  if (dx > 10 && Math.abs(dy) < 60) e.preventDefault()
}, {passive: false})
document.addEventListener('touchend', e => {
  if (!swipeStart) return
  const touch = e.changedTouches[0], dx = touch.clientX - swipeStart.x, dy = touch.clientY - swipeStart.y
  swipeStart = null
  if (dx > 60 && Math.abs(dy) < 60) goBack()
}, {passive: true})
document.addEventListener('touchcancel', () => { swipeStart = null })
window.addEventListener('keydown', e => { if (e.key === 'Escape' && page !== '日语' && page !== '法语') goBack() })
document.addEventListener('dblclick', e => e.preventDefault())

function activeFolder() {
  return s.folders.find(f => f.id === s.activeFolder) || s.folders[0] || null
}

function folderMaterials(folder) {
  return folder ? s.materials.filter(m => m.folder === folder.id) : []
}

function studyChart(series) {
  const days = series.rows
  const W = 320, H = 132, left = 24, top = 10, right = 8, bottom = 20
  const max = Math.max(1, ...days.map(d => Math.max(d.words, d.sentences)))
  const maxText = max % 1 ? max.toFixed(1) : String(max)
  const plotW = W - left - right, plotH = H - top - bottom
  const x = i => left + plotW * i / Math.max(1, days.length - 1)
  const y = v => top + plotH * (1 - v / max)
  const points = key => days.map((d, i) => x(i).toFixed(1) + ',' + y(d[key]).toFixed(1)).join(' ')
  const dots = key => days.map((d, i) => '<circle class="' + key + '" cx="' + x(i).toFixed(1) + '" cy="' + y(d[key]).toFixed(1) + '" r="2.4"/>').join('')
  const grid = [0, .5, 1].map(f => '<line class="chart-grid" x1="' + left + '" x2="' + (W - right) + '" y1="' + (top + plotH * f).toFixed(1) + '" y2="' + (top + plotH * f).toFixed(1) + '"/>').join('')
  const tickIdx = days.length <= 7 ? null : new Set([0, days.length - 1].concat([1, 2, 3, 4].map(k => Math.round(k * (days.length - 1) / 5))))
  return '<svg class="study-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + (series.mode === 'month' ? '近 12 个月每月日均学习单词数与句子数折线图' : '每日学习单词数与句子数折线图') + '">' + grid +
    '<text class="chart-tick" x="' + (left - 4) + '" y="' + (top + 4) + '" text-anchor="end">' + maxText + '</text>' +
    '<text class="chart-tick" x="' + (left - 4) + '" y="' + (top + plotH + 3) + '" text-anchor="end">0</text>' +
    '<polyline class="chart-line words" points="' + points('words') + '"/>' +
    '<polyline class="chart-line sentences" points="' + points('sentences') + '"/>' +
    dots('words') + dots('sentences') +
    days.map((d, i) => (!tickIdx || tickIdx.has(i)) ? '<text class="chart-x" x="' + x(i).toFixed(1) + '" y="' + (H - 3) + '" text-anchor="' + (i === 0 ? 'start' : i === days.length - 1 ? 'end' : 'middle') + '">' + d.label + '</text>' : '').join('') +
    '</svg>'
}

function japanese() {
  const stats = learningOverview(s), folder = activeFolder(), materials = folderMaterials(folder), prog = sentenceProgress(s, materials), series = studySeries(s, chartRange)
  const gear = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3h4l.6 2.5 2 .9 2.3-1.1 2 3.4-1.8 1.8v2.9l1.8 1.8-2 3.4-2.3-1.1-2 .9L14 21h-4l-.6-2.5-2-.9-2.3 1.1-2-3.4 1.8-1.8v-2.9L3.1 8.8l2-3.4 2.3 1.1 2-.9L10 3Z"/><circle cx="12" cy="12" r="3"/></svg>'
  const hero = folder ? '<section class="folder-hero" aria-label="当前素材库">' +
    '<div class="hero-head"><div><small>当前素材库</small><h2>' + esc(folder.name) + '</h2></div><div class="hero-percent"><strong>' + prog.percent + '%</strong><small>已学会</small></div></div>' +
    '<div class="hero-meta">已自动匹配 <b>' + materials.length + '</b> 个素材 · 共 ' + prog.total + ' 句台词 · 已学会 ' + prog.learned + ' / ' + prog.total + ' 句</div>' +
    '<progress aria-label="' + esc(folder.name) + '学习进度" max="' + (prog.total || 1) + '" value="' + prog.learned + '"></progress>' +
    (materials.length ? '' : '<p class="muted folder-hero-empty">这个素材库还没有素材，去素材库导入后会自动匹配。</p>') +
    '</section>' : ''
  const rangeButtons = ['全部', '15天', '7天'].map(r => '<button type="button" class="chart-range' + (chartRange === r ? ' active' : '') + '" data-range="' + r + '" aria-pressed="' + (chartRange === r) + '">' + r + '</button>').join('')
  const rangeNote = series.mode === 'month' ? '按 12 个月聚合 · 每月均值（日均）' : chartRange === '全部' ? '全部学习记录 · 每日' : chartRange === '15天' ? '近 15 天 · 每日' : '近 7 天 · 每日'
  app.innerHTML =
    '<div class="page-heading home-heading"><div><h1>Astroling</h1><p class="overview-line">今日完成 <b>' + stats.completed + '</b> 题 · 独立听懂 <b>' + stats.understood + '</b> 句 · 新接触词汇 <b>' + stats.newWords + '</b></p></div>' +
    '<button id="settings" class="icon-button" aria-label="设置" title="设置">' + gear + '</button></div>' +
    hero + '<button id="start" class="primary start-button" aria-label="开始学习，直接进入训练" title="直接进入训练">开始学习</button>' +
    '<div class="quick-cards">' +
    '<button type="button" class="quick-card" id="go-library"><span class="quick-card-text"><strong>素材库</strong><small>' + s.materials.length + ' 个素材</small></span><span class="quick-arrow" aria-hidden="true">›</span></button>' +
    '<button type="button" class="quick-card" id="go-vocab"><span class="quick-card-text"><strong>词汇</strong><small>' + stats.all.length + ' 个词汇</small></span><span class="quick-arrow" aria-hidden="true">›</span></button>' +
    '</div>' +
    '<section class="card study-progress"><div class="chart-head"><div class="chart-title"><h2>学习进度</h2><div class="chart-legend"><span><i class="legend legend-words"></i>单词</span><span><i class="legend legend-sentences"></i>句子</span></div></div>' +
    '<div class="chart-ranges" role="group" aria-label="学习进度时间范围">' + rangeButtons + '</div></div>' +
    '<p class="chart-note">' + rangeNote + '</p>' +
    studyChart(series) + (series.rows.some(d => d.words || d.sentences) ? '' : '<p class="muted chart-empty">完成一次学习后，这里会显示每天学会的单词和句子。</p>') +
    '</section>'
  on('settings', () => nav('设置'))
  document.querySelectorAll('.chart-range').forEach(b => b.onclick = () => {
    chartRange = b.dataset.range
    japanese()
  })
  on('start', startStudy)
  on('go-library', () => nav('素材'))
  on('go-vocab', () => nav('词汇'))
}

async function startStudy() {
  const materials = folderMaterials(activeFolder())
  if (!materials.length) return msg('这个素材库还没有素材，先去素材库导入')
  const next = nextStudyItem(s, materials)
  if (!next) return msg('这个素材库的句子都学会啦')
  await showStudyItem(next)
}

function french() {
  app.innerHTML = '<div class="page-heading"><h1>法语</h1></div>' +
    '<section class="card french-placeholder"><span class="french-badge" aria-hidden="true">FR</span><h2>待开发</h2><p class="muted">法语学习页面正在开发中。</p></section>'
}

function library() {
  const actionIcon = body => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>'
  const editIcon = actionIcon('<path d="M4 20h4L18.5 9.5a2.12 2.12 0 0 0-3-3L5 17v3Z"/><path d="m13.5 6.5 3 3"/>')
  const trashIcon = actionIcon('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="m6 7 1 13h10l1-13"/><path d="M10 11v6"/><path d="M14 11v6"/>')
  const dragIcon = actionIcon('<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></g>')
  const rowFor = (m, i) => {
    const touched = new Set(s.events.filter(e => e.id.startsWith(m.id + '/')).map(e => e.id)).size
    const average = Math.round(m.cues.reduce((n, c) => n + c.words.length, 0) / m.cues.length)
    const prog = sentenceProgress(s, [m])
    const meta = m.cues.length + ' 条台词 · 已学会 ' + prog.learned + ' / ' + prog.total + ' 句 · ' + prog.percent + '% · ' + (m.available ? '已就绪' : '缺少视频') + ' · ' + (m.size / 1e6).toFixed(1) + ' MB · 已接触 ' + touched + ' 条 · 平均句长 ' + average + ' 词'
    return '<article class="material-row" data-index="' + i + '">' +
      '<div class="material-info"><span class="material-name">' + esc(m.name) + '</span><span class="material-meta">' + meta + '</span>' +
      (m.available ? '' : '<label class="material-relink">重新关联原视频<input type="file" id="attach' + i + '" accept="video/*"></label>') + '</div>' +
      '<div class="material-actions">' +
      '<button type="button" class="icon-button material-action" id="edit' + i + '" aria-label="编辑字幕" title="编辑字幕">' + editIcon + '</button>' +
      '<button type="button" class="icon-button material-action" id="del' + i + '" aria-label="移除视频" title="移除视频">' + trashIcon + '</button>' +
      '<button type="button" class="icon-button material-action drag-handle" aria-label="拖拽排序" title="拖拽排序">' + dragIcon + '</button>' +
      '</div></article>'
  }
  const folderCard = f => {
    const entries = s.materials.map((m, i) => ({m, i})).filter(x => x.m.folder === f.id)
    const prog = sentenceProgress(s, entries.map(x => x.m))
    const open = expandedFolders.has(f.id)
    return '<section class="folder-card' + (open ? ' open' : '') + '" data-folder="' + esc(f.id) + '">' +
      '<div class="folder-head" role="button" tabindex="0" aria-expanded="' + open + '">' +
      '<div class="folder-title"><h2>' + esc(f.name) + '</h2><small>' + entries.length + ' 个素材 · 已学会 ' + prog.learned + ' / ' + prog.total + ' 句 · ' + prog.percent + '%</small></div>' +
      '<div class="folder-progress"><progress aria-label="' + esc(f.name) + '学习进度" max="' + (prog.total || 1) + '" value="' + prog.learned + '"></progress><span>' + prog.percent + '%</span></div>' +
      '<button type="button" class="icon-button folder-delete" data-delete-folder="' + esc(f.id) + '" aria-label="删除文件夹" title="删除文件夹">' + trashIcon + '</button>' +
      '</div>' +
      (open ? '<div class="folder-body">' + (entries.length ? '<div class="material-list" data-folder="' + esc(f.id) + '">' + entries.map(x => rowFor(x.m, x.i)).join('') + '</div>' : '<p class="muted folder-empty">还没有素材，把素材拖到这里。</p>') + '</div>' : '') +
      '</section>'
  }
  const ungrouped = s.materials.map((m, i) => ({m, i})).filter(x => !s.folders.some(f => f.id === x.m.folder))
  const folderChoices = s.folders.map(f => '<button type="button" class="existing-folder" data-folder="' + esc(f.id) + '">' + esc(f.name) + '</button>').join('')
  const importCard = card('<h2>导入影视素材</h2><div class="import-pick"><input id="movie" type="file" multiple aria-label="选择视频和学习包"><small class="import-tip">在“文件”中选择一部视频及配套 JSON、SRT 或 VTT，也可分两次选择。</small></div><p id="picked" role="status"></p>' +
    '<div class="import-actions"><button type="button" id="add" class="primary">解析并保存</button><button type="button" id="add-existing">添加到现有文件夹</button></div>' +
    '<div id="existing-picker" class="existing-picker" hidden><small>选择要加入的现有文件夹</small><div class="existing-folders" role="group" aria-label="选择现有文件夹">' + (folderChoices || '<span class="muted">还没有现有文件夹</span>') + '</div></div>')
  app.innerHTML = title('素材库', '日语', '<button type="button" class="head-action" id="new-folder">＋ 新建文件夹</button>') + importCard +
    '<div class="folder-list">' + s.folders.map(folderCard).join('') + (ungrouped.length ? '<section class="folder-card open" data-folder="__ungrouped__"><div class="folder-head"><div class="folder-title"><h2>未分组</h2><small>' + ungrouped.length + ' 个素材</small></div></div><div class="folder-body"><div class="material-list" data-folder="__ungrouped__">' + ungrouped.map(x => rowFor(x.m, x.i)).join('') + '</div></div></section>' : '') + '</div>'
  let f, sub
  const picker=$('#movie'), addButton=$('#add'), addExisting=$('#add-existing'), picked=$('#picked')
  addButton.disabled=true; addExisting.disabled=true
  picker.onchange=()=>{
    const files=Array.from(picker.files)
    const videos=files.filter(file=>file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm)$/i.test(file.name))
    const packages=files.filter(file=>/\.(json|srt|vtt)$/i.test(file.name))
    picker.value=''
    if(videos.length>1 || packages.length>1 || videos.length+packages.length!==files.length){msg('每次请选择一部视频和一份配套字幕或学习包');return}
    f=videos[0] || f
    sub=packages[0] || sub
    picked.textContent=[f?.name || '待选视频',sub?.name || '待选学习包'].join(' · ')
    addButton.disabled=!(f && sub); addExisting.disabled=!(f && sub)
  }
  const addAsset = async (b, folderId) => {
    if (!f || !sub) throw Error('请选择视频和对应字幕');
    const label = b.textContent;
    b.disabled = true; picker.disabled=true; b.textContent='正在读取素材…';
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (estimate?.quota && f.size > estimate.quota - estimate.usage) throw Error('可用存储不足。请使用较短的学习片段。');
      const cues = parseSubs(await sub.text()),
        v = document.createElement('video'),
        u = URL.createObjectURL(f);
      try {
        await new Promise((ok, no) => {
          v.preload='metadata';
          v.playsInline=true;
          const timer=setTimeout(()=>no(Error('读取超时。请确认文件已下载到本机后重试。')),30000);
          v.onloadedmetadata=()=>{clearTimeout(timer);ok()};
          v.onerror = () => {clearTimeout(timer);no(Error('浏览器无法读取此视频，请转换为 H.264 MP4'))};
          v.src = u
        });
        if (cues.at(-1).end > v.duration + 1) throw Error('字幕超出视频长度，请检查是否匹配')
      } finally {
        URL.revokeObjectURL(u)
      }
      const next = structuredClone(s);
      const existing = next.materials.find(m => m.folder === folderId && m.name === f.name && m.size === f.size);
      if (existing) {
        existing.cues = cues;
        existing.available = true;
        await save(next, {id: existing.id, blob: f});
        expandedFolders.add(folderId);
        library();
        msg('已添加到现有文件夹并关联原视频');
        return
      }
      const id = crypto.randomUUID();
      next.materials.push({id, name: f.name, size: f.size, cues, available: true, folder: folderId});
      b.textContent='正在保存到本机…';
      await save(next, {id, blob: f});
      expandedFolders.add(folderId);
      library();
      msg('素材已加入训练池')
    } finally {
      picker.disabled=false; b.textContent=label; b.disabled = false
    }
  }
  on('add', e => addAsset(e.currentTarget, s.folders[0]?.id || ''))
  on('add-existing', () => {
    if (!f || !sub) throw Error('请选择视频和对应字幕')
    if (!s.folders.length) throw Error('还没有现有文件夹，请先新建文件夹')
    const panel = $('#existing-picker')
    panel.hidden = !panel.hidden
    if (!panel.hidden) panel.scrollIntoView({block: 'nearest'})
  })
  document.querySelectorAll('.existing-folder').forEach(button => button.onclick = async e => {
    try { await addAsset(e.currentTarget, button.dataset.folder) } catch (err) { msg(err.message) }
  })
  s.materials.forEach((m, i) => {
    on('del' + i, async () => {
      if (!confirm('移除本机视频？字幕、词汇和学习记录会保留。')) return;
      const n = structuredClone(s);
      n.materials[i].available = false;
      await save(n, {
        id: m.id
      });
      library()
    });
    const a = $('#attach' + i);
    if (a) a.onchange = async () => {
      try {
        const f = a.files[0];
        if (f.name !== m.name || f.size !== m.size) throw Error('请选择原视频文件');
        const n = structuredClone(s);
        n.materials[i].available = true;
        await save(n, {
          id: m.id,
          blob: f
        });
        library()
      } catch (e) {
        msg(e.message)
      }
    };
    on('edit' + i, () => editor(i, 0))
  })
  document.querySelectorAll('.folder-card[data-folder]:not([data-folder="__ungrouped__"])').forEach(card => {
    const toggle = () => {
      const id = card.dataset.folder
      if (expandedFolders.has(id)) expandedFolders.delete(id)
      else expandedFolders.add(id)
      library()
    }
    const ignore = target => target.closest('.material-row, button, label, input')
    card.onclick = e => { if (!ignore(e.target)) toggle() }
    card.onkeydown = e => { if ((e.key === 'Enter' || e.key === ' ') && !ignore(e.target)) { e.preventDefault(); toggle() } }
  })
  document.querySelectorAll('.folder-delete').forEach(button => button.onclick = async e => {
    e.stopPropagation()
    try {
      const id = button.dataset.deleteFolder
      const target = s.folders.find(f => f.id === id)
      if (!target) return
      if (!confirm('删除文件夹「' + target.name + '」？其中的素材会移到未分组。')) return
      const n = structuredClone(s)
      n.folders = n.folders.filter(f => f.id !== id)
      for (const m of n.materials) if (m.folder === id) m.folder = ''
      if (n.activeFolder === id) n.activeFolder = n.folders[0]?.id || ''
      await save(n)
      expandedFolders.delete(id)
      library()
      msg('已删除文件夹「' + target.name + '」')
    } catch (err) { msg(err.message) }
  })
  on('new-folder', async () => {
    const name = prompt('新建文件夹名称')
    if (name === null) return
    const n = structuredClone(s), title = name.trim()
    if (!title) return
    if (n.folders.some(f => f.name === title)) throw Error('已有同名文件夹')
    const id = 'folder-' + crypto.randomUUID()
    n.folders.push({id, name: title})
    await save(n)
    expandedFolders.add(id)
    library()
    msg('已新建文件夹「' + title + '」')
  })
  document.querySelectorAll('.material-list').forEach(bindMaterialSort)
}

function bindMaterialSort(list) {
  let drag = null
  const folderId = list.dataset.folder
  const saveOrder = async (before, order) => {
    if (order.join(',') === before) return
    try {
      const n = structuredClone(s)
      const slots = before.split(',').map(Number)
      const items = n.materials.slice()
      slots.forEach((slot, k) => { items[slot] = s.materials[order[k]] })
      n.materials = items
      await save(n)
      library()
      msg('素材顺序已调整')
    } catch (err) {
      msg(err.message)
    }
  }
  list.addEventListener('pointerdown', e => {
    const handle = e.target.closest?.('.drag-handle')
    if (!handle) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    const row = handle.closest('.material-row')
    drag = { row, handle, pointerId: e.pointerId, before: [...list.children].map(el => el.dataset.index).join(',') }
    try { handle.setPointerCapture(e.pointerId) } catch {}
    row.classList.add('dragging')
    e.preventDefault()
  })
  document.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pointerId) return
    const row = drag.row
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.folder-card')
    const target = over?.dataset.folder
    if (target && target !== folderId) {
      if (drag.dropFolder !== target) {
        document.querySelectorAll('.folder-card.drop-target').forEach(el => el.classList.remove('drop-target'))
        over.classList.add('drop-target')
        drag.dropFolder = target
      }
      return
    }
    if (drag.dropFolder) {
      document.querySelectorAll('.folder-card.drop-target').forEach(el => el.classList.remove('drop-target'))
      drag.dropFolder = null
    }
    const rows = [...list.children].filter(el => el !== row)
    const after = rows.find(el => e.clientY < el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2)
    if (after ? row.nextElementSibling !== after : list.lastElementChild !== row) {
      list.insertBefore(row, after || null)
      try { drag.handle.setPointerCapture(e.pointerId) } catch {}
    }
  })
  const finish = async e => {
    if (!drag || e.pointerId !== drag.pointerId) return
    const { row, handle, before, dropFolder } = drag
    drag = null
    row.classList.remove('dragging')
    document.querySelectorAll('.folder-card.drop-target').forEach(el => el.classList.remove('drop-target'))
    try { handle.releasePointerCapture(e.pointerId) } catch {}
    if (dropFolder) {
      const i = Number(row.dataset.index)
      if (s.materials[i].folder === dropFolder) return
      try {
        const n = structuredClone(s)
        const moved = n.materials.splice(i, 1)[0]
        moved.folder = dropFolder
        n.materials.push(moved)
        await save(n)
        if (dropFolder !== '__ungrouped__') expandedFolders.add(dropFolder)
        library()
        msg('已移到「' + (dropFolder === '__ungrouped__' ? '未分组' : s.folders.find(f => f.id === dropFolder)?.name || '') + '」')
      } catch (err) {
        msg(err.message)
      }
      return
    }
    await saveOrder(before, [...list.children].map(el => Number(el.dataset.index)))
  }
  document.addEventListener('pointerup', finish)
  document.addEventListener('pointercancel', finish)
  list.addEventListener('keydown', async e => {
    const handle = e.target.closest?.('.drag-handle')
    if (!handle || !['ArrowUp', 'ArrowDown'].includes(e.key)) return
    e.preventDefault()
    const row = handle.closest('.material-row')
    const swap = e.key === 'ArrowUp' ? row.previousElementSibling : row.nextElementSibling
    if (!swap) return
    const before = [...list.children].map(el => el.dataset.index).join(',')
    list.insertBefore(row, e.key === 'ArrowUp' ? swap : swap.nextElementSibling)
    await saveOrder(before, [...list.children].map(el => Number(el.dataset.index)))
  })
}

function editor(i, j) {
  const m = s.materials[i],
    c = m.cues[j];
  app.innerHTML = title('编辑字幕', '素材') + card('<label>台词 <select id="cue">' + m.cues.map((cue, k) => '<option value="'+(k+1)+'" ' + (k === j ? 'selected' : '') + '>' + (k + 1) + ' · '+esc(cue.text.slice(0,16))+(cue.flagged?' · 待校对':'')+'</option>').join('') + '</select></label><label>日语<textarea id="ja">' + esc(c.text) + '</textarea></label><label>中文<textarea id="zh">' + esc(c.zh) + '</textarea></label><label><input type="checkbox" id="flag" '+(c.flagged?'checked':'')+'> 标记为待校对，暂停用于训练</label>' + btn('commit', '保存修改', 'primary'));
  $('#cue').onchange = e => editor(i, +e.target.value - 1);
  on('commit', async () => {
    const n = structuredClone(s),
      c = n.materials[i].cues[j],
      t = $('#ja').value.trim();
    if (!t) throw Error('字幕不能为空');
    (n.edits ??= []).push({
      id: m.id + '/' + j,
      time: Date.now(),
      old: structuredClone(c)
    });
    if (t !== c.text) c.words = words(t);
    c.text = t;
    c.zh = $('#zh').value.trim();
      c.flagged = $('#flag').checked;
    await save(n);
    library()
  })
}

function training() {
  const materials = folderMaterials(activeFolder())
  const prog = sentenceProgress(s, materials)
  const next = nextStudyItem(s, materials)
  let body
  if (!materials.length) body = '<p>先导入一段有日语台词的影视素材。</p>' + btn('open', '前往素材库', 'primary')
  else if (!next) body = '<p>全部句子都学会啦！已学会 ' + prog.learned + ' / ' + prog.total + ' 句 · ' + prog.percent + '%</p>'
  else body = '<p>' + (next.review ? '复习之前没听懂的句子' : '下一句：' + esc(next.m.name) + ' 第 ' + (next.i + 1) + ' / ' + next.m.cues.length + ' 句') + '</p>' +
    '<p>已学会 ' + prog.learned + ' / ' + prog.total + ' 句 · ' + prog.percent + '%</p>' +
    '<div class="round-progress"><progress aria-label="学习进度" max="' + (prog.total || 1) + '" value="' + prog.learned + '"></progress></div>' +
    btn('start', '开始学习', 'primary')
  app.innerHTML = title('训练') + card('<h2>按顺序学习</h2>' + body)
  on('open', () => nav('素材'));
  on('start', () => { const item = nextStudyItem(s, materials); if (item) showStudyItem(item) })
}

let seqBusy = false

async function showStudyItem(item) {
  cleanup()
  selected.clear()
  current = item
  const {c, m, i} = item
  const stamp = epoch
  const blob = await read('media', m.id)
  if (stamp !== epoch) return
  if (!blob) throw Error('视频缺失，请重新关联原文件')
  url = URL.createObjectURL(blob)
  const prog = sentenceProgress(s, s.materials.filter(x => x.folder === m.folder))
  app.innerHTML = '<div class="round-progress"><small>已学会 ' + prog.learned + ' / ' + prog.total + ' 句 · ' + prog.percent + '%</small><progress aria-label="学习进度" max="' + (prog.total || 1) + '" value="' + prog.learned + '"></progress></div>' +
    title(item.review ? '复习' : '听力理解') +
    card('<small>' + esc(m.name) + ' · 第 ' + (i + 1) + ' / ' + m.cues.length + ' 句' + (item.review ? ' · 之前没听懂' : '') + ' · ' + Math.ceil(c.end - c.start) + ' 秒</small>' +
      '<div class="frame"><video playsinline preload="auto"></video><div class="submask" hidden></div></div>' +
      '<div class="player-tools">' + btn('play', '播放原声') + '<label><input id="mask" type="checkbox"> 遮挡硬字幕</label></div><div id="task"></div>') +
    btn('end', '结束学习')
  const mask = $('#mask')
  mask.checked = s.mask ?? true
  $('.submask').hidden = !mask.checked
  mask.onchange = async () => {
    const n = structuredClone(s)
    n.mask = mask.checked
    $('.submask').hidden = !mask.checked
    try { await save(n) } catch (e) { msg(e.message) }
  }
  const v = $('video')
  let stopTimer
  v.onplaying = () => {
    clearTimeout(stopTimer)
    stopTimer = setTimeout(() => v.pause(), Math.max(0, c.end - v.currentTime) * 1000)
  }
  v.onpause = () => clearTimeout(stopTimer)
  v.onwaiting = () => clearTimeout(stopTimer)
  v.onloadedmetadata = () => { v.currentTime = c.start }
  v.ontimeupdate = () => { if (v.currentTime >= c.end && !v.paused) v.pause() }
  v.onerror = () => msg('视频无法播放，请检查编码或重新关联')
  v.src = url
  on('play', async () => { v.currentTime = c.start; await v.play() })
  on('end', () => nav('日语'))
  const task = $('#task')
  const ask = () => {
    task.innerHTML = '<p>能听懂这句话吗？</p><div class="peers">' + btn('yes', '听懂了', 'primary') + btn('no', '没听懂') + '</div>'
    on('yes', () => shadow())
    on('no', () => missed())
  }
  const missed = async () => {
    const n = structuredClone(s)
    if (!n.reviewQueue.includes(item.id)) n.reviewQueue.push(item.id)
    await save(n)
    v.pause(); v.currentTime = (c.start + c.end) / 2
    mask.checked = false; $('.submask').hidden = true
    const words = c.words
    task.innerHTML = '<h2>选择没听懂的词</h2><div class="tokens" lang="ja">' + selectableSubtitle(c) + '</div><p id="defs"></p>' + btn('savewords', '确认并继续', 'primary') + btn('sentence', '单词都认识，但整句没听懂')
    $('#savewords').disabled = true
    words.forEach((w, i) => on('w' + i, e => {
      if (selected.has(w.lemma)) selected.delete(w.lemma)
      else selected.add(w.lemma)
      words.forEach((v, k) => {
        const active = selected.has(v.lemma)
        $('#w' + k).classList.toggle('active', active)
        $('#w' + k).setAttribute('aria-pressed', active)
      })
      $('#savewords').disabled = !selected.size
      $('#defs').textContent = words.filter(v => selected.has(v.lemma)).map(v => v.form + ' · ' + (v.reading || '未附读音') + ' · ' + (wordMeaning(v) || '未附释义')).join('　')
    }))
    const retry = () => {
      task.innerHTML = '<h2>没听懂，多来几遍</h2><p lang="ja">' + esc(c.text) + '</p><p class="muted">' + esc(c.zh) + '</p><div class="peers">' + btn('replay', '再听一遍') + '</div>'
      on('replay', () => { v.currentTime = c.start; ask(); return v.play() })
    }
    on('savewords', async () => {
      if (!selected.size) throw Error('请先选择词汇')
      const n2 = structuredClone(s)
      for (const lemma of selected) asset(n2, lemma, '听力', '失败', item.id)
      await save(n2)
      selected.clear()
      retry()
    })
    on('sentence', () => { selected.clear(); retry() })
  }
  const shadow = () => {
    task.innerHTML = '<h2>跟读一遍</h2><p lang="ja">' + esc(c.text) + '</p><p class="muted">' + esc(c.zh) + '</p><div class="peers">' + btn('shadowed', '已跟读一遍', 'primary') + btn('listen', '再听一遍') + '</div>'
    on('shadowed', () => learned())
    on('listen', () => { v.currentTime = c.start; return v.play() })
  }
  const learned = async () => {
    if (seqBusy) return
    seqBusy = true
    try {
      const n = structuredClone(s)
      n.learned[item.id] = {time: Date.now()}
      if (item.review) n.reviewQueue = n.reviewQueue.filter(id => id !== item.id)
      n.events.push({time: Date.now(), id: item.id, text: c.text, mode: item.review ? '复习' : '句子学习', ok: true, learned: true,
        lemmas: [...new Set(c.words.map(w => w.lemma))]})
      await save(n)
      msg(item.review ? '复习通过' : '已标记学会')
      const next = nextStudyItem(s, s.materials.filter(x => x.folder === m.folder))
      if (next) return showStudyItem(next)
      const done = sentenceProgress(s, s.materials.filter(x => x.folder === m.folder))
      app.innerHTML = title('训练') + card('<h2>全部学会啦</h2><p>已学会 ' + done.learned + ' / ' + done.total + ' 句 · ' + done.percent + '%</p>' + btn('home', '返回日语', 'primary'))
      on('home', () => nav('日语'))
    } finally {
      seqBusy = false
    }
  }
  ask()
}

function startRound() {
  activeRound = {
    total: roundSize(s),
    eventsAtStart: s.events.length,
    ledgerAtStart: s.ledger.length,
    scheduled: s.events.filter(e => e.roundQuestion === true).length,
    completed: 0
  }
  return round()
}

function settleRound(verification = '已跳过验证') {
  cleanup()
  current = null
  const {total, completed, eventsAtStart, ledgerAtStart} = activeRound
  const answers = s.events.slice(eventsAtStart).filter(e => e.roundQuestion && e.mode === '听力理解')
  const changes = new Map()
  for (const entry of s.ledger.slice(ledgerAtStart)) {
    if (entry.channel !== '听力') continue
    const previous = changes.get(entry.w)
    changes.set(entry.w, {before: previous?.before ?? entry.before, after: entry.after})
  }
  const states = [...changes.values()]
  const gained = states.filter(e => e.before !== '有效资产' && e.after === '有效资产').length
  const lost = states.filter(e => e.before === '有效资产' && e.after !== '有效资产').length
  app.innerHTML = title('本轮学习总结') + card('<h2>本轮进度 ' + completed + ' / ' + total + ' 题</h2><p>听懂 ' +
    answers.filter(e => e.ok).length + ' / ' + answers.length + ' 道听力题 · ' + verification +
    '</p><p>本轮新掌握 ' + gained + ' 个听力词汇，' + lost + ' 个需再验证。</p>' +
    '<div class="peers">' + btn('next-round', '继续下一轮', 'primary') + btn('home', '结束训练') + '</div>')
  on('next-round', startRound)
  on('home', () => nav('日语'))
}

function offerVerification() {
  cleanup()
  current = null
  if (!choose(s, true)) return settleRound('暂无可用陌生片段')
  app.innerHTML = title('陌生听力验证') + card('<h2>本轮进度 ' + activeRound.completed + ' / ' + activeRound.total +
    ' 题</h2><p>听一个未学过的片段，最长一分钟。</p>' +
    '<div class="peers">' + btn('verify', '开始验证', 'primary') + btn('skip', '跳过验证') + '</div>')
  on('verify', async event => {
    const button = event.currentTarget
    button.disabled = true
    $('#skip').disabled = true
    try {
      await round(true)
    } finally {
      if (button.isConnected) {
        button.disabled = false
        $('#skip').disabled = false
      }
    }
  })
  on('skip', () => settleRound())
}

async function round(benchmark = false) {
  cleanup();
  selected.clear();
  const shadowing = !benchmark && isShadowingTurn(activeRound.scheduled + activeRound.completed)
    ? choose(s, false, true)
    : null
  current = shadowing || choose(s, benchmark)
  if (!current) return settleRound(benchmark ? '暂无可用陌生片段' : '暂无可用训练片段')
  const {c, m} = current, stamp = epoch;
  mode = benchmark ? '陌生验证' : shadowing ? '跟读模仿' : '听力理解'
  const exposed = structuredClone(s);
  const exposures = exposed.exposures ??= [];
  if (!exposures.includes(c.text)) {
    exposures.push(c.text);
    await save(exposed)
  }
  const blob = await read('media', m.id);
  if (stamp !== epoch) return;
  if (!blob) throw Error('视频缺失，请重新关联原文件');
  url = URL.createObjectURL(blob)
  let heardWithoutText = s.mask ?? true
  const {total, completed} = activeRound
  const progress = benchmark ? '' : '<div class="round-progress"><small>第 ' + (completed + 1) + ' / ' + total +
    ' 题</small><progress aria-label="本轮训练进度" value="' + completed + '" max="' + total + '"></progress></div>'
  app.innerHTML = progress + title(mode) + card('<small>' + esc(m.name) + ' · ' + Math.ceil(c.end - c.start) + ' 秒</small><div class="frame"><video playsinline preload="auto"></video><div class="submask" hidden></div></div><div class="player-tools">' + btn('play', '播放原声') + '<label><input id="mask" type="checkbox"> 遮挡硬字幕</label></div><div id="task"></div>') + btn('end', benchmark ? '跳过验证' : '提前结束本轮')
  const mask = $('#mask');
  mask.checked = s.mask ?? true;
  $('.submask').hidden = !mask.checked;
  mask.onchange = async () => {
    const n = structuredClone(s);
    if (!mask.checked) { heardWithoutText = false; current.independent = false }
    n.mask = mask.checked;
    $('.submask').hidden = !mask.checked;
    try {
      await save(n)
    } catch (e) {
      msg(e.message)
    }
  }
  const v = $('video');
  let stopTimer;
  v.onplaying = () => {
    if (stamp === epoch && heardWithoutText) current.independent = true
    if (stamp === epoch) $('#play').textContent = '重播原声'
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => v.pause(), Math.max(0, c.end - v.currentTime) * 1000)
  };
  v.onpause = () => clearTimeout(stopTimer);
  v.onwaiting = () => clearTimeout(stopTimer);
  v.onloadedmetadata = () => {
    v.currentTime = c.start
  };
  v.src = url;
  v.ontimeupdate = () => {
    if (v.currentTime >= c.end && !v.paused) v.pause()
  };
  v.onerror = () => msg('视频无法播放，请检查编码或重新关联');
  on('play', async () => {
    v.currentTime = c.start;
    await v.play()
  })
  on('end', () => {
    if (saving) return
    if (benchmark || !activeRound.completed) return settleRound()
    offerVerification()
  })
  const task = $('#task');
  if (mode === '跟读模仿') {
    task.innerHTML = '<p lang="ja">' + esc(c.text) + '</p><p class="muted">' + esc(c.zh) + '</p><div class="peers">' + btn('done', '已跟读', 'primary') + btn('pass', '跳过跟读') + '</div>'
    on('done', () => finish(true))
    on('pass', () => finish(false))
    return
  }
  task.innerHTML = '<div class="peers">' + btn('yes', '听懂了', 'primary') + btn('no', '没听懂') + '</div>';
  on('yes', () => benchmark ? verifyTarget(true) : finish(true));
  on('no', () => {
    if (benchmark) return verifyTarget(false);
    // Reveal the original bilingual captions as well as the editable transcript.
    v.pause();
    v.currentTime = (c.start + c.end) / 2;
    mask.checked = false;
    $('.submask').hidden = true;
    task.innerHTML = '<h2>选择没听懂的词</h2><div class="tokens" lang="ja">' + selectableSubtitle(c) + '</div><p id="defs"></p>' + btn('savewords', '确认并继续', 'primary') + btn('sentence', '单词都认识，但整句没听懂');
    $('#savewords').disabled = true
    c.words.forEach((w, i) => on('w' + i, e => {
      if (selected.has(w.lemma)) selected.delete(w.lemma);
      else selected.add(w.lemma);
      c.words.forEach((v, k) => {
        const active = selected.has(v.lemma)
        $('#w' + k).classList.toggle('active', active)
        $('#w' + k).setAttribute('aria-pressed', active)
      })
      $('#savewords').disabled = !selected.size
      $('#defs').textContent = c.words.filter(v => selected.has(v.lemma)).map(v => v.form + ' · ' + (v.reading || '未附读音') + ' · ' + (wordMeaning(v) || '未附释义')).join('　')
    }));
    on('savewords', () => {
      if (!selected.size) throw Error('请先选择词汇');
      return finish(false)
    });
    on('sentence', () => {
      selected.clear();
      return finish(false)
    })
  })
}

function selectableSubtitle(cue) {
  let offset = 0
  const parts = []
  for (const [i, word] of cue.words.entries()) {
    const at = cue.text.indexOf(word.form, offset)
    if (at < 0) return '<p>'+esc(cue.text)+'</p>'+cue.words.map((w,k)=>btn('w'+k,esc(w.form))).join('')
    parts.push(esc(cue.text.slice(offset, at)), btn('w'+i, esc(word.form)))
    offset = at + word.form.length
  }
  return parts.join('') + esc(cue.text.slice(offset))
}

function verifyTarget(understood) {
  const candidate = current.c.words.find(w => s.assets[JSON.stringify(['听力', w.lemma])])
  if (!candidate) return finish(understood)
  $('#task').innerHTML = '<p>刚才听音时，你能独立辨认「' + esc(candidate.form) + '」及其意思吗？</p>' + '<div class="peers">' + btn('confirmed', '能辨认', 'primary') + btn('miss', '没能辨认') + '</div>' + btn('unsure', '跳过词汇验证')
  on('confirmed', () => finish(understood, {
    lemma: candidate.lemma,
    pass: true
  }))
  on('miss', () => finish(understood, {
    lemma: candidate.lemma,
    pass: false
  }))
  on('unsure', () => finish(understood))
}
let saving = false
async function finish(ok, target = null) {
  if (saving) return;
  saving = true;
  const stamp = epoch;
  try {
    const n = structuredClone(s),
      {
        id,
        c
      } = current,
      first = !n.events.some(e => e.text === c.text),
      isCheck = mode === '陌生验证';
    if (mode === '听力理解' || isCheck) {
      for (const lemma of new Set(c.words.map(w => w.lemma))) {
        if (!ok && selected.has(lemma)) asset(n, lemma, '听力', '失败', id);
        if (ok) asset(n, lemma, '听力', '听懂', id)
      }
    }
    if (isCheck && first && target) asset(n, target.lemma, '听力', target.pass ? '通过' : '失败', id);
    n.events.push({
      roundQuestion: !isCheck,
      independent: mode === '听力理解' && ok && current.independent === true,
      lemmas: [...new Set(c.words.map(w => w.lemma))],
      time: Date.now(),
      id,
      text: c.text,
      mode,
      ok,
      target,
      selected: [...selected]
    });
    await save(n);
    if (stamp !== epoch) return
    if (isCheck) return settleRound(ok ? '陌生片段已听懂' : '陌生片段未听懂')
    activeRound.completed++
    if (activeRound.completed === activeRound.total) offerVerification()
    else await round()
  } finally {
    saving = false
  }
}

function vocabulary() {
  const stats = learningOverview(s)
  let mastered = false
  app.innerHTML = title('词汇库') + card('<div class="peers">' +
    btn('learning', '学习中 · ' + (stats.all.length - stats.mastered)) +
    btn('mastered', '已掌握 · ' + stats.mastered) +
    '</div><input class="word-search" type="search" id="search" aria-label="搜索词汇" placeholder="搜索日语、读音或中文"><div id="word-list"></div>')
  function render() {
    const normalized = value => String(value || '').normalize('NFKC').toLowerCase()
    const query = normalized($('#search').value.trim())
    const rows = stats.all.filter(w => w.mastered === mastered &&
      [w.lemma,w.reading,w.meaning].some(v => normalized(v).includes(query)))
    for (const [id, active] of [['learning', !mastered], ['mastered', mastered]]) {
      $('#'+id).classList.toggle('active', active)
      $('#'+id).setAttribute('aria-pressed', active)
    }
    $('#word-list').innerHTML = rows.map(w => '<div class="line"><b lang="ja">'+esc(w.lemma)+'</b> <small lang="ja">'+
      esc(w.reading || '未附读音')+'</small><div>'+esc(w.meaning || '未附中文释义')+'</div></div>').join('') ||
      '<p class="muted">'+(query ? '没有匹配的词汇。' : mastered ? '通过陌生语境验证后，词汇会出现在这里。' : '完成练习后，这里会显示接触过的词汇。')+'</p>'
  }
  on('learning', () => { mastered = false; render() })
  on('mastered', () => { mastered = true; render() })
  $('#search').oninput = render
  render()
}

function settings() {
  app.innerHTML = title('设置') + card('<label>每轮题数 <select id="round-size">' +
    roundSizes.map(size => '<option value="' + size + '"' + (size === roundSize(s) ? ' selected' : '') + '>' + size + ' 题</option>').join('') +
    '</select></label>') + card('<h2>学习数据备份</h2><div class="backup-actions">' + btn('import', '导入 JSON') + btn('export', '导出 JSON') + '</div><input type="file" id="restore" accept=".json" hidden>') + card('<h2>本机存储</h2><p id="space">正在读取…</p>');
  $('#round-size').onchange = async event => {
    const select = event.currentTarget
    select.disabled = true
    try {
      const n = structuredClone(s)
      n.roundSize = Number(select.value)
      await save(n)
    } catch (err) {
      select.value = roundSize(s)
      msg(err.message)
    } finally {
      select.disabled = false
    }
  }
  navigator.storage?.estimate?.().then(v => {
    if ($('#space')) $('#space').textContent = '已用 ' + Math.round(v.usage / 1e6) + ' MB / 配额约 ' + Math.round(v.quota / 1e6) + ' MB'
  });
  if (!navigator.storage?.estimate) $('#space').textContent = '浏览器未提供配额';
  on('export', () => {
    const a = document.createElement('a'),
      u = URL.createObjectURL(new Blob([JSON.stringify(s)], {
        type: 'application/json'
      }));
    a.href = u;
    a.download = '星语 · Astroling 学习备份.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 10000)
  });
  on('import', () => $('#restore').click());
  $('#restore').onchange = async e => {
    try {
      const n = JSON.parse(await e.target.files[0].text());
      if (n.version !== 1 || !Array.isArray(n.materials) || !Array.isArray(n.events) || !Array.isArray(n.ledger) || !n.assets || typeof n.assets !== 'object' || Object.values(n.assets).some(a => !Array.isArray(a.contexts) || typeof a.w !== 'string') || n.events.some(e => typeof e.id !== 'string') || n.ledger.some(l => !l || typeof l.w !== 'string')) throw Error('备份格式无效');
      for (const m of n.materials) {
        m.cues = clean(m.cues);
        m.available = !!await read('media', m.id)
      }
      if (!confirm('用此备份替换当前学习记录？')) return;
      await save(n);
      nav('日语');
      msg('学习备份已恢复')
    } catch (err) {
      msg(err.message)
    }
  }
}
nav('日语');
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => msg('离线缓存未启用，请检查 HTTPS'))
