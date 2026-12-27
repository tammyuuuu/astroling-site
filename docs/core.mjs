export const fresh = () => ({
  version: 1,
  folders: [{id: 'kaguya', name: 'kaguya'}],
  activeFolder: 'kaguya',
  materials: [],
  events: [],
  assets: {},
  ledger: [],
  lock: '',
  learned: {},
  reviewQueue: []
})
export function words(text) {
  const parts = typeof Intl.Segmenter === 'function' ? [...new Intl.Segmenter('ja', {
    granularity: 'word'
  }).segment(text)].filter(p => p.isWordLike).map(p => p.segment) : [text]
  return parts.map(form => ({
    form,
    lemma: form,
    reading: '',
    meaning: ''
  }))
}
export function parseSubs(input) {
  const value = input.replace(/^\uFEFF/, '').trim()
  if (value.startsWith('{')) return clean(JSON.parse(value).cues)
  const clock = s => s.replace(',', '.').split(':').reduce((a, n) => 60 * a + Number(n), 0)
  const cues = []
  for (const block of value.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n'),
      i = lines.findIndex(l => l.includes('-->'));
    if (i < 0) continue
    const [a, b] = lines[i].trim().split(/\s*-->\s*/), [text, ...zh] = lines.slice(i + 1).map(l => l.replace(/<[^>]*>/g, '').trim())
    cues.push({
      start: clock(a),
      end: clock(b.split(/\s/)[0]),
      text,
      zh: zh.join(' ')
    })
  }
  return clean(cues)
}
export function clean(rows) {
  if (!Array.isArray(rows) || !rows.length) throw Error('字幕中没有可用的时间轴')
  return rows.map(c => {
    if (!Number.isFinite(c.start) || !Number.isFinite(c.end) || c.start < 0 || c.end <= c.start || typeof c.text !== 'string' || !c.text.trim()) throw Error('字幕格式或时间轴无效')
    const tokens = c.words ?? words(c.text);
    if (!Array.isArray(tokens) || tokens.some(w => typeof w.form !== 'string' || !w.form || typeof w.lemma !== 'string' || !w.lemma)) throw Error('词条格式无效')
    return {
      flagged: c.flagged === true,
      start: c.start,
      end: c.end,
      text: c.text,
      zh: String(c.zh || ''),
      words: tokens.map(w => ({
        form: w.form,
        lemma: w.lemma,
        reading: String(w.reading || ''),
        meaning: String(w.meaning || '')
      }))
    }
  }).sort((a, b) => a.start - b.start)
}
export function asset(s, w, channel, action, context) {
  const key = JSON.stringify([channel, w]),
    a = s.assets[key] ??= {
      w,
      channel,
      state: '未知',
      contexts: [],
      fails: 0
    }
  const before = a.state
  if (action === '通过') {
    if (!a.contexts.includes(context)) a.contexts.push(context);
    a.state = '有效资产';
    a.fails = 0
  }
  if (action === '失败') {
    a.fails++;
    a.state = ['有效资产', '待验证'].includes(before) ? '待验证' : '学习中'
  }
  if (['听懂','自评说出'].includes(action) && before === '未知') a.state = '推定掌握'
  s.ledger.push({
    time: Date.now(),
    w,
    channel,
    before,
    after: a.state,
    action,
    context
  })
}
export const roundSizes = [5, 10, 20, 30]
export const roundSize = s => roundSizes.includes(s.roundSize) ? s.roundSize : 10
export const isShadowingTurn = completed => (completed + 1) % 10 === 0

