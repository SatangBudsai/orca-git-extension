// Round 9c, rule A: every dialog, chooser, palette and popover by one set of rules. Runs in the page on the topmost
// overlay (or an open popover menu) and returns what breaks a rule, in words.
//   1 touch targets of 40 x 40 or more (the hit area measured with elementFromPoint)
//   2 the footer order: the main button at the right, Cancel or Close directly to its left, other actions further left
//   3 a focus ring drawn whole (not cut by a scrolling list or the dialog's edge): checked by r9cRing on each Tab stop
//   4 items in one row share a centre line (the footer, and every row of controls)
//   5 fields side by side start their boxes at the same height
//   6 equal gaps between equal things (check boxes, fields, list rows)
//   7 one text size for every text field of a dialog; 16 px or more on touch
//   8 the dialog inside the window with a margin all round, its footer not at the window's edge
export function r9cDialog({ touch, cancelWords, root }) {
  const bad = []
  // round 9r, item 25: root measures a sheet or a view the same way (rules 1 and 10 are what apply there)
  const ov = root ? null : [...document.querySelectorAll('.overlay')].at(-1)
  const d = root ? [...document.querySelectorAll(root)].filter((e) => e.getClientRects().length).at(-1) : ov ? ov.querySelector('.palette, [role=dialog], .dialog') || ov.firstElementChild : [...document.querySelectorAll('.menu:not([hidden])')].filter((m) => m.getClientRects().length).at(-1) // the topmost: a submenu over its parent
  if (!d) return ['nothing open']
  const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && +cs.opacity !== 0 && !e.closest('[hidden]') }
  const R = (e) => e.getBoundingClientRect()
  const name = (e) => ((e.getAttribute('aria-label') || e.textContent || e.title || e.placeholder || e.tagName).replace(/\s+/g, ' ').trim() || e.tagName).slice(0, 28)
  const db = R(d)
  // what the person sees of a scrolled element: its box cut by every ancestor that clips
  const clipOf = (e) => { let r = { l: -1e9, t: -1e9, r: 1e9, b: 1e9 }; for (let p = e.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) { const q = R(p); r = { l: Math.max(r.l, q.left), t: Math.max(r.t, q.top), r: Math.min(r.r, q.right), b: Math.min(r.b, q.bottom) } } } return { l: Math.max(r.l, 0), t: Math.max(r.t, 0), r: Math.min(r.r, innerWidth), b: Math.min(r.b, innerHeight) } }
  const whole = (e) => { const r = R(e), c = clipOf(e); return r.top >= c.t - 1 && r.bottom <= c.b + 1 && r.left >= c.l - 1 && r.right <= c.r + 1 }
  const shown = (e) => { const r = R(e), c = clipOf(e); return r.right > c.l + 1 && r.left < c.r - 1 && r.bottom > c.t + 1 && r.top < c.b - 1 }

  // 8: inside the window, a margin all round, the footer above the window's edge
  const m = touch ? 8 : 16
  if (ov) {
    if (db.top < m - 0.5 || db.left < (touch ? 0 : m) - 0.5 || db.right > innerWidth - (touch ? 0 : m) + 0.5 || db.bottom > innerHeight - m + 0.5) bad.push(`8 the box reaches the window's edge (${Math.round(db.left)},${Math.round(db.top)} to ${Math.round(db.right)},${Math.round(db.bottom)} in ${innerWidth}x${innerHeight}; want ${m} px all round)`)
    // round 9d, item 7: one margin for every dialog on the phone
    if (touch && !d.matches('.palette') && (Math.abs(db.left - 8) > 1.5 || Math.abs(innerWidth - db.right - 8) > 1.5)) bad.push(`8 the sides are ${Math.round(db.left)} and ${Math.round(innerWidth - db.right)} px, want 8 like every dialog`)
    const foot = d.querySelector(':scope .buttons, :scope .pal-foot')
    if (foot && vis(foot) && R(foot).bottom > innerHeight - m + 0.5) bad.push(`8 the footer is at the window's edge (${Math.round(R(foot).bottom)} of ${innerHeight})`)
  }

  // 1: touch targets
  if (touch) {
    const ctl = [...d.querySelectorAll('button, a[href], input, select, textarea, summary, [role=option], [role=menuitem], [role=button], [role=group][tabindex], label.check, .combo-item, .pal-item')].filter((e) => vis(e) && whole(e) && !e.closest('label.check:not(:scope)') && !(e.matches('input[type=checkbox]') && e.closest('label')))
    const small = []
    for (const e of ctl) {
      const r = R(e), cx = r.left + r.width / 2, cy = r.top + r.height / 2
      // how far the finger reaches from the centre and still lands on it (its own box, padding or an enlarging ::before)
      const hits = (x, y) => { const t = document.elementFromPoint(x, y); return !!t && (t === e || e.contains(t) || (!!e.closest('label') && t.closest('label') === e.closest('label')) || (!!e.closest('.combo, .pp-box, .rv-search-wrap, .graph-search-wrap') && t.closest('.combo, .pp-box, .rv-search-wrap, .graph-search-wrap') === e.closest('.combo, .pp-box, .rv-search-wrap, .graph-search-wrap'))) }
      // 40 px of its own box (at least 39.5, rounding) free of anything on top near its edges, or 40 px of an enlarged hit area
      const free = (dx, dy) => hits(cx - dx, cy - dy) && hits(cx + dx, cy + dy)
      const w = (r.width >= 39.5 && free(r.width / 2 - 1.5, 0)) || free(19.75, 0)
      const hgt = (r.height >= 39.5 && free(0, r.height / 2 - 1.5)) || free(0, 19.75)
      if (!hits(cx, cy)) continue // covered by something else: not this rule's business
      // passing under the dialog's own sticky footer while the body scrolls: a matter of scrolling, not of size
      const sticky = [...d.querySelectorAll('.buttons, .cfg-save')] /* and Settings' own sticky Save bar (round 9v) */.find((f) => getComputedStyle(f).position === 'sticky' && !f.contains(e))
      if (sticky && R(sticky).top < r.bottom && R(sticky).bottom > r.top) continue
      // round 9s: cut by the edge of the list it scrolls in (a menu ending above a toast): a matter of scrolling too
      { let cut = false; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p); if (/(auto|scroll)/.test(ps.overflowY) && p.scrollHeight > p.clientHeight + 1) { const q = R(p); if (r.top < q.top - 0.5 || r.bottom > q.bottom + 0.5) cut = true; break } } if (cut) continue }
      if (!w || !hgt) small.push(`${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`)
    }
    if (small.length) bad.push(`1 under 40x40 on touch: ${[...new Set(small)].slice(0, 8).join('; ')}${small.length > 8 ? ` (+${small.length - 8})` : ''}`)
  }

  // 10 (round 9r, item 26): every field and button has a name a screen reader says, not only a placeholder
  {
    // the same as the exported r9rUnnamed below: page.evaluate sends this function's own source only
    function r9rUnnamed(root) {
      const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden], [aria-hidden=true]')
      const txt = (e) => (e?.textContent || '').replace(/\s+/g, ' ').trim()
      const out = []
      for (const e of root.querySelectorAll('input:not([type=hidden]), select, textarea, button, [role=checkbox], [role=switch], summary')) {
        if (!vis(e) && !(e.matches('input[type=checkbox], input[type=radio]') && e.closest('label') && vis(e.closest('label')))) continue
        const by = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => txt(document.getElementById(id))).join(' ')
        const forL = e.id ? txt(document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) : ''
        const wrap = e.matches('input, select, textarea') ? txt(e.closest('label')) : ''
        const own = e.matches('button, summary, [role=checkbox], [role=switch]') ? txt(e) : ''
        const name = (e.getAttribute('aria-label') || '').trim() || by || forL || wrap || own || (e.title || '').trim() || (e.matches('input[type=button], input[type=submit]') ? e.value : '')
        if (!name) out.push(`${e.tagName.toLowerCase()}${e.type && e.tagName === 'INPUT' ? '[' + e.type + ']' : ''}.${String(e.className).split(' ')[0] || ''}${e.placeholder ? ' (placeholder "' + e.placeholder + '")' : ''}`)
      }
      return [...new Set(out)]
    }
    const noName = r9rUnnamed(d)
    if (noName.length) bad.push(`10 no name for a screen reader: ${noName.slice(0, 6).join('; ')}`)
  }
  // 9 (round 9d, item 2): a person reads the short hash; 40 hex characters only in the commit details and Copy
  {
    const long = []
    const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) if (/\b[0-9a-f]{40}\b/i.test(n.textContent) && n.parentElement.getClientRects().length && !n.parentElement.closest('dd.mono, .copy-value')) long.push(n.textContent.trim().slice(0, 60))
    for (const e of d.querySelectorAll('[aria-label], [title]')) for (const a of ['aria-label', 'title']) { const v = e.getAttribute(a) || ''; if (/\b[0-9a-f]{40}\b/i.test(v) && !/^Copy/.test(v)) long.push(`${a}: ${v.slice(0, 60)}`) }
    if (long.length) bad.push(`9 a full 40-character hash where a person reads: ${[...new Set(long)].slice(0, 3).join(' | ')}`)
  }

  // 2: footer order
  const footer = d.querySelector('.buttons')
  if (footer && vis(footer)) {
    const bs = [...footer.querySelectorAll(':scope > .btn, :scope > button, :scope > * > .btn')].filter(vis)
    const main = bs.filter((b) => b.matches('.primary, [type=submit]')).length ? bs.filter((b) => b.matches('.primary, [type=submit]')) : bs.filter((b, i) => b.matches('.danger') && i === bs.length - 1) // a red button among several (Request changes) is not the main one
    const mainB = main.at(-1)
    const cancel = bs.find((b) => cancelWords.includes(b.textContent.trim()))
    // reading order: rows top to bottom, then left to right
    const order = [...bs].sort((a, b) => (Math.abs(R(a).top - R(b).top) > 8 ? R(a).top - R(b).top : R(a).left - R(b).left))
    if (mainB && order.at(-1) !== mainB) bad.push(`2 the main button "${name(mainB)}" is not the last at the right (last: "${name(order.at(-1))}")`)
    if (mainB && cancel && cancel !== mainB && order.indexOf(cancel) !== order.indexOf(mainB) - 1) bad.push(`2 "${name(cancel)}" is not directly left of "${name(mainB)}" (order: ${order.map(name).join(' | ')})`)
    // no button marked main (a next step not yet the point): Close is last, or directly left of that step
    if (!mainB && cancel && order.at(-1) !== cancel && order.indexOf(cancel) !== order.length - 2) bad.push(`2 "${name(cancel)}" is neither last nor directly left of the last button (order: ${order.map(name).join(' | ')})`)
    // directly left also on the screen: beside it, not across the dialog
    const next = mainB || order.at(-1)
    if (cancel && next && cancel !== next && Math.abs(R(cancel).top - R(next).top) < 8 && R(next).left - R(cancel).right > 16) bad.push(`2 "${name(cancel)}" is ${Math.round(R(next).left - R(cancel).right)} px from "${name(next)}"`)
  }

  // 4: one row, one centre line: the footer's items and every row of controls
  const rows = [footer, ...d.querySelectorAll('.row, .ai-row, .field-row, .mr-row, .tm-row, .pal-foot')].filter((x) => x && vis(x))
  for (const row of rows) {
    const kids = [...row.children].filter((k) => vis(k) && R(k).height > 4 && !k.matches('.grow:empty, .combo-list'))
    const lines = []
    for (const k of kids) { const r = R(k); const ln = lines.find((L) => Math.min(L.b, r.bottom) - Math.max(L.t, r.top) > Math.min(L.b - L.t, r.height) * 0.5); if (ln) (ln.k.push(k), (ln.t = Math.min(ln.t, r.top)), (ln.b = Math.max(ln.b, r.bottom))); else lines.push({ t: r.top, b: r.bottom, k: [k] }) }
    for (const L of lines) if (L.k.length > 1) {
      const cs = L.k.map((k) => { const r = R(k); return r.top + r.height / 2 })
      if (Math.max(...cs) - Math.min(...cs) > 2.5) bad.push(`4 not on one centre line: ${L.k.map((k) => `"${name(k)}" ${Math.round(R(k).top + R(k).height / 2)}`).join(', ')}`)
    }
  }

  // 5: fields side by side start their boxes at the same height
  const fields = [...d.querySelectorAll('.field')].filter(vis)
  for (let i = 0; i < fields.length; i++) for (let j = i + 1; j < fields.length; j++) {
    const a = R(fields[i]), b = R(fields[j])
    if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < 8 || Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0) continue
    const box = (f) => f.querySelector('input:not([type=checkbox]), textarea, select, .people-box, .combo')
    const ba = box(fields[i]), bb = box(fields[j])
    if (ba && bb && Math.abs(R(ba).top - R(bb).top) > 1.5) bad.push(`5 side by side, the boxes start at different heights: "${name(fields[i].querySelector('label') || fields[i])}" ${Math.round(R(ba).top)}, "${name(fields[j].querySelector('label') || fields[j])}" ${Math.round(R(bb).top)}`)
  }

  // 6: equal gaps between equal things in one column
  const groups = new Map()
  for (const e of d.querySelectorAll('label.check, .field, .pal-item, .rb-row, .co-choice, .choice')) {
    if (!vis(e) || !shown(e)) continue
    const key = e.parentElement
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(e)
  }
  for (const list of groups.values()) {
    const same = list.filter((e) => e.className === list[0].className && Math.abs(R(e).left - R(list[0]).left) < 2)
    const consecutive = same.filter((e, i) => i === 0 || e.previousElementSibling === same[i - 1])
    if (consecutive.length < 3) continue
    const gaps = consecutive.slice(1).map((e, i) => R(e).top - R(consecutive[i]).bottom)
    if (Math.max(...gaps) - Math.min(...gaps) > 2.5) bad.push(`6 uneven gaps between ${consecutive.length} "${consecutive[0].className}": ${gaps.map((g) => Math.round(g)).join(', ')} px`)
  }

  // 7: one text size for the text fields; 16 px on touch
  const tf = [...d.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea')].filter(vis)
  const sizes = [...new Set(tf.map((e) => getComputedStyle(e).fontSize))]
  if (sizes.length > 1) bad.push(`7 text fields in ${sizes.join(' and ')}: ${tf.map((e) => `${name(e)} ${getComputedStyle(e).fontSize}`).slice(0, 5).join('; ')}`)
  if (touch && tf.some((e) => parseFloat(getComputedStyle(e).fontSize) < 15.5)) bad.push(`7 a text field under 16 px on touch (iOS zooms in): ${tf.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 15.5).map((e) => `${name(e)} ${getComputedStyle(e).fontSize}`).slice(0, 4).join('; ')}`)
  // 10 (round 9e): no button's words wider than its inner box
  const over = (typeof r9eFit === "function" ? r9eFit : window.__r9eFit)(d) // in the page it is window.__r9eFit
  if (over.length) bad.push(`10 words wider than the button: ${over.slice(0, 4).join('; ')}`)
  // round 9u, item 5: no button of a dialog breaks its words onto a second line (the buttons go under each other instead)
  if (!root) for (const b of d.querySelectorAll('button')) {
    if (!vis(b) || b.closest('.menu, .pal-list, .combo, .cf-files, .md')) continue
    const tops = new Set()
    const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) { if (!n.textContent.trim() || !n.parentElement.getClientRects().length) continue; const g = document.createRange(); g.selectNodeContents(n); for (const r of g.getClientRects()) if (r.width > 1 && r.height > 4) tops.add(Math.round(r.top / 4)) }
    if (tops.size > 1) bad.push(`R9u-5 "${b.textContent.trim().slice(0, 30)}" breaks onto ${tops.size} lines`)
  }
  return bad
}

