// Windows servers (issue #68), the parts that need no server: a Windows path in a locator, the paths functions for a
// server, what kind of server the first line's answer names, and the fixed command line that runs the POSIX commands
// there. On Windows the probe and the command line are also run in this machine's own cmd, PowerShell and Git Bash
// (local programs only, no SSH). Run: node tests/windows-paths.mjs
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import { spawn } from 'node:child_process'

// an ssh that answers as a Linux server: the probe's POSIX answer, and nothing else
const STUB = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-linuxssh-')), 'ssh.mjs')
fs.writeFileSync(STUB, "const c = process.argv.slice(2).pop(); if (c.startsWith('echo gc-')) process.stdout.write('gc-%OS%----gc\\n'); process.exit(0)\n")
process.env.GIT_CONTROL_SSH = STUB
process.env.GIT_CONTROL_SSH_NO_MUX = '1'
const H = await import(new URL('../worker/hosts.mjs', import.meta.url).href)
const { parseLocator, locator, toLocator, onHost, hpath, serverKind, PROBE, LAUNCH_LINE, launchInput, launched, shq } = H

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const eq = (a, b, n) => ok(JSON.stringify(a) === JSON.stringify(b), n, `${JSON.stringify(a)} !== ${JSON.stringify(b)}`)

// ---------- locators ----------
eq(parseLocator('ssh://win/D:/code/repo').path, 'D:/code/repo', 'a Windows path in a locator loses the "/" before its drive letter')
eq(parseLocator('ssh://win/d:/x/').path, 'd:/x', 'a lower-case drive, trailing "/" dropped as for any path')
eq(parseLocator('ssh://win/D:/').path, 'D:/', 'a drive root stays a root')
eq(parseLocator('ssh://win/D:').path, 'D:/', 'a bare drive is its root')
eq(locator('win', 'D:\\code\\my repo'), 'ssh://win/D:/code/my repo', "a paired Windows server's D:\\ path becomes a locator with forward slashes")
eq(locator('win', 'D:/code'), 'ssh://win/D:/code', 'D:/ paths too')
eq(parseLocator(locator('win', 'C:\\Users\\ใหม่ 中文')).path, 'C:/Users/ใหม่ 中文', 'and back, Thai and Chinese names whole')
eq(onHost('win', () => toLocator('D:/code/repo')), 'ssh://win/D:/code/repo', 'a path git prints on a Windows server ("D:/…") is named by a locator')
// POSIX paths stay byte for byte as they were
for (const p of ['/home/a b', '/D:x', '/d/code', '/:/x', '//srv/share', '/a\\b', '/D:\\x', "/it's $HOME", '/', '/DD:/x', '/1:/x'])
  eq(parseLocator(locator('h', p)).path, p.replace(/\/+$/, '') || '/', `POSIX path ${JSON.stringify(p)} unchanged`)
eq(locator('h', '/a\\b'), 'ssh://h/a\\b', 'a backslash in a POSIX path is kept')
eq(parseLocator('ssh://h/home/x///').path, '/home/x', 'trailing slashes dropped as before')

// ---------- paths on a server ----------
onHost('win', () => {
  const P = hpath()
  eq(P.resolve('D:/code/repo', '.git'), 'D:/code/repo/.git', 'resolve under a drive')
  eq(P.resolve('D:/code/repo', '../other'), 'D:/code/other', 'resolve .. under a drive')
  eq(P.resolve('D:/code/repo', 'C:/x'), 'C:/x', 'another drive wins')
  eq(P.resolve('D:/a', '/b'), '/b', 'a POSIX absolute path wins as before')
  eq(P.normalize('D:/a/./b/../c'), 'D:/a/c', 'normalize')
  ok(P.isAbsolute('D:/a') && P.isAbsolute('/a') && !P.isAbsolute('a') && !P.isAbsolute('D:a'), 'isAbsolute: D:/ and / are, D:a and a are not')
  eq(P.relative('D:/code', 'D:/code/repo/x'), 'repo/x', 'relative on one drive')
  eq(P.relative('d:/code', 'D:/code/repo'), 'repo', 'drive letters in either case')
  eq(P.dirname('D:/code'), 'D:/', 'dirname of a folder on a drive root')
  eq(P.join('D:/code', 'a', '..', 'b'), 'D:/code/b', 'join')
  eq(P.basename('D:/code/repo'), 'repo', 'basename')
  // POSIX inputs: exactly path.posix
  const cases = [['resolve', ['/a', 'b', '../c']], ['resolve', ['/']], ['normalize', ['/a//b/../c/']], ['relative', ['/a/b', '/a/c/d']], ['dirname', ['/a/b']], ['join', ['/a', 'b', '..', 'c']], ['isAbsolute', ['x']], ['basename', ['/a/b.txt', '.txt']]]
  ok(cases.every(([f, a]) => P[f](...a) === path.posix[f](...a)), 'POSIX paths: the same answers as path.posix')
  ok(P.sep === '/' && P.posix === path.posix, 'separator and posix as before')
})

