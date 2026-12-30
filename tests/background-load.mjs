// What the worker runs in the background while nobody uses it: node tests/background-load.mjs [part]
// Every process the worker starts is counted (child_process is patched before the worker loads). Throwaway
// repositories with GitHub remotes, a fake Orca CLI, a fake forge (fetch is replaced: nothing leaves the machine).
// remotes: three reviews polls read each repository's remotes once; a changed remote, or a changed file the
//          global config includes, is read again at the next poll.
// start:   in the first 20 s after the start only the focused repository's status bar runs git; its text comes
//          at once. A request from the panel starts the Repo Overview and reviews polls at once.
// tags:    the background Repo Overview poll reads no tags; the Overview page does.
// cli:     with no paired server, `orca environment list` is asked about every ten minutes, not every minute, and
//          again after a workspace event; `winget --version` once (Windows). Time is moved on by a fake clock.
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const part = process.argv[2]
if (!part) {
  let failed = 0
  for (const p of ['names', 'remotes', 'start', 'tags', 'cli', 'winget-no']) {
    const r = cp.spawnSync(process.execPath, [fileURLToPath(import.meta.url), p], { stdio: 'inherit', env: process.env })
    if (r.status !== 0) failed++
  }
  process.exit(failed ? 1 : 0)
}

const W = fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-bg-'))
for (const k of Object.keys(process.env)) if (/^GIT_/.test(k)) delete process.env[k]
const gcfg = path.join(W, 'g.gitconfig')
const inc = path.join(W, 'inc.gitconfig')
fs.writeFileSync(inc, '[core]\n\tautocrlf = false\n')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n[credential]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n[include]\n\tpath = inc.gitconfig\n`)
const fakeBin = path.join(W, 'bin')
fs.mkdirSync(fakeBin)
// a fake winget: the count is what matters, never the real one
fs.writeFileSync(path.join(fakeBin, 'winget.cmd'), part === 'winget-no' ? '@exit /b 1\r\n' : '@echo v1.0.0\r\n')
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: gcfg,
  GIT_CONFIG_NOSYSTEM: '1',
  GITX_NO_BROWSER: '1',
  FAKE_ORCA_HOSTS: '[]',
  FAKE_ORCA_ENVS: '[]',
  GIT_CONTROL_ORCA_BIN: path.join(HERE, 'fake-orca.mjs'),
  GIT_CONTROL_GH_BIN: path.join(W, 'no-gh'),
  GIT_CONTROL_GLAB_BIN: path.join(W, 'no-glab'),
  PATH: fakeBin + path.delimiter + process.env.PATH
})
if (part === 'remotes') process.env.GITX_REVIEWS_POLL = '300'
if (part === 'remotes') process.env.GITX_FIRST_POLL = '600000' // the Repo Overview poll out of the way
if (part === 'tags') process.env.GITX_FIRST_POLL = '50'
if (part === 'cli') process.env.GITX_REVIEWS_POLL = '400'
if (part === 'cli') process.env.GITX_FIRST_POLL = '600000'
if (part === 'names') process.env.GITX_FIRST_POLL = process.env.GITX_REVIEWS_POLL = '600000'
if (part === 'winget-no') process.env.GITX_REVIEWS_POLL = '400'
if (part === 'winget-no') process.env.GITX_FIRST_POLL = '600000'

const N = { names: 2, remotes: 5, start: 11, tags: 5, cli: 1, 'winget-no': 1 }[part]
const repos = []
for (let i = 0; i < N; i++) {
  const d = path.join(W, 'r' + i)
  fs.mkdirSync(d)
  const g = (...a) => cp.execFileSync('git', a, { cwd: d })
  g('init', '-q')
  fs.writeFileSync(path.join(d, 'a.txt'), 'a\n')
  g('add', '.')
  g('commit', '-qm', 'a')
  g('tag', 'v1.' + i)
  g('remote', 'add', 'origin', `https://github.com/acme/r${i}.git`)
  g('update-ref', 'refs/remotes/origin/main', 'HEAD')
  g('branch', '-u', 'origin/main')
  repos.push(d)
}

