// Round 5, point 5: every visible element's type, weight, radius, padding and gap lie inside the reduced sets.
// Exported as a function body that runs in the page (page.evaluate(new Function(...))).
export const SETS = {
  font: [11, 12, 13, 16, 24],
  weight: [400, 500, 600],
  radius: [0, 4, 6, 8],
  pad: [0, 2, 4, 8, 12, 16, 24],
  gap: [0, 4, 8, 12, 16]
}
// Runs in the page: returns [{ what, value, sel }] for values outside the sets (first 3 elements per distinct value).
export function scanValues(sets) {
  const out = new Map()
  const name = (e) => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : '')
  const add = (what, v, e) => { const k = what + ' ' + v; const r = out.get(k) || { what, value: v, n: 0, sel: [] }; r.n++; if (r.sel.length < 3) r.sel.push(name(e)); out.set(k, r) }
  const px = (s) => parseFloat(s) || 0
  const near = (v, list) => list.some((x) => Math.abs(v - x) < 0.05)
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('svg') || e.closest('.dv .l, .dv .ds, .pipe-log, pre, code, .md-body, .mrd-desc .md, #__probe')) continue
    const r = e.getBoundingClientRect()
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
    const cs = getComputedStyle(e)
    if (cs.visibility === 'hidden' || +cs.opacity === 0) continue
    const hasText = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (hasText) {
      if (px(cs.fontSize) > 0 && !near(px(cs.fontSize), sets.font)) add('font-size', px(cs.fontSize), e)
      if (!sets.weight.includes(+cs.fontWeight)) add('font-weight', +cs.fontWeight, e)
    }
    for (const c of ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius']) {
      const v = cs[c]; if (v.includes('%')) continue
      const n = px(v); if (n >= Math.min(r.width, r.height) / 2 - 0.5 || n >= 99) continue // full
      if (!near(n, sets.radius)) add('radius', n, e)
    }
    for (const c of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft']) { const n = px(cs[c]); if (!near(n, sets.pad)) add('padding', n, e) }
    if (/flex|grid/.test(cs.display)) for (const c of ['rowGap', 'columnGap']) { const v = cs[c]; if (v === 'normal') continue; const n = px(v); if (!near(n, sets.gap)) add('gap', n, e) }
  }
  return [...out.values()].sort((a, b) => b.n - a.n)
}

// Round 9h, item 7: one scale. Icons: 14 in buttons, tabs and the header; 12 inside chips, badges, rows and section
// headings; 10 for small chevrons only; one size for empty states. Sidebar headings one height, segmented controls one
// height, icon buttons at most two heights. Radii 4, 6, 8 or round. A new value fails.
export const SCALE = {
  icon: { control: [14], inner: [12], chevron: [10, 12, 14], empty: [28] },
  sideHead: 1, // distinct heights allowed
  segmented: 1,
  iconBtn: 2,
  radius: [0, 4, 6, 8]
}
export function scanScale(S) {
  const out = []
  const seen = new Map()
  const nm = (e) => { const c = e.closest('[class]:not(span[style])') || e; return c.tagName.toLowerCase() + '.' + [...c.classList].slice(0, 2).join('.') }
  const add = (k, e) => { if (seen.has(k)) return; seen.set(k, 1); out.push(k + ' (' + nm(e) + (e.parentElement ? ' in ' + nm(e.parentElement.closest('[class]') || e.parentElement) : '') + ')') }
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && getComputedStyle(e).visibility !== 'hidden' }
  const INNER = '.chip, .pill, .badge, .ref, .item, .pipe-row, .review-row, .rov-row, .commit-row, .section-head, .side-head, .rov-grp, .rov-chip, .tm-chip, .side-chip, .count, .status-letter, .ref-chip, .branch-chip, .ci, .toast, .banner, li, tr, .rv-search-wrap, .rov-search-wrap, .graph-search-wrap, .rov-foot, .rv-repo-head, .review-badges, .idp-title, .pc-ref, .pc-status, .pc-time, .commit-subject, .rov-cells, .dim'
  for (const svg of document.querySelectorAll('svg')) {
    if (!vis(svg) || svg.closest('.graph-svg, .graph, canvas, .dv, .avatar, .spark, .chart, .logo, .md-body, .pc-dot')) continue
    if ([svg, svg.parentElement, svg.parentElement?.parentElement].some((x) => x && getComputedStyle(x).animationName !== 'none')) continue // a spinner turns: its box grows
    const w = Math.round(svg.getBoundingClientRect().width)
    if (svg.closest('.empty') && !svg.closest('button')) { if (!S.icon.empty.includes(w)) add(`empty-state icon ${w}`, svg); continue }
    const isChevron = /^(down|up|left|right)$/.test(svg.parentElement?.dataset?.i || '')
    if (isChevron) { if (!S.icon.chevron.includes(w)) add(`chevron ${w}`, svg); continue }
    const inner = !!svg.closest('.ci') || (svg.closest(INNER) && !svg.closest('.icon-btn, .tab, header button, #toolbar button, .btn')) // round 9p, item 8: a CI badge is a badge (12) wherever it sits
    const want = inner ? S.icon.inner : S.icon.control
    if (!want.includes(w)) add(`${inner ? 'inner' : 'control'} icon ${w} ${nm(svg.parentElement.parentElement || svg)}`, svg.parentElement.parentElement || svg)
  }
  const heights = (sel) => { const m = new Map(); for (const e of document.querySelectorAll(sel)) if (vis(e)) { const h = Math.round(e.getBoundingClientRect().height); if (!m.has(h)) m.set(h, e) } return m }
  const sh = heights('#side .section-head, .side .section-head, #side .side-head')
  if (sh.size > S.sideHead) add(`sidebar headings in ${sh.size} heights: ${[...sh.keys()].join(', ')}`, [...sh.values()][0])
  const sg = heights('.segmented')
  if (sg.size > S.segmented) add(`segmented controls in ${sg.size} heights: ${[...sg.keys()].join(', ')}`, [...sg.values()][0])
  const ib = heights('.icon-btn')
  if (ib.size > S.iconBtn) add(`icon buttons in ${ib.size} heights: ${[...ib.keys()].sort((a, b) => a - b).join(', ')}`, [...ib.values()][0])
  for (const e of document.querySelectorAll('body *')) {
    if (!vis(e) || e.closest('svg, .graph, .md-body, pre')) continue
    const cs = getComputedStyle(e); const r = e.getBoundingClientRect()
    for (const c of ['borderTopLeftRadius', 'borderBottomRightRadius']) {
      const v = cs[c]; if (v.includes('%')) continue
      const n = parseFloat(v) || 0; if (n >= Math.min(r.width, r.height) / 2 - 0.5 || n >= 99) continue
      if (!S.radius.some((x) => Math.abs(x - n) < 0.05)) add(`radius ${n}`, e)
    }
  }
  return out
}
