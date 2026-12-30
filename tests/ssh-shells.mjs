// Reads over ssh where it cannot share a connection (Windows): they go through a few shells kept open on the
// server instead of one login each (inShell in worker/hosts.mjs). A stand-in for ssh runs them with sh on this
// machine. Run: node tests/ssh-shells.mjs
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-shells-'))
const log = path.join(W, 'cmds.log')
fs.writeFileSync(log, '')
process.env.FAKE_SSH_CMDS = log
process.env.FAKE_SSH_HOME = W
process.env.GIT_CONTROL_SSH = path.join(ROOT, 'fake-ssh.mjs')
process.env.GIT_CONTROL_SSH_SHELLS = '1'
process.env.GIT_CONTROL_SSH_QUIET_MS = '1500' // a shell quiet this long must answer at once (20 s in use)
const broken = path.join(W, 'broken') // shells started before the time in it: the line is gone (see fake-ssh.mjs)
const silent = path.join(W, 'silent') // the same, for a line that died without a word
process.env.FAKE_SSH_BROKEN = broken
process.env.FAKE_SSH_SILENT = silent
const { remote } = await import('../worker/hosts.mjs')

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const logins = () => fs.readFileSync(log, 'utf8').split('\n').filter(Boolean)
const shells = () => logins().filter((l) => l.endsWith(' sh')).length
const read = (cmd, opts) => remote('box', cmd, { again: true, ...opts })
const text = (r) => r.out?.toString('utf8') ?? '' // a read that failed (an Error) has none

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

  // a network change: every idle shell of the server is dead, and the first word sent to one says so (255).
  // The read is sent again in a new shell, never in the next idle one, as dead as the first
  await Promise.all([1, 2, 3].map(() => read('sleep 0.3')))
  const opened = shells()
  fs.writeFileSync(broken, String(Date.now() + 1))
  const afterDrop = await read('printf back').catch((e) => e)
  ok(text(afterDrop) === 'back' && afterDrop.code === 0, 'a drop that takes all shells at once: the read is sent again in a new shell', afterDrop.message || JSON.stringify([afterDrop.code, text(afterDrop)]))
  ok(shells() === opened + 1, 'and only one new shell is opened for it', `${opened} -> ${shells()}`)
  ok(text(await read('printf on')) === 'on', 'the next read answers too')

  // a line that died without a word (the computer slept, the VPN went away): nothing comes back, the shell
  // process stays. A shell quiet for a while must answer at once, or the read goes to a new one
  await Promise.all([1, 2].map(() => read('sleep 0.2')))
  fs.writeFileSync(silent, String(Date.now() + 1))
  await new Promise((r) => setTimeout(r, Number(process.env.GIT_CONTROL_SSH_QUIET_MS) + 300))
  const t2 = Date.now()
  const woke = await read('printf awake').catch((e) => e)
  const took = Date.now() - t2
  ok(text(woke) === 'awake' && took < 9000, 'a shell on a line that died without a word: a new one answers within seconds, not at the time limit', `${took} ms ${woke.message || text(woke)}`)
  const t3 = Date.now()
  ok(text(await read('printf again')) === 'again' && Date.now() - t3 < 2000, 'and the next read does not wait for the other dead shell', `${Date.now() - t3} ms`)
  // in use, a shell pays nothing: a slow command is not taken for a dead line
  ok(text(await read('sleep 6; printf slow')) === 'slow', 'a command slower than the answer wait still answers')

  // a server where `ssh host sh` gives no shell (a forced command, no sh): reads log in each, as before
  process.env.FAKE_SSH_NO_SH = '1'
  const nosh = await remote('nosh-box', 'printf plain', { again: true }).catch((e) => e)
  delete process.env.FAKE_SSH_NO_SH
  ok(text(nosh) === 'plain' && nosh.code === 0, 'no shell on the server: the read logs in on its own and answers', nosh.message || JSON.stringify([nosh.code, text(nosh), nosh.err]))
  // one whose shell never answers its first command: the usual time-out, then logins as before, not a wait per shell
  fs.writeFileSync(silent, String(Date.now() + 3_600_000))
  const t4 = Date.now()
  const mute = await remote('mute-box', 'printf x', { again: true, timeout: 1500, what: 'git status' }).catch((e) => e)
  fs.writeFileSync(silent, '0')
  ok(mute.killedFor === 'git status timed out after 2 s' && Date.now() - t4 < 6000, 'a shell that never answers: the read times out with the usual message', mute.message || JSON.stringify(mute.killedFor))
  const before2 = shells()
  const plainAfter = await remote('mute-box', 'printf y', { again: true, timeout: 5000 })
  ok(text(plainAfter) === 'y' && shells() === before2, 'and the next reads there log in each, as before', `${text(plainAfter)} ${shells() - before2}`)

  // a cold start on a far server: six slow reads at once, whose clock includes opening the shell, all answer
  process.env.FAKE_SSH_LOGIN_MS = '1000'
  const t5 = Date.now()
  const cold = await Promise.all(Array.from({ length: 6 }, (_, i) => remote('far-box', `sleep 1; printf ${i}`, { again: true, timeout: 4000 })))
  delete process.env.FAKE_SSH_LOGIN_MS
  ok(cold.every((r, i) => text(r) === String(i) && !r.killedFor), 'six slow reads at once on a cold start, 1 s logins: none times out', `${Date.now() - t5} ms ${JSON.stringify(cold.map((r) => r.killedFor || text(r)))}`)

  // big output: 60 MB (a file read allows 64 MB), not slowed down by looking for the mark
  const t6 = Date.now()
  const huge = await read('head -c 62914560 /dev/zero', { maxBytes: 64 * 1024 * 1024, timeout: 60_000 })
  const hugeMs = Date.now() - t6
  ok(huge.out.length === 62914560 && huge.code === 0 && hugeMs < 20_000, `a 60 MB read comes whole (${hugeMs} ms)`, `${huge.out.length} ${huge.code} ${huge.killedFor}`)

  // the shells of a server whose login shell is dash or busybox ash (POSIX only): the script sent still works
  for (const [name, bin] of [['dash', 'dash'], ['busybox ash', 'busybox']]) {
    const found = process.platform !== 'win32' && spawnSync('sh', ['-c', `command -v ${bin}`]).status === 0
    if (!found) {
      console.log(`SKIP ${name}: not on this computer`)
      continue
    }
    process.env.FAKE_LOGIN_SHELL = bin === 'busybox' ? path.join(W, 'ash') : bin
    if (bin === 'busybox') fs.writeFileSync(process.env.FAKE_LOGIN_SHELL, '#!/bin/sh\nexec busybox ash "$@"\n', { mode: 0o755 })
    const r = await Promise.all([0, 1, 2].map((i) => remote(`${bin}-box`, `printf '${i}'; printf 'e' >&2; exit ${i}`, { again: true })))
    delete process.env.FAKE_LOGIN_SHELL
    ok(r.every((x, i) => text(x) === String(i) && x.err === 'e' && x.code === i) && logins().some((l) => l === `${bin}-box sh`), `a server whose shell is ${name}: reads answer through its shells`, JSON.stringify(r.map((x) => [x.code, text(x), x.err])))
  }

  // nothing stays on the computer when the worker ends, normally or by a hard kill
  for (const how of ['exit', 'kill']) {
    const pids = path.join(W, `pids-${how}`)
    fs.writeFileSync(pids, '')
    const code = `const { remote } = await import(${JSON.stringify(new URL('../worker/hosts.mjs', import.meta.url).href)})
      await Promise.all([1, 2, 3].map(() => remote('box', 'sleep 0.2', { again: true })))
      remote('box', 'sleep 3', { again: true })
      setTimeout(() => process.stdout.write('ready\\n'), 300)
      ${how === 'exit' ? "setTimeout(() => process.exit(0), 600)" : 'setInterval(() => {}, 1000)'}`
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, FAKE_SSH_PIDS: pids }, stdio: ['ignore', 'pipe', 'inherit'] })
    await new Promise((r) => child.stdout.once('data', r))
    if (how === 'kill') child.kill('SIGKILL')
    await new Promise((r) => child.once('exit', r))
    const listed = fs.readFileSync(pids, 'utf8').split(/\s+/).filter(Boolean).map(Number)
    const alive = (p) => {
      try {
        return process.kill(p, 0), true
      } catch (e) {
        return e.code === 'EPERM'
      }
    }
    const sshPids = listed.filter((_, k) => k % 2 === 0)
    const until = Date.now() + (how === 'exit' ? 3000 : 10_000)
    while (Date.now() < until && listed.some(alive)) await new Promise((r) => setTimeout(r, 200))
    ok(sshPids.length === 3 && !listed.some(alive), `${how === 'exit' ? 'the worker ends' : 'the worker is killed'} with 3 shells open, one busy: no ssh (nor its shell) is left`, `${sshPids.length} shells, alive: ${listed.filter(alive).join(' ')}`)
  }

  // macOS and Linux desktops share one connection (ControlMaster) as before: no shell is opened there
  if (process.platform !== 'win32') {
    fs.writeFileSync(log, '')
    const code = `const { remote } = await import(${JSON.stringify(new URL('../worker/hosts.mjs', import.meta.url).href)})
      for (let i = 0; i < 3; i++) await remote('mux-box', 'true', { again: true })`
    const env = { ...process.env, HOME: W } // its ControlPath goes under this home, never the real ~/.ssh
    delete env.GIT_CONTROL_SSH_SHELLS
    spawnSync(process.execPath, ['--input-type=module', '-e', code], { env, stdio: 'inherit' })
    ok(shells() === 0 && logins().filter((l) => /^mux-box (true|env PATH=.* sh -c 'true')$/.test(l)).length === 3, 'macOS and Linux: each read goes through ssh as before, no shell kept open', logins().join(' | '))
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
