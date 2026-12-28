// A stand-in for an AI agent CLI (claude, codex, opencode, copilot) in tests/ai-agents.mjs.
// node fake-agent-cli.mjs <agent> <the agent's own arguments...>
// Appends what it was given (arguments, stdin, folder, a few environment values) to FAKE_AGENT_LOG
// as one JSON line, then answers like the real CLI: the answer on stdout. While the file named by
// FAKE_AGENT_FAIL exists it fails like a CLI that is not signed in. `codex debug models` prints a small model
// catalog as Codex does (no login, no prompt), and the model "no-such-model" is refused as a model the account lacks.
import fs from 'node:fs'
import path from 'node:path'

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
  // colour codes and Windows line ends, as a terminal-minded CLI may print them
  process.stdout.write(`\x1b[0mAnswer from ${agent}\x1b[0m\r\n\r\nSecond line\r\n`)
})