// round 9e: a visible button whose words run past its inner box (its padding), unless they end with … on purpose.
// Self-contained: it runs in the page.
export function r9eFit(root) {
  const out = []
  for (const b of (root || document).querySelectorAll('button, .btn, [role=button], [role=tab]')) {
    if (!b.getClientRects().length || b.closest('[hidden], .sr-only')) continue
    const cs = getComputedStyle(b), r = b.getBoundingClientRect()
    if (r.width < 8 || cs.visibility === 'hidden') continue
    // only a box you can see has an inside: a border or a fill (a link-style button has none)
    const fill = !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(cs.backgroundColor)
    if (!fill && !(parseFloat(cs.borderLeftWidth) > 0 && cs.borderLeftStyle !== 'none' && !/rgba\(\d+, \d+, \d+, 0\)|transparent/.test(cs.borderLeftColor))) continue
    const inL = r.left + parseFloat(cs.borderLeftWidth) + Math.max(0, parseFloat(cs.paddingLeft) - 2)
    const inR = r.right - parseFloat(cs.borderRightWidth) - Math.max(0, parseFloat(cs.paddingRight) - 2)
    const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT)
    let n, bad = false
    while ((n = w.nextNode()) && !bad) {
      if (!n.textContent.trim()) continue
      const el = n.parentElement, ecs = getComputedStyle(el)
      let clip = false; for (let p = el; p && p !== b; p = p.parentElement) if (getComputedStyle(p).overflow !== 'visible') { clip = true; break }
      if (clip) continue
      if (ecs.textOverflow === 'ellipsis' || el.closest('.ellipsis') || ecs.display === 'none' || ecs.visibility === 'hidden') continue
      const rg = document.createRange(); rg.selectNodeContents(n)
      for (const q of rg.getClientRects()) if (q.width && (q.left < inL - 0.5 || q.right > inR + 0.5)) { bad = true; break }
    }
    if (bad) out.push(`"${(b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 28)}" ${Math.round(r.width)} px`)
  }
  return out
}

