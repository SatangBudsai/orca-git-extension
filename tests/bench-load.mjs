// How long the panel takes to show its views, against a fake GitLab that answers like a company server
// (every request takes BENCH_LATENCY ms, default 120) and two local repositories.
//   node tests/bench-load.mjs <plugin folder>     prints one JSON line per run (tests/bench-compare.mjs repeats it)
// Needs a POSIX shell (macOS, Linux): git runs through a small sh script that adds the delay.
// Run it against two plugin folders to compare them: nothing here reaches a real service or Orca.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'

const PLUGIN = path.resolve(process.argv[2] || '.')
const LATENCY = +process.env.BENCH_LATENCY || 120
const GIT_LATENCY = +(process.env.BENCH_GIT_LATENCY ?? 40)
const DEBUG = !!process.env.BENCH_DEBUG
const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'
const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-bench-')))
// nothing of the shell the benchmark was started from: no repository, no config, no credential helper of its own
for (const k of Object.keys(process.env)) if (/^GIT_/.test(k)) delete process.env[k]
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[credential]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n[init]\n\tdefaultBranch = main\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GIT_CONTROL_ORCA_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca
// never the person's real gh or glab, wherever they are installed: only the saved Git login is used
process.env.GIT_CONTROL_GH_BIN = path.join(W, 'no-gh')
process.env.GIT_CONTROL_GLAB_BIN = path.join(W, 'no-glab')
// nothing of a repository the benchmark was started from
process.env.GITX_API_KIND = 'gitlab'

