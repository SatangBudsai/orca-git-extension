// The "Save it in Git" and "Replace the saved login" commands for Bitbucket, run for real in the
// shells Orca's terminal may use, against a stand-in credential helper: what does Git store and erase?
// node tests/bitbucket-login.mjs
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..')
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-bblogin-'))
const ops = path.join(W, 'ops.txt').replace(/\\/g, '/')
const cfg = path.join(W, 'global.gitconfig')
// The helper answers "get" like a person typing at the prompt and records what Git asks of it.
// Its text says "manager", as Git Credential Manager's does, so the replace step switches it to plain prompts.
fs.writeFileSync(cfg, `[credential]\n\thelper = "!f() { : manager; if [ \\"$1\\" = get ]; then echo username=u; echo password=TESTTOKEN; else { echo \\"== $1\\"; cat; } >> '${ops}'; fi; }; f"\n`)
process.env.GIT_CONFIG_GLOBAL = cfg
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_TERMINAL_PROMPT = '0'

let fails = 0
const ok = (cond, name, extra = '') => {
  if (!cond) fails++
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra && !cond ? ' :: ' + extra : ''}`)
}

const handlers = {}
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca, gh or glab
process.env.FAKE_ORCA_HOSTS = '[]'
const mod = await import(pathToFileURL(path.join(ROOT, 'worker/main.mjs')).href)
frozenActivate(mod)({ panels: { handle: (n, f) => (handlers[n] = f), post() {} }, host: { has: () => false, call: async () => ({}) }, commands: { register() {} }, events: { on() {} }, log() {} })
const shells = process.platform === 'win32' ? ['powershell.exe', 'cmd.exe'] : ['/bin/sh']
const want = 'protocol=https\nhost=bitbucket.org\nusername=u\npassword=TESTTOKEN\n'
try {
  for (const step of ['bb-login', 'bb-relogin']) {
    let folder = null
    for (const via of shells) {
      // a new folder of its own each time, that only this user can open, gone once the script has run
      const r = await handlers['reviews.setup']({ host: 'bitbucket.org', step })
      ok(typeof r.command === 'string' && r.command.length > 0 && r.ran === false, `${step}: a command to run`, JSON.stringify(r))
      const file = /"([^"]+\.ps1)"|'([^']+\.sh)'/.exec(r.command)
      const dir = file && path.dirname(file[1] || file[2])
      ok(dir && path.basename(dir).startsWith('git-control-login-') && path.dirname(dir) === os.tmpdir() && dir !== folder && fs.existsSync(dir), `${step}: the script is in a new folder of its own`, r.command)
      if (process.platform !== 'win32' && dir) ok((fs.statSync(dir).mode & 0o077) === 0, `${step}: only this user can open its folder`, (fs.statSync(dir).mode & 0o777).toString(8))
      folder = dir
      fs.rmSync(ops, { force: true })
      try { execSync("git config --global --unset-all credential.https://bitbucket.org.provider", { stdio: "ignore" }) } catch {}
      const out = execSync(r.command, { shell: via, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      ok(dir && !fs.existsSync(dir), `${step} from ${path.basename(via)}: its folder is removed when it ends`, dir)
      const got = fs.existsSync(ops) ? fs.readFileSync(ops, 'utf8').replace(/\r/g, '') : ''
      const store = got.split('== ').find((x) => x.startsWith('store'))?.slice('store\n'.length) || ''
      ok(store === want, `${step} from ${path.basename(via)}: Git stores exactly the host, user name and token`, JSON.stringify(got))
      ok(/Saved\./.test(out), `${step} from ${path.basename(via)}: says Saved`, out)
      const erased = got.includes('== erase\nprotocol=https\nhost=bitbucket.org\n')
      const provider = execSync('git config --global --get credential.https://bitbucket.org.provider || echo none', { encoding: 'utf8', shell: process.platform === 'win32' ? 'cmd.exe' : '/bin/sh' }).trim()
      if (step === 'bb-relogin') {
        ok(erased && got.indexOf('== erase') < got.indexOf('== store'), `${step} from ${path.basename(via)}: the old login is erased first`, JSON.stringify(got))
        ok(provider === 'generic', `${step} from ${path.basename(via)}: Git Credential Manager set to ask for a user name and token`, provider)
      } else {
        ok(!erased && provider === 'none', `${step} from ${path.basename(via)}: nothing erased or changed`, JSON.stringify([got, provider]))
      }
    }
  }
  // Linux and macOS without a credential helper (Git on Linux has none of its own): the person types the
  // token at Git's prompt (here an askpass program answers), Git keeps nothing, and the script must not say Saved
  if (process.platform === 'win32') console.log('SKIP no credential helper: Git for Windows always comes with Git Credential Manager')
  else {
    const bare = path.join(W, 'bare.gitconfig')
    fs.writeFileSync(bare, '')
    const askpass = path.join(W, 'askpass.sh')
    fs.writeFileSync(askpass, `#!/bin/sh\ncase "$1" in Username*) echo u ;; *) echo TESTTOKEN ;; esac\n`, { mode: 0o755 })
    const r = await handlers['reviews.setup']({ host: 'bitbucket.org', step: 'bb-login' })
    let out = ''
    let code = 0
    try {
      out = execSync(r.command, { shell: '/bin/sh', encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_CONFIG_GLOBAL: bare, GIT_TERMINAL_PROMPT: '1', GIT_ASKPASS: askpass } })
    } catch (e) {
      out = String(e.stdout || '') + String(e.stderr || '')
      code = e.status
    }
    ok(!/Saved\./.test(out) && code !== 0, 'no credential helper: does not say Saved', JSON.stringify([code, out]))
    ok(/no credential helper/.test(out), 'no credential helper: says what to set up', out)
  }
  const bad = await handlers['reviews.setup']({ host: 'bitbucket.org; rm -rf /', step: 'bb-login' }).then(() => null, (e) => e)
  ok(bad && /unexpected host/.test(bad.message), 'a strange host name is refused', bad?.message)
} catch (e) {
  fails++
  console.log('FAIL crashed:', e.stack)
} finally {
  fs.rmSync(W, { recursive: true, force: true })
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