// 3: the focus ring of the focused element is drawn whole: its outline (width + offset) fits inside every ancestor that
// clips it and inside the window
export function r9cRing() {
  const a = document.activeElement
  if (!a || a === document.body) return null
  const cs = getComputedStyle(a)
  if (!a.matches(':focus-visible')) return null
  const ring = (cs.outlineStyle !== 'none' ? Math.max(0, parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset)) : 0) || 0 // an outline drawn inside (negative offset) is cut by nothing
  const spread = Math.max(ring, ((cs.boxShadow.split(/,(?![^(]*\))/).filter((x) => !/inset/.test(x)).join(',')).match(/0px 0px 0px (\d+(\.\d+)?)px/) || [0, 0])[1] * 1)
  if (!spread) return null
  const r = a.getBoundingClientRect()
  const want = { l: r.left - spread + 0.5, t: r.top - spread + 0.5, r: r.right + spread - 0.5, b: r.bottom + spread - 0.5 }
  // round 9d, item 4: not behind its dialog's kept footer either
  const dlg = a.closest('.dialog')
  const foot = dlg && [...dlg.querySelectorAll('.buttons')].find((f) => getComputedStyle(f).position === 'sticky' && !f.contains(a))
  if (foot) { const f = foot.getBoundingClientRect(); if (f.top < want.b && f.bottom > want.t) return `${(a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 24)}: ring behind the kept footer` }
  for (let p = a.parentElement; p; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (!/(auto|scroll|hidden|clip)/.test(s.overflowX + s.overflowY)) continue
    const q = p.getBoundingClientRect()
    if (want.l < q.left || want.t < q.top || want.r > q.right || want.b > q.bottom) {
      const sides = [want.t < q.top && 'top', want.l < q.left && 'left', want.r > q.right && 'right', want.b > q.bottom && 'bottom'].filter(Boolean)
      // a scrolled list cuts the ring only when the item sits at its edge on purpose: the item is fully scrolled in
      if (sides.length) return `${(a.getAttribute('aria-label') || a.textContent || a.tagName).trim().slice(0, 24)}: ring cut at the ${sides.join(', ')} by ${p.className || p.tagName}`
    }
  }
  return null
}

