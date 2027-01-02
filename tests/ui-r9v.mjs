// Round 9v checks, run in the page (each function is self-contained: it goes to page.evaluate as it is).
//   r9vRows   everything in one row has one centre line: icons, chips, badges, buttons and the words (their first line,
//             measured by Range.getClientRects) of one flex row differ by at most 1 px
//   r9vFrame  the focused control's frame (outline or ring) is whole: no ancestor that clips cuts it, nothing that is
//             not its own ancestor lies over it
//   r9vCut    a text is cut only when its row has no room left: cut (scrollWidth > clientWidth) while the free space
//             beside it in its row is larger than what is missing is a fault
//   r9vFields the fields of one row have one top

export function r9vRows() {
  const out = []
  const vis = (e) => { if (!e.getClientRects().length) return false; const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth }
  const painted = (e) => { const cs = getComputedStyle(e); return (cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) || ['Top', 'Bottom'].every((s) => parseFloat(cs['border' + s + 'Width']) > 0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs['border' + s + 'Color'])) }
  // the x-height's centre of a run of words: its baseline (the line box's bottom less the font's descent) less half the x-height
  const cv = document.createElement('canvas').getContext('2d'), metric = new Map()
  const xMid = (node, q) => { const cs = getComputedStyle(node.parentElement); const f = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; if (!metric.has(f)) { cv.font = f; const m = cv.measureText('x'); metric.set(f, { xh: m.actualBoundingBoxAscent, asc: m.fontBoundingBoxAscent, desc: m.fontBoundingBoxDescent }) } const M = metric.get(f); const scale = q.height / (M.asc + M.desc || q.height); const base = q.bottom - M.desc * scale; return base - (M.xh * scale) / 2 }
  const firstText = (e) => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() && n.parentElement && vis(n.parentElement) && !n.parentElement.closest('.sr-only, .mrd-avatar, .avatar') ? 1 : 2) }); const n = w.nextNode(); if (!n) return null; const g = document.createRange(); g.selectNodeContents(n); const rs = [...g.getClientRects()].filter((q) => q.width > 0.5 && q.height > 0.5); return rs[0] ? { y: (rs[0].top + rs[0].bottom) / 2, x: xMid(n, rs[0]), top: rs[0].top, bottom: rs[0].bottom } : null }
  const name = (e) => ((e.getAttribute('aria-label') || e.textContent || e.className || e.tagName) + '').replace(/\s+/g, ' ').trim().slice(0, 24)
  // the centre of one item: a control, a painted shape or an icon by its box; the rest by its first line of words
  const centre = (e) => {
    // a wrapper with one thing in it and no words of its own (the +N refs' wrap) stands where that thing stands
    { const kids = [...e.children].filter(vis); if (kids.length === 1 && ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !e.matches('button, [role=button], a, input, select, textarea') && !painted(e)) return centre(kids[0]) }
    // a control without a shape of its own (a ghost button) stands where its icon or words stand
    // (one with a painted chip inside, a Repo Overview tag, stands where that chip stands)
    if (e.matches('button, [role=button], a') && !painted(e)) { const pc = [...e.children].find((k) => vis(k) && painted(k)); if (pc) return centre(pc) }
    if (e.matches('button, [role=button], a') && !painted(e)) { const s = [...e.querySelectorAll('svg, img')].find(vis); if (s) { const r = s.getBoundingClientRect(); const w = firstText(e); if (w && w.top >= r.bottom - 1) return { y: (r.top + w.bottom) / 2, kind: 'icon' } /* its words under its icon: both together */; return { y: (r.top + r.bottom) / 2, kind: 'icon' } } const t = firstText(e); if (t) return { y: t.y, kind: 'words' } }
    if (e.matches('svg, img, button, [role=button], input, select, textarea, .pill, .chip, .ref, .badge, .count, .ci, .kbd') || painted(e)) { const r = e.getBoundingClientRect(); return { y: (r.top + r.bottom) / 2, kind: 'box' } }
    const t = firstText(e); if (t) return { y: t.y, kind: 'words' }
    const s = e.querySelector('svg, img'); if (s && vis(s)) { const r = s.getBoundingClientRect(); return { y: (r.top + r.bottom) / 2, kind: 'icon' } }
    return null
  }
  const scopes = [...document.querySelectorAll('header, #main, #side, .overlay, .menu, .sheet, .toast, .banner')].filter(vis)
  const seen = new Set()
  for (const sc of scopes) for (const row of [sc, ...sc.querySelectorAll('*')]) {
    if (seen.has(row) || !vis(row)) continue; seen.add(row)
    const cs = getComputedStyle(row)
    if (!(/flex/.test(cs.display) && /^row/.test(cs.flexDirection)) && !/grid/.test(cs.display)) continue
    const kids = [...row.children].filter((k) => vis(k) && !/absolute|fixed/.test(getComputedStyle(k).position) && !k.matches('.sr-only, .grow:empty, .spacer, .divider, hr, .col-graph, .commit-row > svg') && k.getBoundingClientRect().height < 90)
    if (kids.length < 2) continue
    if (kids.some((k) => k.getAnimations?.({ subtree: true }).some((an) => an.playState === 'running' && an.effect?.getKeyframes?.().some((f) => f.transform || f.translate)))) continue // a part in motion (a working toolbar icon) is judged at rest, not mid-move
    // the lines of the row (a grid or a wrapping row has several): items whose boxes overlap in height
    const lines = []
    for (const k of kids.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)) { const r = k.getBoundingClientRect(); const l = lines.find((L) => r.top < L.b - 2 && r.bottom > L.t + 2 && !L.k.some((o) => { const q = o.getBoundingClientRect(); return q.right > r.left + 1 && r.right > q.left + 1 })); if (l) { l.k.push(k); l.t = Math.min(l.t, r.top); l.b = Math.max(l.b, r.bottom) } else lines.push({ t: r.top, b: r.bottom, k: [k] }) }
    for (const { k: line } of lines) {
    if (line.length < 2) continue
    const cs2 = line.map((k) => ({ k, c: centre(k) })).filter((x) => x.c)
    if (cs2.length < 2) continue
    const ys = cs2.map((x) => x.c.y), d = Math.max(...ys) - Math.min(...ys)
    if (d > 1.01) {
      const lo = cs2.reduce((a, b) => (b.c.y < a.c.y ? b : a)), hi = cs2.reduce((a, b) => (b.c.y > a.c.y ? b : a))
      out.push(`${(row.className || row.tagName).toString().split(' ').slice(0, 2).join('.') || row.tagName}: "${name(lo.k)}" (${lo.c.kind}) ${d.toFixed(1)} px above "${name(hi.k)}" (${hi.c.kind})`)
    }
    }
  }
  return out
}

