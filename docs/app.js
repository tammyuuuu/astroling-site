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
  learningOverview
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
  title = t => '<h1>' + t + '</h1>'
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
let page = '首页',
  current, mode, selected = new Set(),
  url, activeRound, epoch = 0
const labels = ['首页', '训练', '素材', '词汇'],
  paths = ['M3 10 12 3l9 7v11H3z M9 21v-8h6v8', 'M4 4h16v16H4z M10 8l6 4-6 4z', 'M2 6h8l2 3h10v11H2z', 'M3 4h8l1 2 1-2h8v15h-8l-1 2-1-2H3z']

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
  document.querySelectorAll('nav button').forEach(b => b.setAttribute('aria-current', b.textContent === p));
  ({
    首页: home,
    训练: training,
    素材: library,
    词汇: vocabulary,
    设置: settings
  })[p]();
  scrollTo(0, 0)
}
$('nav').innerHTML = labels.map((t, i) => '<button><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="' + paths[i] + '"/></svg>' + t + '</button>').join('')
document.querySelectorAll('nav button').forEach(b => b.onclick = () => nav(b.textContent));

function home() {
  const stats = learningOverview(s)
  const checks = s.events.filter(e => e.mode === '陌生验证'),
    days = Object.groupBy ? Object.groupBy(checks, e => new Date(e.time).toLocaleDateString()) : checks.reduce((a, e) => {
      (a[new Date(e.time).toLocaleDateString()] ??= []).push(e);
      return a
    }, {}),
    rates = Object.values(days).map(d => 100 * d.filter(e => e.ok).length / d.length),
    pts = rates.map((r, i) => [4 + 290 * i / Math.max(1, rates.length - 1), 63 - .58 * r])
  app.innerHTML = '<div class="page-heading">' + title('学习概览') +
    '<button id="settings" class="icon-button" aria-label="设置"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3h4l.6 2.5 2 .9 2.3-1.1 2 3.4-1.8 1.8v2.9l1.8 1.8-2 3.4-2.3-1.1-2 .9L14 21h-4l-.6-2.5-2-.9-2.3 1.1-2-3.4 1.8-1.8v-2.9L3.1 8.8l2-3.4 2.3 1.1 2-.9L10 3Z"/><circle cx="12" cy="12" r="3"/></svg></button></div>' + card('<h2>陌生材料理解率</h2><small>自评 · 按验证日期汇总</small><strong class="num">' + (rates.length ? Math.round(rates.at(-1)) + '%' : '—') + '</strong>' + (pts.length ? '<svg class="trend" viewBox="0 0 300 70"><polyline fill="none" stroke-width="3" points="' + pts.join(' ') + '"/>' + pts.map(([x, y]) => '<circle cx="' + x + '" cy="' + y + '" r="3"/>').join('') + '</svg><small>' + esc(Object.keys(days)[0]) + ' 至 ' + esc(Object.keys(days).at(-1)) + '</small>' : '<p class="muted">完成首次陌生片段验证后，这里会显示你的趋势。</p>')) + btn('go', '开始学习', 'primary') + card('<h2>今日学习</h2><div class="daily">' +
    [['完成题数', stats.completed], ['独立听懂', stats.understood], ['新接触词汇', stats.newWords]].map(([label,value]) =>
      '<div><strong>'+value+'</strong><small>'+label+'</small></div>').join('')+'</div>') +
    '<div class="grid">' + [['学习中词汇', stats.all.length-stats.mastered], ['已掌握词汇', stats.mastered]].map(([label,value]) =>
      card('<h2>'+label+'</h2><strong class="num">'+value+'</strong>')).join('') + '</div>' + card('<h2>高频词汇覆盖率</h2>听力　待计算<br>口语　待计算<p class="muted">尚未配置可靠的高频词表。</p>');
  on('settings', () => nav('设置'));
  on('go', () => nav('训练'))
}