// round 9g, item 8: in one pane (a sheet, the main view with its head, a dialog) no two visible texts of three
// characters or more are the same. List rows, table cells, chips on commits and menus are left out: a list repeats by
// nature. ALLOW holds the words that may stand twice, each with its reason. Self-contained: it runs in the page.
export function r9gTwice() {
  const ALLOW = new Map([
    // Settings: the segment names the scope being edited, the pill marks the profile written to the global config
    ['Global', 'scope segment and the profile pill mean two things'],
    // round 9k, item 1: the details pane's head names what it shows; the Commit row holds the hash
    ['Commit', 'the pane head and the row label of the hash'],
  ])
  // round 9s: each Repo Overview group counts its own repositories (two groups may each say "1 needs attention")
  // round 9v, part 5: a button's name quoted in a sentence (.btn-name: the New MR note says what each button does) is no second door
  const SKIP = '.btn-name, .rb-row, .mrd-commit, .kbd-help, .mrd-bar-state, .rov-grp-need, .idp-global, .rv-repo-head, .commit-row, .item, .pipe-row, .review-row, .rov-row, .pipe-job, tr, td, th, li, [role=row], [role=option], [role=listitem], .menu, .ref, .side-chip, .sr-only, [aria-hidden=true], .tip, #toasts, .cf-file, .stash-row, .wt-card, .card, .bl-line, .dv, .diff-pane, .pc-head, .mrd-activity, .note, .pl, pre, code, textarea, select, option'
  const panes = [...document.querySelectorAll('.sheet, .overlay .dialog, #main')].filter((p) => p.getClientRects().length && !p.closest('[hidden]'))
  const out = []
  for (const pane of panes) {
    const seen = new Map(), where = {}
    const w = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode()); ) {
      const text = n.textContent.replace(/\s+/g, ' ').trim()
      if (text.length < 3 || /^[\d\s.,:·•/%+-]+$/.test(text)) continue
      const el = n.parentElement
      if (!el || el.closest(SKIP)) continue
      // round 9v: a dialog's heading names what its submit button does ("Checkout main" over "Checkout main"): a title, not a second door
      if (pane.matches('.dialog') && el.closest('h1, h2, h3, .dialog-title')) continue
      // a nested pane is judged on its own
      if (el.closest('.sheet, .overlay .dialog, #main') !== pane) continue
      if (!el.getClientRects().length) continue
      // only what is on screen: a copy scrolled out of view is not seen twice
      { const r = el.getBoundingClientRect(); if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue
        for (let p = el.parentElement; p && p !== pane.parentElement; p = p.parentElement) { const ps = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(ps.overflowY + ps.overflowX)) { const q = p.getBoundingClientRect(); if (r.bottom <= q.top || r.top >= q.bottom) { r.out = 1; break } } }
        if (r.out) continue }
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue
      // covered (a sticky bar over it): not seen
      { const r = el.getBoundingClientRect(); const x = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), y = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1); const top = document.elementFromPoint(x, y); if (top && top !== el && !el.contains(top) && !top.contains(el)) continue }
      if (ALLOW.has(text.replace(/[⟦⟧]/g, ''))) continue
      seen.set(text, (seen.get(text) || 0) + 1); (where[text] ||= []).push(el.className || el.tagName)
    }
    for (const [text, k] of seen) if (k > 1) out.push(`"${text.slice(0, 40)}" ×${k} in ${pane.id ? '#' + pane.id : pane.className.split(' ')[0]} (${where[text].join(' / ')})`)
    // round 9h, item 8: the same number under the same label twice (a segment "Open 3" and a heading "All open 3")
    const units = []
    for (const el of pane.querySelectorAll('button, .section-head, .rv-repo-head, h2, h3, .pc-head, .rov-head')) {
      if (!el.getClientRects().length || el.closest('.commit-row, .item, .pipe-row, .review-row, .rov-row, .menu, .sr-only, [aria-hidden=true]') || el.closest('.sheet, .overlay .dialog, #main') !== pane) continue
      const r = el.getBoundingClientRect(); if (r.bottom <= 0 || r.top >= innerHeight) continue
      const txt = el.textContent.replace(/\s+/g, ' ').trim()
      const m = txt.match(/^(\D*?)\s*(\d+)\s*(\D*)$/)
      if (!m || txt.length > 40) continue
      // Git's verbs say what a button does, not what is counted (Thai "Commit 1 ไฟล์" beside "เตรียม commit แล้ว 1")
      const words = (m[1] + ' ' + m[3]).toLowerCase().split(/[^\p{L}]+/u).filter((x) => x.length >= 4 && !/^(commit|push|pull|fetch|merge|stash|stage|rebase|para|with|from|your|that)$/.test(x)) /* round 9v: a preposition (es por, para) is no label */
      if (words.length && !(pane.matches('.dialog') && el.closest('h1, h2, h3, .dialog-title'))) units.push({ n: m[2], words, txt, el }) // a dialog's heading is a title (as above)
    }
    for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) {
      const a = units[i], b = units[j]
      if (a.n === b.n && a.el !== b.el && !a.el.contains(b.el) && !b.el.contains(a.el) && a.words.some((x) => b.words.includes(x))) out.push(`"${a.txt}" and "${b.txt}": the same count twice in ${pane.id ? '#' + pane.id : pane.className.split(' ')[0]}`)
    }
  }
  // a toast says a thing once: no two of its visible lines with mostly the same words
  for (const t of document.querySelectorAll('#toasts .toast')) {
    const lines = t.innerText.split('\n').map((x) => x.trim()).filter((x) => x.length > 12)
    const bag = (s) => new Set(s.toLowerCase().split(/[^\p{L}\p{N}.]+/u).map((x) => x.replace(/^\.+|\.+$/g, '')).filter((x) => x.length >= 4))
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const A = bag(lines[i]), B = bag(lines[j]); const common = [...A].filter((x) => B.has(x))
      if ((common.length >= 2 && common.length / Math.min(A.size, B.size) >= 0.34) || common.some((x) => /\w\.\w/.test(x) && !/^\d/.test(x))) out.push(`toast says it twice: "${lines[i].slice(0, 50)}" / "${lines[j].slice(0, 50)}"`)
    }
  }
  return out
}

// Round 9i, item 2: no visible text is a leaked value (false, true, null, undefined, NaN, [object Object]); code, logs
// and commit text are left out
export function r9iBare() {
  const skip = 'pre, code, .mono, .pl, .log, .dv .c, .dv .n, .dv-lines, .blame, .cfg-val, .commit-subject, .subject, .msg, .commit-msg, .md, textarea, input, script, style, .git-raw, [contenteditable]'
  const out = []
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const s = n.nodeValue.trim()
    if (!s) continue
    const el = n.parentElement
    if (!el || el.closest(skip)) continue
    if (!/^(false|true|null|undefined|NaN|\[object Object\])$/.test(s) && !/undefined|\[object /.test(s)) continue
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el)
    if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[hidden], [aria-hidden="true"]')) continue
    out.push(`"${s.slice(0, 40)}" in ${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`)
  }
  return out
}

// Round 9i, item 1: every visible graph drawing is the size app.js gives it, as high as its row, its dot inside, and the
// drawing of one row meets the next with no gap
export function r9iGraph() {
  const out = []
  const svgs = [...document.querySelectorAll('svg.graph')].filter((s) => { const r = s.getBoundingClientRect(); return r.width && r.height && r.bottom > 0 && r.top < innerHeight })
  const rowOf = (s) => s.closest('.commit-row, .row, .hist-row, [class*="row"]') || s.parentElement
  for (const s of svgs) {
    const r = s.getBoundingClientRect(); const wa = +s.getAttribute('width'); const ha = +s.getAttribute('height')
    if (Math.abs(r.width - wa) > 0.6 || Math.abs(r.height - ha) > 0.6) out.push(`graph ${r.width.toFixed(1)}x${r.height.toFixed(1)}, given ${wa}x${ha}`)
    const row = rowOf(s).getBoundingClientRect()
    if (Math.abs(row.height - r.height) > 1.5) out.push(`graph ${r.height.toFixed(1)} high in a ${row.height.toFixed(1)} row`)
    const dot = [...s.querySelectorAll('circle')].pop()
    if (!dot) out.push('graph without a dot')
    else { const d = dot.getBoundingClientRect(); const cx = d.left + d.width / 2; const cy = d.top + d.height / 2; if (!d.width || cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) out.push('graph dot outside its box') }
  }
  const byParent = new Map()
  for (const s of svgs) { const p = rowOf(s).parentElement; byParent.set(p, [...(byParent.get(p) || []), s]) }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1].getBoundingClientRect(); const b = list[i].getBoundingClientRect()
      const ra = rowOf(list[i - 1]).getBoundingClientRect(); const rb = rowOf(list[i]).getBoundingClientRect()
      if (rb.top - ra.bottom > 1) continue // something stands between the two rows (an open commit)
      if (b.top - a.bottom > 1) out.push(`graph gap of ${(b.top - a.bottom).toFixed(1)} px between rows`)
    }
  }
  return [...new Set(out)].slice(0, 8)
}

// Round 9i, item 4: every part of an empty or error block shares one centre line (centred text) or one left edge
export function r9iAxis() {
  const out = []
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' }
  for (const box of document.querySelectorAll('.empty')) {
    if (!vis(box) || box.closest('[hidden]')) continue
    const parts = [...box.children].filter(vis)
    if (parts.length < 2) continue
    // the line of each part is what is drawn: its text or its own children, not its full width
    const ink = (e) => {
      const rg = document.createRange(); rg.selectNodeContents(e); const rs = [...rg.getClientRects()].filter((x) => x.width > 0)
      if (!rs.length) return e.getBoundingClientRect()
      const l = Math.min(...rs.map((x) => x.left)); const rr = Math.max(...rs.map((x) => x.right)); return { left: l, right: rr }
    }
    const boxes = parts.map((e) => [e, ink(e)])
    const centres = boxes.map(([, r]) => (r.left + r.right) / 2); const lefts = boxes.map(([, r]) => r.left)
    const spread = (a) => Math.max(...a) - Math.min(...a)
    if (spread(centres) > 2 && spread(lefts) > 2) {
      const name = (box.textContent || '').trim().slice(0, 30)
      out.push(`"${name}": centres ${centres.map((c) => c.toFixed(0)).join('/')}, lefts ${lefts.map((c) => c.toFixed(0)).join('/')}`)
    }
  }
  return out
}

