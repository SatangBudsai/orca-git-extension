// Round 9v, part 6, B3: a pairwise plan with a fixed seed. Every pair of values of any two dimensions is in at least
// one run; the plan is the same on every machine and every day. `node tools/pairwise.mjs` prints the runs as lines;
// `node tools/pairwise.mjs <job> <jobs>` prints only the runs of that job (job 0 .. jobs-1), as shell lines the
// workflow runs one by one.
const D = {
  size: ['1500x900 mouse', '1024x700 mouse', '750x450 mouse', '512x800 mouse', '390x844', '360x800 side', '320x700'],
  input: ['mouse', 'touch'],
  theme: ['dark', 'light'],
  lang: ['en', 'es', 'ja', 'ko', 'th', 'zh-CN'],
  server: ['gitlab', 'github', 'bitbucket'],
  state: ['normal', 'loading', 'empty', 'offline', 'signedout', 'timeout', 'http', 'bulk', 'gitfail', 'hook', 'conflict', 'rebase'],
  data: ['normal', 'long', 'manyrefs'],
}
const keys = Object.keys(D)
let seed = 20270102
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
const uncovered = new Set()
for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) for (const x of D[keys[a]]) for (const y of D[keys[b]]) uncovered.add(`${a}=${x}|${b}=${y}`)
const pairsOf = (r) => { const o = []; for (let a = 0; a < keys.length; a++) for (let b = a + 1; b < keys.length; b++) o.push(`${a}=${r[a]}|${b}=${r[b]}`); return o }
const runs = []
while (uncovered.size) {
  let best = null, bestN = -1
  for (let t = 0; t < 60; t++) {
    // start from an uncovered pair, fill the rest value by value, greedily
    const [p] = [...uncovered].slice(Math.floor(rnd() * Math.min(uncovered.size, 40)), 1 + Math.floor(rnd() * 0))
    const pick = p || [...uncovered][0]
    const r = keys.map((k) => null)
    for (const part of pick.split('|')) { const [i, v] = part.split('='); r[+i] = v }
    for (let i = 0; i < keys.length; i++) if (r[i] === null) {
      let bv = null, bn = -1
      for (const v of [...D[keys[i]]].sort(() => rnd() - 0.5)) { r[i] = v; const n = pairsOf(r.map((x) => x ?? '?')).filter((q) => uncovered.has(q)).length; if (n > bn) (bn = n), (bv = v) }
      r[i] = bv
    }
    const n = pairsOf(r).filter((q) => uncovered.has(q)).length
    if (n > bestN) (bestN = n), (best = r)
  }
  for (const q of pairsOf(best)) uncovered.delete(q)
  runs.push(Object.fromEntries(keys.map((k, i) => [k, best[i]])))
}
// the size's own input wins where it names one (a phone is touch, a 1500 window is a mouse here only if it says so)
for (const r of runs) { if (/mouse/.test(r.size)) r.input = 'mouse'; if (!/mouse/.test(r.size) && r.input === 'mouse' && !/side/.test(r.size)) r.input = 'touch' }
const line = (r) => {
  const [sz] = r.size.split(' ')
  const env = [`SIZE=${sz}`, `LOCALE=${r.lang}`, `THEME=${r.theme}`, `FORGE=${r.server}`]
  if (r.input === 'mouse') env.push('MOUSE=1')
  if (/side/.test(r.size)) env.push('SIDE=1')
  if (r.state !== 'normal') env.push(`STATE=${r.state}`)
  if (r.data === 'long') env.push('LONG_BRANCH=1 LONG_MR_BRANCH=1')
  if (r.data === 'manyrefs') env.push('MANY_REFS=1')
  const name = `pair-${sz}-${r.input}-${r.theme}-${r.lang}-${r.server}-${r.state}-${r.data}`
  return { env: env.join(' '), name }
}
const [job, jobs] = process.argv.slice(2).map(Number)
if (Number.isInteger(job) && jobs) { runs.forEach((r, i) => { if (i % jobs === job) { const l = line(r); console.log(`${l.env} ${l.name}`) } }) }
else { console.log(`${runs.length} runs cover every pair of ${keys.map((k) => `${k} (${D[k].length})`).join(', ')}`); runs.forEach((r, i) => console.log(i, line(r).name)) }
