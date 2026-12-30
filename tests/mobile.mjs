// Phone check: the single-file page (panel/graph.html) as Orca's web client loads it: one sandboxed
// document with no origin (here a data: URL, so storage is unavailable and nothing else can be
// fetched), at iPhone size with touch. Wired to the real worker on a throwaway repository.
//   node mobile.mjs <plugin folder> <screenshot folder>
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'
import { pathWithoutForgeClis } from './no-forge-cli.mjs'

const PLUGIN = process.argv[2]
const SHOTS = process.argv[3]
mkdirSync(SHOTS, { recursive: true })
// Chrome where each OS puts it (or CHROME=/path/to/chrome)
const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'

const root = mkdtempSync(path.join(tmpdir(), 'gitx-mobile-'))
process.env.GIT_CONFIG_GLOBAL = path.join(root, 'global.gitconfig') // never the person's real config
writeFileSync(process.env.GIT_CONFIG_GLOBAL, '[user]\n\tname = Phone Tester\n\temail = phone@e2e.test\n')
process.env.GIT_CONFIG_NOSYSTEM = '1' // nor the machine's system config
// Hide gh/glab: the test must never reach the person's real GitHub/GitLab accounts.
process.env.PATH = pathWithoutForgeClis()
process.env.GITX_NO_BROWSER = '1'
let browser = null
const results = []
try {
const repo = path.join(root, 'app')
const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim()
execFileSync('git', ['init', '-q', '-b', 'main', repo])
for (let i = 1; i <= 6; i++) {
  writeFileSync(path.join(repo, `f${i}.txt`), `${i}\n`)
  g('add', '.')
  g('commit', '-qm', `Commit number ${i}`)
}
g('switch', '-qc', 'feature')
writeFileSync(path.join(repo, 'feat.txt'), 'x\n')
g('add', '.')
g('commit', '-qm', 'Feature commit')
g('switch', '-q', 'main')
writeFileSync(path.join(repo, 'f1.txt'), 'changed\n')
const REPO = repo.replace(/\\/g, '/')

process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url)) // never the person's real Orca, gh or glab
process.env.FAKE_ORCA_HOSTS = '[]'
const { default: activateRaw, signTab } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
const activate = (o) => activateRaw(frozenOrca(o))
const handlers = {}
handlers['test.sign'] = async (d) => ({ ...d, sig: await signTab(d) }) // the tab file as the worker writes it: signed
activate({
  api: { major: 1, minor: 3 },
  log() {},
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  commands: { register: () => ({}) },
  events: { on: () => ({}) },
  host: { has: (m) => m === 'settings.get', call: async () => ({ settings: {} }) }
})

browser = await puppeteer.launch({ executablePath: CHROME, headless: true })
const page = await browser.newPage()
await page.emulate({
  viewport: { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
})
const errors = []
const extraRequests = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
page.on('request', (r) => !r.url().startsWith('data:') && !r.url().endsWith('/panel/graph.html') && extraRequests.push(r.url())) // the page itself is opened from its file
await page.exposeFunction('__orcaRequest', async (name, input) => {
  try {
    return { out: await handlers[name](input) }
  } catch (e) {
    return { error: e.message }
  }
})
await page.evaluateOnNewDocument((repoPath) => {
  window.orca = Object.freeze({
    api: { major: 1, minor: 3 },
    plugin: {
      request: async (n, i) => {
        const r = await window.__orcaRequest(n, i ?? null)
        if (r.error) throw new Error(r.error)
        return r.out
      }
    },
    document: { get: async () => ({ version: 1, content: { kind: 'text', text: JSON.stringify((await window.__orcaRequest('test.sign', { repo: repoPath })).out) } }), onDidChange() {} },
    host: { has: () => false, call: async () => ({}) },
    on: () => ({ dispose() {} })
  })
}, REPO)

// the page passed 2 MB as base64 (Chrome's limit for a data: address), so it is opened from its file
await page.goto(pathToFileURL(path.join(PLUGIN, 'panel/graph.html')).href, { waitUntil: 'domcontentloaded' })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, label, ms = 10000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      const v = await fn()
      if (v) return v
    } catch {}
    await sleep(50)
  }
  throw new Error('timed out: ' + label)
}
/** wait until the element's transitions and animations have finished */
const settled = (sel) => until(() => page.$eval(sel, (el) => el.getAnimations().length === 0), `${sel} settled`)
const shot = (n) => page.screenshot({ path: path.join(SHOTS, n + '.png') })
async function step(name, fn) {
  try {
    await fn()
    results.push(['PASS', name])
  } catch (e) {
    results.push(['FAIL', name, e.message])
    await shot('FAIL-mobile-' + name.replace(/\W+/g, '_')).catch(() => {})
  }
}