// ---------- the fake GitLab ----------
const now = Date.now()
const iso = (minAgo) => new Date(now - minAgo * 60000).toISOString()
const user = (n) => ({ id: n.length, username: n, name: n[0].toUpperCase() + n.slice(1) })
const project = (id, p) => ({ id, path_with_namespace: p, web_url: `http://gitlab.test/${p}`, default_branch: 'main', permissions: { project_access: { access_level: 40 } }, merge_method: 'merge', squash_option: 'default_off' })
const PROJECTS = { 42: project(42, 'group/proj'), 43: project(43, 'group/other') }
const mrs = Array.from({ length: 30 }, (_, i) => ({
  id: 5000 + i, iid: 300 + i, project_id: i % 3 ? 42 : 43, title: `Change number ${i}: improve the thing that needs improving`, description: `Some **text** for ${i}.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n` + 'More words. '.repeat(60),
  state: 'opened', draft: false, author: user(i % 2 ? 'ann' : 'bob'), assignees: [user('me')], reviewers: [user('me'), user('cy')], created_at: iso(900 + i * 30), updated_at: iso(i * 7),
  source_branch: `feature/f${i}`, target_branch: 'main', sha: `abc${String(i).padStart(4, '0')}def0123456789abcdef0123456789abcd`, web_url: `http://gitlab.test/${i % 3 ? 'group/proj' : 'group/other'}/-/merge_requests/${300 + i}`,
  labels: ['backend'], user_notes_count: 12, merge_status: 'can_be_merged', detailed_merge_status: 'mergeable', has_conflicts: false, changes_count: '12', source_project_id: i % 3 ? 42 : 43, target_project_id: i % 3 ? 42 : 43,
  head_pipeline: { id: 1000 - i, status: i % 5 ? 'success' : 'running', sha: `abc${String(i).padStart(4, '0')}def`, web_url: 'http://gitlab.test/p' }, references: { full: `group/proj!${300 + i}` }, diff_refs: { base_sha: 'b'.repeat(40), head_sha: `abc${String(i).padStart(4, '0')}def0123456789abcdef0123456789abcd`, start_sha: 'b'.repeat(40) }
}))
const notes = Array.from({ length: 40 }, (_, i) => ({ id: i, body: `Comment ${i} with \`code\` and a [link](http://example.test).\n\n- one\n- two`, author: user(i % 2 ? 'ann' : 'cy'), created_at: iso(i * 11), system: i % 6 === 0, resolvable: false }))
const mrCommits = Array.from({ length: 15 }, (_, i) => ({ id: `c${String(i).padStart(3, '0')}`.padEnd(40, 'a'), short_id: `c${i}`, title: `Commit ${i} of the change`, author_name: 'Ann', created_at: iso(i * 50) }))
const hunk = (n) => `@@ -1,${n} +1,${n} @@\n` + Array.from({ length: n }, (_, k) => (k % 5 === 2 ? `-old line ${k}\n+new line ${k} with more words in it\n` : ` context line ${k} of the file\n`)).join('')
const changes = Array.from({ length: 12 }, (_, i) => ({ old_path: `src/mod${i}/file${i}.js`, new_path: `src/mod${i}/file${i}.js`, new_file: false, deleted_file: false, renamed_file: false, diff: hunk(60) }))
const pipes = Array.from({ length: 50 }, (_, i) => ({ id: 1000 - i, iid: 500 - i, status: i < 3 ? 'running' : i % 7 === 0 ? 'failed' : 'success', ref: i % 4 ? 'main' : `feature/f${i}`, sha: `abc${String(i).padStart(4, '0')}def`, source: 'push', created_at: iso(i * 30), updated_at: iso(i * 30 - 5), web_url: `http://gitlab.test/group/proj/-/pipelines/${1000 - i}` }))
const jobsOf = (id) => ['build', 'test', 'lint', 'deploy'].map((stage, k) => ({ id: id * 10 + k, stage, name: `${stage}-job`, status: k === 3 && id > 997 ? 'running' : 'success', duration: 60 + k, allow_failure: false, web_url: 'http://gitlab.test/j', started_at: iso(20), finished_at: iso(10), pipeline: { id } }))
const trace = Array.from({ length: 1500 }, (_, i) => `\u001b[32;1m$ step ${i}\u001b[0;m output line ${i} of the job, with some words to make it a normal log line`).join('\n')
const unknown = new Set()
const reqLog = []
let requests = 0
let inFlight = 0
let maxFlight = 0
const server = http.createServer((rq, rs) => {
  requests++
  if (process.env.BENCH_FORGE) console.error(`      forge ${Date.now() % 100000} ${rq.method} ${rq.url.slice(0, 120)}`)
  maxFlight = Math.max(maxFlight, ++inFlight)
  let body = ''
  rq.on('data', (d) => (body += d))
  rq.on('end', () =>
    setTimeout(() => {
      inFlight--
      const send = (code, obj, type = 'application/json') => (rs.writeHead(code, { 'Content-Type': type, 'x-total-pages': '1' }), rs.end(typeof obj === 'string' ? obj : JSON.stringify(obj)))
      if (rq.headers['private-token'] !== 'TESTTOKEN') return send(401, { message: '401 Unauthorized' }) // a personal access token: no Bearer
      const [u, query = ''] = rq.url.replace(/^\/api\/v4/, '').split('?')
      reqLog.push(rq.method + ' ' + u + (DEBUG ? '?' + query : ''))
      let m
      if (u === '/user') return send(200, user('me'))
      if ((m = u.match(/^\/projects\/([^/]+)$/))) return send(200, PROJECTS[m[1]] || PROJECTS[42])
      if (u === '/merge_requests' || /^\/projects\/[^/]+\/merge_requests$/.test(u)) return send(200, /state=merged/.test(query) ? [] : mrs.slice(0, 20))
      if ((m = u.match(/^\/projects\/([^/]+)\/merge_requests\/(\d+)$/))) return send(200, { ...(mrs.find((x) => x.iid === +m[2]) || mrs[0]), user: { can_merge: true }, pipeline: { id: 1000, status: 'success' } })
      if (/\/merge_requests\/\d+\/approvals$/.test(u)) return send(200, { approved: false, approvals_required: 1, approvals_left: 1, approved_by: [], user_can_approve: true, user_has_approved: false })
      if (/\/merge_requests\/\d+\/notes$/.test(u)) return send(200, notes)
      if (/\/merge_requests\/\d+\/discussions$/.test(u)) return send(200, [])
      if (/\/merge_requests\/\d+\/commits$/.test(u)) return send(200, mrCommits)
      if ((m = u.match(/\/merge_requests\/(\d+)\/changes$/))) return send(200, { ...(mrs.find((x) => x.iid === +m[1]) || mrs[0]), changes, overflow: false })
      if (/\/merge_requests\/\d+\/diffs$/.test(u)) return send(200, changes)
      if (/\/merge_requests\/\d+\/pipelines$/.test(u)) return send(200, pipes.slice(0, 5))
      if (/^\/projects\/[^/]+\/pipelines$/.test(u)) return send(200, pipes)
      if ((m = u.match(/^\/projects\/[^/]+\/pipelines\/(\d+)$/))) {
        const p = pipes.find((x) => x.id === +m[1]) || pipes[0]
        return send(200, { ...p, user: user('ann'), duration: 300, finished_at: p.updated_at, name: null, tag: false })
      }
      if ((m = u.match(/^\/projects\/[^/]+\/pipelines\/(\d+)\/(jobs|bridges)$/))) return send(200, m[2] === 'jobs' ? jobsOf(+m[1]) : [])
      if (/^\/projects\/[^/]+\/jobs\/\d+\/trace$/.test(u)) return send(200, trace, 'text/plain')
      if ((m = u.match(/^\/projects\/[^/]+\/jobs\/(\d+)$/))) return send(200, jobsOf(Math.floor(+m[1] / 10))[+m[1] % 10] || jobsOf(1000)[0])
      if ((m = u.match(/^\/projects\/[^/]+\/repository\/commits\/(\w+)$/))) return send(200, { id: m[1], title: `Commit ${m[1]}`, author_name: 'Ann' })
      if (/\/(members|users)(\/all)?$/.test(u)) return send(200, [user('me'), user('ann'), user('cy')])
      if (/\/(protected_branches|approval_rules|labels|merge_trains|approval_state)/.test(u)) return send(200, [])
      unknown.add(rq.method + ' ' + u)
      send(404, { message: 'no route ' + u })
    }, LATENCY)
  )
})
// BENCH_PORT and BENCH_STORE (a file): a second run with the same two starts as the plugin does after a restart
await new Promise((r) => server.listen(+process.env.BENCH_PORT || 0, '127.0.0.1', r))
const port = server.address().port
process.env.GITX_API_BASE = `http://127.0.0.1:${port}/api/v4`

