// Compares the load times of two plugin folders: node tests/bench-compare.mjs <before> <after> [runs]
// Runs tests/bench-load.mjs on each in turn (so both see the same machine load) and prints the medians.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const [before, after, runs = '5'] = process.argv.slice(2)
const here = path.dirname(fileURLToPath(import.meta.url))
const sides = after ? [['before', before], ['after', after]] : [['before', before]]
const got = { before: [], after: [] }
for (let i = 0; i < +runs; i++)
  for (const [side, dir] of sides) {
    try {
      const out = execFileSync(process.execPath, [path.join(here, 'bench-load.mjs'), dir], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 })
      got[side].push(JSON.parse(out.trim().split('\n').pop()))
    } catch (e) {
      console.error(`run ${i + 1} of ${side} failed: ${e.message.split('\n')[0]}`)
    }
  }
// a run that failed or stopped early would make the medians of the two sides incomparable: no table then
const whole = (r) => Object.keys(r.ms || {}).length === Object.keys(got.before[0]?.ms || {}).length && Object.keys(r.ms || {}).length > 0
if (sides.some(([side]) => got[side].length !== +runs || !got[side].every(whole))) {
  console.error('not every run finished: no comparison')
  process.exit(1)
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
const col = (side, key, k) => got[side].map((r) => r[key]?.[k]).filter((v) => v != null)
const names = Object.keys(got.before[0]?.ms || {})
const first = got.before[0] || {}
console.log(`Each forge request takes ${first.latency} ms and each git process ${first.gitLatency} ms longer. ${got.before.length} runs${after ? ' per side' : ''}; ms are medians (lowest–highest).\n`)
console.log('| Scenario | Before ms | After ms | Gain | Forge requests | git processes |')
console.log('|---|---|---|---|---|---|')
const out = {}
for (const k of names) {
  const b = col('before', 'ms', k), a = col('after', 'ms', k)
  const range = (v) => (v.length ? `${med(v)} (${Math.min(...v)}–${Math.max(...v)})` : '')
  const gain = a.length ? Math.round((1 - med(a) / med(b)) * 100) : null
  // a gain counts only when the two ranges do not overlap
  const real = a.length && (Math.max(...a) < Math.min(...b) || Math.min(...a) > Math.max(...b))
  const m = (side, key) => ((v) => (v.length ? med(v) : '?'))(col(side, key, k)) // not counted is not zero
  const n = (key) => `${m('before', key)}${a.length ? ' → ' + m('after', key) : ''}`
  out[k] = { before: med(b), after: a.length ? med(a) : null, gain, real: !!real }
  console.log(`| ${k} | ${range(b)} | ${range(a)} | ${gain == null ? '' : (gain > 0 ? gain + '% faster' : gain < 0 ? -gain + '% slower' : 'same') + (real ? '' : ' (within spread)')} | ${n('forge')} | ${n('git')} |`)
}
console.log('\n' + JSON.stringify(out))
