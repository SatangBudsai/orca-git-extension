// A stand-in for gh and glab in tests (any OS), started by the worker with Node because its path ends
// in .mjs. It answers what the worker asks of the tools: `--version`, `auth status --hostname <host>`
// and `api --hostname <host> -X <method> <path>`, the last one by asking the stand-in service at
// FAKE_FORGE_URL with the test token. FAKE_FORGE_KIND (github or gitlab) picks the token header and the
// path prefix; FAKE_FORGE_CLI_LOG names a file that gets each call's arguments as one JSON line.
import fs from 'node:fs'

const args = process.argv.slice(2)
if (process.env.FAKE_FORGE_CLI_LOG) fs.appendFileSync(process.env.FAKE_FORGE_CLI_LOG, JSON.stringify(args) + '\n')
if (args[0] === '--version' || args[0] === 'auth') process.exit(0)
if (args[0] !== 'api') process.exit(1)

const github = process.env.FAKE_FORGE_KIND === 'github'
const method = args[args.indexOf('-X') + 1] || 'GET'
const apiPath = args[args.indexOf('-X') + 2]
const res = await fetch(process.env.FAKE_FORGE_URL + (github ? '/' : '/api/v4/') + apiPath, {
  method,
  headers: github ? { Authorization: 'Bearer TESTTOKEN' } : { 'PRIVATE-TOKEN': 'TESTTOKEN' }
})
process.stdout.write(await res.text())
process.exit(res.status >= 400 ? 1 : 0)
