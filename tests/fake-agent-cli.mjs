// A stand-in for an AI agent CLI (claude, codex, opencode, copilot) in tests/ai-agents.mjs.
// node fake-agent-cli.mjs <agent> <the agent's own arguments...>
// Appends what it was given (arguments, stdin, folder, a few environment values) to FAKE_AGENT_LOG
// as one JSON line, then answers like the real CLI: the answer on stdout. While the file named by
// FAKE_AGENT_FAIL exists it fails like a CLI that is not signed in.
import fs from 'node:fs'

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
  if (process.env.FAKE_AGENT_FAIL && fs.existsSync(process.env.FAKE_AGENT_FAIL)) {
    process.stderr.write('\x1b[91m\x1b[1mError: \x1b[0mNot signed in to ' + agent + '.\n\nTo sign in:\n  • run the login command\n  • set a token\n  • ask your admin\n')
    process.exit(1)
  }
  // colour codes and Windows line ends, as a terminal-minded CLI may print them
  process.stdout.write(`\x1b[0mAnswer from ${agent}\x1b[0m\r\n\r\nSecond line\r\n`)
})