// every process the worker starts, once counting is on
const procs = []
let counting = false
let failRead = null // (cmd, args, cwd) => true: that process fails to start
for (const fn of ['spawn', 'execFile']) {
  const orig = cp[fn]
  cp[fn] = function (cmd, args, ...rest) {
    if (counting) {
      const a = Array.isArray(args) ? args.map(String) : []
      const plain = []
      for (let i = 0; i < a.length; i++) a[i] === '-c' ? i++ : plain.push(a[i]) // git's -c name=value options left out
      procs.push({ cwd: rest[0]?.cwd, cmd: path.basename(String(cmd)).replace(/\.(exe|cmd)$/i, '').toLowerCase(), args: plain, line: [cmd, ...a].join(' ') })
    }
    // a read made to fail (as a timeout while the machine is busy)
    if (failRead && failRead(path.basename(String(cmd)).replace(/\.exe$/i, '').toLowerCase(), Array.isArray(args) ? args.map(String) : [], rest[0]?.cwd || '')) args = ['--no-such-option'] // git stops with an error
    return orig.call(this, cmd, args, ...rest)
  }
}
syncBuiltinESMExports()
// a fake clock moved on by the cli part (the worker's caches count time with Date.now)
let ahead = 0
const realNow = Date.now
Date.now = () => realNow() + ahead

globalThis.fetch = async (url) => {
  const u = new URL(String(url))
  const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'content-type': 'application/json', 'x-ratelimit-remaining': '4000' } })
  if (u.pathname === '/user') return json({ login: 'me', id: 1 })
  if (u.pathname.startsWith('/search')) return json({ total_count: 0, items: [] })
  if (u.pathname === '/graphql') return json({ data: {} })
  return json([])
}
const handlers = new Map()
const events = new Map()
const bar = []
const orca = {
  panels: { handle: (n, f) => handlers.set(n, f), post() {} },
  host: {
    has: (n) => ['statusBar.update', 'workspace.list', 'workspace.readContext', 'notifications.show', 'settings.get'].includes(n),
    call: async (n, a) => {
      if (n === 'statusBar.update') bar.push({ ...a, at: realNow() })
      if (n === 'workspace.list') return { workspaces: repos.map((p, i) => ({ id: 'w' + i, name: 'r' + i, path: p, kind: 'worktree', hostId: 'local' })) }
      if (n === 'workspace.readContext') return { workspaceId: 'w0' }
      if (n === 'settings.get') return { settings: {} }
      return {}
    }
  },
  storage: { get: async () => null, set: async () => {} },
  commands: { register() {} },
  events: { on: (n, f) => events.set(n, f) },
  log() {}
}
const mod = await import(pathToFileURL(path.join(HERE, '../worker/main.mjs')).href)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms) => {
  const t = realNow()
  while (!f() && realNow() - t < ms) await sleep(50)
  return f()
}
const count = (f) => procs.filter(f).length
const gitIs = (...want) => (p) => p.cmd === 'git' && want.every((w, i) => p.args[i] === w) && p.args.length === want.length
let fails = 0
const check = (ok, name, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'} background-load ${part}: ${name}${ok ? '' : ' :: ' + detail}`)
  if (!ok) fails++
}

const t0 = realNow()
counting = true
frozenActivate(mod)(orca)
const polls = () => bar.filter((b) => b.id === 'reviews').length