await step('graph renders on a phone, no sideways scrolling', async () => {
  await until(() => page.$$eval('.commit-row', (r) => r.length >= 7), 'rows')
  if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) throw new Error('the page scrolls sideways')
  await shot('mobile-01-graph')
})

await step('the ☰ button opens the branch drawer; the backdrop closes it', async () => {
  await page.tap('#sideToggle')
  await until(() => page.evaluate(() => document.body.classList.contains('side-open')), 'drawer open')
  await settled('#side') // slid in
  await shot('mobile-02-drawer')
  await page.touchscreen.tap(380, 400) // the dimmed strip right of the drawer
  await until(() => page.evaluate(() => !document.body.classList.contains('side-open')), 'drawer closed')
  await settled('#side') // slid away
})

await step('long-press on a commit opens its menu, on screen', async () => {
  const box = await page.$eval('.commit-row:nth-child(3)', (r) => {
    const b = r.getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  })
  const cdp = await page.createCDPSession()
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] })
  await sleep(700)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await until(() => page.$('.menu'), 'menu')
  const inView = await page.$eval('.menu', (m) => {
    const b = m.getBoundingClientRect()
    return b.left >= 0 && b.right <= window.innerWidth + 1
  })
  if (!inView) throw new Error('menu is off screen')
  await shot('mobile-03-menu')
  await page.keyboard.press('Escape')
  await page.evaluate(() => document.querySelectorAll('.menu').forEach((m) => m.remove()))
})

await step('stage and commit a change from the phone', async () => {
  await page.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.textContent.includes('Commit')).click())
  await until(() => page.$('.commit-box textarea'), 'commit view')
  await until(() => page.evaluate(() => !!document.querySelector('.view [title="Stage"]')), 'stage button visible')
  await page.evaluate(() => document.querySelector('.view [title="Stage"]').click())
  await until(() => page.$('#main [data-path="f1.txt"][data-staged="1"]'), 'staged')
  // found and written in one go: staging redraws the view, and a box found a moment earlier may be gone
  await page.evaluate(() => {
    const t = document.querySelector('.commit-box textarea')
    t.value = 'Commit from phone'
    t.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await shot('mobile-04-commit')
  // press Commit (again if the first press landed while the view was redrawing)
  for (let i = 0; i < 4 && g('log', '-1', '--format=%s') !== 'Commit from phone'; i++) {
    await page.$eval('.commit-box .split .btn:first-child', (b) => b.click()).catch(() => {})
    await until(() => g('log', '-1', '--format=%s') === 'Commit from phone', 'committed', 4000).catch(() => {})
  }
  if (g('log', '-1', '--format=%s') !== 'Commit from phone') throw new Error('not committed: ' + (await page.evaluate(() => JSON.stringify({ button: document.querySelector('.commit-box .split .btn')?.outerHTML.replace(/<svg.*?<\/svg>/g, ''), message: document.querySelector('.commit-box textarea')?.value, said: document.querySelector('#toasts')?.textContent, dialog: document.querySelector('.dialog')?.textContent }))))
})