// ---------- two repositories: 1500 commits each, a 2.4 MB picture in the last commit of the first ----------
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28 }).trim()
function png(w, h) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
  const crc = (b) => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]) }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  let s = 7
  for (let i = 0; i < raw.length; i++) raw[i] = i % (w * 3 + 1) === 0 ? 0 : (s = (s * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 0 })), chunk('IEND', Buffer.alloc(0))])
}
function makeRepo(name, remote) {
  const repo = path.join(W, name)
  g(W, 'init', '-q', repo)
  let s = ''
  for (let i = 1; i <= 1500; i++) {
    const body = `line ${i}\n`.repeat(20)
    s += `commit refs/heads/main\nmark :${i}\ncommitter T <t@e> ${1700000000 + i * 600} +0000\ndata ${Buffer.byteLength(`Commit ${i} in ${name}: a subject of normal length\n`)}\nCommit ${i} in ${name}: a subject of normal length\n${i > 1 ? `from :${i - 1}\n` : ''}M 100644 inline src/f${i % 40}.txt\ndata ${Buffer.byteLength(body)}\n${body}\n`
  }
  execFileSync('git', ['fast-import', '--quiet'], { cwd: repo, input: s })
  g(repo, 'reset', '-q', '--hard', 'main')
  for (let i = 0; i < 12; i++) g(repo, 'branch', `feature/f${i}`, `main~${i * 3}`)
  g(repo, 'remote', 'add', 'origin', `http://127.0.0.1:${port}/${remote}.git`)
  return repo
}
const repoA = makeRepo('alpha', 'group/proj')
const repoB = makeRepo('beta', 'group/other')
fs.mkdirSync(path.join(repoA, 'img'))
fs.writeFileSync(path.join(repoA, 'img/shot.png'), png(900, 880))
fs.writeFileSync(path.join(repoA, 'src/f1.txt'), 'changed\n')
g(repoA, 'add', '.')
g(repoA, 'commit', '-qm', 'Add a screenshot')
fs.writeFileSync(path.join(repoA, 'src/f2.txt'), 'work in progress\n') // one unstaged change
const PICTURE_COMMIT = g(repoA, 'rev-parse', 'HEAD')
// From here every git the worker starts takes GIT_LATENCY ms longer, as on a workspace reached over SSH, and is counted
const realGit = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
const gitLog = path.join(W, 'git-calls.log')
fs.mkdirSync(path.join(W, 'bin'))
fs.writeFileSync(path.join(W, 'bin/git'), `#!/bin/sh\necho "$*" >> '${gitLog}'\nsleep ${GIT_LATENCY / 1000}\nexec '${realGit}' "$@"\n`, { mode: 0o755 })
process.env.PATH = path.join(W, 'bin') + path.delimiter + process.env.PATH
// the first run of a new script is slow on macOS (it is checked once): not the panel's time
execFileSync(path.join(W, 'bin/git'), ['--version'])
fs.rmSync(gitLog, { force: true })
const gitLines = () => { try { return fs.readFileSync(gitLog, 'utf8').split('\n').filter(Boolean) } catch { return [] } }
const gitCalls = () => gitLines().length