if (part === 'remotes') {
  check(await until(() => polls() >= 3, 60_000), 'three reviews polls ran', `${polls()} polls`)
  const remotes = count(gitIs('remote'))
  check(remotes === N, `remotes read once per repository over three polls (${remotes} for ${N})`, String(remotes))
  // a remote changed outside Git Control (a terminal): the config file's time changes, so it is read again, only that one
  const urls0 = count(gitIs('remote', 'get-url', 'origin'))
  cp.execFileSync('git', ['remote', 'set-url', 'origin', 'https://github.com/acme/moved.git'], { cwd: repos[0] })
  let page = await handlers.get('repos.overview')()
  check(count(gitIs('remote', 'get-url', 'origin')) === urls0 + 1, 'a changed remote is read again, only that one', `${count(gitIs('remote', 'get-url', 'origin')) - urls0} reads`)
  check(page.repos.find((r) => r.name === 'r0')?.remote === 'acme/moved', 'and the page shows the new one', JSON.stringify(page.repos[0]))
  // a file the global config includes changed (an insteadOf there can rewrite every address): all are read again
  const before = count(gitIs('remote'))
  await sleep(30)
  fs.writeFileSync(inc, '[url "https://github.com/"]\n\tinsteadOf = gh:\n')
  await handlers.get('repos.overview')()
  check(count(gitIs('remote')) - before === N, 'a changed included config file reads every repository again', String(count(gitIs('remote')) - before))
  // nothing changed: the page reads none
  const quiet = count(gitIs('remote'))
  await handlers.get('repos.overview')()
  check(count(gitIs('remote')) === quiet, 'nothing changed: none read again', String(count(gitIs('remote')) - quiet))
  // the next background polls, minutes later, nothing changed: none read again (the clock is moved on)
  const nameAsks = (p) => p.cmd === 'git' && p.args.includes('--show-toplevel') && p.args.includes('--git-common-dir')
  const names0 = count(nameAsks)
  ahead += 5 * 60_000
  await handlers.get('repos.overview')()
  check(count(gitIs('remote')) === quiet, 'five minutes later, nothing changed: none read again', String(count(gitIs('remote')) - quiet))
  check(count(nameAsks) === names0, "and the repositories' names are not asked again", String(count(nameAsks) - names0))
  // past the ten-minute limit (a change to the system config, or on a server, cannot be seen for free): read again
  ahead += 6 * 60_000
  await handlers.get('repos.overview')()
  check(count(gitIs('remote')) - quiet === N, 'after ten minutes every repository is read again', String(count(gitIs('remote')) - quiet))
  let quiet2 = count(gitIs('remote'))
  // a read that fails (a timeout while Windows is busy) is not kept for ten minutes: a minute later it is read again
  const inR1 = (cwd) => path.resolve(cwd || '.').toLowerCase() === path.resolve(repos[1]).toLowerCase()
  const provR1 = (p) => p.cmd === 'git' && p.args.join(' ') === 'config --get gitcontrol.provider'
  await handlers.get('repos.overview')()
  failRead = (cmd, args, cwd) => cmd === 'git' && inR1(cwd) && args.join(' ').endsWith('config --get gitcontrol.provider')
  await handlers.get('git')({ op: 'status', repo: repos[0], args: { fresh: true } }) // a Refresh: everything read again, r1's reads fail
  await handlers.get('repos.overview')()
  failRead = null
  const prov0 = count(provR1)
  ahead += 61_000
  await handlers.get('repos.overview')()
  check(count(provR1) > prov0, 'a failed provider read is read again a minute later, not kept ten minutes', String(count(provR1) - prov0))
  // Refresh in the reviews: read again at once
  quiet2 = count(gitIs('remote'))
  await handlers.get('reviews.list')({ fresh: true })
  check(count(gitIs('remote')) - quiet2 === N, `Refresh reads every repository's remotes again (${count(gitIs('remote')) - quiet2})`, String(count(gitIs('remote')) - quiet2))
}

if (part === 'names') {
  // a repository's name read fails once (a timeout while Windows is busy): read again a minute later, not kept ten minutes
  const nameOf = (i) => (p) => p.cmd === 'git' && p.args.includes('--show-toplevel') && path.resolve(p.cwd || '.').toLowerCase() === path.resolve(repos[i]).toLowerCase()
  failRead = (cmd, args, cwd) => cmd === 'git' && args.includes('--show-toplevel') && path.resolve(cwd || '.').toLowerCase() === path.resolve(repos[1]).toLowerCase()
  await handlers.get('repos.overview')()
  await handlers.get('repos.overview')() // a retry at once (a folder Git does not answer for is looked at again) fails too
  failRead = null
  const [a0, a1] = [count(nameOf(0)), count(nameOf(1))]
  ahead += 61_000
  await handlers.get('repos.overview')()
  check(count(nameOf(1)) > a1, 'a failed name read is read again a minute later', String(count(nameOf(1)) - a1))
  check(count(nameOf(0)) === a0, 'a good one is kept', String(count(nameOf(0)) - a0))
}

