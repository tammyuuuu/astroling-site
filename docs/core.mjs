export const fresh = () => ({
  version: 1,
  materials: [],
  events: [],
  assets: {},
  ledger: [],
  lock: ''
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
      if (c.flagged || confirmation?.ok !== true || confirmation.text !== c.text ||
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
