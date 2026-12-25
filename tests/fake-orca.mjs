// A stand-in for Orca's CLI in tests (any OS): `orca host list` answers with Orca's SSH hosts, one of
// them Orca's own VM, which is not a server of the person's. `orca environment list` answers with the
// paired Orca servers of FAKE_ORCA_ENVS (a JSON list; none by default), and `orca worktree list
// --environment <id>` with that server's workspaces from FAKE_ORCA_WORKTREES ({ [id]: list }). Each of
// those is noted in the file FAKE_ORCA_LOG; while the file FAKE_ORCA_SLOW exists, it waits that many ms
// first (a paired server that is slow or off). Files, since the worker passes on the env it started with.
// Anything else fails.
import fs from 'node:fs'
const [a, b] = process.argv.slice(2)
if (a === 'worktree' && b === 'show' && process.env.FAKE_ORCA_TASK) {
  const worktree = JSON.parse(process.env.FAKE_ORCA_TASK)
  if (process.argv[process.argv.indexOf('--worktree') + 1] !== 'path:' + worktree.path) process.exit(1)
  process.stdout.write(JSON.stringify({ ok: true, result: { worktree } }))
  process.exit(0)
}
// remote-ops also uses this binary for forge discovery. One fake GitLab host has an empty inbox.
if (process.env.FAKE_GITLAB_HOST) {
  if (a === '--version') process.exit(0)
  if (process.argv.includes(process.env.FAKE_GITLAB_HOST)) {
    if (a === 'auth' && b === 'status') process.exit(0)
    if (a === 'api') {
      fs.appendFileSync(process.env.FAKE_ORCA_LOG, 'glab ' + process.argv.at(-1) + '\n')
      process.stdout.write(process.argv.at(-1) === 'user' ? '{"username":"tester"}' : '[]')
      process.exit(0)
    }
  }
}
if (a === 'worktree' && b === 'rm' && process.env.FAKE_ORCA_LOG) fs.appendFileSync(process.env.FAKE_ORCA_LOG, `worktree rm ${process.argv[5]}\n`)
if (`${a} ${b}` === 'environment list') {
  process.stdout.write(JSON.stringify({ ok: true, result: { environments: JSON.parse(process.env.FAKE_ORCA_ENVS || '[]') } }) + '\n')
  process.exit(0)
}
if (`${a} ${b}` === 'worktree list') {
  const env = process.argv[process.argv.indexOf('--environment') + 1]
  if (process.env.FAKE_ORCA_LOG) fs.appendFileSync(process.env.FAKE_ORCA_LOG, `worktree list ${env}\n`)
  const slow = process.env.FAKE_ORCA_SLOW && fs.existsSync(process.env.FAKE_ORCA_SLOW) ? +fs.readFileSync(process.env.FAKE_ORCA_SLOW, 'utf8') : 0
  if (slow) await new Promise((r) => setTimeout(r, slow))
  process.stdout.write(JSON.stringify({ ok: true, result: { worktrees: JSON.parse(process.env.FAKE_ORCA_WORKTREES || '{}')[env] || [] } }) + '\n')
  process.exit(0)
}
// `file open <file> --worktree <w> [--focus] --json`: logged as `file open <file> <w>`; fails while the file
// FAKE_ORCA_OPEN_FAIL exists, and waits the ms held in the file FAKE_ORCA_OPEN_DELAY first
if (`${a} ${b}` === 'file open') {
  const w = process.argv[process.argv.indexOf('--worktree') + 1]
  const delay = process.env.FAKE_ORCA_OPEN_DELAY && fs.existsSync(process.env.FAKE_ORCA_OPEN_DELAY) ? +fs.readFileSync(process.env.FAKE_ORCA_OPEN_DELAY, 'utf8') : 0
  if (delay) await new Promise((r) => setTimeout(r, delay))
  if (process.env.FAKE_ORCA_OPEN_FAIL && fs.existsSync(process.env.FAKE_ORCA_OPEN_FAIL)) {
    process.stdout.write(JSON.stringify({ ok: false, error: { message: 'no worktree' } }) + '\n')
    process.exit(1)
  }
  if (process.env.FAKE_ORCA_LOG) fs.appendFileSync(process.env.FAKE_ORCA_LOG, `file open ${process.argv[4]} ${w}\n`)
  process.stdout.write(JSON.stringify({ ok: true, result: { opened: true } }) + '\n')
  process.exit(0)
}
if (`${a} ${b}` !== 'host list') process.exit(1)
// FAKE_ORCA_HOSTS (a JSON list) replaces the default hosts
if (process.env.FAKE_ORCA_HOSTS) {
  process.stdout.write(JSON.stringify({ ok: true, result: { hosts: JSON.parse(process.env.FAKE_ORCA_HOSTS) } }) + '\n')
  process.exit(0)
}
process.stdout.write(
  JSON.stringify({
    ok: true,
    result: {
      hosts: [
        { kind: 'local', name: 'this machine', id: 'local' },
        { kind: 'ssh', name: 'office-orca', id: 'tgt-9' },
        { kind: 'ssh', name: '127.0.0.9', id: 'tgt-ip' },
        { kind: 'ssh', name: 'vm', id: 'runtime-ssh-1' }
      ]
    }
  }) + '\n'
)
