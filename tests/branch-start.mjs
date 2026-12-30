// New branch dialog, "Start from" picked from a list, clicked through in headless Chrome:
//   node branch-start.mjs <plugin folder> [shots folder]
// A branch and a tag that share a name, an annotated tag, a remote branch (upstream as when typed), a
// typed hash; 2,000 branches and 500 tags (quick, and the list says how many it does not show); refs that
// are slow or fail (the dialog opens at once and keeps what was typed); a start point given by a commit's
// menu (kept, the list stays shut); the keyboard (Enter picks without creating, Esc closes the list
// first); a phone screen. The real worker answers on a repository made here; no outside server.
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
const { default: puppeteer } = await import('puppeteer-core')

const PLUGIN = path.resolve(process.argv[2] || '..')
const SHOTS = process.argv[3] ? path.resolve(process.argv[3]) : null
if (SHOTS) mkdirSync(SHOTS, { recursive: true })
const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'))
const W = mkdtempSync(path.join(process.platform === 'win32' ? HERE : tmpdir(), process.platform === 'win32' ? '.tmp-branch-start-' : 'gitx-branch-start-'))
process.env.GIT_CONFIG_GLOBAL = path.join(W, 'global.gitconfig') // never the person's real config
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = T\n\temail = t@example.test\n[init]\n\tdefaultBranch = main\n')
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GITX_NO_BROWSER = '1'
process.env.FAKE_ORCA_HOSTS = JSON.stringify([{ kind: 'local', name: 'this machine', id: 'local' }])
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(HERE, 'fake-orca.mjs')