// ---------- the worker, with a stand-in Orca host ----------
let focused = repoA
const setFocus = (r) => (focused = r)
const { default: activateRaw, signTab } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
const activate = (o) => activateRaw(frozenOrca(o))
const handlers = {}
if (signTab) handlers['test.sign'] = async (d) => ({ ...d, sig: await signTab(d) })
const store = new Map(process.env.BENCH_STORE && fs.existsSync(process.env.BENCH_STORE) ? JSON.parse(fs.readFileSync(process.env.BENCH_STORE, 'utf8')) : [])
activate({
  api: { major: 1, minor: 3 },
  log() {},
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  commands: { register: () => ({}) },
  events: { on: () => ({}) },
  host: {
    has: (m) => ['settings.get', 'workspace.list', 'workspace.readContext', 'storage.get', 'storage.set'].includes(m),
    call: async (m, input) => {
      if (m === 'workspace.list') return { workspaces: [{ id: 'a', name: 'alpha', branch: 'main', path: repoA }, { id: 'b', name: 'beta', branch: 'main', path: repoB }] }
      if (m === 'workspace.readContext') return { displayName: focused === repoA ? 'alpha' : 'beta', branch: 'main', terminals: [] }
      if (m === 'storage.get') return { value: store.get(input.key) ?? null }
      if (m === 'storage.set') return (store.set(input.key, input.value), { ok: true })
      return { settings: {} }
    }
  }
})

// ---------- the panel ----------
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const calls = [] // request names since the last reset
async function openPanel(file, width) {
  const page = await browser.newPage()
  await page.setViewport({ width, height: 900 })
  page.on('pageerror', (e) => console.error('PAGE ERROR', String(e)))
  await page.exposeFunction('__orcaRequest', async (name, input) => {
    const c = { n: name === 'git' ? 'git:' + input.op : name, t0: Date.now(), t1: 0 }
    calls.push(c)
    try {
      return { out: await handlers[name](input) }
    } catch (e) {
      return { error: e.message }
    } finally {
      c.t1 = Date.now()
    }
  })
  await page.evaluateOnNewDocument((repo) => {
    window.orca = Object.freeze({
      api: { major: 1, minor: 3 },
      locale: 'en',
      document: location.pathname === '/tab.html' ? { get: async () => ({ content: { kind: 'text', text: JSON.stringify(window.__signed ||= ((await window.__orcaRequest('test.sign', { repo })).out || { repo })) } }), onDidChange() {} } : undefined,
      plugin: {
        on: () => {},
        request: async (name, input) => {
          const r = await window.__orcaRequest(name, input ?? null)
          if (r.error) throw new Error(r.error)
          return r.out
        }
      },
      host: { has: () => false, call: async () => ({}) },
      on: (name, fn) => {
        if (name === 'workspace.changed') window.workspaceChanged = fn
        return { dispose() {} }
      }
    })
  }, repoA)
  await page.setRequestInterception(true)
  page.on('request', (req) => {
    const { hostname, pathname } = new URL(req.url())
    if (hostname !== 'gitx.test') return req.respond({ status: 404, body: '' })
    try {
      req.respond({ status: 200, contentType: { '.js': 'text/javascript', '.css': 'text/css' }[path.extname(pathname)] || 'text/html', body: fs.readFileSync(path.join(PLUGIN, 'panel', pathname.slice(1))) })
    } catch {
      req.respond({ status: 404, body: '' })
    }
  })
  await page.goto(`http://gitx.test/${file}`, { waitUntil: 'domcontentloaded' })
  return page
}