export function r9vFrame() {
  const e = document.activeElement
  if (!e || e === document.body || !e.getClientRects().length) return null
  const cs = getComputedStyle(e)
  const ow = cs.outlineStyle !== 'none' ? parseFloat(cs.outlineWidth) || 0 : 0
  const ring = /\d+px\s+\d+px\s*$|0px 0px 0px (\d+)px/.exec(cs.boxShadow) ? (parseFloat((/0px 0px 0px (\d+(?:\.\d+)?)px/.exec(cs.boxShadow) || [])[1]) || 0) : 0
  const off = ow ? parseFloat(cs.outlineOffset) || 0 : 0
  const grow = ow ? ow + off : ring // the frame's outer edge from the box (at or below 0: drawn inside)
  if (!ow && !ring) return { name: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 24), none: true }
  const r = e.getBoundingClientRect()
  const F = { l: r.left - grow, t: r.top - grow, r: r.right + grow, b: r.bottom + grow }
  const faults = []
  // cut: an ancestor that clips (overflow other than visible), its padding box
  for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const ps = getComputedStyle(p)
    if (ps.overflowX === 'visible' && ps.overflowY === 'visible' && ps.clipPath === 'none' && ps.contain.indexOf('paint') < 0) continue
    const q = p.getBoundingClientRect(), bl = parseFloat(ps.borderLeftWidth), bt = parseFloat(ps.borderTopWidth), br = parseFloat(ps.borderRightWidth), bb = parseFloat(ps.borderBottomWidth)
    const C = { l: q.left + bl, t: q.top + bt, r: q.right - br, b: q.bottom - bb }
    const sides = []
    if (ps.overflowX !== 'visible') { if (F.l < C.l - 0.5) sides.push('left'); if (F.r > C.r + 0.5) sides.push('right') }
    if (ps.overflowY !== 'visible') { if (F.t < C.t - 0.5) sides.push('top'); if (F.b > C.b + 0.5) sides.push('bottom') }
    if (sides.length) faults.push(`cut at its ${sides.join(', ')} by ${(p.className || p.tagName).toString().split(' ')[0]}`)
  }
  if (F.t < -0.5 || F.l < -0.5 || F.b > innerHeight + 0.5 || F.r > innerWidth + 0.5) faults.push('past the window')
  // covered: points on the frame (the middle of its width) that hit something that is neither it, inside it, nor its ancestor
  const m = ow ? off + ow / 2 : ring / 2 // the middle of the frame's line, from the box outwards
  const pts = []
  for (let i = 1; i < 8; i++) { const x = r.left + (r.width * i) / 8, y = r.top + (r.height * i) / 8; pts.push([x, r.top - m, 'top'], [x, r.bottom + m, 'bottom'], [r.left - m, y, 'left'], [r.right + m, y, 'right']) }
  const cov = new Set()
  for (const [x, y, side] of pts) {
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
    const h = document.elementFromPoint(x, y)
    if (!h || h === e || e.contains(h) || h.contains(e)) continue
    if (getComputedStyle(h).pointerEvents === 'none') continue
    // only a box that paints above the outline covers it: positioned (sticky, fixed, absolute, relative with a z-index)
    // or a layer of its own, between the hit and the common ancestor; a neighbour in the normal flow paints below outlines
    let over = false
    for (let x = h; x && !x.contains(e); x = x.parentElement) { const xs = getComputedStyle(x); if (xs.position !== 'static' || xs.transform !== 'none' || +xs.opacity < 1 || xs.zIndex !== 'auto') { over = true; break } }
    if (!over) continue
    cov.add(`${side} under ${(h.className || h.tagName).toString().split(' ').slice(0, 2).join('.')}`)
  }
  if (cov.size) faults.push('covered: ' + [...cov].slice(0, 3).join(', '))
  return { name: (e.getAttribute('aria-label') || e.textContent || e.className || '').toString().replace(/\s+/g, ' ').trim().slice(0, 28), faults }
}