if (part === 'start') {
  await until(() => realNow() - t0 >= 20_000, 25_000)
  const gits = count((p) => p.cmd === 'git')
  const b = bar.find((x) => x.id === 'branch')
  check(!!b && b.at - t0 < 10_000, 'the focused repository\'s status bar text comes at once', JSON.stringify(b))
  check(gits <= 10, `at most 10 git processes in the first 20 s with ${N} repositories (${gits})`, procs.filter((p) => p.cmd === 'git').map((p) => p.args.slice(0, 2).join(' ')).join(', '))
  check(!bar.some((x) => x.id === 'repos' || x.id === 'reviews'), 'no background poll in the first 20 s', bar.map((x) => x.id).join(','))
  // the panel's first page asks something: the polls follow about 10 s later, not during that page
  await handlers.get('git')({ op: 'status', repo: repos[0] })
  await sleep(3000)
  check(!bar.some((x) => x.id === 'repos' || x.id === 'reviews'), 'a request from the panel that does not need them: the polls wait about 10 s', bar.map((x) => x.id).join(','))
  // Repo Overview needs them: both start at once
  const t1 = realNow()
  await handlers.get('repos.overview')()
  const both = await until(() => bar.some((x) => x.id === 'repos') && bar.some((x) => x.id === 'reviews'), 20_000)
  check(both && realNow() - t1 < 6000, `Repo Overview starts both polls at once (${realNow() - t1} ms)`, bar.map((x) => x.id).join(','))
}

if (part === 'tags') {
  const tags = (p) => p.cmd === 'git' && p.args[0] === 'for-each-ref' && p.args.includes('refs/tags')
  check(await until(() => bar.some((x) => x.id === 'repos'), 30_000), 'the background Repo Overview poll ran')
  check(count(tags) === 0, 'the background poll reads no tags', String(count(tags)))
  const page = await handlers.get('repos.overview')()
  check(count(tags) === N, `the Overview page reads the tags (${count(tags)})`, String(count(tags)))
  check(page.repos.every((r) => /^v1\.\d$/.test(r.tag || '')), 'and shows each newest tag', JSON.stringify(page.repos.map((r) => r.tag)))
}

if (part === 'cli') {
  const envs = (p) => /environment list/.test(p.line)
  const winget = (p) => /winget/i.test(p.line)
  // 20 s of real time, the clock moved on a minute every second: about 20 minutes for the caches
  for (let i = 0; i < 20; i++) {
    await sleep(1000)
    ahead += 60_000
  }
  const n = count(envs)
  check(n >= 1 && n <= 4, `no paired server: \`orca environment list\` at most every ten minutes (${n} in ~20 min)`, String(n))
  if (process.platform === 'win32') check(count(winget) === 1, `\`winget --version\` once a session (${count(winget)})`, String(count(winget)))
  // a workspace event: asked again at the next look
  ahead += 61_000
  const before = count(envs)
  events.get('workspace.changed')?.({ context: { workspaceId: 'w0' } })
  await until(() => count(envs) > before, 20_000)
  check(count(envs) > before, 'a workspace event asks again', String(count(envs) - before))
  // many switches within a minute: at most one more ask, as on main
  const b2 = count(envs)
  for (let i = 0; i < 5; i++) {
    events.get('workspace.changed')?.({ context: { workspaceId: 'w' + (i % 2) } })
    await handlers.get('repo.resolve')?.({}).catch(() => {}) // the panel follows the switch
    await sleep(1000)
  }
  await sleep(2000)
  check(count(envs) - b2 <= 1, `five workspace switches in a minute: at most one more \`orca environment list\` (${count(envs) - b2})`, String(count(envs) - b2))
}

if (part === 'winget-no') {
  // winget answers no (as on a slow first start): asked again after some minutes, so the install button can come back
  const winget = (p) => /winget/i.test(p.line)
  for (let i = 0; i < 20; i++) {
    await sleep(1000)
    ahead += 60_000
  }
  if (process.platform === 'win32') check(count(winget) >= 2, `a "no" from winget is asked again within the session (${count(winget)} in ~20 min)`, String(count(winget)))
  else check(true, 'winget is Windows only')
}

counting = false
try {
  fs.rmSync(W, { recursive: true, force: true })
} catch {}
process.exit(fails ? 1 : 0)