/** Runs `act` in the page, then resolves with the ms until `done` (a function body run in the page) is true. */
async function timed(page, act, done, label, ms = 20000) {
  const t = await page.evaluate(
    (act, done, ms) =>
      new Promise((res, rej) => {
        const ok = new Function('return (' + done + ')()')
        const t0 = performance.now()
        new Function('return (' + act + ')()')()
        const end = setTimeout(() => (stop(), rej(new Error('timeout'))), ms)
        const check = () => {
          let v = false
          try {
            v = ok()
          } catch {}
          if (v) (stop(), clearTimeout(end), requestAnimationFrame(() => res(performance.now() - t0)))
        }
        const mo = new MutationObserver(check)
        const iv = setInterval(check, 4)
        const stop = () => (mo.disconnect(), clearInterval(iv))
        mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true, characterData: true })
        check()
      }),
    String(act),
    String(done),
    ms
  ).catch((e) => {
    throw new Error(`${label}: ${e.message}`)
  })
  return t
}
const clickTab = (label) => `() => [...document.querySelectorAll('.tab')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(label)})).click()`
const idle = (page) => page.evaluate(() => new Promise((r) => requestIdleCallback(() => r(true), { timeout: 1500 })))
// quiet: nothing asked of the worker or the forge for a quarter of a second, so a scenario's counts are its own
const quiet = async () => {
  for (let still = 0, n = 0; still < 25 && n < 1500; n++) {
    still = inFlight === 0 && calls.every((c) => c.t1) ? still + 1 : 0
    await sleep(10)
  }
}
const settle = async (page, ms = 700) => (await sleep(ms), await quiet(), await idle(page), closeCounts())

const results = {} // scenario -> [ms]
const counts = {} // scenario -> requests to the forge
const gits = {} // scenario -> git processes started
// a scenario's requests and git processes are counted until the next one starts: what it reads ahead or behind is its cost
let open_ = { name: 'panel open: first content', r0: 0, g0: 0 }
const closeCounts = () => {
  if (!open_) return
  ;(gits[open_.name] ||= []).push(gitCalls() - open_.g0)
  ;(counts[open_.name] ||= []).push(requests - open_.r0)
  open_ = null
}
const rec = async (name, fn) => {
  closeCounts()
  const r0 = requests
  const g0 = gitCalls()
  open_ = { name, r0, g0 }
  const c0 = calls.length
  const at = Date.now()
  const v = await fn()
  if (DEBUG) console.error(calls.slice(c0).map((c) => `      ${String(c.t0 - at).padStart(5)} → ${String((c.t1 || Date.now()) - at).padStart(5)}  ${c.n}`).join('\n'))
  ;(results[name] ||= []).push(v)
  if (DEBUG) console.error(name.padEnd(44), Math.round(v), 'ms', requests - r0, 'forge requests', gitCalls() - g0, 'git')
  if (DEBUG) console.error(gitLines().slice(g0).map((l) => '      git ' + l.slice(0, 110)).join('\n'))
}

