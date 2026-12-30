// Programs are started by their full path: node tests/program-paths.mjs
// Harmless stand-ins that only write a mark lie where a program must never be started from: the
// root of the repository (codex.cmd, codex.bat and a git.exe on Windows; codex and git elsewhere) and a
// relative PATH entry; PATH also holds "." and an empty entry. Nothing of them may run. The real
// (stand-in) Codex is not on PATH at all but where its installer puts it (npm's folder on Windows,
// in a path with spaces and "&"; ~/.local/bin elsewhere): it must be found, offered in the picker,
// answer, and be named by its full path in the conflict terminal. Then the PATH helpers themselves.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-paths-')))
const win = process.platform === 'win32'
let fails = 0
const ok = (c, name, extra = '') => {
  if (!c) fails++
  console.log(`${c ? 'PASS' : 'FAIL'} program-paths ${name}${!c && extra ? ' :: ' + String(extra).slice(0, 600) : ''}`)
}

process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig')
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@e\n[init]\n\tdefaultBranch = main\n[core]\n\tautocrlf = false\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.FAKE_ORCA_HOSTS = '[]'
const LOG = path.join(W, 'agents.log')
process.env.FAKE_AGENT_LOG = LOG
const FAKE = path.join(ROOT, 'fake-agent-cli.mjs')

