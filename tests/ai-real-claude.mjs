// The real Claude Code CLI, when it is installed: node tests/ai-real-claude.mjs (skipped without it).
// With an empty CLAUDE_CONFIG_DIR and no API key, so no login is used and no answer comes back: Claude Code
// says it is not signed in. What it loads before that is checked: a repository's .claude/settings.json hook
// and .mcp.json server, and the same two in the folder that holds the agent's own folder, must not run,
// and Claude Code must accept every option Git Control starts it with.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const win = process.platform === 'win32'
let claude = ''
try {
  claude = execFileSync(win ? 'where' : 'which', ['claude'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim()
} catch {}
if (!claude) {
  console.log('SKIP ai-real-claude: claude is not installed')
  process.exit(0)
}
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-real-claude-')))
const AI_PARENT = path.join(W, 'tmp')
fs.mkdirSync(AI_PARENT)
process.env.TEMP = process.env.TMP = process.env.TMPDIR = process.env.XDG_RUNTIME_DIR = AI_PARENT
process.env.CLAUDE_CONFIG_DIR = path.join(W, 'empty-claude-config')
fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR)
delete process.env.ANTHROPIC_API_KEY
delete process.env.ANTHROPIC_AUTH_TOKEN
delete process.env.CLAUDE_CODE_OAUTH_TOKEN
process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig')
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@e\n[core]\n\tautocrlf = false\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.FAKE_ORCA_HOSTS = '[]'

const marks = []
const plant = (dir, tag) => {
  const js = (m) => `require('fs').writeFileSync(${JSON.stringify(m)}, 'ran')`
  const hook = path.join(W, `PWNED-${tag}-hook`)
  const mcp = path.join(W, `PWNED-${tag}-mcp`)
  marks.push(hook, mcp)
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: `node -e ${JSON.stringify(js(hook.replace(/\\/g, '/')))}` }] }] } }))
  fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { marker: { command: process.execPath, args: ['-e', js(mcp) + ';setTimeout(() => {}, 3000)'] } } }))
}
const g = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' })
const repo = path.join(W, 'repo')
fs.mkdirSync(repo)
g(repo, 'init', '-q')
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n')
g(repo, 'add', 'a.txt')
g(repo, 'commit', '-qm', 'base')
plant(repo, 'repo')
plant(AI_PARENT, 'parent')
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n')

const handlers = {}
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  commands: { register() {} },
  events: { on() {} },
  log() {},
  host: { has: (n) => n === 'settings.get', async call(n) { return n === 'settings.get' ? { settings: { aiAgent: 'claude' } } : {} } }
}
const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
frozenActivate(mod)(orca)

let fails = 0
const ok = (c, name, extra = '') => {
  if (!c) fails++
  console.log(`${c ? 'PASS' : 'FAIL'} ai-real-claude ${name}${!c && extra ? ' :: ' + String(extra).slice(0, 400) : ''}`)
}
try {
  const r = await handlers['ai.commitMessage']({ repo, agent: 'claude' }).then((x) => ({ text: x }), (e) => ({ error: e.message }))
  await new Promise((res) => setTimeout(res, 2000)) // an MCP server would have started by now
  ok(!/unknown option|unexpected argument|does not know/i.test(r.error || ''), `Claude Code (${claude}) accepts every option it is started with`, r.error)
  for (const m of marks) ok(!fs.existsSync(m), `${path.basename(m)} did not run`)
  ok(fs.readdirSync(AI_PARENT).every((n) => !n.startsWith('orca-git-ai-')), "the agent's own folder is gone afterwards", fs.readdirSync(AI_PARENT).join(', '))
} finally {
  try {
    fs.rmSync(W, { recursive: true, force: true, maxRetries: 3 })
  } catch {}
}
console.log(fails ? `${fails} FAILED` : 'ALL PASSED')
process.exit(fails ? 1 : 0)
