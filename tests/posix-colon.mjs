// A Linux or macOS server stays as it was with Windows servers supported (#68): a folder named "a:" (or a name
// like "a:\x") in a repository there is an ordinary relative name, never a drive. Read, saved and staged through
// the worker, on the ssh stand-in's POSIX server. Skips where the file system refuses the name (Windows).
// Run: node tests/posix-colon.mjs
import { frozenActivate } from './frozen-orca.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-colon-')))
try {
  fs.mkdirSync(path.join(W, 'probe', 'a:'), { recursive: true })
  fs.writeFileSync(path.join(W, 'probe', 'a:\\x'), '')
} catch {
  fs.rmSync(W, { recursive: true, force: true })
  console.log('SKIP this file system refuses the names "a:" and "a:\\x"')
  process.exit(0)
}
const gcfg = path.join(W, 'global.gitconfig')
fs.writeFileSync(gcfg, '[user]\n\tname = T\n\temail = t@e\n')
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: gcfg,
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONTROL_SSH: path.join(ROOT, 'fake-ssh.mjs'),
  GIT_CONTROL_SSH_NO_MUX: '1',
  GIT_CONTROL_ORCA_BIN: path.join(ROOT, 'fake-orca.mjs'),
  FAKE_ORCA_ENVS: '[]',
  FAKE_SSH_HOME: W,
  GIT_CONTROL_SSH_CONFIG: path.join(W, 'none'),
  GITX_NO_BROWSER: '1'
})
process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = process.env.GIT_CONTROL_ORCA_BIN

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const repo = path.join(W, 'repo')
fs.mkdirSync(path.join(repo, 'a:'), { recursive: true })
const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim()
g('init', '-q')
fs.writeFileSync(path.join(repo, 'a:', 'b'), 'one\n')
fs.writeFileSync(path.join(repo, 'a:\\x'), 'back\n')
g('add', '.')
g('commit', '-q', '-m', 'one')

const handlers = {}
const storage = new Map()
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  host: {
    has: (m) => ['storage.get', 'storage.set'].includes(m),
    call: async (m, p) => (m === 'storage.get' ? { value: storage.get(p.key) ?? null } : m === 'storage.set' ? (storage.set(p.key, p.value), { ok: true }) : {})
  },
  commands: { register() {} },
  events: { on() {} },
  log() {}
}
frozenActivate(await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href))(orca)
const R = `ssh://box${repo}`
const op = (o, args = {}) => handlers.git({ op: o, repo: R, args }).then((x) => x, (e) => ({ ERR: e.message }))
try {
  ok((await op('readWorkFile', { file: 'a:/b' })) === 'one\n', 'read a:/b, a file in the folder "a:"', JSON.stringify(await op('readWorkFile', { file: 'a:/b' })))
  const w = await op('writeWorkFile', { file: 'a:/b', text: 'two\n' })
  ok(!w?.ERR && fs.readFileSync(path.join(repo, 'a:', 'b'), 'utf8') === 'two\n', 'save it', w?.ERR)
  const s = await op('stage', { files: ['a:/b'] })
  ok(!s?.ERR && g('diff', '--cached', '--name-only') === 'a:/b', 'stage it', s?.ERR || g('diff', '--cached', '--name-only'))
  ok((await op('readWorkFile', { file: 'a:\\x' })) === 'back\n', 'read a:\\x, a name with a backslash', JSON.stringify(await op('readWorkFile', { file: 'a:\\x' })))
} finally {
  fs.rmSync(W, { recursive: true, force: true })
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