export function choose(s, benchmark = false, shadowing = false) {
  const heard = new Set(s.events.map(e => e.id)),
    seenText = new Set([...(s.exposures || []), ...s.events.map(e => e.text)]),
    recent = s.events.filter(e => e.mode === '听力理解').slice(-3),
    level = recent.length >= 2 && recent.every(e => e.ok) ? 24 : recent.length >= 2 && recent.every(e => !e.ok) ? 8 : 16
  const pool = s.materials.filter(m => m.available && (!s.lock || m.id === s.lock)).flatMap(m => m.cues.map((c, i) => ({
    m,
    c,
    i,
    id: m.id + '/' + i
  })))
  if (shadowing) {
    const understood = new Map()
    const shadowed = new Map()
    for (const event of s.events) {
      if (event.mode === '听力理解' || event.mode === '陌生验证') understood.set(event.id, event)
      if (event.mode === '跟读模仿') shadowed.set(event.id, event.time)
    }
    return pool.map(item => {
      const {id, c} = item
      const confirmation = understood.get(id)
      const seconds = c.end - c.start
      const characters = [...c.text.replace(/[\p{P}\p{S}\s]/gu, '')].length
      const speed = characters / seconds
      if (!c.zh?.trim() || c.flagged || confirmation?.ok !== true || confirmation.text !== c.text ||
          seconds < 1 || seconds > 8 || characters > 36 || speed < 2 || speed > 9) return null
      return {item, last: shadowed.get(id) ?? 0, difficulty: characters / 18 + Math.abs(speed - 5) / 4}
    }).filter(Boolean).sort((a, b) => a.last - b.last || a.difficulty - b.difficulty)[0]?.item
  }
  const candidates = pool.filter(x => !x.c.flagged && (!benchmark || (!heard.has(x.id) && !seenText.has(x.c.text) && x.c.end - x.c.start <= 60)))
  // Count the number of different cues containing each lemma in the selected library.
  const frequency = new Map()
  if (!benchmark) {
    for (const {c} of pool) {
      for (const lemma of new Set(c.words.map(w=>w.lemma))) frequency.set(lemma,(frequency.get(lemma)||0)+1)
    }
  }
  function priority(x) {
    const length=x.c.words.length
    if (benchmark) return -Math.abs(length-12)+Math.random()*0.75
    const states=x.c.words.map(w=>s.assets[JSON.stringify(['听力',w.lemma])])
    const weak=Math.max(0,...states.map(a=>a?.fails||0))
    const review=states.some(a=>a?.state==='待验证')?4:0
    const common=length?x.c.words.reduce((n,w)=>n+Math.min(4,Math.log2(frequency.get(w.lemma)||1)),0)/length:0
    const newContext=seenText.has(x.c.text)?0:11
    const repeated=s.events.at(-1)?.id===x.id?20:0
    const termDifficulty=Math.abs(length-level)*0.35
    return newContext+Math.min(weak,3)*3+review+common-termDifficulty-repeated+Math.random()*3
  }
  let best,highest=-Infinity
  for(const candidate of candidates){
    const score=priority(candidate)
    if(score>highest){best=candidate;highest=score}
  }
  return best
}


export function learningOverview(book, now = new Date()) {
  const today = now.toDateString()
  const words = new Map()
  const cues = new Map()
  const dictionary = new Map()
  for (const material of book.materials) {
    material.cues.forEach((cue, i) => {
      cues.set(material.id + '/' + i, cue)
      for (const token of cue.words) {
        const old = dictionary.get(token.lemma)
        dictionary.set(token.lemma, {
          reading: old?.reading || token.reading,
          meaning: old?.meaning || token.meaning
        })
      }
    })
  }
  function encounter(lemma, time) {
    if (!lemma) return
    const entry = words.get(lemma) || {lemma, ...dictionary.get(lemma), first: Infinity, mastered: false}
    if (Number.isFinite(time)) entry.first = Math.min(entry.first, time)
    words.set(lemma, entry)
  }
  let completed = 0, understood = 0
  for (const event of book.events) {
    const skipped = ['跟读模仿', '主动表达'].includes(event.mode) && !event.ok && !event.oralReview
    if (skipped) continue
    if (new Date(event.time).toDateString() === today) {
      if (event.mode !== '陌生验证') completed++
      if (event.independent === true && event.mode === '听力理解' && event.ok) understood++
    }
    const cue = cues.get(event.id)
    const lemmas = event.lemmas || (cue?.text === event.text ? cue.words.map(w => w.lemma) : event.selected || [])
    for (const lemma of lemmas) encounter(lemma, event.time)
  }
  for (const change of book.ledger) encounter(change.w, change.time)
  for (const record of Object.values(book.assets)) {
    encounter(record.w)
    if (record.state === '有效资产') words.get(record.w).mastered = true
  }
  const all = [...words.values()]
  return {all, completed, understood, newWords: all.filter(w => new Date(w.first).toDateString() === today).length,
    mastered: all.filter(w => w.mastered).length}
}