const results = []
const ok = (c, name, extra = '') => (results.push([!!c, name]), console.log(`${c ? 'PASS' : 'FAIL'} ${name}${!c && extra ? ' :: ' + extra : ''}`))
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let browser = null
try {
  // ---------- the repository ----------
  const repo = path.join(W, 'repo')
  const bare = path.join(W, 'origin.git')
  git(W, 'init', '-q', '--bare', bare)
  git(W, 'init', '-q', repo)
  const commit = (msg) => (writeFileSync(path.join(repo, 'a.txt'), msg + '\n'), git(repo, 'add', '.'), git(repo, 'commit', '-qm', msg), git(repo, 'rev-parse', 'HEAD'))
  const c1 = commit('one')
  const c2 = commit('two')
  const c3 = commit('three')
  git(repo, 'remote', 'add', 'origin', bare)
  git(repo, 'branch', 'feature/remote', c2)
  git(repo, 'push', '-q', 'origin', 'main', 'feature/remote')
  git(repo, 'branch', '-D', 'feature/remote') // on the remote only
  git(repo, 'branch', 'v1', c1) // a branch and a tag both named v1, on different commits
  git(repo, 'tag', 'v1', c2)
  git(repo, 'tag', '-a', '-m', 'release', 'rel-2', c3) // annotated: the branch starts at its commit
  commit('four')
  // many refs, at once
  let lines = ''
  for (let i = 0; i < 2000; i++) lines += `create refs/heads/bulk/b${String(i).padStart(4, '0')} ${c1}\n`
  for (let i = 0; i < 500; i++) lines += `create refs/tags/bulk-t${String(i).padStart(3, '0')} ${c1}\n`
  execFileSync('git', ['update-ref', '--stdin'], { cwd: repo, input: lines })

  // ---------- worker + browser ----------
  const { default: activateRaw, signTab } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
  const activate = (o) => activateRaw(frozenOrca(o))
  const handlers = {}
  handlers['test.sign'] = async (d) => ({ ...d, sig: await signTab(d) })
  const storage = new Map()
  activate({
    api: { major: 1, minor: 5 },
    log() {},
    panels: { handle: (n, f) => (handlers[n] = f), post() {} },
    commands: { register: () => ({ dispose() {} }) },
    events: { on: () => ({ dispose() {} }) },
    host: {
      has: (m) => ['settings.get', 'workspace.list', 'storage.get', 'storage.set'].includes(m),
      call: async (m, p) => {
        if (m === 'storage.get') return { value: storage.has(p.key) ? JSON.parse(storage.get(p.key)) : null }
        if (m === 'storage.set') return storage.set(p.key, JSON.stringify(p.value)), { ok: true }
        if (m === 'workspace.list') return { workspaces: [{ id: 'ws', name: 'repo', path: repo, kind: 'folder', hostId: 'local' }], truncated: false }
        return { settings: {} }
      }
    }
  })
  // the panel reads the refs with the git request, op "refs": slowed or refused here
  const realGit = handlers.git
  let refsAsked = 0
  let refsMode = null // null: as is; { delay, fail }
  handlers.git = async (input) => {
    const m = input?.op === 'refs' && refsMode
    if (m) {
      refsAsked++
      if (m.delay) await sleep(m.delay)
      if (m.fail) throw new Error('refs failed (test)')
    }
    return realGit(input)
  }
  browser = await puppeteer.launch({ executablePath: CHROME, headless: true })
  const page = await browser.newPage()
  if (process.env.SLOW) await page.emulateCPUThrottling(+process.env.SLOW)
  await page.setViewport({ width: 1500, height: 900, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.exposeFunction('__orcaRequest', async (name, input) => {
    try {
      return { out: await handlers[name](input) }
    } catch (e) {
      return { error: e.message }
    }
  })
  await page.evaluateOnNewDocument((repoPath) => {
    document.addEventListener('DOMContentLoaded', () => document.documentElement.classList.add('dark'))
    window.orca = Object.freeze({
      api: { major: 1, minor: 5 },
      locale: 'en',
      plugin: {
        request: async (name, input) => {
          const r = await window.__orcaRequest(name, input ?? null)
          if (r.error) throw new Error(r.error)
          return r.out
        }
      },
      document: { get: async () => ({ version: 1, readOnly: false, content: { kind: 'text', text: JSON.stringify((await window.__orcaRequest('test.sign', { repo: repoPath })).out) } }), onDidChange() {} },
      host: { has: () => false, call: async () => ({}) },
      on: () => ({ dispose() {} })
    })
  }, repo)
  await page.setRequestInterception(true)
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
  page.on('request', (rq) => {
    const u = new URL(rq.url())
    if (u.hostname !== 'gitx.test') return rq.respond({ status: 404, body: '' })
    try {
      const f = path.join(PLUGIN, 'panel', u.pathname.replace(/^\//, ''))
      rq.respond({ status: 200, contentType: TYPES[path.extname(f)] || 'text/plain', body: readFileSync(f) })
    } catch {
      rq.respond({ status: 404, body: '' })
    }
  })
  const until = async (fn, label, ms = 20000) => {
    const end = Date.now() + ms
    while (Date.now() < end) {
      try {
        if (await fn()) return true
      } catch {}
      await sleep(50)
    }
    throw new Error('timed out: ' + label)
  }
  const shot = async (name) => {
    if (!SHOTS) return
    await sleep(300)
    await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
    console.log('saved', name)
  }
  const START = '.dialog .combo input'
  const listed = () => page.$$eval('body > .combo-list:not([hidden]) .combo-item .combo-value', (e) => e.map((x) => x.textContent))
  const listOpen = () => page.$$eval('.combo-list', (l) => l.some((e) => !e.hidden))
  const dialogOpen = () => page.$$eval('.overlay .dialog', (d) => d.length > 0)
  const value = () => page.$eval(START, (i) => i.value)
  const openDialog = async () => {
    await page.$eval('#side [title="New branch"]', (b) => b.click())
    await until(dialogOpen, 'the dialog')
  }
  const setName = async (name) => {
    await page.focus('.dialog input[type=text]')
    await page.keyboard.type(name)
  }
  const typeStart = async (text) => {
    await page.focus(START)
    await page.$eval(START, (i) => i.select())
    await page.keyboard.press('Backspace')
    if (text) await page.keyboard.type(text)
  }
  const pick = async (v) => {
    await until(async () => (await listed()).includes(v), 'listed: ' + v, 15000).catch(async (e) => { console.log('LISTED', (await listed()).join(), 'VALUE', await value(), await listOpen(), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 150)), await page.$$eval('.overlay', (o) => o.map((x) => x.textContent.slice(0, 60))), await page.$eval('.dialog input[type=text]', (i) => i.value)); throw e })
    await page.$$eval('body > .combo-list .combo-item', (els, v) => els.find((e) => e.querySelector('.combo-value').textContent === v).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })), v)
  }
  const create = async (name) => {
    await page.click('.dialog button[type=submit]')
    await until(() => !!git(repo, 'branch', '--list', name), 'branch ' + name)
    await until(async () => !(await dialogOpen()), 'dialog closed')
  }
  const at = (name) => git(repo, 'rev-parse', `refs/heads/${name}`)
  const upstream = (name) => {
    try {
      return git(repo, 'config', `branch.${name}.merge`)
    } catch {
      return ''
    }
  }

  await page.goto('http://gitx.test/tab.html', { waitUntil: 'domcontentloaded' })
  await until(() => page.$('#side [title="New branch"]'), 'the sidebar')
  await until(() => page.$$eval('.commit-row', (r) => r.length >= 3), 'the graph')

  // 1. opening: quick with 2,500 refs; the list is cut at 200 and says how many more
  let t0 = Date.now()
  await openDialog()
  const openMs = Date.now() - t0
  await setName('from-branch-v1')
  t0 = Date.now()
  await page.focus(START)
  await until(async () => (await listed()).length > 0, 'the list on focus')
  const focusMs = Date.now() - t0
  const all = await listed()
  const moreText = await page.$$eval('body > .combo-list .combo-empty', (e) => e.map((x) => x.textContent).join())
  ok(all.length === 200 && all[0] === 'HEAD', 'focus lists 200 starts, HEAD first', all.length)
  ok(new RegExp(`^${2507 - 200} more`).test(moreText), 'the list says how many more it does not show (2,507 starts)', moreText)
  // typing narrows quickly
  const keyMs = []
  for (const ch of 'b199') {
    t0 = Date.now()
    await page.keyboard.type(ch)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())))
    keyMs.push(Date.now() - t0)
  }
  const narrowed = await listed()
  ok(narrowed.length === 10 && narrowed.every((v) => v.includes('b199')), 'typing narrows the list', narrowed.join())
  console.log(`MEASURE open ${openMs} ms, list on focus ${focusMs} ms, per key ${keyMs.join('/')} ms (2,000 branches, 500 tags)`)
  ok(openMs < 1500 && focusMs < 1000 && Math.max(...keyMs) < 400, 'opening and typing stay quick', JSON.stringify({ openMs, focusMs, keyMs }))
  // a branch with the name of a tag: the branch's commit
  await typeStart('v1')
  const v1s = await listed()
  ok(v1s.includes('heads/v1') && v1s.includes('tags/v1') && !v1s.includes('v1'), 'a branch and a tag that share v1 are listed as heads/v1 and tags/v1', v1s.join())
  await pick('heads/v1')
  ok((await value()) === 'heads/v1' && !(await listOpen()), 'a pick fills the field and closes the list')
  await create('from-branch-v1')
  ok(at('from-branch-v1') === c1, 'heads/v1: the branch, not the tag of that name', at('from-branch-v1'))

  // 2. the tag of that name, an annotated tag, a remote branch, a typed hash, HEAD
  const cases = [
    ['from-tag-v1', 'tags/v', 'tags/v1', c2, ''],
    ['from-rel', 'rel-', 'rel-2', c3, ''],
    ['from-remote', 'feature/rem', 'origin/feature/remote', c2, 'refs/heads/feature/remote'],
    ['from-head', '', 'HEAD', null, ''] // HEAD: wherever the last switch left it
  ]
  for (let [name, q, v, want, up] of cases) {
    await openDialog()
    await setName(name)
    await typeStart(q)
    if (!q) await page.keyboard.press('ArrowDown')
    await pick(v)
    if (name === 'from-tag-v1') await shot('after-choice-1500')
    want ??= git(repo, 'rev-parse', 'HEAD')
    await create(name)
    ok(at(name) === want, `${v}: starts at its commit`, at(name))
    ok(upstream(name) === up, `${v}: upstream ${up || 'none'}`, upstream(name))
  }
  // typed as before: the same as picked
  await openDialog()
  await setName('typed-remote')
  await typeStart('origin/feature/remote')
  await create('typed-remote')
  ok(at('typed-remote') === c2 && upstream('typed-remote') === 'refs/heads/feature/remote', 'typing origin/feature/remote: same commit and upstream as picking it')
  await openDialog()
  await setName('typed-hash')
  await typeStart(c3.slice(0, 9))
  ok(!(await listOpen()), 'a hash matches nothing: the list closes')
  await create('typed-hash')
  ok(at('typed-hash') === c3, 'a typed hash', at('typed-hash'))

  // 3. keyboard: arrows, Enter picks and does not create, Esc closes the list then the dialog
  await openDialog()
  await setName('kbd')
  await typeStart('tags/v')
  await until(async () => (await listed()).length > 0, 'list')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowUp')
  const active = await page.$eval('body > .combo-list .combo-item.active .combo-value', (e) => e.textContent)
  await page.keyboard.press('Enter')
  await sleep(300)
  ok((await value()) === active && (await dialogOpen()) && !git(repo, 'branch', '--list', 'kbd'), 'Enter picks the active item and does not create the branch', active)
  await page.keyboard.press('ArrowDown')
  await until(listOpen, 'ArrowDown opens the list')
  await shot('open-list-1500')
  await page.keyboard.press('Escape')
  ok(!(await listOpen()) && (await dialogOpen()), 'Esc closes the list, the dialog stays')
  await page.keyboard.press('Escape')
  await until(async () => !(await dialogOpen()), 'the second Esc closes the dialog')
  ok(true, 'the second Esc closes the dialog')

  // 4. opened from a commit's menu: its hash stays, the list does not open, the buttons show
  await until(() => page.$$eval('.commit-row', (rs) => rs.some((r) => r.textContent.includes('two') && !r.closest('[inert]'))), 'commit rows ready')
  for (const r of await page.$$('.commit-row')) if ((await r.evaluate((x) => x.textContent)).includes('two')) {
    await r.click({ button: 'right' })
    break
  }
  await until(() => page.$('.menu'), 'commit menu')
  await page.$$eval('.menu button, .menu .menu-item, .menu [role=menuitem]', (els) => els.find((e) => /Create branch here|New branch/.test(e.textContent)).click())
  await until(dialogOpen, 'dialog from the commit')
  await sleep(300)
  ok((await value()).startsWith(c2.slice(0, 7)) || (await value()) === c2, 'from a commit: Start from holds its hash', await value())
  ok(!(await listOpen()), 'from a commit: the list does not open by itself')
  const btnVisible = await page.$eval('.dialog button[type=submit]', (b) => { const r = b.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b || b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) })
  ok(btnVisible, 'from a commit: the buttons are not covered')
  await setName('from-commit')
  await create('from-commit')
  ok(at('from-commit') === c2, 'from a commit: that commit', at('from-commit'))

  // 5. slow refs: the dialog opens at once, typing stays, the list fills in later
  refsMode = { delay: 2500 }
  git(repo, 'branch', 'marker-1') // the refs changed: the panel reads them again
  refsAsked = 0
  await page.$eval('[title="Refresh"]', (b) => b.click())
  await until(async () => refsAsked > 0 || (await page.$eval('[title="Refresh"]', (b) => b.click()), await sleep(700), refsAsked > 0), 'the refs read again')
  await until(() => page.$eval('.branch-chip', (b) => b.getAttribute('aria-disabled') === 'true'), 'the panel waits for the refs (actions on refs off)')
  t0 = Date.now()
  await openDialog()
  const slowOpen = Date.now() - t0
  ok(slowOpen < 1000, 'slow refs: the dialog opens at once', slowOpen + ' ms')
  await setName('while-slow')
  await page.focus(START)
  await until(async () => (await listed()).length > 0, 'list')
  ok((await listed()).join() === 'HEAD', 'slow refs: at first the list has HEAD only', (await listed()).slice(0, 5).join())
  await page.keyboard.type('bulk/b000')
  await until(async () => (await listed()).includes('bulk/b0001'), 'the list fills in later', 15000).catch(async (e) => { console.log('LISTED', (await listed()).join(), 'VALUE', await value(), await listOpen(), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))); throw e })
  ok((await value()) === 'bulk/b000' && (await page.evaluate(() => document.activeElement?.closest('.combo') != null)), 'slow refs: the typed text and the focus stay')
  const name = await page.$eval('.dialog input[type=text]', (i) => i.value)
  ok(name === 'while-slow', 'slow refs: the name stays', name)
  await page.keyboard.type('1') // exact: the list closes by itself
  await create('while-slow')
  ok(at('while-slow') === c1, 'slow refs: created from the typed branch')

  await until(() => page.$eval('.branch-chip', (b) => b.getAttribute('aria-disabled') !== 'true'), 'the refs read after the slow part')
  // 5b. the refs arrive after a choice: the list stays shut, Create works, the choice stays (Enter and a click)
  for (const how of ['enter', 'click']) {
    refsMode = { delay: 2500 }
    git(repo, 'branch', `marker-late-${how}`)
    refsAsked = 0
    await page.$eval('[title="Refresh"]', (b) => b.click())
    await until(async () => refsAsked > 0 || (await page.$eval('[title="Refresh"]', (b) => b.click()), await sleep(700), refsAsked > 0), 'the refs read again')
    await until(() => page.$eval('.branch-chip', (b) => b.getAttribute('aria-disabled') === 'true'), 'the panel waits for the refs (actions on refs off)')
    await openDialog()
    await setName(`late-${how}`)
    await page.focus(START)
    await page.keyboard.press('ArrowDown')
    if (how === 'enter') await until(async () => (await listed()).length > 0, 'list'), await page.keyboard.press('Enter')
    else await pick('HEAD')
    await until(() => page.$eval('.branch-chip', (b) => b.getAttribute('aria-disabled') !== 'true'), 'the late refs')
    await sleep(500)
    ok(!(await listOpen()) && (await value()) === 'HEAD', `late refs after a choice (${how}): the list stays shut, HEAD kept`, `${await listOpen()} ${await value()}`)
    refsMode = null
    await page.click('.dialog button[type=submit]')
    await until(() => !!git(repo, 'branch', '--list', `late-${how}`), `branch late-${how}`, 5000).catch(() => {})
    ok(!!git(repo, 'branch', '--list', `late-${how}`) && at(`late-${how}`) === git(repo, 'rev-parse', 'HEAD'), `late refs after a choice (${how}): Create makes the branch at HEAD`)
    if (await dialogOpen()) await page.keyboard.press('Escape'), await page.keyboard.press('Escape'), await page.keyboard.press('Escape')
    await until(async () => !(await dialogOpen()), 'dialog closed')
  }

  // 6. failing refs (read while the dialog is open, then refused): HEAD only, a typed ref still works
  refsMode = { delay: 1000, fail: true }
  git(repo, 'branch', 'marker-2')
  refsAsked = 0
  await page.$eval('[title="Refresh"]', (b) => b.click())
  await until(async () => refsAsked > 0 || (await page.$eval('[title="Refresh"]', (b) => b.click()), await sleep(700), refsAsked > 0), 'the refs read again')
  await until(() => page.$eval('.branch-chip', (b) => b.getAttribute('aria-disabled') === 'true'), 'the panel waits for the refs (actions on refs off)')
  await openDialog()
  await setName('while-failing')
  await page.focus(START)
  await until(async () => (await listed()).length > 0, 'list')
  await sleep(2500)
  ok((await listed()).join() === 'HEAD' && (await dialogOpen()), 'failing refs: the dialog stays, the list has HEAD', (await listed()).slice(0, 5).join())
  await page.keyboard.type('rel-2')
  await create('while-failing')
  ok(at('while-failing') === c3, 'failing refs: a typed tag still works')
  refsMode = null
  await page.$eval('[title="Refresh"]', (b) => b.click())
  await sleep(800)

  // 7. phone: the list and the buttons usable, nothing cut off
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await sleep(600)
  await until(() => page.$('#side [title="New branch"]'), 'sidebar on the phone').catch(() => {})
  if (await page.$('#side [title="New branch"]')) {
    await openDialog()
    await setName('phone')
    await page.focus(START)
    await until(async () => (await listed()).length > 0, 'list on the phone')
    const fit = await page.evaluate(() => {
      const l = document.querySelector('body > .combo-list').getBoundingClientRect()
      const d = document.querySelector('.dialog').getBoundingClientRect()
      return { list: [l.left, l.right, l.top, l.bottom], dialog: [d.left, d.right], w: innerWidth, h: innerHeight }
    })
    ok(fit.list[0] >= 0 && fit.list[1] <= fit.w && fit.list[2] >= 0 && fit.list[3] <= fit.h && fit.dialog[0] >= 0 && fit.dialog[1] <= fit.w, 'phone: the list and the dialog fit the screen', JSON.stringify(fit))
    await shot('open-list-390')
    await typeStart('tags/v')
    await pick('tags/v1')
    const btn = await page.$eval('.dialog button[type=submit]', (b) => { const r = b.getBoundingClientRect(); return { in: r.bottom <= innerHeight && r.right <= innerWidth && r.left >= 0, top: b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) } })
    ok(btn.in && btn.top, 'phone: after a pick the Create button is on screen and not covered', JSON.stringify(btn))
    await shot('after-choice-390')
    await create('phone')
    ok(at('phone') === c2, 'phone: created from the picked tag')
  } else ok(false, 'phone: no New branch button in the sidebar')

  ok(!errors.length, 'no page errors', errors.join(' | '))
} catch (e) {
  results.push([false, 'run'])
  console.log('FAIL', e.stack)
} finally {
  await browser?.close()
  await sleep(500) // a Git process the worker started may still hold the folder for a moment
  try {
    rmSync(W, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  } catch (e) {
    console.log('note: the test folder is left behind:', e.code)
  }
}
const failed = results.filter(([p]) => !p).length
console.log(failed ? `${failed} failed` : `all ${results.length} passed`)
process.exit(failed ? 1 : 0)