// ---------- a server known to be Linux: exactly as before ----------
// hpath() taken before the first command there, used after it (as workPath does): the answer counts
const early = onHost('linux-box', () => hpath())
await H.remote('linux-box', 'true')
eq(onHost('linux-box', () => early.resolve('/repo', 'a:/b')), '/repo/a:/b', 'path functions taken before the first command answer as POSIX after it')
eq(H.hostKindOf?.('linux-box')?.windows, false, 'the stand-in Linux server is known as POSIX after its first command')
onHost('linux-box', () => {
  const P = hpath()
  const cases = [['resolve', ['/repo', 'a:/b']], ['isAbsolute', ['a:/b']], ['isAbsolute', ['a:\\x']], ['relative', ['/repo', 'a:/b']], ['normalize', ['a:/b/../c']], ['dirname', ['a:/b']], ['join', ['a:', 'b']]]
  ok(cases.every(([f, a]) => P[f](...a) === path.posix[f](...a)), 'its path functions answer as path.posix')
  eq(P.resolve('/repo', 'a:/b'), '/repo/a:/b', 'a folder "a:" is a relative name there')
  eq(P.resolve('/repo', 'a:\\x'), '/repo/a:\\x', 'and so is a name "a:\\x"')
  eq(P.relative('/repo', P.resolve('/repo', 'a:/b')), 'a:/b', 'inside the repository')
  eq(toLocator('a:/b'), 'a:/b', 'toLocator takes only / there')
})
eq(parseLocator('ssh://linux-box/a:/b').path, '/a:/b', 'a locator keeps /a:/b, a folder "a:" under /')
fs.rmSync(path.dirname(STUB), { recursive: true, force: true })