// ---------- the scenarios: one pass, every "cold" number is the first time in this process ----------
const has = (sel) => `() => !!document.querySelector(${JSON.stringify(sel)})`
const click = (sel, i = 0) => `() => document.querySelectorAll(${JSON.stringify(sel)})[${i}].click()`
const gone = async (page, sel) => {
  for (let i = 0; i < 400 && (await page.$(sel)); i++) await sleep(10)
}
const closeSheets = async (page) => {
  for (let i = 0; i < 6 && (await page.$('.sheet')); i++) (await page.keyboard.press('Escape'), await sleep(120))
  await gone(page, '.sheet')
}
const TAB_MARK = { History: '#main .commit-row', Changes: '#main .commit-box', 'MR / PR': '#main .review-row', Pipelines: '#main .pipe-row' }
const goTab = (page, name, label) => timed(page, clickTab(name), has(TAB_MARK[name]), label)
try {
  let t0 = Date.now()
  const page = await openPanel('sidebar.html', 380)
  await page.waitForSelector('#main .commit-box', { timeout: 20000 })
  ;(results['panel open: first content'] ||= []).push(Date.now() - t0)
  if (DEBUG) console.error(calls.map((c) => `      ${String(c.t0 - t0).padStart(5)} → ${String((c.t1 || Date.now()) - t0).padStart(5)}  ${c.n}`).join('\n'), '\npanel open', Date.now() - t0, gitLines().map((l) => '\n      git ' + l.slice(0, 90)).join(''))
  // BENCH_EAGER: the MR / PR tab pressed the moment the panel shows, before anything could be read ahead; nothing else
  if (process.env.BENCH_EAGER) {
    await rec('MR/PR list: first rows, tab pressed as the panel opens', () => goTab(page, 'MR / PR', 'reviews eager'))
    results['MR/PR list: panel creation to first rows'] = [Date.now() - t0]
    await rec('MR/PR list: usable, tab pressed as the panel opens', () => timed(page, '() => 0', `() => !!document.querySelector('#main .review-row') && !document.querySelector('#main .rv-partial') && [...document.querySelectorAll('#main .review-row .ci, #main .review-row .rv-appr')].length > 0`, 'reviews eager full'))
    results['MR/PR list: panel creation to usable'] = [Date.now() - t0]
    await settle(page, 1500)
    throw Object.assign(new Error('eager'), { eager: true })
  }
  await settle(page, 1500)

  // tabs, first visit and again
  await rec('History tab: first visit', () => goTab(page, 'History', 'history'))
  await settle(page)
  await rec('MR/PR list: first visit', () => goTab(page, 'MR / PR', 'reviews'))
  await settle(page, 2500)
  await rec('Pipelines list: first visit (seconds after the panel opened)', () => goTab(page, 'Pipelines', 'pipelines'))
  await settle(page, 2500)
  for (const name of ['History', 'Changes', 'MR / PR', 'Pipelines', 'History', 'MR / PR', 'Changes', 'Pipelines']) {
    await rec('tab switch: back to a visited tab', () => goTab(page, name, 'tab ' + name))
    await settle(page, 300)
  }

  // a merge request
  await goTab(page, 'MR / PR', 'reviews')
  await settle(page)
  await rec('MR: open (first time)', () => timed(page, click('#main .review-row', 1), has('.sheet .mrd-comment'), 'mr open'))
  await settle(page, 1200)
  await rec('MR: Changes tab (first time)', () => timed(page, click('.sheet .mrd-tab', 2), has('.sheet .dv-file'), 'mr changes'))
  await settle(page)
  await timed(page, click('.sheet .sheet-back'), has('.sheet .mrd-head'), 'back')
  await settle(page, 400)
  await rec('MR: Changes tab (again)', () => timed(page, click('.sheet .mrd-tab', 2), has('.sheet .dv-file'), 'mr changes again'))
  await settle(page)
  await timed(page, click('.sheet .sheet-back'), has('.sheet .mrd-head'), 'back')
  await settle(page, 400)
  await rec('MR: Pipeline tab (first time)', () => timed(page, click('.sheet .mrd-tab', 3), has('.sheet .pipe-job, .sheet .pipe-row'), 'mr pipeline'))
  await settle(page)
  await closeSheets(page)
  await rec('MR: open (again), something to read', () => timed(page, click('#main .review-row', 1), has('.sheet .mrd-comment'), 'mr reopen'))
  await settle(page)
  await closeSheets(page)
  const freshMr = `() => !!document.querySelector('.sheet .mrd-comment') && !document.querySelector('.sheet .mrd-stale')`
  await rec('MR: open (again), fresh and usable', () => timed(page, click('#main .review-row', 1), freshMr, 'mr reopen fresh'))
  await settle(page)
  await closeSheets(page)
  await rec('MR: open another (first time)', () => timed(page, click('#main .review-row', 4), has('.sheet .mrd-comment'), 'mr open 2'))
  await settle(page)
  await closeSheets(page)

  // a pipeline and a job log
  await goTab(page, 'Pipelines', 'pipelines')
  await settle(page)
  await rec('Pipeline: open (first time)', () => timed(page, click('#main .pipe-row', 5), has('.sheet .pipe-job'), 'pipeline open'))
  await settle(page)
  await rec('Job log: open (first time)', () => timed(page, click('.sheet .pipe-job', 0), has('.sheet .pl'), 'job log'))
  await settle(page)
  await rec('Pipeline: back from a job log, something to read', () => timed(page, click('.sheet .pipe-crumbs .crumb', 1), has('.sheet .pipe-job'), 'log back'))
  await settle(page)
  await closeSheets(page)
  await rec('Pipeline: open (again)', () => timed(page, click('#main .pipe-row', 5), has('.sheet .pipe-job'), 'pipeline reopen'))
  await settle(page)
  await rec('Job log: open (again, an ended job)', () => timed(page, click('.sheet .pipe-job', 0), has('.sheet .pl'), 'job log again'))
  await settle(page)
  await closeSheets(page)

  // a picture in a commit
  await goTab(page, 'History', 'history')
  await settle(page)
  await timed(page, click('#main .commit-row', 0), has('#main .inline-files .item'), 'commit details')
  await settle(page)
  const picture = `() => [...document.querySelectorAll('#main .inline-files .item')].find((e) => e.textContent.includes('shot.png')).click()`
  const drawn = `() => { const i = document.querySelector('.img-preview img'); return !!i && i.complete && i.naturalWidth > 0 }`
  await rec('Picture: open (first time)', () => timed(page, picture, drawn, 'picture'))
  await settle(page)
  await closeSheets(page)
  await rec('Picture: open (again)', () => timed(page, picture, drawn, 'picture again'))
  await settle(page)
  await closeSheets(page)

  // Orca moves to another workspace and back
  const shows = (name) => `() => [...document.querySelectorAll('#main .commit-subject')].some((e) => e.textContent.includes('in ${name}'))`
  const move = `() => window.workspaceChanged && window.workspaceChanged()`
  for (const [to, name, kind] of [[repoB, 'beta', 'first time'], [repoA, 'alpha', 'back'], [repoB, 'beta', 'again'], [repoA, 'alpha', 'again']]) {
    setFocus(to)
    await rec(`Workspace switch on History (${kind === 'first time' ? 'first time' : 'seen before'})`, () => timed(page, move, shows(name), 'switch ' + name))
    await settle(page, 1200)
  }
  await goTab(page, 'MR / PR', 'reviews')
  await settle(page, 1500)
  const repoShown = (name) => `() => document.querySelector('#repoName')?.textContent === '${name}' && !document.body.classList.contains('is-loading-repo') && !!document.querySelector('#main .review-row')`
  for (const [to, name] of [[repoB, 'beta'], [repoA, 'alpha'], [repoB, 'beta'], [repoA, 'alpha']]) {
    setFocus(to)
    await rec('Workspace switch on MR/PR (seen before)', () => timed(page, move, repoShown(name), 'switch reviews ' + name))
    await settle(page, 1200)
  }

  // the pointer rests on a row for 150 ms before the click, as a hand does; rows not opened before
  const rest = async (sel, i = 0) => {
    const box = await page.evaluate((sel, i) => { const e = document.querySelectorAll(sel)[i]; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 } }, sel, i)
    await page.mouse.move(box.x, box.y, { steps: 3 })
    await sleep(150)
  }
  const park = () => page.mouse.move(1, 1)
  const pointed = async (name, sel, i, done, label) => {
    await rec(name, async () => {
      await rest(sel, i)
      return timed(page, click(sel, i), done, label)
    })
    await park()
    await settle(page)
  }
  await goTab(page, 'MR / PR', 'reviews')
  await settle(page)
  await pointed('MR: open (first time), pointer rested 150 ms', '#main .review-row', 7, has('.sheet .mrd-comment'), 'mr open pointed')
  await pointed('MR: Changes tab (first time), pointer rested 150 ms', '.sheet .mrd-tab', 2, has('.sheet .dv-file'), 'mr changes pointed')
  await closeSheets(page)
  await goTab(page, 'Pipelines', 'pipelines')
  await settle(page)
  await pointed('Pipeline: open (first time), pointer rested 150 ms', '#main .pipe-row', 8, has('.sheet .pipe-job'), 'pipeline pointed')
  await pointed('Job log: open (first time), pointer rested 150 ms', '.sheet .pipe-job', 1, has('.sheet .pl'), 'job log pointed')
  await closeSheets(page)
  await goTab(page, 'History', 'history')
  await settle(page)
  const details = (i) => `() => document.querySelectorAll('#main .commit-row')[${i}]?.classList.contains('selected') && !!document.querySelector('#main .inline-files .item')`
  await rec('Commit: open details (first time)', () => timed(page, click('#main .commit-row', 5), details(5), 'commit details 5'))
  await settle(page)
  await pointed('Commit: open details (first time), pointer rested 150 ms', '#main .commit-row', 9, details(9), 'commit details pointed')

  // the panel opened again (Orca reloads it, or its tab is opened anew): what the page kept from this visit is there
  await goTab(page, 'Changes', 'changes')
  await settle(page)
  closeCounts()
  {
    const r0 = requests, g0 = gitCalls()
    open_ = { name: 'panel open again: first content', r0, g0 }
    const at = Date.now()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.waitForSelector('#main .commit-box', { timeout: 20000 })
    ;(results['panel open again: first content'] ||= []).push(Date.now() - at)
    if (DEBUG) console.error(calls.filter((c) => c.t0 >= at - 5).map((c) => `      ${String(c.t0 - at).padStart(5)} → ${String((c.t1 || Date.now()) - at).padStart(5)}  ${c.n}`).join('\n'), '\npanel open again', Date.now() - at)
    await settle(page, 1500)
  }

  // the worker keeps a repository's remote for 30 seconds: a pipeline opened after a pause reads it again
  if (process.env.BENCH_PAUSE) {
    await goTab(page, 'Pipelines', 'pipelines')
    await settle(page)
    await sleep(31000)
    await quiet()
    await rec('Pipeline: open (after a 30 s pause)', () => timed(page, click('#main .pipe-row', 5), has('.sheet .pipe-job'), 'pipeline open late'))
    await settle(page)
  }
  closeCounts()
  await page.close()

} catch (e) {
  if (!e.eager)
  console.error('BENCH FAILED', e.message, '\nunknown routes:', [...unknown].join(', '))
  if (!e.eager) process.exitCode = 1
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
console.log(JSON.stringify({ latency: LATENCY, gitLatency: GIT_LATENCY, git: Object.fromEntries(Object.entries(gits).map(([k, v]) => [k, med(v)])), ms: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, Math.round(med(v))])), forge: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, med(v)])), unknown: [...unknown] }))
if (process.env.BENCH_STORE) fs.writeFileSync(process.env.BENCH_STORE, JSON.stringify([...store]))
await browser.close()
server.close()
try {
  fs.rmSync(W, { recursive: true, force: true })
} catch {}
process.exit(process.exitCode || 0)