// Round 9j: what the pictures of round 9i showed, checked on every picture (items 2 to 14 that can be seen at rest)
export function r9jLook() {
  const out = []
  const W = innerWidth
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0)) return false; for (let x = e; x && x !== document.body; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false } return true }
  const R = (e) => e.getBoundingClientRect()
  const ink = (e) => { const rg = document.createRange(); rg.selectNodeContents(e); const rs = [...rg.getClientRects()].filter((x) => x.width > 0); return rs.length ? { left: Math.min(...rs.map((x) => x.left)), right: Math.max(...rs.map((x) => x.right)), top: Math.min(...rs.map((x) => x.top)), bottom: Math.max(...rs.map((x) => x.bottom)), lines: new Set(rs.map((x) => Math.round(x.top))).size } : null }
  // 2: a reflog entry on the phone shows its message over the row's width and its time
  if (W <= 820) for (const row of [...document.querySelectorAll('#main .item:has(> .rk)')].filter(vis).slice(0, 6)) {
    const m = row.querySelector(':scope > .grow'), tm = row.querySelector(':scope > .meta-right')
    if (m && R(m).width < R(row).width * 0.55) out.push(`R9j-2 reflog message only ${Math.round(R(m).width)} of ${Math.round(R(row).width)} px`)
    if (!vis(tm)) out.push('R9j-2 reflog time hidden')
  }
  // 3: Tag N repositories: nothing past its card or the dialog's margin, nothing scrolls sideways
  for (const tbl of [...document.querySelectorAll('.tm-table')].filter(vis)) {
    const tr = R(tbl)
    if (tbl.scrollWidth > tbl.clientWidth + 1) out.push('R9j-3 the repositories scroll sideways')
    for (const e of tbl.querySelectorAll('.tm-row select, .tm-row input, .tm-row .dim, .tm-row .tm-warn, .tm-row .ellipsis')) if (vis(e) && R(e).right > tr.right + 0.5) out.push(`R9j-3 "${(e.value || e.textContent || '').slice(0, 16)}" past the card`)
    const dlg = tbl.closest('.dialog')
    if (dlg) { const pr = parseFloat(getComputedStyle(dlg).paddingRight) || 0; for (const e of dlg.querySelectorAll('.tm-sentence select, .tm-line select, .tm-sel')) if (vis(e) && R(e).right > R(dlg).right - pr + 0.5) out.push('R9j-3 a box past the dialog margin') }
  }
  // 4: New merge request: the target shows 12 letters or more; the footer is the last thing in the dialog
  for (const dlg of [...document.querySelectorAll('.mr-dialog')].filter(vis)) {
    const tin = dlg.querySelector('.mr-target-ref input, .mr-target-ref .combo')
    if (tin && vis(tin)) { const fs = parseFloat(getComputedStyle(tin).fontSize) || 14; const room = R(tin).width - 40; if (room < fs * 0.55 * 12) out.push(`R9j-4 the target shows fewer than 12 letters (${Math.round(R(tin).width)} px)`) }
    const foot = [...dlg.querySelectorAll(':scope > .buttons, .buttons:last-child')].filter(vis).at(-1)
    if (foot) { const fb = R(foot).bottom; const dr = R(dlg); for (const e of dlg.querySelectorAll('input, textarea, label, .field')) { if (!vis(e) || foot.contains(e)) continue; const r = R(e); const seen = document.elementFromPoint(r.left + Math.min(r.width / 2, 8), Math.min(r.top + 4, innerHeight - 1)); if (r.top >= fb - 1 && r.top < Math.min(dr.bottom, innerHeight) && seen && (seen === e || e.contains(seen))) { out.push('R9j-4 a field shows below the footer'); break } } }
  }
  // 5 (round 9k, item 12 replaces 9j's one row of four): every action of the MR bar keeps its label on one line inside
  // its button; one row when they fit, otherwise rows of two (never three and one); 40 px targets on a phone
  for (const bar of [...document.querySelectorAll('.mr-detail .mrd-bar')].filter(vis)) {
    const btns = [...bar.querySelectorAll(':scope > .btn')].filter(vis)
    for (const b of btns) { const lh = parseFloat(getComputedStyle(b).lineHeight) || 16; if (b.scrollWidth > b.clientWidth + 1 || b.getClientRects().length > 1 || [...b.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim() && (() => { const r = document.createRange(); r.selectNodeContents(n); return r.getClientRects().length > 1 })())) { out.push(`R9j-5 "${b.textContent.trim()}" breaks or runs out of its button`); break } }
    const rows = new Map(); for (const b of btns) { const k = Math.round(R(b).top); rows.set(k, (rows.get(k) || 0) + 1) }
    const sizes = [...rows.values()]
    // round 9n: one row at every width (the rest goes into "…")
    if (sizes.length > 1) out.push(`R9j-5 the ${btns.length} actions stand in rows of ${sizes.join('+')}`)
    if (W <= 460) for (const b of btns) if (R(b).height < 39.5) { out.push(`R9j-5 "${b.textContent.trim()}" ${Math.round(R(b).height)} px high`); break }
  }
  // 7: no date hint at rest
  const df = document.querySelector('.date-float.on'); if (df && vis(df)) out.push(`R9j-7 the date hint "${df.textContent}" shows at rest`)
  // 8: a conflict chip has the same padding on both sides; the banner the same space above and below
  for (const c of [...document.querySelectorAll('.side-chip')].filter(vis)) {
    const cr = R(c), first = [...c.children].filter(vis)[0], last = [...c.children].filter(vis).at(-1)
    if (!first || !last) continue
    const l = R(first).left - cr.left, ir = ink(last), r = cr.right - (ir ? ir.right : R(last).right)
    if (Math.abs(l - r) > 2.5) out.push(`R9j-8 chip "${c.textContent.trim().slice(0, 20)}" padding ${l.toFixed(0)} / ${r.toFixed(0)}`)
  }
  for (const b of [...document.querySelectorAll('#banner > .banner')].filter(vis)) {
    const host = b.parentElement, hr = R(host), br = R(b)
    const above = br.top - hr.top, below = hr.bottom - br.bottom
    if (Math.abs(above - below) > 2.5) out.push(`R9j-8 banner ${above.toFixed(0)} px above, ${below.toFixed(0)} below`)
  }
  // 9: a badge is no choice
  for (const p of [...document.querySelectorAll('span.pill.on')].filter(vis)) { const cs = getComputedStyle(p); if (cs.boxShadow !== 'none' || +cs.fontWeight >= 600) out.push(`R9j-9 badge "${p.textContent.trim()}" drawn as a choice`) }
  // 10: the item open in a sheet is marked in its list, and only it
  for (const [sheetSel, rowSel, what] of [['.sheet.mr-detail', '#main .review-row', 'MR'], ['.sheet .pd-bar, .sheet .pipe-jobhead', '#main .pipe-list .pipe-row', 'pipeline']]) {
    if (!document.querySelector(sheetSel)) continue
    const rows = [...document.querySelectorAll(rowSel)].filter(vis)
    if (!rows.length) continue
    const cur = rows.filter((r) => r.getAttribute('aria-current') === 'true')
    const keys = new Set(cur.map((r) => r.dataset.url || r.getAttribute('title') || r.textContent.trim()))
    if (!cur.length || keys.size !== 1) out.push(`R9j-10 ${cur.length} ${what} rows marked open`)
  }
  // 11: the stash form starts at the left edge of "Stashes"
  const sf = document.querySelector('.stash-form > input'); const sh = [...document.querySelectorAll('#main .section-head')].find((h) => vis(h) && /Stash/.test(h.textContent))
  if (sf && sh && vis(sf)) { const il = R(sf).left, hl = ink(sh.firstChild?.nodeType === 3 ? sh : sh)?.left; if (hl != null && Math.abs(il - hl) > 1.5) out.push(`R9j-11 stash form at ${il.toFixed(0)}, "Stashes" at ${hl.toFixed(0)}`) }
  // 12: no capitals by style except the conflict sides
  for (const e of document.querySelectorAll('body *')) { if (!e.firstChild || e.closest('.side-k, .res-side-head, svg, script, style')) continue; if (getComputedStyle(e).textTransform === 'uppercase' && [...e.childNodes].some((n) => n.nodeType === 3 && /[a-z]/.test(n.nodeValue)) && vis(e)) { out.push(`R9j-12 "${e.textContent.trim().slice(0, 20)}" in capitals`); break } }
  // 13: each server's "Open …" link under its line
  for (const li of [...document.querySelectorAll('.srv-line')].filter(vis)) { const a = li.querySelector('.srv-open'), w = [...li.querySelectorAll('.srv-what, .srv-short')].find(vis); if (a && w && vis(a) && R(a).top < R(w).bottom - 1) out.push(`R9j-13 "${a.textContent.trim()}" beside its line`) }
  // 14: an identity card has four borders, its inner line as wide as the card
  for (const c of [...document.querySelectorAll('.idp')].filter(vis)) { const cs = getComputedStyle(c); const sides = ['Top', 'Right', 'Bottom', 'Left'].filter((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none'); if (sides.length < 4) out.push(`R9j-14 identity card borders: ${sides.join(', ')}`); const ac = c.querySelector('.idp-actions'); if (ac && vis(ac)) { const d = R(c).width - 2 - R(ac).width; if (Math.abs(d) > 1.5) out.push(`R9j-14 the inner line ${Math.round(R(ac).width)} px in a ${Math.round(R(c).width)} px card`) } }
  return [...new Set(out)].slice(0, 12)
}

// Round 9k: checks on every picture. Each one reads only what was on screen before the round (no new classes), so it
// fails on bb088fd where the fault was there.
export function r9kLook() {
  const out = []
  const W = innerWidth, H = innerHeight
  const R = (e) => e.getBoundingClientRect()
  const vis = (e) => { if (!e) return false; const r = R(e); if (!(r.width > 0 && r.height > 0)) return false; for (let x = e; x && x !== document.body; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) return false } return true }
  const touch = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
  // 8: no button inside a button or a role=button (its own Enter and Space are lost)
  for (const b of document.querySelectorAll('button button, [role=button] button, button [role=button]')) { out.push(`R9k-8 a button inside a button: "${(b.title || b.getAttribute('aria-label') || b.textContent || '').trim().slice(0, 40)}"`); break }
  // 8: the closed phone drawer is not in the Tab order
  { const sd = document.getElementById('side'); if (sd && W <= 820 && !document.body.classList.contains('side-open')) { const f = [...sd.querySelectorAll('button, a[href], input, [tabindex]:not([tabindex="-1"])')].find((e) => getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert]') && e.getClientRects().length); if (f) out.push(`R9k-8 the closed drawer still takes the focus: "${(f.title || f.textContent || '').trim().slice(0, 40)}"`) } }
  // round 9l (review): two buttons side by side keep at least 4 px between them (no word against the next icon)
  for (const row of document.querySelectorAll('.commit-box > .row, .cb-ai, .actions-wrap, .mrd-bar')) { if (!vis(row)) continue; const bs = [...row.querySelectorAll(':scope > .btn, :scope > button')].filter(vis); for (const b0 of bs) if (b0.scrollWidth > b0.clientWidth + 2) { out.push(`R9l-gap "${b0.textContent.trim().slice(0, 16)}" runs out of its button`); break } for (let i = 1; i < bs.length; i++) { const a = R(bs[i - 1]), b = R(bs[i]); if (Math.abs(a.top - b.top) < 4 && b.left - a.right < 3.5 && b.left > a.left) { out.push(`R9l-gap "${bs[i - 1].textContent.trim().slice(0, 16)}" and "${bs[i].textContent.trim().slice(0, 16)}" touch (${Math.round(b.left - a.right)} px)`); break } } }
  // round 9l, item 5: no single character alone on a line (ko, ja, zh-CN, th); Korean never breaks inside a word
  { const lang = document.documentElement.lang || window.__LOC || ''
    if (/^(ko|ja|zh|th)/.test(lang)) {
      const rng = document.createRange(); const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n, found = 0
      while ((n = tw.nextNode()) && found < 3) {
        const tx = n.textContent; if (tx.trim().length < 3 || tx.length > 300) continue
        const e = n.parentElement; if (!e || !vis(e) || e.closest('script, style, svg, .mono, code, pre, .sr-only, [aria-hidden="true"]')) continue
        if (getComputedStyle(e).whiteSpace.startsWith('nowrap') || getComputedStyle(e).whiteSpace === 'pre') continue
        rng.selectNodeContents(n); if (rng.getClientRects().length < 2) continue
        const tops = []; for (let i = 0; i < tx.length; i++) { rng.setStart(n, i); rng.setEnd(n, i + 1); const q = rng.getClientRects()[0]; tops.push(q ? Math.round(q.top) : null) }
        const t2 = tx.trimEnd(); const last = t2.length - 1
        // round 9m: the whole last line counts, so a one-letter word after a space ("들어오는 / 쪽") is caught too (R9l-5 looked only at a break inside a word)
        const lineStart = tops[last] == null ? -1 : tops.findIndex((tp) => tp === tops[last])
        if (lineStart > 0 && tx.slice(lineStart).trim().length === 1) { out.push(`R9l-5 one character alone on a line: "…${t2.slice(-8)}"`); found++; continue }
        if (last > 0 && tops[last] != null && tops[last - 1] != null && tops[last] > tops[last - 1] && /\S/.test(tx[last - 1])) { out.push(`R9l-5 one character alone on a line: "…${t2.slice(-8)}"`); found++; continue }
        if (lang === 'ko') for (let i = 1; i < tx.length; i++) if (tops[i] != null && tops[i - 1] != null && tops[i] > tops[i - 1] && /[\uac00-\ud7a3]/.test(tx[i]) && /[\uac00-\ud7a3]/.test(tx[i - 1])) { out.push(`R9l-5 a Korean word breaks inside: "${tx.slice(Math.max(0, i - 6), i)}/${tx.slice(i, i + 4)}"`); found++; break }
      }
    } }
  // round 9l, item 4: the commit's actions on one row at 360-400 (More may be "…" with its name), two rows at 320
  for (const w of [...document.querySelectorAll('.actions-wrap')].filter((x) => vis(x) && x.closest('.commit-inline, .sheet, .cd-body, .dock'))) {
    const bs = [...w.children].filter(vis); if (bs.length < 2) continue
    const rows = new Set(bs.map((b) => Math.round(R(b).top))).size
    const lone = bs.length > 2 && rows > 1 && new Set(bs.slice(1).map((b) => Math.round(R(b).top))).size && bs.filter((b) => Math.round(R(b).top) === Math.round(R(bs[bs.length - 1]).top)).length === 1
    const ww = R(w).width // the row's own room: the two-column details (750-820) give it a phone's width
    if (ww >= 330 && W <= 820 && rows > 1) out.push(`R9l-4 the commit's actions take ${rows} rows in ${Math.round(ww)} px at ${W} px`)
    else if (ww < 330 && (rows > 2 || lone)) out.push(`R9l-4 the commit's actions take ${rows} rows${lone ? ' with one alone' : ''} at ${W} px`)
    const more = bs.find((b) => /More/.test(b.getAttribute('aria-label') || b.textContent)); if (more && !more.textContent.trim() && !more.getAttribute('aria-label')) out.push('R9l-4 "…" has no name')
    break
  }
  // round 9l, item 3: the Repo Overview totals line: its neighbours' left edge, even space above and below
  { const tl = document.querySelector('.rov-totals'); const scr = tl && tl.closest('#main'); if (tl && vis(tl) && !(scr && scr.scrollTop > 2)) { const r = R(tl); const prev = tl.previousElementSibling; const kids = [...document.querySelectorAll('.rov-filterbar > *')].filter(vis); const nextEl = kids.length ? { getBoundingClientRect: () => ({ top: Math.min(...kids.map((k) => R(k).top)), left: Math.min(...kids.map((k) => R(k).left)), bottom: 0 }) } : null
    const range = document.createRange(); range.selectNodeContents(tl); const tx = [...range.getClientRects()][0] || r
    const firstText = (el) => { const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let x; while ((x = tw.nextNode())) if (x.textContent.trim() && vis(x.parentElement)) { const q = document.createRange(); q.selectNodeContents(x); return q.getClientRects()[0]?.left } return R(el).left }
    const fb = document.querySelector('.rov-filterbar'); const lefts = [prev && R(prev.querySelector('button, .rov-chip, span') || prev).left, fb && vis(fb) && R(fb).left].filter((x) => x != null)
    if (lefts.some((x) => Math.abs(x - tx.left) > 1.5)) out.push(`R9l-3 the totals line starts at ${Math.round(tx.left)} px, its neighbours at ${lefts.map(Math.round).join(', ')}`)
    const above = prev ? tx.top - R(prev).bottom : 99, below = nextEl ? R(nextEl).top - R(tl).bottom : 99
    if (Math.abs(above - below) > 2.5 || Math.min(above, below) < 6) out.push(`R9l-3 the totals line has ${Math.round(above)} px above and ${Math.round(below)} px below`) } }
  // round 9n: no totals line under Repo Overview's counts; each count's name says its total
  if ([...document.querySelectorAll('.rov-totals')].some(vis)) out.push('R9n-totals a totals line under the Repo Overview counts')
  for (const c of [...document.querySelectorAll('.rov-count[data-k=changes], .rov-count[data-k=behind], .rov-count[data-k=ahead]')].filter(vis)) if (!/\d.*\d/.test(c.getAttribute('aria-label') || '')) out.push(`R9n-totals the count "${c.textContent.trim()}" does not name its total`)
  // 1: a commit's details name its hash once (in the Commit row), not again in the head
  for (const hd of [...document.querySelectorAll('.sheet.dock .sheet-title, .commit-inline .inline-head')].filter(vis))
    if (/\b[0-9a-f]{7}\b/.test(hd.textContent)) out.push(`R9k-1 the details head repeats the hash: "${hd.textContent.trim().slice(0, 40)}"`)
  // 10: the whole subject can be read in the details (no cut with …, at every width)
  for (const s of [...document.querySelectorAll('.commit-inline .inline-head strong, .sheet.dock .commit-detail > div:first-child')].filter(vis))
    if (s.scrollWidth > s.clientWidth + 1 && getComputedStyle(s).textOverflow === 'ellipsis') out.push(`R9k-10 the subject is cut: "${s.textContent.slice(0, 30)}…"`)
  // 2: Settings says where it saves once (under the scope switch), the save bar has no second sentence about it
  for (const n of [...document.querySelectorAll('.cfg-save')].filter(vis)) { const tx = n.textContent; if (/global git config|\.git\/config|configuración global|\.gitconfig/i.test(tx)) out.push('R9k-2 the save bar repeats where it saves') }
  // 3: the identity the fields hold is not a card too
  const fields = [...document.querySelectorAll('.form .cfg-field input')].filter(vis).map((i) => i.value.trim()).filter(Boolean)
  for (const card of [...document.querySelectorAll('.idp')].filter(vis)) {
    const tx = card.textContent
    const name = fields[0], mail = fields.find((v) => v.includes('@'))
    if (name && mail && tx.includes(name) && tx.includes(mail)) out.push(`R9k-3 the card "${name}" repeats the Identity fields`)
  }
  // 4: with details docked the graph keeps Commit while Message keeps 320 px (by room, not by window width)
  const gh = document.querySelector('#main .graph-head')
  if (gh && vis(gh) && document.querySelector('.sheet.dock') && W > 820) {
    const msg = gh.querySelector('.commit-text'), hash = gh.querySelector('.col-hash'), auth = gh.querySelector('.col-author')
    const hw = 64
    if (msg && hash && !vis(hash) && R(msg).width - hw >= 320) out.push(`R9k-4 Commit column hidden with ${Math.round(R(msg).width)} px for Message`)
    if (msg && ((hash && vis(hash)) || (auth && vis(auth))) && R(msg).width < 319) out.push(`R9k-4 Message only ${Math.round(R(msg).width)} px`)
  }
  // 5: Repo Overview's totals (files changed, commits to pull and push, branches) are on screen
  const rovCounts = document.querySelector('.rov-counts')
  if (rovCounts && vis(rovCounts)) {
    const txt = document.getElementById('main').innerText
    const tot = [...document.querySelectorAll('.rov-totals')].find(vis)
    // round 9n replaced the line: the totals are in the counts' tooltips and names (R9n-totals)
    void txt
    if (tot && /(^|\D)0 /.test(tot.textContent)) out.push(`R9k-5 a zero in the totals: "${tot.textContent}"`)
  }
  // 6: no lone divider in the toolbar: each visible divider stands between two visible buttons
  const tb = document.getElementById('toolbar')
  if (tb && vis(tb)) {
    const kids = [...tb.children].filter((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none')
    kids.forEach((e, i) => { if (!e.matches('.tb-sep') || getComputedStyle(e).visibility === 'hidden') return; const prev = kids[i - 1], next = kids[i + 1]; if (!prev || !next || getComputedStyle(prev).visibility === 'hidden' || getComputedStyle(next).visibility === 'hidden' || next.matches('.tb-sep')) out.push('R9k-6 a lone divider stands in the toolbar') })
    // 13: Fetch, Pull, Push and Stash keep their words, inside the screen, and the toolbar does not run past it
    const IN_TAB_WIDE = !!document.querySelector('header.fit-tb-stash')
    // round 9p: the side panel's page (index.html) is sized as a side panel even in a wide test window; its toolbar is checked by sidebar.mjs
    const SIDE_PAGE = /\/index\.html$/.test(location.pathname) && innerWidth > 820
    if (!SIDE_PAGE) for (const b of [...tb.querySelectorAll('[data-op=fetch], [data-op=pull], [data-op=push], [data-op=stash]')]) {
      if (getComputedStyle(b).visibility === 'hidden' || !b.getClientRects().length) continue
      const l = b.querySelector('.tb-label')
      // round 9m: the wide header may drop words, one button at a time in one order (Stash, Fetch, Pull, Push last)
      const ORDER = ['stash', 'fetch', 'pull', 'push']
      const word = (op) => { const x = tb.querySelector(`[data-op=${op}] .tb-label`); return x && vis(x) && x.textContent.trim() }
      if (!l || !vis(l) || !l.textContent.trim()) { if (!IN_TAB_WIDE || ORDER.slice(0, ORDER.indexOf(b.dataset.op)).some(word)) out.push(`R9k-13 "${b.dataset.op}" shows no word${IN_TAB_WIDE ? ' while one before it in the order keeps its word' : ''}`) }
      else if (R(l).right > W + 0.5 || R(l).left < -0.5) out.push(`R9k-13 the word of "${b.dataset.op}" is outside the screen`)
    }
    if (tb.scrollWidth > tb.clientWidth + 1) out.push(`R9k-13 the toolbar runs past its width (${tb.scrollWidth} > ${tb.clientWidth})`)
  }
  // 9: a list that could not be loaded never says it is empty
  const empties = [...document.querySelectorAll('#main .empty, .sheet .empty')].filter(vis).map((e) => e.textContent)
  const problem = [...document.querySelectorAll('#main .http-notice, #main .setup-problem, #main [role=alert]')].some(vis)
  if (problem && empties.some((x) => /^.{0,4}(No open merge requests|No merge requests|No stashes|No worktrees|No pipelines)/.test(x.trim()))) out.push('R9k-9 a list that could not be loaded says it is empty')
  if (problem && empties.length && [...document.querySelectorAll('#main .rv-updated')].some(vis) && empties.some((x) => /Could not load|No open/.test(x))) out.push('R9k-9 "Updated" shown over a list that was not loaded')
  // 11: two rows of the same file name in one list never look the same
  for (const list of [...document.querySelectorAll('#main .view, .sheet-body, .if-scroll')].filter(vis)) {
    const seen = new Map()
    for (const row of [...list.querySelectorAll('.item')].filter(vis).slice(0, 80)) {
      const name = row.querySelector('.file-name')?.textContent.trim(); if (!name) continue
      const look = row.innerText.replace(/\s+/g, ' ').trim()
      const k = name + '|' + look
      if (seen.has(k) && seen.get(k) !== row.getAttribute('data-path')) { out.push(`R9k-11 two "${name}" rows look the same`); break }
      seen.set(k, row.getAttribute('data-path'))
    }
  }
  // 14: one size per kind of button (desktop; touch keeps 40 px targets)
  if (W > 820 && matchMedia('(hover: hover)').matches) {
    const px = (e, p) => parseFloat(getComputedStyle(e)[p])
    for (const b of [...document.querySelectorAll('.actions-wrap > .btn, .mrd-bar > .btn, .mrd-bar-state .btn, .mrw .btn, .cfg-save .btn, .overlay .buttons .btn')].filter(vis)) {
      if (b.closest('.item, .rov-row, .review-row, .cf-file, .pipe-row, .idp')) continue
      if (Math.abs(R(b).height - 30) > 1 || px(b, 'fontSize') !== 13) { out.push(`R9k-14 action "${b.textContent.trim().slice(0, 20)}" is ${Math.round(R(b).height)} px / ${px(b, 'fontSize')} px (want 30 / 13)`); break }
    }
    for (const b of [...document.querySelectorAll('.btn')].filter(vis)) {
      if (!b.innerText.trim()) continue // an icon-only button is square
      const want = b.matches('.primary') ? 12 : 8
      if (Math.abs(px(b, 'paddingLeft') - want) > 0.5) { out.push(`R9k-14 "${b.textContent.trim().slice(0, 20)}" has ${px(b, 'paddingLeft')} px side padding (want ${want})`); break }
    }
    const radii = new Set([...document.querySelectorAll('.icon-btn, .density-btn')].filter(vis).map((e) => getComputedStyle(e).borderTopLeftRadius))
    if (radii.size > 1) out.push(`R9k-14 icon buttons with ${radii.size} radii (${[...radii].join(', ')})`)
    const looks = new Set([...document.querySelectorAll('.tab .badge, .side-head .count, .section-head .count')].filter(vis).map((e) => { const cs = getComputedStyle(e); return cs.fontSize + '/' + cs.fontWeight + '/' + cs.borderTopLeftRadius }))
    if (looks.size > 1) out.push(`R9k-14 counts in ${looks.size} looks (${[...looks].join(' · ')})`)
  }
  for (const stage of [...document.querySelectorAll('.pipe-stage, .pipe-stages > *')].filter(vis)) {
    const hs = new Set([...stage.querySelectorAll('.pipe-job')].filter(vis).map((j) => Math.round(R(j).height)))
    if (hs.size > 1) { out.push(`R9k-14 job cards of ${[...hs].join(' and ')} px in one pipeline`); break }
  }
  const allJobs = new Set([...document.querySelectorAll('.pipe-job')].filter(vis).map((j) => Math.round(R(j).height)))
  if (allJobs.size > 1 && !out.some((x) => x.includes('job cards'))) out.push(`R9k-14 job cards of ${[...allJobs].join(' and ')} px`)
  // 16: a toast never lies over the repository or branch picker
  const pickers = [...document.querySelectorAll('#repoBtn, header .branch-chip')].filter(vis).map(R)
  for (const ts of [...document.querySelectorAll('#toasts > .toast')].filter(vis)) if (pickers.some((p) => touch(p, R(ts)))) out.push(`R9k-16 a toast covers the repository or branch picker`)
  // 18: reflog rows on the phone: 6 px above and below, nothing touching the line under the row
  if (W <= 820) for (const row of [...document.querySelectorAll('#main .item:has(> .rk)')].filter(vis).slice(0, 8)) {
    const rr = R(row), bottom = Math.max(...[...row.children].filter(vis).map((c) => R(c).bottom)), top = Math.min(...[...row.children].filter(vis).map((c) => R(c).top))
    if (rr.bottom - bottom < 5.5 || top - rr.top < 5.5) { out.push(`R9k-18 reflog row content ${Math.round(top - rr.top)} px from its top, ${Math.round(rr.bottom - bottom)} px from its bottom (want 6)`); break }
  }
  return out
}

// round 9r, item 26: the controls under root that have no accessible name (a placeholder alone is not one)
export function r9rUnnamed(root) {
  const vis = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden], [aria-hidden=true]')
  const txt = (e) => (e?.textContent || '').replace(/\s+/g, ' ').trim()
  const out = []
  for (const e of root.querySelectorAll('input:not([type=hidden]), select, textarea, button, [role=checkbox], [role=switch], summary')) {
    if (!vis(e) && !(e.matches('input[type=checkbox], input[type=radio]') && e.closest('label') && vis(e.closest('label')))) continue
    const by = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => txt(document.getElementById(id))).join(' ')
    const forL = e.id ? txt(document.querySelector(`label[for="${CSS.escape(e.id)}"]`)) : ''
    const wrap = e.matches('input, select, textarea') ? txt(e.closest('label')) : ''
    const own = e.matches('button, summary, [role=checkbox], [role=switch]') ? txt(e) : ''
    const name = (e.getAttribute('aria-label') || '').trim() || by || forL || wrap || own || (e.title || '').trim() || (e.matches('input[type=button], input[type=submit]') ? e.value : '')
    if (!name) out.push(`${e.tagName.toLowerCase()}${e.type && e.tagName === 'INPUT' ? '[' + e.type + ']' : ''}.${String(e.className).split(' ')[0] || ''}${e.placeholder ? ' (placeholder "' + e.placeholder + '")' : ''}`)
  }
  return [...new Set(out)]
}