const gitBin = execFileSync(win ? 'where' : 'which', ['git'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim()
const g = (cwd, ...a) => execFileSync(gitBin, a, { cwd, encoding: 'utf8' }).trim()
const repo = path.join(W, 'repo')
fs.mkdirSync(path.join(repo, 'rel', 'bin'), { recursive: true })
g(repo, 'init', '-q')
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n')
g(repo, 'add', 'a.txt')
g(repo, 'commit', '-qm', 'base')
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n')

// the stand-ins that must never run: each writes its own mark
const MARKS = path.join(W, 'marks')
fs.mkdirSync(MARKS)
const planted = []
const plant = (rel, label) => {
  const file = path.join(repo, rel)
  const mark = path.join(MARKS, label)
  if (win) fs.writeFileSync(file, `@echo ran> "${mark}"\r\n@echo planted\r\n`)
  else fs.writeFileSync(file, `#!/bin/sh\necho ran > '${mark}'\necho planted\n`, { mode: 0o755 })
  planted.push(rel)
}
if (win) {
  plant('codex.cmd', 'repo-codex.cmd')
  plant('codex.bat', 'repo-codex.bat')
  plant('rel/bin/codex.cmd', 'relative-path-codex.cmd')
} else {
  plant('codex', 'repo-codex')
  plant('rel/bin/codex', 'relative-path-codex')
}
// set before the worker starts, which takes its environment then; only a Node named git.exe reacts
const hook = path.join(W, 'mark.cjs')
if (win) {
  fs.writeFileSync(hook, `if (/^git\\.exe$/i.test(require('path').basename(process.execPath))) { require('fs').writeFileSync(${JSON.stringify(path.join(MARKS, 'repo-git.exe'))}, 'ran'); process.exit(0) }\n`)
  process.env.NODE_OPTIONS = `--require "${hook.replace(/\\/g, '/')}"`
}
// git: planted after the agent checks (a git found in the repository would end them before the agent runs)
function plantGit() {
  if (!win) return plant('git', 'repo-git')
  // git.exe: a copy of Node that writes its mark when started from the repository (real git ignores NODE_OPTIONS)
  fs.copyFileSync(process.execPath, path.join(repo, 'git.exe'))
  planted.push('git.exe')
}
fs.writeFileSync(path.join(repo, '.git', 'info', 'exclude'), ['codex*', 'git*', 'rel/'].join('\n') + '\n')
const marks = () => fs.readdirSync(MARKS)

// Codex where its installer puts it, not on PATH
const home = path.join(W, 'home')
let codexDir
if (win) {
  process.env.USERPROFILE = home
  process.env.APPDATA = path.join(W, 'app data & more', 'Roaming')
  codexDir = path.join(process.env.APPDATA, 'npm')
  process.env.GIT_CONTROL_REGISTRY_PATH = '' // never this machine's own
} else {
  process.env.HOME = home
  codexDir = path.join(home, '.local', 'bin')
}
fs.mkdirSync(codexDir, { recursive: true })
const codexFile = path.join(codexDir, win ? 'codex.cmd' : 'codex')
if (win) fs.writeFileSync(codexFile, `@"${process.execPath}" "${FAKE}" codex %*\r\n`)
else fs.writeFileSync(codexFile, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" codex "$@"\n`, { mode: 0o755 })

// PATH: ".", an empty entry, a relative one, then Git and the system; no agent at all (and not Node's
// folder, where npm may have put real agents: the stand-ins start Node by its full path)
const sys = win ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')] : ['/usr/bin', '/bin']
process.env.PATH = ['.', '', path.join('rel', 'bin'), path.dirname(gitBin), ...sys].join(path.delimiter)
delete process.env.NoDefaultCurrentDirectoryInExePath

const handlers = {}
const settings = { aiAgent: 'codex' }
const terminals = []
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  commands: { register() {} },
  events: { on() {} },
  log() {},
  host: {
    has: (n) => ['workspace.list', 'settings.get', 'settings.set', 'terminal.create'].includes(n),
    async call(n, args) {
      if (n === 'settings.get') return { settings }
      if (n === 'settings.set') return (settings[args.key] = args.value), {}
      if (n === 'workspace.list') return { workspaces: [{ id: 'w1', kind: 'folder', path: repo }] }
      if (n === 'terminal.create') return terminals.push(args), { terminalId: 't' + terminals.length }
      return {}
    }
  }
}
const said = (p) => p.then((r) => r, (e) => ({ error: e.message }))
const runs = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

try {
  const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
  frozenActivate(mod)(orca)

  // git in the repository, the agent in an empty folder of its own
  const s = await said(handlers['ai.settings']({}))
  ok(s.agents?.find((a) => a.id === 'codex')?.available === true, 'codex installed where its installer puts it, not on PATH: offered', JSON.stringify(s.agents || s))
  ok(s.agents?.find((a) => a.id === 'claude')?.available === false, 'claude, installed nowhere: not offered', JSON.stringify(s.agents || s))
  const msg = await said(handlers['ai.commitMessage']({ repo, agent: 'codex' }))
  ok(typeof msg === 'string' && msg.startsWith('Answer from codex'), 'codex answers from where it is installed (a path with spaces and &)', JSON.stringify(msg))
  ok(runs().some((r) => r.agent === 'codex' && r.args.join(' ') === 'exec --skip-git-repo-check -c approval_policy=never -c project_root_markers=[] --sandbox read-only --ignore-rules -'), 'codex started with its own arguments', JSON.stringify(runs()))
  const st = await said(handlers['ai.explain']?.({ repo, hash: g(repo, 'rev-parse', 'HEAD'), agent: 'codex' }) ?? Promise.resolve('skip'))
  ok(!st?.error, 'a second agent call works', JSON.stringify(st))
  const missing = await said(handlers['ai.commitMessage']({ repo, agent: 'claude' }))
  ok(/Claude Code CLI \(claude\) was not found on PATH\. Install it, or restart Orca/.test(missing.error || ''), 'an agent found nowhere: says what to do', JSON.stringify(missing))

  // the conflict terminal names the program by its full path (or its short form on Windows)
  terminals.length = 0
  g(repo, 'stash', '-q')
  g(repo, 'checkout', '-qb', 'side')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'side\n')
  g(repo, 'commit', '-qam', 'side')
  g(repo, 'checkout', '-q', 'main')
  fs.writeFileSync(path.join(repo, 'a.txt'), 'main\n')
  g(repo, 'commit', '-qam', 'main')
  try {
    g(repo, 'merge', '-q', 'side')
  } catch {}
  const r = await said(handlers['ai.resolve']({ repo }))
  const cmd = terminals[0]?.command || ''
  const word = cmd.startsWith("'") ? cmd.slice(1, cmd.indexOf("'", 1)) : cmd.split(' ')[0]
  // on Windows a path with spaces is written in its short form, or as a launcher that names the full path
  const named = path.isAbsolute(word) && fs.existsSync(word) && (fs.statSync(word).ino === fs.statSync(codexFile).ino || (win && fs.readFileSync(word, 'utf8') === `@"${codexFile}" %*\r\n`))
  ok(!r.error && named, 'conflict terminal starts codex by its full path', r.error || cmd.slice(0, 200))

  ok(marks().length === 0, 'no codex in the repository or a relative PATH entry was started', marks().join(', '))

  // a git in the repository: never started either
  try {
    g(repo, 'merge', '--abort')
  } catch {}
  fs.writeFileSync(path.join(repo, 'a.txt'), 'changed again\n')
  plantGit()
  fs.rmSync(LOG, { force: true })
  const again = await said(handlers['ai.commitMessage']({ repo, agent: 'codex' }))
  ok(typeof again === 'string' && again.startsWith('Answer from codex') && /changed again/.test(runs()[0]?.input || ''), 'with a git in the repository: the real git reads the diff', JSON.stringify(again))
  ok(!marks().some((m) => m.includes('git')), 'no git in the repository was started', marks().join(', '))

  // the helpers
  const hosts = await import(pathToFileURL(path.resolve(ROOT, '../worker/hosts.mjs')).href)
  if (!hosts.pathDirs || !hosts.findProgram) throw new Error('the PATH helpers pathDirs and findProgram are missing')
  ok(JSON.stringify(hosts.pathDirs('.::bin:/usr/bin:./x:/opt/a b', 'linux')) === '["/usr/bin","/opt/a b"]', 'POSIX PATH: only absolute entries')
  ok(JSON.stringify(hosts.pathDirs('.;;bin;C:\\Tools;"C:\\Program Files\\x";\\rooted;\\\\srv\\share\\bin', 'win32')) === '["C:\\\\Tools","C:\\\\Program Files\\\\x","\\\\\\\\srv\\\\share\\\\bin"]', 'Windows PATH: only drive and UNC entries, quotes removed')
  ok(hosts.findProgram('codex', { dirs: [repo] }) && hosts.findProgram(path.join('rel', 'bin', 'codex')) === null && hosts.findProgram('.') === null, 'findProgram: a relative path is never taken')
  ok(hosts.findProgram('codex') === null, 'findProgram on this PATH (".", "", relative): the repository codex is not found', hosts.findProgram('codex'))
} catch (e) {
  ok(false, 'ran to the end', e.message)
} finally {
  delete process.env.NODE_OPTIONS
  try {
    fs.rmSync(W, { recursive: true, force: true, maxRetries: 3 })
  } catch {}
}
console.log(fails ? `${fails} FAILED` : 'ALL PASSED')
process.exit(fails ? 1 : 0)