export function r9vCut() {
  const out = []
  const vis = (e) => { if (!e.getClientRects().length) return false; const cs = getComputedStyle(e); if (cs.visibility === 'hidden') return false; const r = e.getBoundingClientRect(); return r.width > 2 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth }
  const scopes = [...document.querySelectorAll('header, #main, #side, .overlay, .menu, .sheet, .banner')].filter(vis)
  const seen = new Set()
  for (const sc of scopes) for (const e of sc.querySelectorAll('*')) {
    if (seen.has(e)) continue; seen.add(e)
    if (e.scrollWidth <= e.clientWidth + 1 || !e.clientWidth || !vis(e)) continue
    const cs = getComputedStyle(e)
    if (cs.overflowX !== 'hidden' && cs.textOverflow !== 'ellipsis') continue
    if (!e.textContent.trim() || e.matches('input, textarea, select, pre, code, .diff, .sheet-body, .scroll') || /auto|scroll/.test(cs.overflowX)) continue
    if (e.closest('#tabs, .graph-svg, .col-graph, .rov-path, .file-dir, .path, .git-raw')) continue
    const missing = e.scrollWidth - e.clientWidth
    // the free space beside it in its row: climb while an ancestor lays out in a row, and take the room its row leaves
    // the room beside it, as the eye sees it: from its right edge to the next thing on its line (or its row's inner edge),
    // at each of its row ancestors up to the view's row (a cell of a grid, a flex item, the grid itself)
    let free = 0
    const er = e.getBoundingClientRect()
    for (let c = e, p = e.parentElement, i = 0; p && i < 6 && !p.matches('#main, #side, header, .overlay, .menu, .sheet, body') && !c.matches('#side, #main'); c = p, p = p.parentElement, i++) {
      const ps = getComputedStyle(p)
      const row = (/flex/.test(ps.display) && /^row/.test(ps.flexDirection)) || /grid/.test(ps.display)
      if (!row) continue
      const cr = c.getBoundingClientRect()
      const next = [...p.children].filter((k) => k !== c && k.getClientRects().length && !/absolute|fixed/.test(getComputedStyle(k).position)).map((k) => { const leaves = [...k.querySelectorAll('button, a, input, select, svg, img, span, strong, b')].filter((x) => x.getClientRects().length && x.getBoundingClientRect().width > 0.5); const q = k.getBoundingClientRect(); const lx = leaves.map((x) => (x.closest('button, a, [role=button], input, select') && k.contains(x.closest('button, a, [role=button], input, select')) ? x.closest('button, a, [role=button], input, select') : x).getBoundingClientRect().left); /* a control's own box is its target, not room (round 9v: a 40 px icon button beside a file name) */ { const tw = document.createTreeWalker(k, NodeFilter.SHOW_TEXT); for (let n; (n = tw.nextNode());) { if (!n.textContent.trim()) continue; const g = document.createRange(); g.selectNodeContents(n); for (const rq of g.getClientRects()) if (rq.width > 0.5) lx.push(rq.left) } } const ks = getComputedStyle(k), paints = (ks.backgroundColor !== 'rgba(0, 0, 0, 0)' && ks.backgroundColor !== 'transparent') || parseFloat(ks.borderLeftWidth) > 0; const lead = q.left + (parseFloat(ks.paddingLeft) || 0) + (parseFloat(ks.borderLeftWidth) || 0); const l = paints || /grid/.test(ps.display) || !lx.length || Math.min(...lx) <= lead + 1 ? q.left : Math.min(...lx) - (lead - q.left); /* its own padding and a part that paints (a chip's remote part) are its, not room; a grid's next cell is its own column, empty or not (round 9v: the stash list beside its detail pane) */ return { top: q.top, bottom: q.bottom, left: Math.max(q.left, l), width: q.width } }).filter((q) => q.top < cr.bottom - 2 && q.bottom > cr.top + 2 && q.left >= cr.right - 1 && q.width > 0.5).sort((a, b) => a.left - b.left)[0]
      const edge = next ? next.left - (parseFloat(ps.columnGap) || 0) : (p.getBoundingClientRect().left + p.clientLeft + (p.clientWidth || p.getBoundingClientRect().width)) - parseFloat(ps.paddingRight)
      // what the level's own child draws to the right of the cut thing, on its line, is not free (round 9v, after c5ae207:
      // a ref chip beside a commit's subject words counted the words' room as free)
      const drawn = [...c.querySelectorAll('*')].filter((x) => !e.contains(x) && !x.contains(e) && (x.matches('svg') || (!x.children.length && !x.closest('svg'))) && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden').map((x) => x.getBoundingClientRect()).filter((q) => q.width > 0.5 && q.left >= er.right - 1 && q.top < er.bottom - 2 && q.bottom > er.top + 2)
      const txt = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); const tr = []
      for (let n; (n = txt.nextNode());) { if (e.contains(n) || !n.textContent.trim()) continue; const g = document.createRange(); g.selectNodeContents(n); for (const q of g.getClientRects()) if (q.width > 0.5 && q.left >= er.right - 1 && q.top < er.bottom - 2 && q.bottom > er.top + 2) tr.push(q) }
      // padding is not room: where the content reaches an ancestor's inner right edge (from the cut thing up to this
      // level), that ancestor's padding is taken too (round 9v, fourth run: a stash row's padding counted as room beside
      // its cut branch name)
      let start = Math.max(er.right, ...drawn.map((q) => q.right), ...tr.map((q) => q.right))
      // and the same for a part beside it whose content reaches its inner edge (a ref chip's remote part)
      for (let k = 0; k < 2; k++) for (const x of c.querySelectorAll('*')) { if (x.contains(e) || e.contains(x)) continue; const xr = x.getBoundingClientRect(); if (xr.left >= start || xr.right <= start || xr.top >= er.bottom - 2 || xr.bottom <= er.top + 2) continue; const xs = getComputedStyle(x); if (start >= xr.right - (parseFloat(xs.paddingRight) || 0) - (parseFloat(xs.borderRightWidth) || 0) - 0.5) start = xr.right }
      for (let a = e.parentElement; a; a = a.parentElement) { const ar = a.getBoundingClientRect(), as = getComputedStyle(a); if (start >= ar.right - (parseFloat(as.paddingRight) || 0) - (parseFloat(as.borderRightWidth) || 0) - 0.5) start = Math.max(start, ar.right); if (a === c) break }
      if (/grid/.test(ps.display)) start = Math.max(start, cr.right) // a grid's cell keeps to its column: room is beside the cell, not inside it (round 9v: the commit list's scroll bar gutter at 320)
      free = Math.max(free, edge - start)
    }
    if (free > missing + 1) out.push(`"${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 30)}" (${(e.className || e.tagName).toString().split(' ')[0]}) cut by ${missing} px with ${Math.round(free)} px free beside it`)
  }
  return out
}

