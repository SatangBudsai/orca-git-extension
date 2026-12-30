// Orca started with a short PATH (from the macOS Dock: launchd's /usr/bin:/bin:/usr/sbin:/sbin):
// node tests/small-path.mjs. gh and glab installed off that PATH (here ~/.local/bin, where Homebrew's
// folders cannot be made by a test) must still be found and started by their full path, and an AI tool
// installed with npm under nvm (~/.nvm/versions/node/<version>/bin) must be offered.
// Every program here is a stand-in written for this test; no real gh, glab or AI tool is ever started.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const W = fs.realpathSync(fs.mkdtempSync(path.join(process.env.TEMP || '/tmp', 'gitx-small-path-')))
const win = process.platform === 'win32'
let fails = 0
const ok = (c, name, extra = '') => {
  if (!c) fails++
  console.log(`${c ? 'PASS' : 'FAIL'} small-path ${name}${!c && extra ? ' :: ' + String(extra).slice(0, 600) : ''}`)
}

const gitBin = execFileSync(win ? 'where' : 'which', ['git'], { encoding: 'utf8' }).split(/\r?\n/)[0].trim()
const home = path.join(W, 'home')
const local = path.join(home, '.local', 'bin')
fs.mkdirSync(local, { recursive: true })
// a stand-in that prints its own name and where it was started from
const standIn = (dir, name) => {
  const js = path.join(W, name + '.cjs')
  fs.writeFileSync(js, `console.log(${JSON.stringify(name + ' stand-in')} + ' ' + require('path').dirname(process.argv[1]))\n`)
  if (win) fs.writeFileSync(path.join(dir, name + '.cmd'), `@"${process.execPath}" "${js}" %*\r\n`)
  else fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 })
}
standIn(local, 'gh')
standIn(local, 'glab')

process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig')
fs.writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@e\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
delete process.env.GIT_CONTROL_GH_BIN
delete process.env.GIT_CONTROL_GLAB_BIN
process.env.GIT_CONTROL_ORCA_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.FAKE_ORCA_HOSTS = '[]'
if (win) {
  process.env.USERPROFILE = home
  process.env.APPDATA = path.join(home, 'AppData', 'Roaming')
  process.env.LOCALAPPDATA = path.join(home, 'AppData', 'Local')
  process.env.GIT_CONTROL_REGISTRY_PATH = ''
} else {
  process.env.HOME = home
  delete process.env.NVM_DIR
  // npm under nvm: an older and a newer Node, each with its own claude
  for (const v of ['v9.11.2', 'v20.10.0', 'v18.19.1']) {
    const bin = path.join(home, '.nvm', 'versions', 'node', v, 'bin')
    fs.mkdirSync(bin, { recursive: true })
    standIn(bin, 'claude')
  }
}
// launchd's PATH (System32 on Windows) and git; the real gh and glab, wherever they are, left out
const sys = win ? [path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')] : ['/usr/bin', '/bin', '/usr/sbin', '/sbin']
process.env.PATH = pathWithoutForgeClis([path.dirname(gitBin), ...sys].join(path.delimiter))

const handlers = {}
const orca = {
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  commands: { register() {} },
  events: { on() {} },
  log() {},
  host: {
    has: (n) => n === 'settings.get' || n === 'settings.set',
    async call(n) {
      return n === 'settings.get' ? { settings: {} } : {}
    }
  }
}
try {
  const mod = await import(pathToFileURL(path.resolve(ROOT, '../worker/main.mjs')).href)
  frozenActivate(mod)(orca)
  for (const name of ['gh', 'glab']) {
    const r = await mod.runProc(name, ['--version'], { timeout: 20_000 })
    ok(r.code === 0 && r.stdout.startsWith(name + ' stand-in'), `${name} in ~/.local/bin, off PATH: found and started`, JSON.stringify(r))
  }
  if (win) console.log('SKIP small-path nvm: nvm for Windows keeps Node in a folder of its own choosing, which it puts on PATH itself')
  else {
    const s = await handlers['ai.settings']({})
    ok(s.agents?.find((a) => a.id === 'claude')?.available === true, 'claude installed with npm under nvm: offered', JSON.stringify(s.agents || s))
  }
} catch (e) {
  fails++
  console.log('FAIL small-path threw: ' + (e.stack || e))
}
fs.rmSync(W, { recursive: true, force: true })
console.log(fails ? `${fails} FAILED` : 'ALL PASSED')
process.exit(fails ? 1 : 0)
