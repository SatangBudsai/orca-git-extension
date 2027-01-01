// "Open Changes diffs in their own tabs" (issue #28, PR #29): with the setting on, a click on a file in
// Changes opens its diff in its own Orca tab through Detach (tab.detach); the default keeps the inline preview.
// The real pages (panel/graph.html, panel/sidebar.html) in headless Chrome, wired to the real worker in this Node
// process, with a stand-in Orca host and the fake Orca CLI (tests/fake-orca.mjs). Never the person's Orca.
// What the fake CLI cannot show: that Orca itself brings an open tab to the front. The test checks what the plugin
// does for that: the same file is opened again with --focus, and no second file is written.
//   node diff-tabs.mjs <plugin folder>
import './run-cleanup.mjs' // round 9j: its own temporary folders go also on a stop or crash
import { frozenActivate, frozenOrca } from './frozen-orca.mjs'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'

const PLUGIN = path.resolve(process.argv[2] || '..')
const CHROME = process.env.CHROME || { win32: 'C:/Program Files/Google/Chrome/Application/chrome.exe', darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' }[process.platform] || '/usr/bin/google-chrome'

const root = mkdtempSync(path.join(tmpdir(), 'gitx-difftabs-'))
const GLOBAL_CFG = path.join(root, 'global.gitconfig')
writeFileSync(GLOBAL_CFG, '[user]\n\tname = Tester\n\temail = t@difftabs.test\n[init]\n\tdefaultBranch = main\n')
process.env.GIT_CONFIG_GLOBAL = GLOBAL_CFG
process.env.GIT_CONFIG_NOSYSTEM = '1'
process.env.GIT_CONTROL_ORCA_BIN = fileURLToPath(new URL('./fake-orca.mjs', import.meta.url))
const ORCA_LOG = path.join(root, 'orca.log')
writeFileSync(ORCA_LOG, '')
process.env.FAKE_ORCA_LOG = ORCA_LOG
const OPEN_FAIL = path.join(root, 'open-fail')
const OPEN_DELAY = path.join(root, 'open-delay')
process.env.FAKE_ORCA_OPEN_FAIL = OPEN_FAIL
process.env.FAKE_ORCA_OPEN_DELAY = OPEN_DELAY
process.env.GITX_NO_BROWSER = '1'
const SETTINGS = {}
let settingsFail = false

let fails = 0
let passes = 0
const ok = (c, n, x = '') => (c ? passes++ : fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn, label, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      const v = await fn()
      if (v) return v
    } catch {}
    await sleep(100)
  }
  throw new Error(`timed out: ${label}`)
}
const opens = () => readFileSync(ORCA_LOG, 'utf8').split('\n').filter((l) => l.startsWith('file open'))

