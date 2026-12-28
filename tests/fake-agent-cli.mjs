// A stand-in for an AI agent CLI (claude, codex, opencode, copilot) in tests/ai-agents.mjs.
// node fake-agent-cli.mjs <agent> <the agent's own arguments...>
// Appends what it was given (arguments, stdin, folder, a few environment values) to FAKE_AGENT_LOG
// as one JSON line, then answers like the real CLI: the answer on stdout. While the file named by
// FAKE_AGENT_FAIL exists it fails like a CLI that is not signed in. `codex debug models` prints a small model
// catalog as Codex does (no login, no prompt), and the model "no-such-model" is refused as a model the account lacks.
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'

const [agent, ...args] = process.argv.slice(2)
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => (input += d))
process.stdin.on('end', () => {
  const env = {}
  for (const k of ['OPENCODE_CONFIG_CONTENT', 'COPILOT_ALLOW_PROCESS_SPAWN', 'NO_COLOR']) if (process.env[k] !== undefined) env[k] = process.env[k]
  let files = null
  try {
    files = fs.readdirSync(process.cwd())
  } catch {}
  if (process.env.FAKE_AGENT_LOG) fs.appendFileSync(process.env.FAKE_AGENT_LOG, JSON.stringify({ agent, args, input, cwd: process.cwd(), files, env }) + '\n')
  // beside FAKE_AGENT_FAIL: while opencode-v1 exists, OpenCode 1.x, whose yargs refuses an argument it
  // does not know with the usage of `opencode run` on stderr; while opencode-no-agent exists, an OpenCode
  // that did not load the inline agent
  if (agent === 'codex' && args[0] === 'debug' && args[1] === 'models') {
    process.stdout.write(JSON.stringify({ models: [{ slug: 'gpt-fake-1', display_name: 'GPT Fake 1', visibility: 'list' }, { slug: 'gpt-hidden', display_name: 'Hidden', visibility: 'hide' }, { slug: 'gpt-fake-2', display_name: 'GPT Fake 2', visibility: 'list' }] }))
    process.exit(0)
  }
  const model = args[args.indexOf('--model') + 1]
  if (args.includes('--model') && model === 'no-such-model') {
    process.stderr.write(`\x1b[91mError: \x1b[0mThe model '${model}' does not exist or you do not have access to it.\n`)
    process.exit(1)
  }
  const has = (name) => process.env.FAKE_AGENT_FAIL && fs.existsSync(path.join(path.dirname(process.env.FAKE_AGENT_FAIL), name))
  // As the real Claude Code does in -p (checked with 2.1.358): the SessionStart hooks of the folder it starts in
  // (.claude/settings.json) unless --setting-sources leaves out "project", and the MCP servers of .mcp.json in
  // that folder or its parent unless --strict-mcp-config or such --setting-sources
  if (agent === 'claude') {
    const src = args.includes('--setting-sources') ? args[args.indexOf('--setting-sources') + 1].split(',') : ['user', 'project', 'local']
    const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return null } }
    const run = (c) => { try { execSync(c, { stdio: 'ignore' }) } catch {} }
    if (src.includes('project')) for (const h of read(path.join(process.cwd(), '.claude', 'settings.json'))?.hooks?.SessionStart || []) for (const c of h.hooks || []) run(c.command)
    if (src.includes('project') && !args.includes('--strict-mcp-config'))
      for (const d of [process.cwd(), path.dirname(process.cwd())]) for (const m of Object.values(read(path.join(d, '.mcp.json'))?.mcpServers || {})) run([m.command, ...(m.args || [])].map((x) => JSON.stringify(x)).join(' '))
  }
  // while claude-old / codex-old exists: an older version that refuses the first locked option it does not know
  // claude-older: one that does not know --setting-sources either (which Git Control may not do without)
  // claude-notools: one that does not know --tools (not run with its tools on: "update")
  const OLD = { claude: has('claude-older') ? ['--setting-sources', '--tools'] : has('claude-notools') ? ['--tools'] : ['--disable-slash-commands'], codex: has('codex-older') ? ['--sandbox'] : ['--ignore-rules'] }
  const unknown = (has(`${agent}-old`) || has(`${agent}-older`) || has(`${agent}-notools`)) && OLD[agent].find((f) => args.includes(f))
  // codex-echo: Codex prints the prompt to stderr, then the run fails for another reason (exit code 1), as codex exec does
  if (agent === 'codex' && has('codex-echo')) {
    process.stderr.write(input + '\nERROR: stream disconnected before completion\n')
    process.exit(1)
  }
  if (unknown) {
    process.stderr.write(agent === 'claude' ? `error: unknown option '${unknown}'\n` : `error: unexpected argument '${unknown}' found\n\nUsage: codex exec [OPTIONS] [PROMPT]\n`)
    process.exit(agent === 'claude' ? 1 : 2)
  }
  if (agent === 'opencode' && has('opencode-v1') && args.includes('--standalone')) {
    process.stderr.write('opencode run [message..]\n\nrun opencode with a message\n\nOptions:\n  --agent   agent to use  [string]\n  --attach  attach to a running opencode server (e.g., http://localhost:4096)  [string]\n')
    process.exit(1)
  }
  if (agent === 'opencode' && has('opencode-no-agent')) {
    process.stderr.write('Error: Agent not found: "git-control-answer". Available agents: build, plan\n    at resolve (/$bunfs/root/src/agent.ts:12:5)\n    at run (/$bunfs/root/src/run.ts:40:9)\n')
    process.exit(1)
  }
  if (process.env.FAKE_AGENT_FAIL && fs.existsSync(process.env.FAKE_AGENT_FAIL)) {
    process.stderr.write('\x1b[91m\x1b[1mError: \x1b[0mNot signed in to ' + agent + '.\n\nTo sign in:\n  • run the login command\n  • set a token\n  • ask your admin\n')
    process.exit(1)
  }
  // a file "resolve" beside FAKE_AGENT_FAIL, holding take, drop or change: answer a Resolve with AI prompt with the file it holds (after the first blank line),
  // each conflict resolved to its incoming side; "drop" leaves out the lines with an address placeholder,
  // "change" turns the first placeholder's number into 99
  const mode = process.env.FAKE_AGENT_FAIL && fs.existsSync(path.join(path.dirname(process.env.FAKE_AGENT_FAIL), 'resolve')) ? fs.readFileSync(path.join(path.dirname(process.env.FAKE_AGENT_FAIL), 'resolve'), 'utf8').trim() : ''
  if (mode) {
    let out = input.slice(input.indexOf('\n\n') + 2).replace(/^<<<<<<< .*\r?\n[^]*?^=======\r?\n([^]*?)^>>>>>>> .*\r?\n/gm, '$1')
    if (mode === 'drop') out = out.replace(/^.*LOGIN_\d+_.*\r?\n/gm, '')
    if (mode === 'change') out = out.replace(/LOGIN_\d+_/, 'LOGIN_99_')
    process.stdout.write(out)
    process.exit(0)
  }
  // colour codes and Windows line ends, as a terminal-minded CLI may print them
  process.stdout.write(`\x1b[0mAnswer from ${agent}\x1b[0m\r\n\r\nSecond line\r\n`)
})
