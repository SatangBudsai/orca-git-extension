// The saved Git login, tab files and addresses with a login: node tests/login-safety.mjs
// 1. A login header goes only to the origin it belongs to when a forge redirects; GitLab's PRIVATE-TOKEN too.
//    Over http it is sent only once the person allowed that server (loopback on this computer is allowed for a
//    local repository); a repository on an SSH server never sends to a loopback http address.
// 3. Opening the tab writes or removes only a Git.control that Git Control made; a project's own stays as it is
//    and stays visible to git status, and the tab opens from .git-control/ instead.
// 4. A login inside an address is hidden in the command list, in error messages and in tab file names.
// Fake servers on 127.0.0.1 only, a fake Orca, a test-only credential helper; no real server or login.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)))
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-login-')))
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[credential]\n\thelper = "!f() { echo username=u; echo password=TESTTOKEN; }; f"\n[init]\n\tdefaultBranch = main\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_API_KIND = 'gitlab'
process.env.PATH = pathWithoutForgeClis()
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url))
process.env.FAKE_ORCA_HOSTS = '[]'
process.env.FAKE_ORCA_LOG = path.join(W, 'orca.log')

let fails = 0
const ok = (cond, name, extra = '') => {
  if (!cond) fails++
  console.log(`${cond ? 'PASS' : 'FAIL'} login-safety ${name}${!cond && extra ? ' :: ' + extra : ''}`)
}
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()

// ---- two fake servers: A (the forge) and B (another origin) ----
const seenA = []
const seenB = []
let aMode = 'plain' // what A answers: plain | redirect-other | redirect-same | see-other | loop | gitlab-pat-redirect
const head = (rq) => ({ method: rq.method, url: rq.url, auth: rq.headers.authorization || null, pt: rq.headers['private-token'] || null, type: rq.headers['content-type'] || null })
const A = http.createServer((rq, rs) => {
  let body = ''
  rq.on('data', (d) => (body += d))
  rq.on('end', () => {
    seenA.push({ ...head(rq), body })
    const to = (code, loc) => (rs.writeHead(code, { Location: loc }), rs.end())
    if (rq.url.startsWith('/final')) return rs.writeHead(200, { 'Content-Type': 'application/json' }), rs.end('{"where":"A"}')
    if (aMode === 'redirect-other') return to(302, `http://127.0.0.1:${portB}/landed${rq.url}`)
    if (aMode === 'redirect-same') return to(301, '/final')
    if (aMode === 'see-other') return to(303, `http://127.0.0.1:${portB}/after-post`)
    if (aMode === 'loop') return to(302, '/api/v4/x')
    if (aMode === 'gitlab-pat-redirect') {
      // GitLab refuses Bearer for a personal access token; with PRIVATE-TOKEN this host sends it elsewhere
      if (!rq.headers['private-token']) return rs.writeHead(401, { 'Content-Type': 'application/json' }), rs.end('{"message":"401 Unauthorized"}')
      return to(302, `http://127.0.0.1:${portB}${rq.url}`)
    }
    rs.writeHead(200, { 'Content-Type': 'application/json' })
    rs.end(rq.url.includes('/pipelines') ? '[]' : rq.url.endsWith('/user') ? '{"username":"u"}' : '[]')
  })
})
const B = http.createServer((rq, rs) => {
  seenB.push(head(rq))
  rs.writeHead(200, { 'Content-Type': 'application/json' })
  rs.end(rq.url.includes('/pipelines') || rq.url.includes('/merge_requests') ? '[]' : '{"where":"B"}')
})
await new Promise((r) => A.listen(0, '127.0.0.1', r))
await new Promise((r) => B.listen(0, '127.0.0.1', r))
const portA = A.address().port
const portB = B.address().port
process.env.GITX_API_BASE = `http://127.0.0.1:${portA}/api/v4`

// plugin storage, as Orca keeps it
const storage = new Map()
const handlers = {}
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  host: { has: (k) => k === 'storage.get' || k === 'storage.set', call: async (k, a) => (k === 'storage.get' ? { value: storage.get(a.key) ?? null } : k === 'storage.set' ? (storage.set(a.key, a.value), {}) : {}) },
  commands: { register() {} },
  events: { on() {} },
  log() {}
}
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
const hosts = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
frozenActivate(mod)(orca)
const op = (o, repo, args = {}) => handlers.git({ op: o, repo, args })
const reset = () => ((seenA.length = 0), (seenB.length = 0))

