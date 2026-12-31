// Round 9o, item 12: a saved Git login that Git does not read in time is not "not signed in": node tests/r9o-login.mjs
// The credential helper first hangs past the time allowed, then answers. The list must not offer Sign in
// (signedIn false) for it: it tries once more by itself, and when that fails too it says the login could not
// be read (an error line), and the next list reads it again (no "not signed in" kept for a minute).
import './run-cleanup.mjs'
import { frozenActivate } from './frozen-orca.mjs'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const W = fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-r9o-login-'))
const flag = path.join(W, 'slow').replace(/\\/g, '/')
const gcfg = path.join(W, 'global.gitconfig')
// slow while the flag file holds a number above 0: each read takes one off and sleeps past the time allowed
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[credential]\n\thelper = "!f() { n=$(cat '${flag}' 2>/dev/null || echo 0); if [ \\"$n\\" -gt 0 ]; then echo $((n-1)) > '${flag}'; sleep 4; fi; echo username=u; echo password=TESTTOKEN; }; f"\n[init]\n\tdefaultBranch = main\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_API_KIND = 'github'
process.env.GITX_CRED_TIMEOUT = '1500'
process.env.PATH = pathWithoutForgeClis()

const server = http.createServer((rq, rs) => {
  const send = (code, obj) => (rs.writeHead(code, { 'Content-Type': 'application/json' }), rs.end(JSON.stringify(obj)))
  const u = new URL(rq.url, 'http://x')
  if (u.pathname === '/user') return send(200, { login: 'me' })
  if (u.pathname === '/search/issues') return send(200, { items: [{ html_url: 'https://github.com/o/r/pull/1', number: 1, title: 'Review me', repository_url: 'https://api.github.com/repos/o/r', user: { login: 'ann' }, updated_at: '2026-12-01T10:00:00Z', state: 'open', pull_request: {} }] })
  send(404, { message: 'no route' })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
process.env.GITX_API_BASE = `http://127.0.0.1:${server.address().port}`

const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim()
const repo = path.join(W, 'repo')
g(W, 'init', '-q', repo)
fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n')
g(repo, 'add', '.')
g(repo, 'commit', '-qm', 'first')
g(repo, 'remote', 'add', 'origin', 'https://github.com/o/r.git')

const handlers = {}
const orca = { panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} }
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url))
process.env.FAKE_ORCA_HOSTS = '[]'
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(mod)(orca)

let fails = 0
const ok = (cond, name, extra = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'} r9o-login ${name}${!cond && extra ? ' :: ' + extra : ''}`) }
const gh = (r) => r.providers.find((p) => p.host === 'github.com')
try {
  // one slow read: the worker tries again by itself and has the login
  fs.writeFileSync(flag, '1')
  const a = await handlers['reviews.list']({ repo, fresh: true })
  ok(gh(a)?.signedIn === true && a.items.length === 1, 'one read that ran out of time: tried again, signed in, the list is there', JSON.stringify({ p: gh(a), n: a.items.length, e: a.errors }))
  // two slow reads in a row (both tries): not "not signed in", but an error line that says the login could not be read
  Date.now = ((n) => () => n() + 11 * 60_000)(Date.now) // past the 10 minutes a login is kept
  fs.writeFileSync(flag, '9')
  const b = await handlers['reviews.list']({ repo, fresh: true }).catch((e) => ({ crash: e.message }))
  const p = b.providers && gh(b)
  ok(p && p.signedIn !== false, 'Git did not answer twice: the page does not offer Sign in', JSON.stringify(p || b))
  ok((b.errors || []).some((x) => /Could not read the saved Git login for github\.com/.test(x)), 'and it says the login could not be read', JSON.stringify(b.errors))
  // Git answers again: the next list reads the login at once (the failure was not kept)
  fs.writeFileSync(flag, '0')
  const c = await handlers['reviews.list']({ repo, fresh: true })
  ok(gh(c)?.signedIn === true && c.items.length === 1, 'Git answers again: the next list is signed in (nothing kept)', JSON.stringify({ p: gh(c), e: c.errors }))
} catch (e) { fails++; console.log('CRASH', e.stack) }
console.log(`r9o-login: ${fails ? fails + ' failed' : 'all passed'}`)
server.close()
try { fs.rmSync(W, { recursive: true, force: true }) } catch {}
process.exit(fails ? 1 : 0)
