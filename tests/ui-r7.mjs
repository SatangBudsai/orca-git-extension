// Round 7 checks, run in the page at every tour stop (and in the state pictures):
//   overlap   two visible texts or controls, neither inside the other, share more than 1 px x 1 px (whole rectangles)
//   past      a visible text or control reaches past the screen, past a box that clips it, or past its own drawn box
//   drawing   a check box is drawn by its own border box with a rounded corner and its tick inside; chips and buttons
//             have one outline (same width and a real colour on every side)
//   count     the middle of a count is within 1 px of the middle of the text it counts
//   msg       a graph that is in view shows its message column
//   first     the top of the first row of the MR, Pipelines and Repo Overview lists
export function r7Scan() {
  const out = { overlap: [], past: [], drawing: [], count: [], msg: [], first: {} }
  const W = innerWidth, H = innerHeight
  const visible = (e) => { for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false } return true }
  const name = (e) => ((e.getAttribute?.('aria-label') || '').trim() || (e.textContent || '').replace(/\s+/g, ' ').trim() || e.title || e.placeholder || e.tagName).slice(0, 34)
  // the part of a rectangle that is not clipped by a box above it (overflow other than visible), nor by the screen
  const clipChain = (e) => { const cs = []; for (let x = e; x && x !== document.body; x = x.parentElement) { const s = getComputedStyle(x); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') cs.push([x, s]) } return cs }
  const clip = (r, e) => {
    let l = Math.max(r.left, 0), t = Math.max(r.top, 0), rr = Math.min(r.right, W), b = Math.min(r.bottom, H)
    for (const [x, s] of clipChain(e)) { if (x === e && e.nodeType === 1 && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.tagName)) continue; const q = x.getBoundingClientRect(); if (s.overflowX !== 'visible') { l = Math.max(l, q.left); rr = Math.min(rr, q.right) } if (s.overflowY !== 'visible') { t = Math.max(t, q.top); b = Math.min(b, q.bottom) } }
    return { l, t, r: rr, b }
  }
  // layers lie over the page on purpose: what is below one is not in use while it is open
  const LAYER = '.overlay, .sheet:not(.dock), .menu, .combo-list, .side-backdrop, #side.open, #toasts, .pal, dialog'
  const layerOf = (e) => e.closest(LAYER)
  // what is pinned (sticky, fixed) lies over the content of the scroll area it sits in, which passes under it
  const pinOf = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) { const p = getComputedStyle(x).position; if (p === 'sticky' || p === 'fixed') return x } return null }
  const scrollers = (e) => { const s = []; for (let x = e.parentElement; x; x = x.parentElement) { const cs = getComputedStyle(x); if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) || x === document.scrollingElement) s.push(x) } return s }
  const items = []
  const CTRL = 'button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=option], [role=button], [role=group][tabindex], [role=checkbox], [role=switch]'
  for (const e of document.querySelectorAll(CTRL)) {
    if (e.closest('[aria-hidden="true"], .sr-only')) continue
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue
    if (!visible(e)) continue
    if (e.parentElement?.closest(CTRL)) continue // a control inside a control: the outer one counts
    const c = clip(r, e); if (c.r - c.l < 2 || c.b - c.t < 2) continue
    items.push({ e, r, c, kind: 'control' })
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let n; (n = walker.nextNode());) {
    if (!n.textContent.trim()) continue
    const e = n.parentElement
    if (!e || e.closest(CTRL) || e.closest('script, style, svg, [aria-hidden="true"], .sr-only, option, template')) continue
    if (!visible(e)) continue
    range.selectNodeContents(n)
    const rs = [...range.getClientRects()].filter((q) => q.width > 1 && q.height > 1)
    if (!rs.length) continue
    const r = { left: Math.min(...rs.map((q) => q.left)), top: Math.min(...rs.map((q) => q.top)), right: Math.max(...rs.map((q) => q.right)), bottom: Math.max(...rs.map((q) => q.bottom)) }
    r.width = r.right - r.left; r.height = r.bottom - r.top
    const c = clip(r, e); if (c.r - c.l < 2 || c.b - c.t < 2) continue
    items.push({ e, r, c, kind: 'text', rs })
  }
  // ---- overlap
  const seen = new Set()
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j]
    if (a.e === b.e || a.e.contains(b.e) || b.e.contains(a.e)) continue
    const w = Math.min(a.c.r, b.c.r) - Math.max(a.c.l, b.c.l), h = Math.min(a.c.b, b.c.b) - Math.max(a.c.t, b.c.t)
    if (w <= 1 || h <= 1) continue
    // lines of one text node: each line box against the other (a wrapped text's union box is not where it is drawn)
    const boxes = (x) => x.rs ? x.rs.map((q) => ({ l: Math.max(q.left, x.c.l), t: Math.max(q.top, x.c.t), r: Math.min(q.right, x.c.r), b: Math.min(q.bottom, x.c.b) })) : [x.c]
    if (!boxes(a).some((p) => boxes(b).some((q) => Math.min(p.r, q.r) - Math.max(p.l, q.l) > 1 && Math.min(p.b, q.b) - Math.max(p.t, q.t) > 1))) continue
    const la = layerOf(a.e), lb = layerOf(b.e)
    if (la !== lb) continue // one lies in a layer over the other
    const pa = pinOf(a.e), pb = pinOf(b.e)
    // content passing under a pinned bar; round 9l: only a bar with an opaque ground nearly as wide as its scroll area
    // hides what passes under it (a small floating chip, like the date hint, lies on the text instead)
    const opaqueBar = (from, p, sc) => { for (let x = from; x && x !== p.parentElement; x = x.parentElement) { const bg = getComputedStyle(x).backgroundColor; const solid = bg && !/rgba\([^)]*,\s*0(\.0+)?\)$/.test(bg) && bg !== 'transparent'; if (solid && x.getBoundingClientRect().width >= sc.getBoundingClientRect().width * 0.9) return true } return false }
    if (pa !== pb) { const p = pa || pb, other = pa ? b.e : a.e, mine = pa ? a.e : b.e; const sc = p && scrollers(other).find((s) => s.contains(p)); if (sc && opaqueBar(mine, p, sc)) continue }
    // a combo field and its own caret button, drawn inside the field's right padding on purpose
    if ([a.e, b.e].some((x) => x.matches?.('.combo-caret')) && a.e.parentElement === b.e.parentElement) continue
    // a label and the field it names (the field's own text box lies inside the label's)
    const key = `${name(a.e)} × ${name(b.e)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.overlap.push(key)
  }
  // ---- past the screen, a clipping box or its own drawn box
  const drawn = (x) => { const s = getComputedStyle(x); return (parseFloat(s.borderTopWidth) > 0 && s.borderTopColor !== 'rgba(0, 0, 0, 0)') || (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent') }
  const ellipsis = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) { const s = getComputedStyle(x); if (s.textOverflow === 'ellipsis' || +s.webkitLineClamp > 0) return true; if (s.display.includes('flex') || s.display === 'block' && x !== e) break } return false }
  for (const it of items) {
    const { e, r } = it
    if (layerOf(e)?.matches('#toasts')) continue
    const sc = scrollers(e).filter((s) => s !== document.scrollingElement)
    // the screen: sideways only (pages scroll down); a sideways scroll area may hold it past the screen
    if ((r.left < -1 || r.right > W + 1) && !sc.some((s) => /(auto|scroll)/.test(getComputedStyle(s).overflowX))) { out.past.push(`${name(e)} past the screen (${Math.round(r.left)}..${Math.round(r.right)})`); continue }
    // a box that clips it without a "…": the clipped part is lost
    if (!ellipsis(e)) {
      for (const [x, s] of clipChain(e)) {
        if (x === e && it.kind === 'control') continue
        if (/(auto|scroll)/.test(s.overflowX + s.overflowY)) break
        const q = x.getBoundingClientRect()
        if (r.right > q.right + 1 || r.left < q.left - 1 || (s.overflowY !== 'visible' && (r.bottom > q.bottom + 1 || r.top < q.top - 1))) { out.past.push(`${name(e)} clipped by ${x.className || x.tagName}`); break }
      }
    }
    // its own drawn box (a chip, a card, a button): the text or control stays inside it
    for (let x = e.parentElement, k = 0; x && x !== document.body && k < 3; x = x.parentElement, k++) {
      if (!drawn(x)) continue
      if (/(auto|scroll)/.test(getComputedStyle(x).overflowX + getComputedStyle(x).overflowY)) break
      const q = x.getBoundingClientRect()
      if (it.kind === 'text' && ellipsis(e)) break
      if (r.right > q.right + 1 || r.left < q.left - 1 || r.bottom > q.bottom + 1 || r.top < q.top - 1) out.past.push(`${name(e)} past its box ${String(x.className).slice(0, 30)}`)
      break
    }
  }
  // ---- a list beside an open page keeps its own padding: nothing in it reaches the page's edge
  const cover = document.querySelector('.sheet-host.covered > .sheet:not(.dock)')
  if (cover) {
    const edge = cover.getBoundingClientRect().left
    const left = document.querySelector('#main')?.getBoundingClientRect().left ?? 0
    for (const it of items) {
      if (!it.e.closest('#main') || it.e.closest('.sheet')) continue
      if (it.kind === 'control' && it.r.left <= left + 2) continue // a row as wide as the list (its own edge is the list's)
      if (it.r.right > edge - 8 && it.r.left < edge) out.past.push(`${name(it.e)} reaches the open page's edge (${Math.round(it.r.right)} > ${Math.round(edge - 8)})`)
    }
  }
  // ---- a field's placeholder is whole
  const cv = document.createElement('canvas').getContext('2d')
  for (const e of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
    if (e.value || !visible(e)) continue
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.bottom < 0 || r.top > H) continue
    const s = getComputedStyle(e)
    const ph = getComputedStyle(e, '::placeholder') // the placeholder's own size (13 px on touch, the field 16)
    cv.font = `${ph.fontStyle || s.fontStyle} ${ph.fontWeight || s.fontWeight} ${ph.fontSize || s.fontSize} ${ph.fontFamily || s.fontFamily}`
    const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
    if (e.tagName === 'INPUT' && cv.measureText(e.placeholder).width > room + 1) out.past.push(`placeholder "${e.placeholder.slice(0, 30)}" cut (${Math.round(cv.measureText(e.placeholder).width)} > ${Math.round(room)} px)`)
  }
  // ---- drawing
  for (const e of document.querySelectorAll('input[type=checkbox]')) {
    if (e.closest('.md, .mrd-desc') || !visible(e)) continue
    const r = e.getBoundingClientRect(); if (r.width < 2) continue
    const s = getComputedStyle(e)
    const why = []
    if (s.backgroundImage !== 'none') why.push('box drawn as a background picture')
    if (r.width > 20 || r.height > 20) why.push(`box ${Math.round(r.width)}x${Math.round(r.height)} (the target grew the box)`)
    if (!(parseFloat(s.borderTopLeftRadius) > 0)) why.push('square corners')
    if (!(parseFloat(s.borderTopWidth) > 0)) why.push('no outline')
    if (e.checked) for (const ps of ['::before', '::after']) {
      const p = getComputedStyle(e, ps)
      if (p.content === 'none' || p.content === 'normal' || p.width === 'auto') continue
      const pw = parseFloat(p.width), ph = parseFloat(p.height)
      if (p.position === 'absolute' && pw >= 30) continue // the transparent 40 px target
      if (p.position !== 'absolute' && (pw > r.width || ph > r.height || parseFloat(p.marginTop) > r.height / 2)) why.push(`tick ${ps} outside the box`)
    }
    if (why.length) out.drawing.push(`check box "${name(e)}": ${why.join(', ')}`)
  }
  for (const e of document.querySelectorAll('.ref, .pill, .rov-branch, .branch-chip, .ci, .badge, .btn, .rov-tag')) {
    if (!visible(e)) continue
    const r = e.getBoundingClientRect(); if (r.width < 2 || r.bottom < 0 || r.top > H) continue
    const s = getComputedStyle(e)
    const ws = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(parseFloat)
    const cs = [s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor]
    const why = []
    if (ws.some((w) => w > 0) && new Set(ws).size > 1 && ws.filter((w) => w > 0).length === 4) why.push(`outline ${ws.join('/')} px`)
    // a transparent border that only enlarges the tap area (background clipped to the padding box) draws nothing
    if (s.backgroundClip !== 'padding-box' && ws.some((w, i) => w > 2 && /rgba\(.*, 0\)$|transparent/.test(cs[i]))) why.push('a wide transparent border')
    if (why.length) out.drawing.push(`${name(e)} (${String(e.className).split(' ')[0]}): ${why.join(', ')}`)
  }
  // ---- counts on the middle of their text line
  for (const e of document.querySelectorAll('.count, .rv-n, .tab .badge, .tb-count, .side-head .count')) {
    if (!visible(e) || !e.textContent.trim()) continue
    const par = e.parentElement
    const er = e.getBoundingClientRect(); if (er.width < 1 || er.bottom < 0 || er.top > H) continue
    // the count's own digits, and the words beside it (text nodes of the parent and its other children)
    const mid = (node) => { range.selectNodeContents(node); const q = [...range.getClientRects()].filter((x) => x.height > 1); return q.length ? (q[0].top + q[0].bottom) / 2 : null }
    const own = [...e.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim()) || e
    const m1 = mid(own)
    let label = null
    const tw = document.createTreeWalker(par, NodeFilter.SHOW_TEXT)
    for (let n; (n = tw.nextNode());) { if (e.contains(n) || !n.textContent.trim()) continue; const pe = n.parentElement; if (pe.closest('.count, .rv-n, .badge, .tb-count') || !visible(pe)) continue; label = n; break }
    if (!label || m1 == null) continue
    const m2 = mid(label)
    if (m2 != null && Math.abs(m1 - m2) > 1) out.count.push(`"${label.textContent.trim().slice(0, 16)} ${e.textContent.trim()}" ${m1 < m2 ? 'above' : 'below'} by ${Math.abs(m1 - m2).toFixed(1)} px`)
  }
  // ---- the message column of a graph in view
  const rows = [...document.querySelectorAll('#main .commit-row[data-hash]')].filter((r) => { const q = r.getBoundingClientRect(); return q.width > 0 && q.bottom > 0 && q.top < H && visible(r) })
  if (rows.length) {
    const r0 = rows[0], txt = r0.querySelector('.commit-text, .commit-subject .s')
    const w = txt ? txt.getBoundingClientRect().width : 0
    if (!txt || w < 80 || !visible(txt)) out.msg.push(`the message column is ${Math.round(w)} px wide (graph ${Math.round(r0.getBoundingClientRect().width)} px)`)
  }
  // ---- the first row of the lists
  for (const [k, sel] of [['mr', '.review-row'], ['pipelines', '.pipe-row'], ['repos', '.rov-row']]) {
    const r = [...document.querySelectorAll(sel)].find((x) => visible(x) && x.getBoundingClientRect().height > 0)
    if (r) out.first[k] = Math.round(r.getBoundingClientRect().top)
  }
  return out
}