function library() {
  app.innerHTML = title('素材库') + card('<h2>导入影视素材</h2><label>选择视频和学习包<input id="movie" type="file" multiple></label><small>在“文件”中选择一部视频及配套 JSON、SRT 或 VTT，也可分两次选择。</small><p id="picked" role="status"></p>' + btn('add', '解析并保存', 'primary') + '<small>文件仅保存在本机。大文件建议使用电脑工具分段。</small>') + s.materials.map((m, i) => card('<h2>' + esc(m.name) + '</h2><p>' + m.cues.length + ' 条台词 · ' + (m.available ? '已就绪' : '缺少视频') + ' · ' + (m.size / 1e6).toFixed(1) + ' MB</p><small>已接触 ' + new Set(s.events.filter(e => e.id.startsWith(m.id + '/')).map(e => e.id)).size + ' 条 · 平均句长 ' + Math.round(m.cues.reduce((n, c) => n + c.words.length, 0) / m.cues.length) + ' 词</small><p>' + btn('edit' + i, '编辑字幕') + ' ' + (m.available ? btn('del' + i, '移除视频') : '<label>重新关联原视频<input type="file" id="attach' + i + '" accept="video/*"></label>') + '</p>')).join('')
  let f, sub
  const picker=$('#movie'), addButton=$('#add'), picked=$('#picked')
  addButton.disabled=true
  picker.onchange=()=>{
    const files=Array.from(picker.files)
    const videos=files.filter(file=>file.type.startsWith('video/') || /\.(mp4|m4v|mov|webm)$/i.test(file.name))
    const packages=files.filter(file=>/\.(json|srt|vtt)$/i.test(file.name))
    picker.value=''
    if(videos.length>1 || packages.length>1 || videos.length+packages.length!==files.length){msg('每次请选择一部视频和一份配套字幕或学习包');return}
    f=videos[0] || f
    sub=packages[0] || sub
    picked.textContent=[f?.name || '待选视频',sub?.name || '待选学习包'].join(' · ')
    addButton.disabled=!(f && sub)
  }
  on('add', async e => {
    const b=e.currentTarget;
    if (!f || !sub) throw Error('请选择视频和对应字幕');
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
      const next = structuredClone(s),
        id = crypto.randomUUID();
      next.materials.push({
        id,
        name: f.name,
        size: f.size,
        cues,
        available: true
      });
      b.textContent='正在保存到本机…';
      await save(next, {
        id,
        blob: f
      });
      library();
      msg('素材已加入训练池')
    } finally {
      picker.disabled=false; b.textContent='解析并保存'; b.disabled = false
    }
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
}

function editor(i, j) {
  const m = s.materials[i],
    c = m.cues[j];
  app.innerHTML = title('编辑字幕') + card('<label>台词 <select id="cue">' + m.cues.map((cue, k) => '<option value="'+(k+1)+'" ' + (k === j ? 'selected' : '') + '>' + (k + 1) + ' · '+esc(cue.text.slice(0,16))+(cue.flagged?' · 待校对':'')+'</option>').join('') + '</select></label><label>日语<textarea id="ja">' + esc(c.text) + '</textarea></label><label>中文<textarea id="zh">' + esc(c.zh) + '</textarea></label><label><input type="checkbox" id="flag" '+(c.flagged?'checked':'')+'> 标记为待校对，暂停用于训练</label>' + btn('commit', '保存修改', 'primary') + btn('back', '返回素材'));
  $('#cue').onchange = e => editor(i, +e.target.value - 1);
  on('back', library);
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
  const options = s.materials.filter(m => m.available);
  app.innerHTML = title('训练') + card('<h2>影视片段练习</h2>' + (options.length ? '<label>素材范围 <select id="lock"><option value="">全部素材</option>' + options.map(m => '<option value="' + esc(m.id) + '" ' + (s.lock === m.id ? 'selected' : '') + '>' + esc(m.name) + '</option>').join('') + '</select></label>' + btn('start', '进入训练', 'primary') : '<p>先导入一段有日语台词的影视素材。</p>' + btn('open', '前往素材库', 'primary')));
  on('open', () => nav('素材'));
  on('start', async () => {
    const n = structuredClone(s);
    n.lock = $('#lock').value;
    const stamp = epoch;
    await save(n);
    if (stamp === epoch) await startRound()
  })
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
  on('home', () => nav('首页'))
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
    task.innerHTML = '<h2>选择没听懂的词</h2><div class="tokens" lang="ja">' + selectableSubtitle(c) + '</div><p id="defs"></p><details><summary>查看整句翻译</summary>' + esc(c.zh || '素材包未附译文。若影片带双语硬字幕，可重播查看画面中的中文。') + '</details>' + btn('savewords', '确认并继续', 'primary') + btn('sentence', '单词都认识，但整句没听懂');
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
      $('#defs').textContent = c.words.filter(v => selected.has(v.lemma)).map(v => v.form + ' · ' + (v.reading || '未附读音') + ' · ' + (v.meaning || '未附释义')).join('　')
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
    '</select></label>') + card('<h2>学习数据备份</h2><p>JSON 含字幕、索引、学习记录与词汇变化历史。视频请单独保留。清除网站数据会清空本机资料。</p>' + btn('export', '导出 JSON') + '<label>恢复学习备份<input type="file" id="restore" accept=".json"></label>') + card('<h2>本机存储</h2><p id="space">正在读取…</p>');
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
      nav('首页');
      msg('学习备份已恢复')
    } catch (err) {
      msg(err.message)
    }
  }
}
nav('首页');
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => msg('离线缓存未启用，请检查 HTTPS'))