export function r9vFields() {
  const out = []
  const vis = (e) => { if (!e.getClientRects().length) return false; const cs = getComputedStyle(e); if (cs.visibility === 'hidden') return false; const r = e.getBoundingClientRect(); return r.width > 8 && r.height > 8 }
  const fields = [...document.querySelectorAll('#main input:not([type=checkbox]):not([type=radio]):not([type=hidden]), #main select, #main textarea, .overlay input:not([type=checkbox]):not([type=radio]):not([type=hidden]), .overlay select, .overlay textarea, .sheet input:not([type=checkbox]):not([type=radio]), .sheet select')].filter(vis).filter((f) => !f.closest('.rv-search-wrap, .graph-search-wrap, .rv-filters, .history-bar, .combo-list'))
  const done = new Set()
  for (let i = 0; i < fields.length; i++) for (let j = i + 1; j < fields.length; j++) {
    const a = fields[i], b = fields[j], ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect()
    if (ra.right > rb.left && rb.right > ra.left) continue // one above the other
    // one row of one grid or flex layout: their nearest common ancestor lays its children out side by side
    let p = a.parentElement; while (p && !p.contains(b)) p = p.parentElement
    if (!p) continue
    const ps = getComputedStyle(p)
    if (!/grid|flex/.test(ps.display) || (/flex/.test(ps.display) && /column/.test(ps.flexDirection))) continue
    // the two wrappers (children of p) stand in one row: their boxes overlap in height
    const wa = [...p.children].find((k) => k.contains(a)), wb = [...p.children].find((k) => k.contains(b))
    if (!wa || !wb || wa === wb) continue
    const qa = wa.getBoundingClientRect(), qb = wb.getBoundingClientRect()
    if (!(qa.top < qb.bottom - 4 && qb.top < qa.bottom - 4)) continue
    const d = Math.abs(ra.top - rb.top)
    const k = `${Math.round(ra.top)}|${Math.round(rb.top)}`
    if (d > 1 && !done.has(k)) { done.add(k); out.push(`${(a.getAttribute('aria-label') || a.name || a.placeholder || a.id || 'field').slice(0, 28)} and ${(b.getAttribute('aria-label') || b.name || b.placeholder || b.id || 'field').slice(0, 28)}: tops ${Math.round(d)} px apart`) }
  }
  return out
}
