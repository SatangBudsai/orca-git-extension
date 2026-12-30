// How fast the graph opens and pages in a long history, before and after Git Control writes the
// commit-graph file. A made-up history of 30,000 commits with merges (real ones are slower: on this
// kind of PC git/git went from 0.7 s a page to 0.05-0.1 s, microsoft/vscode from 1.3-1.6 s to 0.05-0.25 s).
//   node tests/graph-perf.mjs            prints the timings
//   node tests/graph-perf.mjs --check    also fails when the file is not written or the graph is not faster
// The check compares the two on the same runner (at most 60% of the time without the file), so a slow
// runner does not fail it at random.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const CHECK = process.argv.includes('--check')
const N = 30_000
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-graphperf-')))
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n[gc]\n\tauto = 0\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.FAKE_ORCA_HOSTS = '[]'
const repo = path.join(W, 'repo')
const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', maxBuffer: 64 << 20 }).trim()
execFileSync('git', ['init', '-q', repo])

// a main line with a side branch merged every 50 commits; some clocks go back
let s = ''
let mark = 0
const at = (i) => 1_600_000_000 + i * 60 - (i % 997 === 0 ? 86_400 * 30 : 0)
const commit = (ref, i, from, merge) => {
  const m = ++mark
  const msg = `c${i}`
  s += `commit ${ref}\nmark :${m}\ncommitter T <t@e> ${at(i)} +0000\ndata ${msg.length}\n${msg}\n${from ? `from :${from}\n` : ''}${merge ? `merge :${merge}\n` : ''}M 644 inline f\ndata ${String(i).length}\n${i}\n\n`
  return m
}
let tip = 0
let side = 0
for (let i = 0; i < N; i++) {
  if (i % 50 === 10) side = commit('refs/heads/side', i, tip)
  else if (i % 50 === 30 && side) (tip = commit('refs/heads/main', i, tip, side)), (side = 0)
  else if (side && i % 3 === 0) side = commit('refs/heads/side', i, side)
  else tip = commit('refs/heads/main', i, tip || undefined)
}
execFileSync('git', ['fast-import', '--quiet'], { cwd: repo, input: s, maxBuffer: 64 << 20 })
g('reset', '-q', '--hard', 'main')

const worker = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
const handlers = {}
frozenActivate(worker)({ panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} })
const info = path.join(repo, '.git', 'objects', 'info')
const written = () => fs.existsSync(path.join(info, 'commit-graph')) || fs.existsSync(path.join(info, 'commit-graphs'))
let moves = 0
const call = async (args) => {
  g('update-ref', 'refs/heads/zz-move', `main~${moves++}`) // a ref moved: nothing from the cache
  const t = performance.now()
  const r = await handlers.git({ repo, op: 'log', args: { limit: 300, mode: 'message', fresh: true, ...args } })
  return [performance.now() - t, r]
}
const med = (a) => a.sort((x, y) => x - y)[a.length >> 1]
const measure = async () => {
  const out = { first: [], next: [], all: [] }
  for (let r = 0; r < 5; r++) {
    out.first.push((await call({}))[0])
    out.next.push((await call({ skip: 300 }))[0])
    out.all.push((await call({ all: true, skip: 600 }))[0])
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Math.round(med(v))]))
}

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
// the walk with the file must give the same graph
const shape = (cs) => JSON.stringify(cs.map((c) => [c.hash, c.parents]))
worker.testHooks.commitGraph = null // set by each first page
// before: the first page is read, the write is held back until we have the numbers
const hold = process.env.GIT_CONTROL_COMMIT_GRAPH
process.env.GIT_CONTROL_COMMIT_GRAPH = '0'
const before = await measure()
const graphBefore = shape((await call({ all: true }))[1])
if (hold === undefined) delete process.env.GIT_CONTROL_COMMIT_GRAPH
else process.env.GIT_CONTROL_COMMIT_GRAPH = hold
await call({})
await worker.testHooks.commitGraph
ok(written(), `the commit-graph file is written for a history of ${N} commits`, fs.existsSync(info) ? fs.readdirSync(info).join() : 'no objects/info')
const after = await measure()
ok(shape((await call({ all: true }))[1]) === graphBefore, 'the graph is the same with it')
console.log('ms (median of 5)  without file', JSON.stringify(before), '  with file', JSON.stringify(after))
// a runner so fast that a page takes under 60 ms without the file: the difference is noise there, not compared
if (CHECK)
  for (const k of Object.keys(before)) {
    if (before[k] < 60) console.log(`SKIP ${k} page: ${before[k]} ms without the file, too fast to compare (with it ${after[k]} ms)`)
    else ok(after[k] <= before[k] * 0.6, `${k} page at most 60% of the time without the file (${after[k]} vs ${before[k]} ms)`, `with the file ${after[k]} ms, without ${before[k]} ms, limit ${Math.round(before[k] * 0.6)} ms`)
  }
if (!process.env.KEEP) fs.rmSync(W, { recursive: true, force: true, maxRetries: 3 })
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
