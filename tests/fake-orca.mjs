// A stand-in for Orca's CLI in tests (any OS): `orca host list` answers with Orca's SSH hosts, one of
// them Orca's own VM, which is not a server of the person's. `orca environment list` answers with the
// paired Orca servers of FAKE_ORCA_ENVS (a JSON list; none by default), and `orca worktree list
// --environment <id>` with that server's workspaces from FAKE_ORCA_WORKTREES ({ [id]: list }). Each of
// those is noted in the file FAKE_ORCA_LOG; while the file FAKE_ORCA_SLOW exists, it waits that many ms
// first (a paired server that is slow or off). Files, since the worker passes on the env it started with.
// Anything else fails.
import fs from 'node:fs'
const [a, b] = process.argv.slice(2)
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
