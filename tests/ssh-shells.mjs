// Reads over ssh where it cannot share a connection (Windows): they go through a few shells kept open on the
// server instead of one login each (inShell in worker/hosts.mjs). A stand-in for ssh runs them with sh on this
// machine. Run: node tests/ssh-shells.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-shells-'))
const log = path.join(W, 'cmds.log')
fs.writeFileSync(log, '')
process.env.FAKE_SSH_CMDS = log
process.env.FAKE_SSH_HOME = W
process.env.GIT_CONTROL_SSH = path.join(ROOT, 'fake-ssh.mjs')
process.env.GIT_CONTROL_SSH_SHELLS = '1'
const { remote } = await import('../worker/hosts.mjs')

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const logins = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean)
const shells = () => logins().filter((l) => l.endsWith(' sh')).length
const read = (cmd, opts) => remote('box', cmd, { again: true, ...opts })
const text = (r) => r.out.toString('utf8')

try {
  const many = await Promise.all(Array.from({ length: 60 }, (_, i) => read(`printf 'n${i}'; printf 'e${i}' >&2; exit ${i % 5}`)))
  ok(many.every((r, i) => text(r) === `n${i}` && r.err === `e${i}` && r.code === i % 5), '60 reads at once: each gets its own output, errors and exit code')
  ok(shells() <= 6 && logins().length <= 8, '60 reads take at most 6 shells (and the 2 logins that open a server)', logins().join(' | '))

  const before = logins().length
  for (let i = 0; i < 10; i++) await read('true')
  ok(logins().length === before, 'reads one after the other log in no more')

  // the output is bytes, and may hold anything
  const bin = await read("printf 'a\\000b\\377\\r\\n\\n'")
  ok(bin.out.equals(Buffer.from([97, 0, 98, 255, 13, 10, 10])), 'bytes come through as they are', bin.out.toString('hex'))
  ok((await read('true')).out.length === 0, 'no output is no output')
  const big = await read('head -c 5000000 /dev/zero; head -c 300000 /dev/zero >&2; exit 7')
  ok(big.out.length === 5_000_000 && big.code === 7, '5 MB with a lot on stderr', `${big.out.length} ${big.code}`)

  // nothing is left behind for the next command in the same shell
  await read('cd /; X=1; export X; exec 1>&-; exit 3')
  ok(text(await read('printf "%s" "${X:-unset}"')) === 'unset', "a command's folder, variables and closed streams end with it")
  ok(text(await read('cat; printf end')) === 'end', 'a command that reads its input gets none, and does not eat the next command')
  ok(text(await read(`printf %s 'it'"'"'s "$HOME" \\ é'`)) === `it's "$HOME" \\ é`, 'quotes and backslashes survive')

  // something the command left running still prints into its own answer, never into the next one
  const left = await read('(sleep 0.3; printf late; printf later >&2) & printf first; exit 4')
  const next = await read('sleep 0.5; printf second')
  ok(text(left) === 'firstlate' && left.err === 'later' && left.code === 4 && text(next) === 'second' && !next.err, 'late output of a background process stays with its command', JSON.stringify([text(left), left.err, left.code, text(next), next.err]))

  // stopped commands
  const t0 = Date.now()
  const slow = await read('printf some; sleep 20', { timeout: 500, what: 'git log' })
  ok(slow.killedFor === 'git log timed out after 1 s' && Date.now() - t0 < 3000, 'a read past its limit is stopped, with the usual message', JSON.stringify(slow.killedFor))
  const ac = new AbortController()
  setTimeout(() => ac.abort(), 200)
  const cut = await read('sleep 20', { signal: ac.signal, what: 'git log' }).catch((e) => ({ killedFor: e.message }))
  ok(/cancelled|given up/.test(cut.killedFor), 'a read given up is stopped', cut.killedFor)
  const large = await read('head -c 100000 /dev/zero; sleep 20', { maxBytes: 1000, what: 'git diff' })
  ok(large.killedFor === 'git diff output too large', 'too much output is stopped', JSON.stringify(large.killedFor))
  // one byte over the limit is over it, also while the command goes on
  const t1 = Date.now()
  const over = await read('head -c 1001 /dev/zero; sleep 5', { maxBytes: 1000, what: 'git diff' })
  const kept = await read('head -c 1001 /dev/zero; sleep 5', { maxBytes: 1000, keepFirst: true })
  ok(over.killedFor === 'git diff output too large' && kept.capped && kept.out.length === 1000 && Date.now() - t1 < 4000, 'one byte too many is stopped at once', JSON.stringify([over.killedFor, kept.capped, kept.out.length, Date.now() - t1]))
  for (const n of [1000, 1001, 1050, 100000]) {
    const first = await read(`head -c ${n} /dev/zero`, { maxBytes: 1000, keepFirst: true })
    ok(first.out.length === 1000 && first.capped === n > 1000 && !first.killedFor, `keepFirst at 1000 of ${n} bytes: the first 1000${n > 1000 ? ', marked as cut' : ', whole'}`, `${first.out.length} ${first.capped}`)
  }
  ok(text(await read('printf fine')) === 'fine', 'and the next read answers')

  // the line drops under a command: a read is sent once more, in a new shell (Git's ps on Windows cannot name a parent)
  if (process.platform !== 'win32') {
    // the open shell: the process above the command that the stand-in for ssh started
    const drop = 'p=$PPID; while q=$(ps -o ppid= -p $p | tr -d " "); do case $(ps -o args= -p $q) in *fake-ssh*) break;; esac; p=$q; done; kill -9 $p; sleep 1'
    const once = path.join(W, 'dropped')
    const again = await read(`[ -e '${once}' ] && { printf back; exit 0; }; : > '${once}'; ${drop}`)
    ok(text(again) === 'back' && again.code === 0, 'a read whose shell died is sent again and answers', JSON.stringify([again.code, text(again)]))
    const dead = await read(drop).catch((e) => e)
    ok(/The connection to box dropped/.test(dead.message), 'one that drops twice says so', dead.message)
  }

  // what changes something there, or has input, is never put in a shared shell
  fs.writeFileSync(log, '')
  await remote('box', 'printf write')
  const fed = await read('cat', { input: 'fed' })
  ok(shells() === 0 && logins().length >= 2 && text(fed) === 'fed', 'a write and a command with input get a login of their own', logins().join(' | '))

  const down = await remote('down-host', 'true', { again: true }).catch((e) => e)
  ok(/^Could not reach down-host over SSH/.test(down.message), 'a host that refuses gives the same steps as before', down.message)
} finally {
  fs.rmSync(W, { recursive: true, force: true })
}
console.log(fails ? `${fails} failed` : 'all passed')
// no process.exit on success: open shells must not keep the worker (or this test) running
if (fails) process.exit(1)