let browser = null
try {
  // ---------- fixture: every kind of change, and a conflict ----------
  const repo = path.join(root, 'app')
  const g = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  execFileSync('git', ['init', '-q', repo])
  const write = (f, t) => writeFileSync(path.join(repo, f), t)
  for (const f of ['a.txt', 'both.txt', 'gone.txt', 'old.txt', 'c.txt', 's.txt']) write(f, `${f}\none\ntwo\n`)
  g('add', '.')
  g('commit', '-qm', 'Initial commit')
  g('switch', '-qc', 'other')
  write('c.txt', 'theirs\n')
  g('commit', '-qam', 'Theirs')
  g('switch', '-q', 'main')
  write('c.txt', 'ours\n')
  g('commit', '-qam', 'Ours')
  try {
    g('merge', '-q', 'other')
  } catch {}
  write('s.txt', 's.txt\nstaged\n')
  g('add', 's.txt')
  write('both.txt', 'both.txt\nstaged\n')
  g('add', 'both.txt')
  write('both.txt', 'both.txt\nstaged\nand unstaged\n')
  g('mv', 'old.txt', 'renamed.txt')
  rmSync(path.join(repo, 'gone.txt'))
  write('n.txt', 'new file\n')
  write('a.txt', 'a.txt\nONE\ntwo\n')
  const REPO = repo.replace(/\\/g, '/')
  const tabFiles = () => (existsSync(path.join(repo, '.git-control')) ? readdirSync(path.join(repo, '.git-control')).filter((f) => f.endsWith('.gitgraph')) : [])

  // ---------- the worker, with a stand-in Orca host ----------
  const { default: activateRaw } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
  const activate = (o) => activateRaw(frozenOrca(o))
  const handlers = {}
  activate({
    api: { major: 1, minor: 3 },
    log() {},
    panels: { handle: (n, f) => (handlers[n] = f), post() {} },
    commands: { register: () => ({ dispose() {} }) },
    events: { on: () => ({ dispose() {} }) },
    host: {
      has: (m) => ['settings.get', 'settings.set', 'workspace.readContext', 'workspace.list'].includes(m),
      call: async (m) => {
        if (m === 'settings.get') {
          if (settingsFail) throw new Error('settings not readable')
          return { settings: { ...SETTINGS } }
        }
        if (m === 'workspace.readContext') return null
        if (m === 'workspace.list') return { workspaces: [], truncated: false }
        return {}
      }
    }
  })

  // ---------- the worker's answer for the setting ----------
  {
    const mode = async () => (handlers['ui.changesDiffInTab'] ? (await handlers['ui.changesDiffInTab']({}))?.on : undefined)
    ok((await mode()) === false, 'the setting is off by default', String(await mode()))
    SETTINGS.openChangesDiffInTab = true
    ok((await mode()) === true, 'the setting reads on when chosen', String(await mode()))
    SETTINGS.openChangesDiffInTab = 'yes'
    ok((await mode()) === false, 'a value other than true reads as off', String(await mode()))
    settingsFail = true
    SETTINGS.openChangesDiffInTab = true
    ok((await mode()) === false, 'settings that cannot be read give off', String(await mode()))
    settingsFail = false
    delete SETTINGS.openChangesDiffInTab
    const manifest = JSON.parse(readFileSync(path.join(PLUGIN, 'orca-plugin.json'), 'utf8'))
    const s = manifest.contributes.settings.find((x) => x.key === 'openChangesDiffInTab')
    ok(s && s.type === 'boolean' && s.default === false, 'the setting is declared, off by default', JSON.stringify(s))
    ok(!!s && s.description.includes('.git-control/'), 'the setting says it creates files in .git-control/', s?.description)
  }

  browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--window-size=1300,900'] })
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
  async function openPage({ file = 'graph.html', shell = true, width = 1300, height = 900, stubs = {}, sidebar = false, doc = null } = {}) {
    const page = await browser.newPage()
    await page.setViewport({ width, height })
    const errors = []
    const stub = new Map(Object.entries(stubs))
    const calls = []
    page.on('pageerror', (e) => errors.push(String(e)))
    await page.exposeFunction('__orcaRequest', async (name, input) => {
      const n = name === 'git' ? `git:${input?.op}` : name
      calls.push({ n, input })
      // DT_SLOW="git:status=1500,git:conflicts=900": slows the named replies, to find what a slow runner reorders
      const slow = Object.fromEntries((process.env.DT_SLOW || '').split(',').filter(Boolean).map((x) => x.split('=')))
      if (slow[n] || slow['*']) await sleep(+(slow[n] || slow['*']))
      try {
        return { out: stub.has(n) ? await stub.get(n)(input) : await handlers[name](input) }
      } catch (e) {
        return { error: e.message, code: e.code }
      }
    })
    await page.evaluateOnNewDocument(
      (shell, repoPath, docText, sidebar) => {
        localStorage.setItem('gitx.tab', JSON.stringify('changes'))
        if (sidebar) localStorage.setItem('gitx.pinnedRepo', JSON.stringify(repoPath))
        window.orca = Object.freeze({
          api: { major: 1, minor: 3 },
          locale: 'en',
          plugin: {
            request: async (name, input) => {
              const r = await window.__orcaRequest(name, input ?? null)
              if (r.error) throw Object.assign(new Error(r.error), { code: r.code || 'action_failed' })
              return r.out
            }
          },
          ...(sidebar ? {} : { document: { get: async () => ({ version: 1, readOnly: false, content: { kind: 'text', text: docText } }), onDidChange() {} } }),
          ...(shell ? { shell: { openExternal: async () => ({}) } } : {}),
          host: { has: () => false, call: async () => ({}) },
          on: () => ({ dispose() {} })
        })
      },
      shell,
      REPO,
      doc,
      sidebar
    )
    await page.setRequestInterception(true)
    page.on('request', (req) => {
      const u = new URL(req.url())
      if (u.hostname !== 'gitx.test') return req.respond({ status: 404, body: '' })
      const f = path.join(PLUGIN, 'panel', u.pathname.replace(/^\//, ''))
      try {
        req.respond({ status: 200, contentType: TYPES[path.extname(f)] || 'text/plain', body: readFileSync(f) })
      } catch {
        req.respond({ status: 404, body: '' })
      }
    })
    await page.goto(`http://gitx.test/${file}`)
    // the full tab's own file names the repository (signed, as the worker writes it)
    return { page, errors, calls, stub }
  }
  const { signTab } = await import(pathToFileURL(path.join(PLUGIN, 'worker/main.mjs')).href)
  const fullDoc = { repo: REPO }
  const FULL_DOC = JSON.stringify({ ...fullDoc, sig: await signTab(fullDoc) })
  async function openFull(opts = {}) {
    const p = await openPage({ doc: FULL_DOC, ...opts })
    await until(() => p.page.evaluate(() => { const t = [...document.querySelectorAll('#tabs .tab')].find((x) => x.textContent.startsWith('Commit')); t?.click(); return !!t }), 'Commit tab', 15000)
    await until(() => p.page.$('#main .item[data-path="a.txt"]'), 'Changes list in the full tab', 15000)
    return p
  }
  async function openSide(opts = {}) {
    const p = await openPage({ file: 'sidebar.html', width: 420, height: 900, sidebar: true, ...opts })
    await until(() => p.page.$('#main .item[data-path="a.txt"]'), 'Changes list in the sidebar', 15000)
    return p
  }
  const row = (file, staged) => `#main .item[data-path="${file}"][data-staged="${staged ? 1 : 0}"]`
  const detaches = (calls) => calls.filter((c) => c.n === 'tab.detach').map((c) => c.input)
  const paneShows = (page, file) => page.evaluate((f) => (document.querySelector('#main .diff-pane .sheet-title')?.textContent || '') === f, file)
  const sheetShows = (page, file) => page.evaluate((f) => [...document.querySelectorAll('.sheet .sheet-title')].some((x) => x.textContent === f), file)
  const text = (page) => page.evaluate(() => document.body.innerText)

  // ---------- the default: the inline preview, as before ----------
  {
    const full = await openFull()
    await sleep(600)
    const clickFrom = full.calls.length
    await full.page.click(row('a.txt', false))
    await until(() => paneShows(full.page, 'a.txt'), 'inline pane').then(() => ok(true, 'default, full tab: a click shows the diff in the pane'), () => ok(false, 'default, full tab: a click shows the diff in the pane'))
    await sleep(400)
    ok(!detaches(full.calls).length, 'default, full tab: nothing is detached', JSON.stringify(detaches(full.calls)))
    const extra = full.calls.slice(clickFrom).filter((c) => c.n.startsWith('changes.') || c.n === 'tab.detach').map((c) => c.n)
    ok(!extra.length, 'default, full tab: a click asks for the diff and sends no tab or selection request', extra.join(', '))
    ok(!full.errors.length, 'default, full tab: no page errors', full.errors.join(' | '))
    await full.page.close()
    const side = await openSide()
    await side.page.click(row('a.txt', false))
    await until(() => sheetShows(side.page, 'a.txt'), 'inline sheet').then(() => ok(true, 'default, sidebar: a click shows the diff in a sheet'), () => ok(false, 'default, sidebar: a click shows the diff in a sheet'))
    ok(!detaches(side.calls).length, 'default, sidebar: nothing is detached')
    await side.page.close()
  }

  // ---------- "Open in a separate tab": every kind of change, from the full tab ----------
  SETTINGS.openChangesDiffInTab = true
  {
    const full = await openFull()
    const cases = [
      ['a.txt', false, 'worktree', 'modified'],
      ['s.txt', true, 'index', 'staged'],
      ['both.txt', true, 'index', 'staged side of a file changed both ways'],
      ['both.txt', false, 'worktree', 'unstaged side of a file changed both ways'],
      ['n.txt', false, 'worktree', 'untracked'],
      ['gone.txt', false, 'worktree', 'deleted'],
      ['renamed.txt', true, 'index', 'renamed']
    ]
    for (const [file, staged, kind, what] of cases) {
      const before = detaches(full.calls).length
      const o = opens().length
      await until(() => full.page.$(row(file, staged)), `row ${file}`)
      await full.page.click(row(file, staged))
      // a slow Orca answers late: wait for this file's own line, never "the last line" (CI once read the line before)
      await until(() => opens().slice(o).some((l) => l.includes(`${file} `)), `tab for ${file}`, 20000).catch(() => {})
      const sent = detaches(full.calls).slice(before)
      const mine = opens().slice(o).filter((l) => l.includes(`${file} `))
      const line = mine[0] || ''
      ok(sent.length === 1 && sent[0].sheet?.kind === kind && sent[0].sheet?.file === file && sent[0].repo === REPO && mine.length === 1 && line.includes(file), `tab setting, full tab, ${what} (${file}): one click opens its ${kind} diff in its own tab`, JSON.stringify(sent) + ' ' + line)
      await sleep(150)
      ok(!(await paneShows(full.page, file)), `tab setting, full tab, ${what}: the pane does not show it inline`)
    }
    // a conflicted file keeps its resolver
    const before = detaches(full.calls).length
    const callsBefore = full.calls.length
    await full.page.click(row('c.txt', false))
    await until(() => full.calls.slice(callsBefore).some((c) => /onflict/i.test(c.n)), 'resolver requests').catch(() => {})
    ok(detaches(full.calls).length === before && full.calls.slice(callsBefore).some((c) => /onflict/i.test(c.n)), 'tab setting: a conflicted file opens its resolver, not a tab', full.calls.slice(callsBefore).map((c) => c.n).join(', '))
    await full.page.keyboard.press('Escape')
    await sleep(300)
    // round 9t, part 5, E: the merge banner is one line while the resolver is open and grows back when it closes: click once it has
    for (let i = 0; i < 5 && (await full.page.evaluate(() => !!document.querySelector('.resolver, .cf-hub'))); i++) { await full.page.keyboard.press('Escape'); await sleep(400) }
    await until(() => full.page.evaluate(() => !document.querySelector('.resolver, .cf-hub')), 'resolver closed', 5000).catch(() => {})
    await sleep(300)

    // the same file again: the tab already open is brought back (same file, --focus), never a second one
    const filesBefore = tabFiles().length
    const o = opens().length
    await full.page.click(row('a.txt', false))
    await until(() => opens().slice(o).some((l) => l.includes('a.txt working ')), 'reopen', 20000).catch(() => {})
    const first = opens().find((l) => l.includes('a.txt working ')) || ''
    const again = opens().slice(o).filter((l) => l.includes('a.txt working '))
    ok(again.length === 1 && again[0] === first && tabFiles().length === filesBefore, 'a second click on the same file opens the same tab file again and writes no new one', `${opens().at(-1)} vs ${first}; ${filesBefore} -> ${tabFiles().length}`)

    // a double click, and quick repeated clicks, while Orca is slow: one Detach
    writeFileSync(OPEN_DELAY, '1200')
    let b = detaches(full.calls).length
    await full.page.click(row('n.txt', false), { clickCount: 2 })
    await full.page.click(row('n.txt', false))
    await full.page.click(row('n.txt', false))
    await sleep(2200)
    await until(() => opens().some((l) => l.includes('n.txt working ')), 'n.txt tab', 20000).catch(() => {})
    ok(detaches(full.calls).length - b === 1, 'a double click and quick repeats on one file send one Detach', String(detaches(full.calls).length - b))

    // quick clicks on different files: each opens its own file
    b = detaches(full.calls).length
    const o2 = opens().length
    await full.page.click(row('a.txt', false))
    await full.page.click(row('s.txt', true))
    await full.page.click(row('gone.txt', false))
    const theirs = (l) => ['a.txt working', 's.txt staged', 'gone.txt working'].some((n) => l.includes(n))
    await until(() => opens().slice(o2).filter(theirs).length >= 3, 'three tabs', 20000).catch(() => {})
    const three = detaches(full.calls).slice(b).map((d) => `${d.repo}|${d.sheet.kind}|${d.sheet.file}`)
    const lines = opens().slice(o2).filter(theirs)
    ok(JSON.stringify(three) === JSON.stringify([`${REPO}|worktree|a.txt`, `${REPO}|index|s.txt`, `${REPO}|worktree|gone.txt`]), 'quick clicks on three files send each file, in the selected repository', JSON.stringify(three))
    ok(lines.length === 3 && ['a.txt working', 's.txt staged', 'gone.txt working'].every((n) => lines.some((l) => l.includes(n))), 'each of the three quick clicks opens its own tab', lines.join(' | '))
    rmSync(OPEN_DELAY)

    // clicks that are not "open the diff" stay as they are
    for (const [key, what] of [['Control', 'Ctrl'], ['Shift', 'Shift']]) {
      const bb = detaches(full.calls).length
      await full.page.keyboard.down(key)
      await full.page.click(row('a.txt', false))
      await full.page.keyboard.up(key)
      await until(() => paneShows(full.page, 'a.txt'), `inline after ${what}-click`).catch(() => {})
      ok(detaches(full.calls).length === bb && (await paneShows(full.page, 'a.txt')), `a ${what}+click keeps the inline preview`)
      await full.page.evaluate(() => document.querySelector('#main .diff-pane .sheet-close')?.click())
      await sleep(200)
    }
    {
      const bb = detaches(full.calls).length
      await full.page.evaluate(() => document.querySelector('#main .diff-pane .sheet-close')?.click())
      await full.page.keyboard.down('Control')
      await full.page.click(row('a.txt', false))
      await full.page.keyboard.up('Control')
      await sleep(300)
      await full.page.keyboard.press('ArrowDown')
      await sleep(600)
      const shown = await full.page.evaluate(() => document.querySelector('#main .diff-pane .sheet-title')?.textContent)
      ok(detaches(full.calls).length === bb && shown && shown !== 'a.txt', 'the arrow keys move through the files with the inline preview, no tab', (detaches(full.calls).length - bb) + ' ' + (await full.page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80) + ' sel=' + document.querySelectorAll('#main .item.sel').length)))
    }
    {
      const bb = detaches(full.calls).length
      const cb = full.calls.length
      await full.page.evaluate((sel) => document.querySelector(sel).click(), `${row('n.txt', false)} .hover-actions button[aria-label^="Stage"]`)
      await until(() => full.calls.slice(cb).some((c) => c.n === 'git:stage'), 'stage request').catch(() => {})
      ok(detaches(full.calls).length === bb && full.calls.slice(cb).some((c) => c.n === 'git:stage'), 'the Stage button stages and opens no tab', full.calls.slice(cb).map((c) => c.n).join(', ') + ' | ' + (await full.page.evaluate(() => [...document.querySelectorAll('#main .item[data-path="n.txt"] button')].map((b) => b.getAttribute('aria-label') + '/' + b.title).join(','))))
      await until(() => g('status', '--porcelain', '--', 'n.txt').startsWith('A'), 'n.txt staged').catch(() => {})
      g('reset', '-q', 'n.txt')
    }
    {
      const bb = detaches(full.calls).length
      // the reset above redraws the list: right click the row as it is drawn once that is done
      await until(() => full.page.$(row('n.txt', false)), 'n.txt back under Changes').catch(() => {})
      if (process.env.DTDEBUG) await full.page.evaluate(() => { window.__tl = []; const t0 = performance.now(); new MutationObserver((ms) => { for (const m of ms) { for (const n of m.addedNodes) if (n.nodeType === 1 && (n.matches('.menu') || n.matches('.item'))) window.__tl.push(Math.round(performance.now() - t0) + ' +' + n.className.slice(0, 20)); for (const n of m.removedNodes) if (n.nodeType === 1 && (n.matches('.menu') || n.matches('.item'))) window.__tl.push(Math.round(performance.now() - t0) + ' -' + n.className.slice(0, 20) + ' ' + new Error().stack.split('\n').slice(2, 6).join('|').replace(/http[^ ]*\//g, '')) } }).observe(document.body, { childList: true, subtree: true }) })
      await until(() => full.page.click(row('a.txt', false), { button: 'right' }).then(() => true, () => false), 'right click a.txt')
      await sleep(400)
      if (process.env.DTDEBUG) console.log('DTTL', (await full.page.evaluate(() => window.__tl)).join(' ;; '))
      ok(detaches(full.calls).length === bb && !!(await full.page.$('.menu')), 'a right click opens the file menu and no tab', `${detaches(full.calls).length - bb} tabs, menu ${!!(await full.page.$('.menu'))}, focus ${await full.page.evaluate(() => (document.activeElement?.className || '') + ' ' + (document.activeElement?.textContent || '').slice(0, 30))}`)
      await full.page.keyboard.press('Escape')
    }
    // a redraw does not put the file opened in a tab back in the pane
    await full.page.evaluate(() => document.querySelector('#main .diff-pane .sheet-close')?.click())
    await full.page.click(row('a.txt', false))
    await sleep(600)
    const bb = detaches(full.calls).length
    await full.page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F5' })))
    await sleep(2500)
    ok(detaches(full.calls).length === bb && !(await paneShows(full.page, 'a.txt')), 'a refresh after a tab opened neither opens it again nor fills the pane with it')
    ok(!full.errors.length, 'tab setting, full tab: no page errors', full.errors.join(' | '))
    await full.page.close()
  }

  // ---------- the sidebar ----------
  {
    const side = await openSide()
    const o = opens().length
    await side.page.click(row('both.txt', true))
    await until(() => opens().length > o, 'sidebar tab').catch(() => {})
    const sent = detaches(side.calls)
    ok(sent.length === 1 && sent[0].sheet.kind === 'index' && sent[0].sheet.file === 'both.txt' && opens().length === o + 1, 'tab setting, sidebar: a click on the staged side opens its staged diff in a tab', JSON.stringify(sent))
    await sleep(200)
    ok(!(await sheetShows(side.page, 'both.txt')), 'tab setting, sidebar: no inline sheet')
    await until(() => side.page.$(row('n.txt', false)), 'sidebar n.txt row')
    await side.page.click(row('n.txt', false))
    await until(() => detaches(side.calls).length === 2, 'sidebar untracked').catch(() => {})
    ok(detaches(side.calls)[1]?.sheet?.file === 'n.txt' && detaches(side.calls)[1]?.sheet?.kind === 'worktree', 'tab setting, sidebar: an untracked file opens in a tab')
    // the setting changed in Orca counts from the next click
    SETTINGS.openChangesDiffInTab = false
    await side.page.click(row('a.txt', false))
    await until(() => sheetShows(side.page, 'a.txt'), 'inline again').catch(() => {})
    ok(detaches(side.calls).length === 2 && (await sheetShows(side.page, 'a.txt')), 'turned back to inline in Orca\'s settings: the next click shows the diff inline')
    SETTINGS.openChangesDiffInTab = true
    ok(!side.errors.length, 'sidebar: no page errors', side.errors.join(' | '))
    await side.page.close()
  }

  // ---------- fallbacks: the inline preview, never nothing ----------
  {
    writeFileSync(OPEN_FAIL, '1')
    const full = await openFull()
    await full.page.click(row('a.txt', false))
    await until(() => paneShows(full.page, 'a.txt'), 'fallback pane').catch(() => {})
    ok(detaches(full.calls).length === 1 && (await paneShows(full.page, 'a.txt')), 'Orca refuses to open the tab: the diff shows in the pane')
    ok((await text(full.page)).includes('The tab could not be opened'), 'and a message says why', (await text(full.page)).slice(0, 200))
    rmSync(OPEN_FAIL)
    await full.page.close()

    const refused = await openFull({ stubs: { 'tab.detach': () => { throw new Error('The tab folder .git-control cannot be used: the repository tracks files in it') } } })
    await refused.page.click(row('s.txt', true))
    await until(() => paneShows(refused.page, 's.txt'), 'refused pane').catch(() => {})
    ok(await paneShows(refused.page, 's.txt'), 'Detach refused by the worker: the diff shows in the pane')
    await refused.page.close()

    const web = await openFull({ shell: false })
    await web.page.click(row('a.txt', false))
    await until(() => paneShows(web.page, 'a.txt'), 'web pane').catch(() => {})
    ok(!detaches(web.calls).length && (await paneShows(web.page, 'a.txt')), 'no Orca tabs (web client, phone): the diff shows in the pane and nothing is detached')
    await web.page.close()

    const webSide = await openSide({ shell: false })
    await webSide.page.click(row('a.txt', false))
    await until(() => sheetShows(webSide.page, 'a.txt'), 'web sheet').catch(() => {})
    ok(!detaches(webSide.calls).length && (await sheetShows(webSide.page, 'a.txt')), 'no Orca tabs in the sidebar: the diff shows in a sheet')
    await webSide.page.close()

    // the setting cannot be read: inline
    settingsFail = true
    const blind = await openFull()
    await blind.page.click(row('a.txt', false))
    await until(() => paneShows(blind.page, 'a.txt'), 'blind pane').catch(() => {})
    ok(!detaches(blind.calls).length && (await paneShows(blind.page, 'a.txt')), 'settings that cannot be read: the inline preview')
    settingsFail = false
    await blind.page.close()
  }
  void statSync
} catch (e) {
  fails++
  console.log('CRASH', e.stack)
} finally {
  await browser?.close()
  rmSync(root, { recursive: true, force: true })
}
console.log(`${passes} passed, ${fails} failed`)
process.exit(fails ? 1 : 0)