export function studyItems(book, materials = book.materials) {
  return materials.flatMap(m => m.cues.map((c, i) => ({id: m.id + '/' + i, m, c, i}))
    .sort((a, b) => a.c.start - b.c.start || a.i - b.i))
}
export function sentenceProgress(book, materials = book.materials) {
  const ids = materials.flatMap(m => m.cues.map((c, i) => m.id + '/' + i))
  const learned = ids.filter(id => book.learned?.[id]).length
  return {learned, total: ids.length, percent: ids.length ? Math.round(learned / ids.length * 1000) / 10 : 0}
}
export function nextStudyItem(book, materials = book.materials) {
  const items = studyItems(book, materials)
  const queued = new Set((book.reviewQueue || []).filter(id => book.learned?.[id]))
  const review = items.find(item => queued.has(item.id))
  if (review) return {...review, review: true}
  return items.find(item => !book.learned?.[item.id]) || null
}
export function dailyStudy(book, days = 7, now = new Date()) {
  const rows = []
  const byDate = new Map()
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)
    const row = {
      date: date.toDateString(),
      label: (date.getMonth() + 1) + '/' + date.getDate(),
      words: 0,
      sentences: 0
    }
    rows.push(row)
    byDate.set(row.date, row)
  }
  const wordSets = new Map(rows.map(r => [r.date, new Set()]))
  const sentenceSets = new Map(rows.map(r => [r.date, new Set()]))
  for (const event of book.events || []) {
    const key = new Date(event.time).toDateString()
    if (!byDate.has(key)) continue
    const learned = event.learned === true || event.mode === '句子学习' || event.mode === '复习'
    if (learned || (event.mode === '听力理解' && event.ok)) {
      for (const lemma of event.lemmas || []) wordSets.get(key).add(lemma)
      if (event.id) sentenceSets.get(key).add(event.id)
    }
  }
  for (const [id, record] of Object.entries(book.learned || {})) {
    const key = new Date(record?.time).toDateString()
    if (byDate.has(key)) sentenceSets.get(key).add(id)
  }
  for (const row of rows) {
    row.words = wordSets.get(row.date).size
    row.sentences = sentenceSets.get(row.date).size
  }
  return rows
}

export function monthlyStudy(book, months = 12, now = new Date()) {
  const buckets = []
  for (let i = months - 1; i >= 0; i--) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1)
    buckets.push({
      year: date.getFullYear(),
      month: date.getMonth(),
      label: String(date.getFullYear()).slice(-2) + '/' + (date.getMonth() + 1),
      words: 0,
      sentences: 0,
      wordTotal: 0,
      sentenceTotal: 0,
      days: 0
    })
  }
  const start = new Date(buckets[0].year, buckets[0].month, 1)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const span = Math.max(1, Math.round((today - start) / 86400000) + 1)
  const lookup = new Map(buckets.map(b => [b.year + '-' + b.month, b]))
  for (const day of dailyStudy(book, span, now)) {
    const date = new Date(day.date), bucket = lookup.get(date.getFullYear() + '-' + date.getMonth())
    if (!bucket) continue
    bucket.wordTotal += day.words
    bucket.sentenceTotal += day.sentences
  }
  for (const bucket of buckets) {
    const lastDay = bucket.year === now.getFullYear() && bucket.month === now.getMonth()
      ? now.getDate()
      : new Date(bucket.year, bucket.month + 1, 0).getDate()
    bucket.days = Math.max(1, lastDay)
    bucket.words = Math.round(bucket.wordTotal / bucket.days * 10) / 10
    bucket.sentences = Math.round(bucket.sentenceTotal / bucket.days * 10) / 10
  }
  return buckets
}

export function studySeries(book, range = '7天', now = new Date()) {
  if (range === '15天') return {mode: 'day', rows: dailyStudy(book, 15, now)}
  if (range !== '全部') return {mode: 'day', rows: dailyStudy(book, 7, now)}
  const times = (book.events || []).map(e => e.time)
    .concat(Object.values(book.learned || {}).map(record => record?.time))
    .filter(Number.isFinite)
  if (!times.length) return {mode: 'day', rows: dailyStudy(book, 7, now)}
  const first = new Date(Math.min(...times))
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const start = new Date(first.getFullYear(), first.getMonth(), first.getDate())
  const span = Math.round((today - start) / 86400000) + 1
  if (span > 31) return {mode: 'month', rows: monthlyStudy(book, 12, now)}
  return {mode: 'day', rows: dailyStudy(book, Math.max(1, span), now)}
}
