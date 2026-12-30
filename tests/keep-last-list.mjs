// The MR / PR list keeps its last answer: node tests/keep-last-list.mjs
// A shared answer is reused for 45 s. After that the last list still answers at once, a new one is read
// behind it, and the panel is told when it differs. Refresh always reads.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const W = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-keeplast-'))
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[credential]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n[init]\n\tdefaultBranch = main\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_API_KIND = 'github'
process.env.PATH = pathWithoutForgeClis()

const posts = []
let searches = []
let title = 'Review me'
let hold = null // while set, searches wait for it
const server = http.createServer(async (rq, rs) => {
  const send = (code, obj, headers = {}) => (rs.writeHead(code, { 'Content-Type': 'application/json', ...headers }), rs.end(JSON.stringify(obj)))
  const u = new URL(rq.url, 'http://x')
  if (u.pathname === '/user') return send(200, { login: 'me' })
  if (u.pathname === '/search/issues') {
    searches.push(u.searchParams.get('q'))
    if (hold) await hold
    const merged = /is:merged/.test(u.searchParams.get('q'))
    return send(200, { items: [{ html_url: `https://github.com/o/r/pull/${merged ? 2 : 1}`, number: merged ? 2 : 1, title: merged ? 'Old one' : title, repository_url: 'https://api.github.com/repos/o/r', user: { login: 'ann' }, updated_at: '2026-12-01T10:00:00Z', state: merged ? 'closed' : 'open', pull_request: merged ? { merged_at: '2026-12-01T10:00:00Z' } : {} }] })
  }
  send(404, { message: 'no route' })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port
process.env.GITX_API_BASE = `http://127.0.0.1:${port}`

const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim()
const repo = path.join(W, 'repo')
g(W, 'init', '-q', repo)
fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
g(repo, 'add', '.')
g(repo, 'commit', '-qm', 'first')
g(repo, 'remote', 'add', 'origin', 'https://github.com/o/r.git')

const handlers = {}
const orca = { panels: { handle: (n, f) => (handlers[n] = f), post: (name) => posts.push(name) }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} }
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca, gh or glab
process.env.FAKE_ORCA_HOSTS = '[]'
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(mod)(orca)

let fails = 0
const ok = (cond, name, extra = '') => {
  if (!cond) fails++
  console.log(`${cond ? 'PASS' : 'FAIL'} keep-last ${name}${!cond && extra ? ' :: ' + extra : ''}`)
}
// the worker's clock, moved by hand
const realNow = Date.now
let ahead = 0
Date.now = () => realNow() + ahead
const titles = (r) => r.items.map((i) => i.title).join()
const until = async (cond) => {
  for (const end = realNow() + 5000; !cond() && realNow() < end; ) await new Promise((r) => setTimeout(r, 10))
  return cond()
}
try {
  const a = await handlers['reviews.list']({ repo })
  ok(titles(a) === 'Review me', 'the first list is read', titles(a))
  searches = []
  await handlers['reviews.list']({ repo })
  ok(searches.length === 0, 'asked again at once: the shared answer, no search')

  // minutes later the title changed, and GitHub is slow to answer
  ahead += 5 * 60_000
  title = 'Renamed'
  let release
  hold = new Promise((r) => (release = r))
  const b = await Promise.race([handlers['reviews.list']({ repo }), new Promise((r) => setTimeout(() => r(null), 2000))])
  ok(b && titles(b) === 'Review me', 'later: the last list answers at once, without waiting for GitHub', b ? titles(b) : 'waited')
  ok(await until(() => searches.length > 0), 'and a new one is read behind it')
  const n = searches.length
  await handlers['reviews.list']({ repo })
  ok(searches.length === n, 'asked again meanwhile: no second read behind it', `${searches.length - n} more`)
  ok(!posts.includes('reviews.changed'), 'the panel is not told before the read ends')
  hold = null
  release()
  ok(await until(() => posts.includes('reviews.changed')), 'the read found a change: the panel is told')
  const c = await handlers['reviews.list']({ repo })
  ok(titles(c) === 'Renamed', 'the next list has the change', titles(c))

  // nothing changed: the panel is not told
  ahead += 5 * 60_000
  posts.length = 0
  searches = []
  await handlers['reviews.list']({ repo })
  await until(() => searches.length > 0)
  await new Promise((r) => setTimeout(r, 300))
  ok(searches.length > 0 && !posts.includes('reviews.changed'), 'a read that found the same list tells nobody', posts.join())

  // Refresh does not take the last list: it waits for a new read (GitHub's own searches are still shared for 90 s, so later)
  title = 'Renamed twice'
  ahead += 5 * 60_000
  const d = await handlers['reviews.list']({ repo, fresh: true })
  ok(titles(d) === 'Renamed twice', 'Refresh waits for GitHub and has the change', titles(d))
  const e = await handlers['reviews.list']({ repo })
  ok(titles(e) === 'Renamed twice', 'and its answer is the shared one after it', titles(e))
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
}
console.log(`keep-last: ${fails ? fails + ' failed' : 'all passed'}`)
server.close()
try {
  fs.rmSync(W, { recursive: true, force: true })
} catch {}
process.exit(fails ? 1 : 0)
