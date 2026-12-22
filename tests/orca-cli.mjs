// Which Orca CLI the worker runs (issue #18): on Linux Orca's CLI is `orca-ide`, and a bare `orca`
// is usually the GNOME screen reader, so the worker must never fall back to it there.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const { orcaCli } = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const app = path.resolve('/opt/Orca')
const has = (...files) => (p) => files.includes(p)
const bundled = (exe) => path.join(app, 'resources', 'bin', exe)
const run = (platform, files, env = {}) => orcaCli({ platform, env, dirs: [path.resolve('/home/u'), app], exists: has(...files) })

// Linux: the bundled launcher is orca-ide (AppImage, deb, rpm)
ok(run('linux', [bundled('orca-ide')]) === bundled('orca-ide'), 'linux: bundled orca-ide', run('linux', [bundled('orca-ide')]))
ok(run('linux', [bundled('orca')]) === bundled('orca'), 'linux: an older bundle with orca still works')
ok(run('linux', [bundled('orca'), bundled('orca-ide')]) === bundled('orca-ide'), 'linux: orca-ide wins over orca')
// Linux with nothing bundled (system Electron): never the bare screen reader
ok(run('linux', []) === 'orca-ide', 'linux: PATH fallback is orca-ide, not orca', run('linux', []))
const beside = path.resolve('/usr/bin/orca')
ok(orcaCli({ platform: 'linux', env: {}, dirs: [path.resolve('/usr/bin')], exists: has(beside) }) === 'orca-ide', 'linux: the screen reader beside a system Electron is not taken')
const named = path.resolve('/home/u/.local/bin/orca-ide')
ok(run('linux', [named], { ORCA_CLI_COMMAND: named }) === named, 'linux: ORCA_CLI_COMMAND is used')
ok(run('linux', [], { ORCA_CLI_COMMAND: named }) === 'orca-ide', 'linux: an ORCA_CLI_COMMAND that is not there is skipped')
ok(run('linux', [bundled('orca-ide'), named], { ORCA_CLI_COMMAND: named }) === bundled('orca-ide'), "linux: the running Orca's own CLI wins over ORCA_CLI_COMMAND")
ok(run('linux', [], { ORCA_CLI_COMMAND: 'orca-dev' }) === 'orca-dev', 'linux: a bare ORCA_CLI_COMMAND name is used')
// Windows and macOS unchanged
ok(run('win32', [bundled('orca.exe')]) === bundled('orca.exe'), 'windows: bundled orca.exe')
ok(run('win32', []) === 'orca', 'windows: PATH fallback')
ok(run('win32', [], { ORCA_CLI_COMMAND: 'C:\\Orca\\bin\\orca.cmd' }) === 'orca', 'windows: a .cmd ORCA_CLI_COMMAND is skipped')
ok(run('darwin', []) === 'orca', 'macOS: PATH fallback')
ok(run('darwin', [bundled('orca-ide')]) === 'orca', 'macOS: no orca-ide lookup')

console.log(fails ? `${fails} FAILED` : 'all passed')
process.exit(fails ? 1 : 0)