// ---------- what kind of server ----------
eq(serverKind('gc-Windows_NT-$PSVersionTable-$OS-$IsWindows-gc\r\n'), { windows: true, launch: true, shell: 'cmd' }, 'cmd answers with %OS% expanded')
eq(serverKind('gc-%OS%-System.Collections.Hashtable---gc\r\n'), { windows: true, launch: true, shell: 'powershell' }, 'PowerShell 5.1 answers with its hashtable')
eq(serverKind('gc-%OS%-System.Collections.Hashtable--True-gc\r\n'), { windows: true, launch: true, shell: 'powershell' }, 'PowerShell 7 on Windows too')
eq(serverKind('gc-%OS%-System.Collections.Hashtable--False-gc\n'), { windows: false, launch: false, shell: 'pwsh' }, 'PowerShell 7 as the login shell of a Linux server: POSIX, its commands sent as before')
eq(serverKind('gc-%OS%--Windows_NT--gc\n'), { windows: true, launch: false, shell: 'sh' }, 'Git Bash as DefaultShell: sh on Windows, commands run as they are')
eq(serverKind('Welcome!\ngc-%OS%----gc\n'), { windows: false, launch: false, shell: 'sh' }, 'Linux and macOS: POSIX, a greeting before it does not matter')
eq(serverKind(''), null, 'fish (the word is dropped) or csh (refused): no answer, taken for POSIX by connect')
// a server's own output cannot make the worker take it for another kind than its shell says: only the first mark counts
eq(serverKind('gc-%OS%----gc gc-Windows_NT-x-y-z-gc'), { windows: false, launch: false, shell: 'sh' }, 'the first answer counts')
ok(/^[ -~]+$/.test(PROBE) && !/[;&|<>`'"\\()]/.test(PROBE), 'the probe is one plain echo: nothing in it that cmd, PowerShell or sh runs as a second command')

// ---------- the command line on cmd and PowerShell ----------
ok(/^powershell -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand [A-Za-z0-9+/=]+$/.test(LAUNCH_LINE), 'the launch line has only letters, digits and base64: nothing for cmd, PowerShell or sh to read')
ok(LAUNCH_LINE.length < 8191, `the launch line fits cmd's 8191 characters (${LAUNCH_LINE.length})`)
const evil = `x' "y" $(touch pwned) \`touch pwned\` %COMSPEC% & | ; ^ ! ใหม่ 中文`
const head = launchInput(`printf %s ${shq(evil)}`, Buffer.from([0, 255, 10]))
const n = parseInt(head.subarray(0, 8).toString('ascii'), 16)
ok(n === Buffer.byteLength(`printf %s ${shq(evil)}`) && head.subarray(8, 8 + n).toString('utf8') === `printf %s ${shq(evil)}` && head.subarray(8 + n).equals(Buffer.from([0, 255, 10])), 'the command goes on stdin: its length in bytes, it in UTF-8, then its input as bytes')
ok(!LAUNCH_LINE.includes('pwned') && launchInput('a').subarray(0, 8).toString() === '00000001', 'no command ever in the command line')

// what PowerShell said, in plain words
eq(launched('srv', { code: 1, out: Buffer.from('x'), err: 'fatal: no\ngc-exit:128' }).code, 128, "the exit code PowerShell wrote wins over PowerShell's own")
eq(launched('srv', { code: 1, out: Buffer.from('x'), err: 'fatal: no\ngc-exit:128' }).err, 'fatal: no', 'and is not part of the error')
eq(launched('srv', { code: 255, out: Buffer.alloc(0), err: 'Connection closed' }).code, 255, 'no exit mark and 255: the line dropped, as before')
eq(launched('srv', { code: 3, out: Buffer.alloc(0), err: '#< CLIXML\n<Objs Version="1.1.0.1"><S S="Error">x</S></Objs>real error\ngc-exit:3' }).err, 'real error', "PowerShell's CLIXML is not shown")
const noGit = (() => {
  try {
    launched('win-box', { code: 96, out: Buffer.alloc(0), err: 'gc-no-git-for-windows\ngc-exit:96' })
  } catch (e) {
    return e.message
  }
})()
ok(/win-box is a Windows server without Git for Windows/.test(noGit) && /Install Git for Windows/.test(noGit), 'no Git for Windows: says what is missing and what to do', noGit)
const garbled = launched('win-box', { code: 1, out: Buffer.alloc(0), err: Buffer.from([0xb2, 0xbb, 0xca, 0xc7, 0xc4, 0xda]).toString('utf8') })
ok(!garbled.err.includes('\uFFFD') && /could not start PowerShell/.test(garbled.err), 'text in the code page of the server (936) is never shown garbled', garbled.err)
ok(launched('srv', { code: 0, out: Buffer.alloc(0), err: '\uFFFD from git\ngc-exit:1' }).err === '\uFFFD from git', 'once sh ran, what git said is kept as it is')

// ---------- on this machine's own shells (Windows only; no SSH) ----------
if (process.platform === 'win32') {
  const gitBash = ['C:/Program Files/Git/bin/bash.exe', path.join(process.env.LOCALAPPDATA || '', 'Programs/Git/bin/bash.exe')].find((p) => fs.existsSync(p))
  const shells = [
    ['cmd', 'cmd.exe', (c) => ['/d', '/c', c]],
    ['powershell', 'powershell.exe', (c) => ['-NoLogo', '-NoProfile', '-c', c]],
    ...(gitBash ? [['git bash', gitBash, (c) => ['-c', c]]] : [])
  ]
  const run = (bin, args, input) =>
    new Promise((res) => {
      const c = spawn(bin, args, { windowsHide: true, windowsVerbatimArguments: bin === 'cmd.exe' })
      const o = []
      const e = []
      c.stdout.on('data', (d) => o.push(d))
      c.stderr.on('data', (d) => e.push(d))
      c.on('close', (code) => res({ code, out: Buffer.concat(o), err: Buffer.concat(e).toString('utf8') }))
      c.stdin.on('error', () => {})
      c.stdin.end(input ?? '')
    })
  const W = fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-winpaths-'))
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
  try {
    for (const [name, bin, args] of shells) {
      const probe = await run(bin, args(PROBE))
      eq(serverKind(probe.out.toString('utf8'))?.shell, name === 'git bash' ? 'sh' : name, `${name} answers the probe as ${name === 'git bash' ? 'sh on Windows' : name}`)
      const r = launched(name, await run(bin, args(LAUNCH_LINE), launchInput(`cd ${shq(W)} && cat > ${shq(evil.replace(/["|]/g, '') + '.bin')} && cat -- * && printf done >&2; exit 7`, all)))
      ok(r.code === 7 && r.out.equals(all) && r.err === 'done', `${name}: bytes 0 to 255 there and back, a hostile file name, exit code 7`, JSON.stringify([r.code, r.out.length, r.err]))
      ok(!fs.readdirSync(W).some((f) => f === 'pwned') && !fs.existsSync('pwned'), `${name}: nothing in a name ran as a command`)
      fs.rmSync(W, { recursive: true, force: true })
      fs.mkdirSync(W)
      const long = 'x'.repeat(50_000) + 'ใหม่中文'.repeat(4000) + '$%&' // about 100 KB as UTF-8
      const big = await run(bin, args(LAUNCH_LINE), launchInput(`printf %s ${shq(long)} | wc -c; cat | wc -c`, Buffer.alloc(3000, 7)))
      ok(big.out.toString().split(/\s+/).filter(Boolean).join(' ') === `${Buffer.byteLength(long)} 3000` && Buffer.byteLength(long) > 100_000, `${name}: a command of ${Buffer.byteLength(long)} bytes arrives whole, its input after it`, big.out.toString() + big.err)
      const t = await run(bin, args(LAUNCH_LINE), launchInput('command -v find sort head git; printf %s "$GC_WINDOWS"'))
      ok(/\/usr\/bin\/find\n\/usr\/bin\/sort\n\/usr\/bin\/head\n.*git\n1/.test(t.out.toString()), `${name}: Git's find, sort and head, not Windows' own; git found`, t.out.toString())
    }
  } finally {
    fs.rmSync(W, { recursive: true, force: true })
  }
} else console.log('SKIP this machine is not Windows: its cmd, PowerShell and Git Bash are not tried')

console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
