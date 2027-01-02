// Round 9v, part 6, B: every general rule in one call, rules(page, ctx), run on what is on the screen now.
// The rules and their values are read from docs/ui-rules.md (section "Rules, as the check reads them"), so the document
// and the check cannot differ: a rule the table does not name is not run, and its value comes from the table.
import { readFileSync } from 'node:fs'
import { r9Taps, r9Bar, r9Sizes, r9Env, r9SizeFaults } from './ui-r9.mjs'
import { r9rUnnamed, r9gTwice } from './ui-r9c.mjs'
import { r9vRows, r9vCut, r9vFields, r9vFrame } from './ui-r9v.mjs'

// the table: | rule | on | value | reason |
export function readRules(file = new URL('../docs/ui-rules.md', import.meta.url)) {
  const md = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const at = md.indexOf('## Rules, as the check reads them')
  if (at < 0) throw new Error('docs/ui-rules.md has no "Rules, as the check reads them" table')
  const R = {}
  for (const line of md.slice(at).split('\n').slice(1)) {
    if (/^## /.test(line)) break
    const m = /^\|\s*`([\w-]+)`\s*\|\s*([^|]*)\|\s*([^|]*)\|/.exec(line)
    if (m) R[m[1]] = { on: m[2].trim(), value: m[3].trim().replace(/`/g, '') }
  }
  return R
}
const RULES = readRules()
const val = (id, d) => (RULES[id] && RULES[id].value !== '' && RULES[id].value !== '—' ? RULES[id].value : d)
const runs = (id, touch) => !!RULES[id] && (RULES[id].on === 'always' || (RULES[id].on === 'touch' && touch) || (RULES[id].on === 'mouse' && !touch))

// the words of a control break onto a second line (tabs, buttons, chips, menu items, link buttons)
export function rBroken() {
  const out = []
  for (const b of document.querySelectorAll('button, [role=button], [role=tab], a.btn, .btn, .chip, .pill, .ref, [role=menuitem], [role=option]')) {
    if (!b.getClientRects().length || getComputedStyle(b).visibility === 'hidden') continue
    if (b.closest('.md, .sheet-body .md, pre, .commit-msg, .review-title, .pal-list .pal-sub')) continue
    const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() && n.parentElement.getClientRects().length && getComputedStyle(n.parentElement).display !== 'none' && !n.parentElement.closest('.sr-only') ? 1 : 2) })
    const rs = []
    for (let n; (n = w.nextNode());) { const g = document.createRange(); g.selectNodeContents(n); for (const q of g.getClientRects()) if (q.width > 1 && q.height > 1) rs.push(q) }
    // lines: rects that overlap in height are one line (a count badge in smaller type stands inside the line)
    const lines = []
    for (const q of rs.sort((a, b) => a.top - b.top)) { const l = lines.find((l) => q.top < l.b - 2 && q.bottom > l.t + 2); if (l) { l.t = Math.min(l.t, q.top); l.b = Math.max(l.b, q.bottom) } else lines.push({ t: q.top, b: q.bottom }) }
    const tops = { size: lines.length }
    // a menu item's or option's second line of its own (a hint under the name) is its own element: a block child
    const blockKids = [...b.querySelectorAll('*')].filter((k) => getComputedStyle(k).display === 'block' && k.textContent.trim()).length
    if (tops.size > 1 && blockKids < 2) out.push(`"${(b.getAttribute('aria-label') || b.textContent).replace(/\s+/g, ' ').trim().slice(0, 30)}" (${(b.className || b.tagName).toString().split(' ')[0]}) breaks onto ${tops.size} lines`)
  }
  return out
}

// a pane, dialog, menu, sheet or notice wider than its box (it scrolls sideways), except the boxes the rules allow
export function rWider(allow) {
  const out = []
  const sel = '#main > .view, #main .view, .sheet-body, .overlay .dialog, .overlay .dialog *, .menu, .banner, .toast, #side, .setup-card, .cfg, .cfg *, .mrd-pane, .sheet, header'
  const ok = allow ? allow.split(/\s*,\s*/).filter(Boolean).join(', ') : ''
  const seen = new Set()
  for (const e of document.querySelectorAll(sel)) {
    if (seen.has(e) || !e.getClientRects().length) continue; seen.add(e)
    const cs = getComputedStyle(e)
    if (e.scrollWidth <= e.clientWidth + 1 || !e.clientWidth) continue
    if (cs.overflowX === 'visible' && !/^(BODY|MAIN)$/.test(e.tagName) && !e.matches('.view, .sheet-body, .dialog, .menu, .sheet, #side, header')) continue
    if (cs.overflowX === 'hidden' && (cs.textOverflow === 'ellipsis' || e.matches('header, #toolbar, #tabs'))) continue
    if (ok && (e.matches(ok) || e.closest(ok))) continue
    if (e.matches('input, textarea, select, pre, code') || e.closest('pre, .diff, .cmp-panes, .log')) continue
    // code shown unwrapped (Wrap off) scrolls sideways by the person's choice: a box wide only because of it is fine (round 9v)
    { const R = e.getBoundingClientRect().left + e.clientWidth; const wide = [...e.querySelectorAll('*')].filter((d) => d.getClientRects().length && d.getBoundingClientRect().right > R + 1 && !d.closest('.dv') && !d.querySelector('.dv')); if (e.querySelector('.dv') && !wide.length) continue }
    out.push(`${(e.className || e.tagName).toString().split(' ').slice(0, 2).join('.')} is ${e.scrollWidth - e.clientWidth} px wider than its box`)
  }
  return out
}

// a floating box is opaque and shows a fade where more follows
export function rFloat() {
  const out = []
  for (const e of document.querySelectorAll('.menu, .toast, .overlay .dialog, .palette, .ref-more-pop, .combo-list, .pal-list')) {
    if (!e.getClientRects().length) continue
    const n = (e.className || '').toString().split(' ')[0]
    for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); const m = cs.maskImage || cs.webkitMaskImage; if (m && m !== 'none') out.push(`${n}: mask-image on ${(x.className || x.tagName).toString().split(' ')[0]}`); if (+cs.opacity < 0.99 && !x.getAnimations().length) out.push(`${n}: opacity ${cs.opacity}`) } // a box fading in is judged at rest
    const bg = getComputedStyle(e).backgroundColor, a = /rgba?\([^)]*?,\s*([\d.]+)\)$/.exec(bg)
    if (!e.matches('.pal-list') && (/transparent/.test(bg) || (a && +a[1] < 1 && /rgba/.test(bg)))) out.push(`${n}: background ${bg}`)
    const sc = [e, ...e.querySelectorAll('*')].find((x) => !x.matches('textarea, pre, code, .dv, .diff') && x.scrollHeight > x.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(x).overflowY))
    if (sc && sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2 && !sc.classList.contains('more-b')) out.push(`${n}: more below with no fade`)
  }
  return out
}

// nothing focusable that is hidden or off screen (the keyboard would land where nobody sees)
export function rHidden() {
  const out = []
  const sel = 'button:not([disabled]), a[href], input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary'
  for (const e of document.querySelectorAll(sel)) {
    if (!e.getClientRects().length || e.closest('[inert]') || e.tabIndex < 0) continue
    const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') continue
    const r = e.getBoundingClientRect()
    let why = ''
    if (e.closest('[aria-hidden=true]')) why = 'inside aria-hidden'
    for (let x = e; x && !why; x = x.parentElement) if (+getComputedStyle(x).opacity === 0) why = 'drawn at opacity 0'
    // one the keyboard reaching it draws (the box's Approve while the bar shows its copy) is not hidden: tried, then put back
    if (why === 'drawn at opacity 0') {
      const was = document.activeElement, sc = [...document.querySelectorAll('*')].filter((x) => x.scrollTop || x.scrollLeft).map((x) => [x, x.scrollTop, x.scrollLeft])
      e.focus({ preventScroll: true, focusVisible: true })
      let shown = document.activeElement === e; for (let x = e; x && shown; x = x.parentElement) if (+getComputedStyle(x).opacity === 0) shown = false
      e.blur(); if (was && was !== document.body) was.focus({ preventScroll: true, focusVisible: !!was.matches?.(':focus-visible') })
      for (const [x, t, l] of sc) { x.scrollTop = t; x.scrollLeft = l }
      if (shown) why = ''
    }
    if (!why && (r.width < 1 || r.height < 1) && !e.matches('input[type=checkbox], input[type=radio]') && !e.closest('label')) why = 'no size'
    if (!why && (r.right < 0 || r.left > innerWidth || r.bottom < 0 || r.top > innerHeight)) {
      let sc = false; for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) { const xs = getComputedStyle(x); if (/(auto|scroll)/.test(xs.overflowX + xs.overflowY)) { sc = true; break } }
      if (!sc) why = 'off screen, in nothing that scrolls'
    }
    if (why) out.push(`"${(e.getAttribute('aria-label') || e.textContent || e.className).toString().replace(/\s+/g, ' ').trim().slice(0, 28)}" ${why}`)
  }
  return out
}

// the header: no row holds a lone icon button (round 9u, item 4, as a general rule)
export function rLone() {
  const out = []
  const rows = new Map()
  for (const e of document.querySelectorAll('header button, header .branch-chip, header #repoBtn')) { if (!e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') continue; const r = e.getBoundingClientRect(); const k = Math.round((r.top + r.bottom) / 2 / 8); if (!rows.has(k)) rows.set(k, []); rows.get(k).push(e) }
  // a status chip (not published, CI, a merge request) on the row keeps the button company: it is no lone icon
  const mates = new Set()
  for (const e of document.querySelectorAll('header .sync, header .ci, header .pill, header .chip')) { if (!e.getClientRects().length || getComputedStyle(e).visibility === 'hidden' || e.closest('button')) continue; const r = e.getBoundingClientRect(); mates.add(Math.round((r.top + r.bottom) / 2 / 8)) }
  for (const [k, list] of rows) if (list.length === 1 && !list[0].innerText.trim() && !mates.has(k)) out.push(`"${list[0].getAttribute('aria-label') || list[0].title}" alone on a header row`)
  return out
}

// the layer the keyboard works in: the topmost menu, dialog or sheet, else the page
const layerSel = () => `(() => { const m = [...document.querySelectorAll('.menu, .overlay .dialog, .sheet, .palette')].filter((x) => x.getClientRects().length); return m.at(-1) || document.body })()`

// Tab through the top layer: tab order equals screen order (by row, top to bottom, left to right in a row, within one
// region), and every focus frame is whole. The focus is put back where it was.
async function tabWalk(page, steps) {
  const out = { order: [], frame: [] }
  // the walk leaves the page as it found it: the focus (and whether its ring showed) and every scroll position,
  // so the checks after it see the screen the tour drew
  await page.evaluate(() => {
    const a = document.activeElement
    window.__twSaved = { el: a && a !== document.body ? a : null, ring: !!a?.matches?.(':focus-visible'), sc: [document.scrollingElement, ...document.querySelectorAll('*')].filter((e) => e && (e.scrollTop || e.scrollLeft)).map((e) => [e, e.scrollTop, e.scrollLeft]) }
  })
  await page.keyboard.press('Shift')
  const first = await page.evaluate((L) => { const root = eval(L); const f = [...root.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]):not([type=hidden]), select, textarea, [tabindex="0"], summary')].find((x) => x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden' && x.tabIndex >= 0); f?.focus(); return !!f }, layerSel())
  if (!first) return out
  let prev = null, first0 = null
  await page.evaluate(() => { window.__twPrev = null })
  for (let i = 0; i < steps; i++) {
    const s = await page.evaluate((L) => {
      const a = document.activeElement, root = eval(L)
      if (!a || a === document.body || !root.contains(a)) return null
      // Tab only goes back in the DOM when a focus trap wraps round to its start: the walk ends there
      const back = window.__twPrev && window.__twPrev.isConnected && window.__twPrev !== a && (a.compareDocumentPosition(window.__twPrev) & Node.DOCUMENT_POSITION_FOLLOWING)
      const prevEl = window.__twPrev
      window.__twPrev = a
      if (back) return null
      const reg = a.closest('header, #side, #main, .menu, .overlay .dialog, .sheet, .palette, .toast, .banner')
      const r = a.getBoundingClientRect()
      // where it stands in the scrolled content (a dialog that scrolls to the focus moves everything by the same amount)
      // (a pinned bar does not move with the list it is pinned in: that list's scroll is left out for it)
      const at = (el) => { const r = el.getBoundingClientRect(); let oy = 0, ox = 0, pin = false, anyPin = false; for (let x = el; x; x = x.parentElement) { if (/sticky|fixed/.test(getComputedStyle(x).position)) pin = anyPin = true; const p = x.parentElement; if (p && (p.scrollTop || p.scrollLeft)) { if (!pin) { oy += p.scrollTop; ox += p.scrollLeft } pin = false } } return { was, pin: anyPin, vt: r.top, vb: r.bottom, t: r.top + oy, b: r.bottom + oy, l: r.left + ox, r: r.right + ox } }
      // the one before, measured again now: leaving it can change the layout (a message box that shrinks when it loses the focus)
      const was = prevEl && prevEl.isConnected && prevEl !== a ? at(prevEl) : null
      const q = at(a), anyPin = q.pin, oy = q.t - r.top, ox = q.l - r.left
      return { was, pin: anyPin, vt: r.top, vb: r.bottom, t: r.top + oy, b: r.bottom + oy, l: r.left + ox, r: r.right + ox, reg: reg ? (reg.id || reg.className.toString().split(' ')[0]) : '', name: (a.getAttribute('aria-label') || a.textContent || a.className).toString().replace(/\s+/g, ' ').trim().slice(0, 24), sc: (() => { for (let x = a.parentElement; x && x !== reg; x = x.parentElement) { const xs = getComputedStyle(x); if (/(auto|scroll)/.test(xs.overflowX + xs.overflowY) && (x.scrollWidth > x.clientWidth + 1 || x.scrollHeight > x.clientHeight + 1)) return true } return false })() }
    }, layerSel())
    if (!s) break
    // Tab wraps round to the first again (a dialog's focus trap): the walk is over, that is no step back
    if (first0 && s.t === first0.t && s.l === first0.l && s.name === first0.name) break
    if (!first0) first0 = s
    const fr = await page.evaluate(r9vFrame)
    if (process.env.FFDBG && fr?.faults?.some((f) => /past the window/.test(f))) console.log('FFDBG', await page.evaluate(() => { const a = document.activeElement; const o = []; for (let p = a; p && p !== document.body; p = p.parentElement) { const r = p.getBoundingClientRect(), cs = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(cs.overflowY) || p === a || cs.position !== 'static') o.push(`${p.tagName}.${String(p.className).split(' ')[0]} ${cs.position} ov${cs.overflowY} t${Math.round(r.top)} b${Math.round(r.bottom)} sh${p.scrollHeight} ch${p.clientHeight} st${Math.round(p.scrollTop)}`) } return innerHeight + ' | ' + o.join(' < ') }))
    if (fr?.faults?.length) for (const f of fr.faults) out.frame.push(`"${fr.name}" ${f}`)
    if (prev && prev.reg === s.reg && !s.sc && !prev.sc) {
      if (s.was) prev = { ...prev, ...s.was }
      const sameRow = s.t < prev.b - 4 && s.b > prev.t + 4
      // up to the top of the next column (a form of two fields side by side, each field whole before the next) is reading order
      // a pinned bar (a dialog's footer held at the bottom) and a scrolled control are compared where they stand on screen
      if (s.b < prev.t - 4 && !sameRow && !(s.l >= prev.r - 4) && !((s.pin || prev.pin) && s.vt >= prev.vb - 4)) out.order.push(`Tab goes up from "${prev.name}" to "${s.name}"`)
      else if (sameRow && s.r <= prev.l + 2) out.order.push(`Tab goes left from "${prev.name}" to "${s.name}"`)
    }
    prev = s
    await page.keyboard.press('Tab')
    // judged at rest: two frames for the page's own scrolling into view
    await page.evaluate(() => new Promise((k) => requestAnimationFrame(() => requestAnimationFrame(k)))).catch(() => {})
  }
  await page.evaluate(() => {
    const v = window.__twSaved; delete window.__twSaved
    if (!v) return
    document.activeElement?.blur()
    if (v.el && v.el.isConnected) v.el.focus({ preventScroll: true, focusVisible: v.ring }) // back where it was, its ring drawn only if it was before
    for (const [e, t, l] of v.sc) if (e.isConnected) { e.scrollTop = t; e.scrollLeft = l }
    for (const e of [document.scrollingElement, ...document.querySelectorAll('*')]) if (e && (e.scrollTop || e.scrollLeft) && !v.sc.some((x) => x[0] === e)) { e.scrollTop = 0; e.scrollLeft = 0 }
  })
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
  return out
}

// rules(page, ctx): ctx = { touch, where, english?: async () => [...], contrast?: async () => [...] }
// returns { rule: [fault, …] } for the rules of the table that apply
export async function rules(page, ctx = {}) {
  const touch = ctx.touch ?? (await page.evaluate(() => matchMedia('(pointer: coarse)').matches || innerWidth <= 820))
  const F = {}
  const put = (id, list) => { if (list && list.length) F[id] = [...(F[id] || []), ...list] }
  const ev = (fn, ...a) => page.evaluate(fn, ...a).catch((e) => [`the check stopped: ${String(e.message).split('\n')[0]}`])
  if (runs('targets', touch)) put('targets', await ev(r9Taps))
  if (runs('bar-height', touch)) { const b = await ev(r9Bar); if (b && b.rows > 1) put('bar-height', [`the graph's bar takes ${b.rows} rows`]) }
  if (runs('centre-line', touch)) put('centre-line', await ev(r9vRows))
  if (runs('kinds', touch)) { const [s, env] = [await ev(r9Sizes), await ev(r9Env)]; if (s && !Array.isArray(s)) put('kinds', r9SizeFaults(s, env)) }
  if (runs('contrast', touch) && ctx.contrast) put('contrast', (await ctx.contrast()).filter((x) => x.ratio < x.need).map((x) => `"${String(x.text || x.sel || '').slice(0, 24)}" ${x.ratio.toFixed(2)} < ${x.need}`))
  if (runs('cut-with-room', touch)) put('cut-with-room', await ev(r9vCut))
  if (runs('button-words', touch)) put('button-words', await ev(rBroken))
  if (runs('wider-than-box', touch)) put('wider-than-box', await ev(rWider, val('wider-than-box', '')))
  if (runs('lone-button', touch)) put('lone-button', await ev(rLone))
  if (runs('field-top', touch)) put('field-top', await ev(r9vFields))
  if (runs('opaque-fade', touch)) put('opaque-fade', await ev(rFloat))
  if (runs('names', touch)) put('names', await page.evaluate(r9rUnnamed, await page.$('body')).catch((e) => [`the check stopped: ${String(e.message).split('\n')[0]}`]))
  if (runs('hidden-focus', touch)) put('hidden-focus', await ev(rHidden))
  if (runs('one-door', touch)) put('one-door', await ev(r9gTwice))
  if (runs('english', touch) && ctx.english) put('english', await ctx.english())
  if (ctx.walk !== false && (runs('tab-order', touch) || runs('focus-frame', touch))) {
    const w = await tabWalk(page, +val('tab-order', 14) || 14).catch(() => ({ order: [], frame: [] }))
    if (runs('tab-order', touch)) put('tab-order', w.order)
    if (runs('focus-frame', touch)) put('focus-frame', w.frame)
  }
  return F
}
export const ruleIds = () => Object.keys(RULES)
export { r9rUnnamed }

// the english rule: the R9u-P2 sweep's page part, moved here so every stop runs it (pats, mine, mineAll from the locale)
export const rEnglish = (pats, mine, mineAll) => {
          const same = new Set(mineAll)
          const esc = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&')
          const rx = (k) => new RegExp('^' + esc(k.replace(/\s+/g, ' ').trim()).replace(/\\?\{[^}]+\\?\}|\{[^}]+\}/g, (m) => /\{(n|count|total|done)\\?\}$/.test(m) ? '[\\d.,+]+' : '.+?') + '$') // a count is a number: {n} line is not any text ending in line
          const res = pats.map((k) => [k, rx(k)])
          const ours = mine.map(rx) // a text this language says with a placeholder (Fetch de {repo}) is its own
          const DATA = '.commit-row, .reflog-row, .subject, .msg, .commit-msg, .dv, .diff, .md, code, pre, .path, .file-name, .fname, .cf-name, .branch-name, .ref, .rov-name, .rov-path, .repo-name, #repoName, .server-name, .author, .who, .sha, .mr-title, .mrd-title, .note-body, .pj-log, .pipe-log, .log, .pal-input, input, textarea, .dim-path, .wt-path, .stash-msg, .reflog-msg, .reflog-row, .rf-msg, [data-path], [data-hash] .c-subj'
          const strs = new Set()
          const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'
          const root = [...document.querySelectorAll('.overlay')].at(-1) || document.body
          for (const e of root.querySelectorAll('*')) {
            if (!vis(e) || e.closest('svg, script, style')) continue
            for (const a of e.closest(DATA + ', .rov-row') ? ['aria-label', 'aria-description', 'placeholder', 'alt'] : ['title', 'aria-label', 'aria-description', 'placeholder', 'alt']) { const v = e.getAttribute(a); if (v) for (const line of v.split('\n')) strs.add(line) }
            if (e.closest(DATA)) continue
            const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ')
            if (own.trim()) strs.add(own)
          }
          for (const m of document.querySelectorAll('.menu')) if (vis(m)) for (const e of m.querySelectorAll('*')) { const own = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' '); if (own.trim()) strs.add(own); for (const a of ['title', 'aria-label']) if (e.getAttribute(a)) strs.add(e.getAttribute(a)) }
          const out = []
          for (const s0 of [...strs].flatMap((x) => x.split(' › '))) { /* a way back (Pipelines › Pipeline #318) is judged a part at a time */ const s = s0.replace(/\s+/g, ' ').trim(); if (s.length < 3 || !/[A-Za-z]{3}/.test(s) || /^[0-9a-f]{7,} · /.test(s) || /^[a-z0-9][\w./-]*$/.test(s) || /^Merge (branch|pull request|remote-tracking) /.test(s) || same.has(s)) continue; const hit = !ours.some((r) => r.test(s)) && res.find(([, r]) => r.test(s)); if (hit) out.push(`"${s.slice(0, 60)}"`) }
          return out
        }