await step('every tab fits the phone: no sideways scroll, nothing cut off', async () => {
  const tabs = await page.$$eval('.tab', (t) => t.map((x) => x.textContent.replace(/\d+$/, '').trim()))
  const problems = []
  for (const name of tabs) {
    await page.evaluate((n) => [...document.querySelectorAll('.tab')].find((t) => t.textContent.replace(/\d+$/, '').trim() === n).click(), name)
    await sleep(500)
    const r = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth > window.innerWidth + 1
      // past the edge is fine inside a strip that scrolls sideways (tabs, filters)
      const inScroller = (e) => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth) return true } return false }
      // interactive things narrower than a finger, or pushed off the right edge
      const small = [...document.querySelectorAll('#main button, #main select, #main input:not([type=checkbox]):not([type=radio])')]
        .filter((e) => e.offsetParent && getComputedStyle(e).visibility !== 'hidden')
        .map((e) => [e, e.getBoundingClientRect()])
        .filter(([e, b]) => b.width > 0 && (b.height < 32 || (b.right > window.innerWidth + 1 && !inScroller(e))))
        .map(([e, b]) => `${e.tagName.toLowerCase()}.${(e.className || '').toString().split(' ')[0]} "${(e.textContent || e.title || '').trim().slice(0, 18)}" ${Math.round(b.width)}x${Math.round(b.height)}${b.right > window.innerWidth + 1 ? ' OFF-SCREEN' : ''}`)
      return { wide, small: [...new Set(small)].slice(0, 12) }
    })
    if (r.wide) problems.push(`${name}: page scrolls sideways`)
    if (r.small.length) problems.push(`${name}: ${r.small.join(', ')}`)
    await shot('mobile-tab-' + name.replace(/\W+/g, '_'))
  }
  if (problems.length) throw new Error(problems.join('\n      '))
})

