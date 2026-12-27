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
