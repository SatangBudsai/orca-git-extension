// Round 9v, part 6, A1: the 9u part 5 E failures, each made for real against the worker (a real hook, a real lock, a real
// rejected push, a real unknown identity), and what the worker says: a hook that stopped a commit or a push is named in
// one sentence, with the hook's own words after it; Git's own errors stay Git's.
import './run-cleanup.mjs'
import { frozenActivate } from './frozen-orca.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-fail-')))
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, `[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n`)
process.env.GIT_CONFIG_GLOBAL = gcfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_CONTROL_ORCA_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.GIT_CONTROL_GH_BIN = path.join(W, 'no-gh')
process.env.GIT_CONTROL_GLAB_BIN = path.join(W, 'no-glab')
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const handlers = {}
const orca = { panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} }
const worker = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(worker)(orca)

const origin = path.join(W, 'origin.git')
g(W, 'init', '-q', '--bare', origin)
const repo = path.join(W, 'repo')
g(W, 'clone', '-q', origin, repo)
const write = (f, t) => fs.writeFileSync(path.join(repo, f), t)
write('a.txt', '1\n'); g(repo, 'add', '.'); g(repo, 'commit', '-qm', 'one'); g(repo, 'push', '-q', 'origin', 'HEAD:main')
g(repo, 'branch', '-q', '--set-upstream-to=origin/main')
const op = (o, args = {}) => handlers.git({ op: o, repo, args }).then(() => null, (e) => e)
const hook = (dir, name, body) => { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, name); fs.writeFileSync(f, `#!/bin/sh\n${body}\n`); fs.chmodSync(f, 0o755); return f }
const change = (t) => (write('a.txt', t), g(repo, 'add', '.'))

try {
  // a pre-commit hook that refuses
  const hooks = path.join(repo, '.git', 'hooks')
  let f = hook(hooks, 'pre-commit', 'echo "lint: a.txt: 3 problems" >&2\nexit 1')
  change('2\n')
  let e = await op('commit', { message: 'two' })
  ok(e && /^The pre-commit hook stopped the commit\. Fix what it reports, then commit again\.\n/.test(e.message) && /lint: a\.txt: 3 problems/.test(e.message), 'a pre-commit hook that refuses is named, with its words after the sentence', e?.message)
  fs.rmSync(f)
  // commit-msg
  f = hook(hooks, 'commit-msg', 'echo "the message needs a ticket" >&2\nexit 1')
  e = await op('commit', { message: 'two' })
  ok(e && /^The commit-msg hook stopped the commit\./.test(e.message), 'a commit-msg hook that refuses is named', e?.message)
  fs.rmSync(f)
  // core.hooksPath counts
  const other = path.join(repo, 'tools-hooks')
  hook(other, 'pre-commit', 'echo "format first" >&2\nexit 1')
  g(repo, 'config', 'core.hooksPath', 'tools-hooks')
  e = await op('commit', { message: 'two' })
  ok(e && /^The pre-commit hook stopped the commit\./.test(e.message) && /format first/.test(e.message), 'a hook under core.hooksPath is found', e?.message)
  g(repo, 'config', '--unset', 'core.hooksPath')
  // no hook, a real lock: Git's own error, not a hook sentence
  fs.writeFileSync(path.join(repo, '.git', 'index.lock'), '')
  e = await op('commit', { message: 'two' })
  ok(e && !/hook stopped/.test(e.message) && /index\.lock/.test(e.message), 'a held index lock stays Git\'s own words', e?.message)
  fs.rmSync(path.join(repo, '.git', 'index.lock'))
  // a hook exists but Git itself said "fatal:" (nothing to commit is not the hook's doing)
  f = hook(hooks, 'pre-commit', 'exit 0')
  e = await op('commit', { message: 'two' })
  ok(!e, 'a hook that lets the commit through changes nothing', e?.message)
  fs.rmSync(f)
  // pre-push
  f = hook(hooks, 'pre-push', 'echo "tests failed: 2" >&2\nexit 1')
  e = await op('push', {})
  ok(e && /^The pre-push hook stopped the push\. Fix what it reports, then push again\.\n/.test(e.message) && /tests failed: 2/.test(e.message), 'a pre-push hook that refuses is named', e?.message)
  fs.rmSync(f)
  // a real rejected push: someone else pushed first
  const other2 = path.join(W, 'other')
  g(W, 'clone', '-q', origin, other2)
  fs.writeFileSync(path.join(other2, 'b.txt'), 'x\n'); g(other2, 'add', '.'); g(other2, '-c', 'user.name=O', '-c', 'user.email=o@e', 'commit', '-qm', 'theirs'); g(other2, 'push', '-q', 'origin', 'HEAD:main')
  change('3\n'); g(repo, 'commit', '-qm', 'mine')
  e = await op('push', {})
  ok(e && /rejected|fetch first|non-fast-forward/i.test(e.message) && !/hook stopped/.test(e.message), 'a rejected push stays Git\'s words (the panel adds Pull first)', e?.message)
  // an unknown identity
  const bare = path.join(W, 'noid')
  g(W, 'init', '-q', bare)
  fs.writeFileSync(path.join(bare, 'x'), '1'); g(bare, 'add', '.'); g(bare, 'config', 'user.useConfigOnly', 'true'); g(bare, 'config', 'user.name', ''); g(bare, 'config', 'user.email', '')
  const saved = process.env.GIT_CONFIG_GLOBAL
  process.env.GIT_CONFIG_GLOBAL = path.join(W, 'empty.gitconfig'); fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '')
  e = await handlers.git({ op: 'commit', repo: bare, args: { message: 'x' } }).then(() => null, (x) => x)
  process.env.GIT_CONFIG_GLOBAL = saved
  ok(e && /tell me who you are|Author identity unknown|empty ident/i.test(e.message), 'an unknown identity stays Git\'s words (the panel adds Settings, Identity)', e?.message)
} finally {
  try { fs.rmSync(W, { recursive: true, force: true }) } catch {}
}
console.log(fails ? `${fails} FAILED` : 'all passed')
process.exit(fails ? 1 : 0)