const makeRepo = (name, remote) => {
  const repo = path.join(W, name)
  g(W, 'init', '-q', repo)
  fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
  g(repo, 'add', '.')
  g(repo, 'commit', '-qm', 'first')
  g(repo, 'checkout', '-qb', 'feature')
  if (remote) g(repo, 'remote', 'add', 'origin', remote)
  return repo
}

try {
  // ---------- 1a. redirects ----------
  {
    const send = (method = 'GET', body) => mod.fetchWithLogin(`http://127.0.0.1:${portA}/api/v4/x`, { method, body, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) } }, { 'PRIVATE-TOKEN': 'TESTTOKEN' })
    reset()
    aMode = 'redirect-other'
    let res = await send()
    ok(res.status === 200 && (await res.json()).where === 'B', 'a redirect to another origin is followed')
    ok(seenA[0]?.pt === 'TESTTOKEN' && seenB.length === 1 && !seenB[0].pt && !seenB[0].auth, 'PRIVATE-TOKEN goes to the forge, never to the other origin it redirects to', JSON.stringify([seenA, seenB]))
    reset()
    res = await mod.fetchWithLogin(`http://127.0.0.1:${portA}/api/v4/x`, { headers: {} }, { Authorization: 'Bearer TESTTOKEN' })
    ok(res.status === 200 && seenB.length === 1 && !seenB[0].auth && !seenB[0].pt, 'Authorization is not sent to the other origin either', JSON.stringify(seenB))
    reset()
    aMode = 'redirect-same'
    res = await send()
    ok(res.status === 200 && seenA.length === 2 && seenA[1].url === '/final' && seenA[1].pt === 'TESTTOKEN', 'a redirect within the same origin keeps the login', JSON.stringify(seenA))
    reset()
    aMode = 'see-other'
    res = await send('POST', '{"a":1}')
    ok(res.status === 200 && seenB[0]?.method === 'GET' && !seenB[0].type && !seenB[0].pt, '303 after a POST goes on as a GET without the body or the login', JSON.stringify(seenB))
    reset()
    aMode = 'loop'
    const looped = await send().then(() => null, (e) => e.message)
    ok(/too many redirects/.test(looped || '') && seenA.length === 6, 'redirects stop after 5', `${looped} after ${seenA.length}`)
  }

  // ---------- 1a. through the worker: GitLab with PRIVATE-TOKEN, redirected elsewhere ----------
  {
    const repo = makeRepo('gl-local', `http://127.0.0.1:${portA}/g/p.git`)
    reset()
    aMode = 'gitlab-pat-redirect'
    await op('pipelines', repo, { branch: 'feature' }).catch(() => null)
    ok(seenA.some((x) => x.pt === 'TESTTOKEN') && seenB.length > 0 && seenB.every((x) => !x.pt && !x.auth), 'GitLab: the token sent as PRIVATE-TOKEN never follows a redirect to another origin', JSON.stringify([seenA.map((x) => [x.url, !!x.pt, !!x.auth]), seenB]))
    // loopback on this computer, local repository: allowed without asking
    reset()
    aMode = 'plain'
    const r = await op('pipelines', repo, { branch: 'feature' }).then(() => 'ok', (e) => e.message)
    ok(r === 'ok' && seenA.length > 0, 'an http remote on 127.0.0.1 of a local repository is reached without asking', r)
  }

  // ---------- 1b. http to another server: not sent until allowed ----------
  {
    const repo = makeRepo('gl-http', 'http://gitlab.test:8080/g/p.git')
    reset()
    aMode = 'plain'
    const e = await op('pipelines', repo, { branch: 'feature' }).then(() => null, (x) => x)
    ok(e?.data?.kind === 'http-login' && e.data.host === 'gitlab.test:8080' && /uses http/.test(e.message) && seenA.length === 0, 'an http server not allowed yet: nothing is sent, and the error says it uses http', JSON.stringify([e?.message, e?.data, seenA.length]))
    const list = await handlers['reviews.list']({ repo, fresh: true })
    const p = list.providers.find((x) => x.host === 'gitlab.test:8080')
    ok(p && !p.signedIn && p.http?.kind === 'http-login', 'the review list offers the http notice for it', JSON.stringify([list.providers, seenA.length]))
    // background reads never ask and never send
    reset()
    await op('ciStatus', repo, { ref: 'HEAD' }).catch(() => null)
    ok(seenA.length === 0, 'the commit status read in the background sends nothing to it', JSON.stringify(seenA))
    // allowed once: kept in plugin storage by name and port
    await handlers['forge.httpAllow']({ host: 'gitlab.test:8080', allow: true })
    ok(JSON.stringify(storage.get('httpLogin.v1')) === '["gitlab.test:8080"]', 'allowing keeps the server (name and port) in plugin storage', JSON.stringify(storage.get('httpLogin.v1')))
    reset()
    const sent = await op('pipelines', repo, { branch: 'feature' }).then(() => 'ok', (x) => x.message)
    ok(sent === 'ok' && seenA.some((x) => x.auth === 'Bearer TESTTOKEN'), 'once allowed, the saved login is sent to it', JSON.stringify([sent, seenA]))
    const list2 = await handlers['reviews.list']({ repo, fresh: true })
    ok(list2.providers.find((x) => x.host === 'gitlab.test:8080')?.httpAllowed === true, 'the review list says it is sent over http, to take it back there')
    // another port of the same name is another server
    const other = makeRepo('gl-http-2', 'http://gitlab.test:9090/g/p.git')
    reset()
    const e2 = await op('pipelines', other, { branch: 'feature' }).then(() => null, (x) => x)
    ok(e2?.data?.kind === 'http-login' && seenA.length === 0, 'another port of the same name is not allowed by it', e2?.message)
    // taken back
    await handlers['forge.httpAllow']({ host: 'gitlab.test:8080', allow: false })
    reset()
    const e3 = await op('pipelines', repo, { branch: 'feature' }).then(() => null, (x) => x)
    ok(e3?.data?.kind === 'http-login' && seenA.length === 0 && JSON.stringify(storage.get('httpLogin.v1')) === '[]', 'taken back: nothing is sent again', JSON.stringify([e3?.message, seenA.length, storage.get('httpLogin.v1')]))
    // https is not affected
    const sec = makeRepo('gl-https', 'https://gitlab.test/g/p.git')
    reset()
    const r4 = await op('pipelines', sec, { branch: 'feature' }).then(() => 'ok', (x) => x.message)
    ok(r4 === 'ok' && seenA.length > 0, 'an https remote is reached as before', r4)
  }

  // ---------- 1c. a repository on an SSH server ----------
  {
    const block = (hostname, host = hostname) => hosts.onHost('srv', () => mod.httpBlock({ protocol: 'http', hostname, host, kind: 'gitlab', path: 'g/p' }))
    const local = await block('localhost', 'localhost:3000')
    const ip = await block('127.0.0.1', '127.0.0.1:3000')
    ok(local?.kind === 'http-server-local' && ip?.kind === 'http-server-local' && /this computer and not the server/.test(local.message), 'SSH server, http loopback address: never sent, and it says why', JSON.stringify(local))
    await handlers['forge.httpAllow']({ host: 'localhost:3000', allow: true })
    ok((await block('localhost', 'localhost:3000'))?.kind === 'http-server-local', 'SSH server, http loopback address: allowing it does not change that')
    await handlers['forge.httpAllow']({ host: 'localhost:3000', allow: false })
    ok((await block('git.lan', 'git.lan'))?.kind === 'http-login', 'SSH server, another http name: not sent until allowed')
    ok((await hosts.onHost('srv', () => mod.httpBlock({ protocol: 'https', hostname: 'localhost', host: 'localhost', kind: 'gitlab' }))) === null, 'SSH server, https: not affected')
    ok((await mod.httpBlock({ protocol: 'http', hostname: 'localhost', host: 'localhost:3000', kind: 'gitlab' })) === null, 'this computer, http loopback: allowed')
    ok((await mod.httpBlock({ protocol: 'http', hostname: 'bitbucket.org', host: 'bitbucket.org', kind: 'bitbucket' })) === null && (await mod.httpBlock({ protocol: 'http', hostname: 'github.com', host: 'github.com', kind: 'github' })) === null, 'Bitbucket Cloud and github.com: their APIs are https whatever the remote says')
  }

  // ---------- 3. the tab file ----------
  {
    const repo = makeRepo('tabs')
    const top = path.join(repo, 'Git.control')
    const inDir = path.join(repo, '.git-control', 'Git.control')
    const exclude = path.join(repo, '.git', 'info', 'exclude')
    const opened = () => fs.readFileSync(process.env.FAKE_ORCA_LOG, 'utf8').trim().split('\n').at(-1)
    const signed = (f) => {
      try {
        const d = JSON.parse(fs.readFileSync(f, 'utf8'))
        return typeof d.repo === 'string' && /^[0-9a-f]{64}$/.test(d.sig)
      } catch {
        return false
      }
    }
    const status = () => g(repo, 'status', '--porcelain', '--untracked-files=all')
    // none yet: written at the top, hidden from git status
    await handlers['tab.open']({ repo })
    ok(signed(top) && opened().includes(top) && !status(), 'no file yet: the tab file is written at the top and opened, git status stays clean', status())
    const ex = fs.readFileSync(exclude, 'utf8').split(/\r?\n/)
    ok(ex.includes('/Git.control') && !ex.includes('Git.control'), 'the exclude file hides only the one at the top', JSON.stringify(ex))
    // a project's own Git.control in a sub-folder stays visible
    fs.mkdirSync(path.join(repo, 'docs'))
    fs.writeFileSync(path.join(repo, 'docs', 'Git.control'), 'notes\n')
    ok(status().includes('docs/Git.control'), 'a Git.control in a sub-folder shows in git status', status())
    fs.rmSync(path.join(repo, 'docs'), { recursive: true })
    // older versions' files are ours: an unsigned {"repo"} and an empty one
    for (const old of [JSON.stringify({ repo }) + '\n', '']) {
      fs.writeFileSync(top, old)
      await handlers['tab.open']({ repo })
      ok(signed(top) && !fs.existsSync(inDir), `an older version's tab file (${old ? 'unsigned' : 'empty'}) is replaced in place`)
    }
    // an exclude file of an older version: its "Git.control" becomes "/Git.control"
    fs.writeFileSync(exclude, '# Git Control tabs\n*.gitgraph\nGit.control\n/.git-control/\n')
    await handlers['tab.open']({ repo })
    ok(fs.readFileSync(exclude, 'utf8').split(/\r?\n/).filter((l) => /Git\.control/i.test(l)).join() === '/Git.control', 'an older exclude line is narrowed to the top', fs.readFileSync(exclude, 'utf8'))
    // the project's own, untracked: untouched, visible to git status, the tab from .git-control/
    fs.writeFileSync(top, 'my own notes\n')
    await handlers['tab.open']({ repo })
    ok(fs.readFileSync(top, 'utf8') === 'my own notes\n', "an untracked Git.control of the project's own is not written over")
    ok(signed(inDir) && opened().includes(inDir), 'the tab opens from .git-control/Git.control instead', opened())
    ok(status().split('\n').includes('?? Git.control'), 'and the exclude file no longer hides it from git status', status())
    // the project's own, tracked, even with content that looks like a tab file
    fs.writeFileSync(top, JSON.stringify({ repo: 'x' }) + '\n')
    g(repo, 'add', '-f', 'Git.control')
    g(repo, 'commit', '-qm', 'own Git.control')
    await handlers['tab.open']({ repo })
    ok(fs.readFileSync(top, 'utf8') === JSON.stringify({ repo: 'x' }) + '\n' && !status(), 'a tracked Git.control is not written over: git status stays clean', status())
    ok(signed(inDir) && opened().includes(inDir), 'a tracked Git.control: the tab opens from .git-control/')
    // the old names: removed only when ours
    g(repo, 'rm', '-q', 'Git.control')
    g(repo, 'commit', '-qm', 'drop it')
    const oldName = path.join(repo, '.orca-git-graph.gitgraph')
    fs.writeFileSync(oldName, 'a file of the project\n')
    await handlers['tab.open']({ repo })
    ok(fs.existsSync(oldName) && fs.readFileSync(oldName, 'utf8') === 'a file of the project\n', 'an old tab name holding something else is not removed')
    fs.writeFileSync(oldName, JSON.stringify({ repo }) + '\n')
    await handlers['tab.open']({ repo })
    ok(!fs.existsSync(oldName) && signed(top), 'an old tab file Git Control made is removed')
  }

  // ---------- 4. a login inside an address ----------
  {
    const cases = [
      ['git clone https://user:tok3n@host/p.git', 'git clone https://•••@host/p.git'],
      ['https://u:pa/ss@h.example/p', 'https://•••@h.example/p'],
      ['http://tok3n@h/x and ssh://git@h:22/r', 'http://•••@h/x and ssh://•••@h:22/r'],
      ['https://host:8080/a@b', 'https://host:8080/a@b'],
      ['git@github.com:o/r.git', 'git@github.com:o/r.git'],
      ['https://h/@scope/pkg', 'https://h/@scope/pkg']
    ]
    for (const [i, o] of cases) ok(mod.maskLogin(i) === o, `masked: ${i}`, mod.maskLogin(i))
    // long odd texts (a diff) take linear time: 0.28.2 took seconds on 200,000 characters
    for (const [name, text] of [['a.', 'a.'.repeat(100_000)], ['x://a:', 'x://a:'.repeat(34_000)], ['x://', 'x://'.repeat(50_000)]]) {
      const t0 = performance.now()
      mod.maskLogin(text)
      const ms = performance.now() - t0
      ok(ms < 1000, `masking ${text.length} characters of "${name}" repeated is fast`, `${ms.toFixed(0)} ms`)
    }
    // long logins (a token): hidden up to 4,096 characters (0.28.2 stopped at 256), and still fast
    for (const n of [300, 4096]) {
      const tok = 'k'.repeat(n)
      ok(mod.maskLogin(`see https://aws:${tok}@host/x`) === 'see https://•••@host/x', `a login of ${n} characters is hidden`)
      ok(mod.maskLogin(`https://${tok}@host/x`) === 'https://•••@host/x', `a token alone of ${n} characters is hidden`)
      const hid = mod.hideLogins(`url = https://aws:${tok}@host/x\n`)
      ok(!hid.hidden.includes(tok) && hid.restore(hid.hidden) === `url = https://aws:${tok}@host/x\n`, `hideLogins: a login of ${n} characters hidden and put back`)
    }
    ok(mod.maskLogin(`https://aws:${'k'.repeat(4097)}@host`).includes('k'.repeat(4097)), 'past 4,096 characters it is no address login (as the expression bounds it)')
    for (const [name, text] of [['x://a:', 'x://a:'.repeat(34_000)], ['a.', 'a.'.repeat(100_000)], ['x://a:k…', ('x://a:' + 'k'.repeat(4000)).repeat(50)], ['x://', 'x://'.repeat(50_000)]]) {
      let ms = Infinity
      for (let i = 0; i < 3; i++) {
        const t0 = performance.now()
        mod.maskLogin(text)
        mod.hideLogins(text)
        ms = Math.min(ms, performance.now() - t0)
      }
      console.log(`MEASURE maskLogin + hideLogins, ${text.length} characters of "${name}": ${ms.toFixed(1)} ms`)
      ok(ms < 300, `masking and hiding ${text.length} characters of "${name}" take under 300 ms`, `${ms.toFixed(0)} ms`)
    }
    // the panel's copy is the worker's scan, character for character
    const fnText = (src) => src.replace(/\r\n/g, '\n').match(/const LOGIN_MAX = [^]*?\nfunction replaceLogins[^]*?\n}\n/)?.[0]
    const w = fnText(fs.readFileSync(new URL('../worker/main.mjs', import.meta.url), 'utf8').replace(/export (const|function)/g, '$1'))
    ok(w && w === fnText(fs.readFileSync(new URL('../panel/app.js', import.meta.url), 'utf8')), "the panel's login scan is the worker's")
    const repo = makeRepo('mask')
    const dest = path.join(W, 'clone-target')
    const url = `http://user:se/cret@127.0.0.1:${portB}/nothing.git`
    const err = await op('clone', null, { url, path: dest }).then(() => null, (e) => e.message)
    const logged = (await op('gitLog', repo)).map((x) => x.cmd).join('\n')
    ok(logged.includes('clone') && !/se\/cret|user:/.test(logged) && logged.includes('http://•••@127.0.0.1'), 'the command list hides the login of a clone address (a password with a "/")', logged)
    ok(err && !/se\/cret/.test(err), 'the error message hides it too', err)
    g(repo, 'remote', 'add', 'origin', 'https://user:tok3n@example.invalid/p.git')
    const pushed = await op('push', repo, { remote: 'origin', branch: 'feature' }).then(() => null, (e) => e.message)
    ok(pushed && !/tok3n/.test(pushed), 'a failed push says nothing of the login', pushed)
    const remotes = await op('remotes', repo)
    ok(remotes[0].fetch === 'https://user:tok3n@example.invalid/p.git', "the remote's address stays complete for the edit field")
    ok(!/tok3n/.test(mod.tabLabel('Pipelines https://user:tok3n@h/x')), 'a tab file name never holds the login', mod.tabLabel('Pipelines https://user:tok3n@h/x'))
  }
} catch (e) {
  fails++
  console.log('FAIL login-safety threw: ' + (e.stack || e))
}
console.log(fails ? `${fails} FAILED` : 'ALL PASSED')
fs.rmSync(W, { recursive: true, force: true, maxRetries: 3 })
process.exit(fails ? 1 : 0)