await step('toolbar on one row and tabs on at most two, all in view without swiping, every button reached by keyboard', async () => {
  // round 6: the toolbar is one row and the tabs at most two, everything in view without swiping
  await page.evaluate(() => [...document.querySelectorAll('.tab')][0].click())
  await sleep(500)
  const rows = await page.evaluate(() => {
    const vis = (b) => b.getBoundingClientRect().width > 0
    const tops = (sel) => [...new Set([...document.querySelectorAll(sel)].filter(vis).map((b) => Math.round(b.getBoundingClientRect().top)))]
    const outside = [...document.querySelectorAll('#toolbar > button, #tabs .tab')].filter(vis).filter((b) => { const r = b.getBoundingClientRect(); return r.left < -0.5 || r.right > innerWidth + 0.5 }).map((b) => b.textContent.trim() || b.getAttribute('aria-label'))
    const small = [...document.querySelectorAll('#toolbar > button, #tabs .tab')].filter(vis).filter((b) => { const r = b.getBoundingClientRect(); return r.height < 40 || r.width < 40 }).map((b) => b.textContent.trim() || b.getAttribute('aria-label'))
    const tb = document.querySelector('#toolbar').getBoundingClientRect()
    const push = document.querySelector('#toolbar [data-op="push"]').getBoundingClientRect()
    return { outside, toolbar: tops('#toolbar > button'), tabs: tops('#tabs .tab'), small, pushShown: push.left >= tb.left - 1 && push.right <= tb.right + 1, mainTop: document.querySelector('main').getBoundingClientRect().top, h: innerHeight }
  })
  if (rows.toolbar.length !== 1) throw new Error('toolbar is on ' + rows.toolbar.length + ' rows')
  if (rows.tabs.length > 2) throw new Error('tabs are on ' + rows.tabs.length + ' rows')
  if (rows.outside.length) throw new Error('outside the screen: ' + rows.outside.join(', '))
  if (rows.small.length) throw new Error('smaller than 40px: ' + rows.small.join(', '))
  if (!rows.pushShown) throw new Error('Push is not visible without scrolling')
  if (rows.mainTop > rows.h / 3) throw new Error('content starts at ' + Math.round(rows.mainTop) + 'px, below the top third')
  // keyboard: Tab through every toolbar button and into the tab list (one stop, as a tab list should be);
  // each one is fully in view when focused. Then the arrow keys walk every tab.
  const want = await page.evaluate(() => [...document.querySelectorAll('#toolbar > button:not(:disabled)')].filter((b) => b.getBoundingClientRect().width > 0).length + 1) // a disabled button takes no focus
  await page.evaluate(() => document.querySelector('#toolbar > button').focus())
  const seen = new Set()
  const hidden = []
  for (let i = 0; i < 40 && seen.size < want; i++) {
    const r = await page.evaluate(async () => {
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
      const e = document.activeElement
      const box = e && e.closest('#toolbar, #tabs')
      if (!box) return null
      const a = e.getBoundingClientRect(), b = box.getBoundingClientRect()
      return { id: box.id + [...box.children].indexOf(e), label: e.textContent.trim() || e.getAttribute('aria-label'), inView: a.left >= b.left - 1 && a.right <= b.right + 1 }
    })
    if (r) { seen.add(r.id); if (!r.inView) hidden.push(r.label) }
    await page.keyboard.press('Tab')
  }
  if (seen.size < want) throw new Error('keyboard reached ' + seen.size + ' of ' + want + ' toolbar buttons and tabs')
  if (hidden.length) throw new Error('focused but out of view: ' + hidden.join(', '))
  const nTabs = await page.evaluate(() => (document.querySelector('#tabs .tab.active').focus(), document.querySelectorAll('#tabs .tab').length))
  const walked = new Set()
  for (let i = 0; i < nTabs; i++) {
    const r = await page.evaluate(async () => { await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))); const e = document.activeElement, b = document.querySelector('#tabs').getBoundingClientRect(), a = e.getBoundingClientRect(); return { label: e.textContent.trim(), tab: e.getAttribute('role') === 'tab' && e.getAttribute('aria-selected') === 'true', inView: a.left >= b.left - 1 && a.right <= b.right + 1 } })
    if (!r.tab) throw new Error('arrow keys left the tab list or the focused tab is not selected: ' + r.label)
    if (!r.inView) throw new Error('tab focused by arrow key but out of view: ' + r.label)
    walked.add(r.label)
    await page.keyboard.press('ArrowRight')
    await sleep(150)
  }
  if (walked.size < nTabs) throw new Error('arrow keys reached ' + walked.size + ' of ' + nTabs + ' tabs')
  // nothing scrolls sideways any more: everything fits
  if (await page.$eval('#toolbar', (t) => t.scrollWidth > t.clientWidth + 1)) throw new Error('the toolbar still scrolls sideways')
  // the chosen tab scrolls into view: the last tab, then the first again
  for (const which of ['last', 'first']) {
    await page.evaluate((w) => { const t = [...document.querySelectorAll('#tabs .tab')]; (w === 'last' ? t[t.length - 1] : t[0]).click() }, which)
    await until(() => page.evaluate(() => { const a = document.querySelector('#tabs .tab.active').getBoundingClientRect(), b = document.querySelector('#tabs').getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1 }), which + ' tab in view')
  }
  await shot('mobile-05-one-row')
})

await step('no other files requested (works as one document in the web client)', async () => {
  if (extraRequests.length) throw new Error(extraRequests.slice(0, 3).join(', '))
})

await step('no page errors', async () => {
  if (errors.length) throw new Error(errors.slice(0, 3).join(' | '))
})

} catch (e) {
  results.push(['FAIL', 'setup', e.message])
} finally {
  // close Chrome and delete the throwaway repository even when a step throws outside step()
  await browser?.close().catch(() => {})
  try {
    rmSync(root, { recursive: true, force: true })
  } catch {}
}
for (const r of results) console.log(r[0] + '  ' + r[1] + (r[2] ? '\n      ' + r[2] : ''))
console.log(`\n${results.filter((r) => r[0] === 'PASS').length}/${results.length} passed`)
process.exit(results.length && results.every((r) => r[0] === 'PASS') ? 0 : 1)
