// Round 9o, item 17: in every stop, state, menu and dialog no button or pill is narrower than its content, and no icon
// or text lies outside its own control or over another control. Runs in the page; returns the faults as short lines.
export function r9oFit() {
  const out = []
  const SEL = 'button, .btn, .pill, [role=tab], [role=button], a.btn, .chip, .ref[data-ref]'
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null; const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || +cs.opacity === 0) return null; return r }
  const name = (e) => ((e.getAttribute('aria-label') || '').trim() || (e.textContent || '').replace(/\s+/g, ' ').trim() || e.title || e.tagName.toLowerCase()).slice(0, 36)
  // a control that cuts its own words on purpose (… or a fade) is not narrower than its content
  const cuts = (e) => [e, ...e.querySelectorAll('*')].some((x) => { const cs = getComputedStyle(x); return cs.textOverflow === 'ellipsis' && cs.overflow !== 'visible' })
  const clipped = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (cs.overflow !== 'visible' || cs.overflowX !== 'visible') { const pr = p.getBoundingClientRect(), r = e.getBoundingClientRect(); if (r.right <= pr.left + 1 || r.left >= pr.right - 1 || r.bottom <= pr.top + 1 || r.top >= pr.bottom - 1) return true } } return false }
  const ctrls = []
  for (const e of document.querySelectorAll(SEL)) {
    if (e.parentElement?.closest(SEL)) continue // the outer control is the one
    const r = vis(e); if (!r || clipped(e)) continue
    const cx = Math.min(Math.max(r.left + r.width / 2, 0), innerWidth - 1), cy = Math.min(Math.max(r.top + r.height / 2, 0), innerHeight - 1)
    const top = document.elementFromPoint(cx, cy); if (!top || !(top === e || e.contains(top) || top.contains(e))) continue // under a menu or dialog
    ctrls.push([e, r])
  }
  const parts = (e) => {
    const res = []
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    for (let n; (n = w.nextNode());) {
      if (!n.textContent.trim()) continue
      const pe = n.parentElement; if (!pe || !vis(pe) || cuts(pe)) continue
      const g = document.createRange(); g.selectNodeContents(n)
      for (const q of g.getClientRects()) if (q.width > 1 && q.height > 1) res.push(['"' + n.textContent.trim().slice(0, 16) + '"', q])
    }
    for (const s of e.querySelectorAll('svg')) { const q = vis(s); if (q) res.push(['icon', q]) }
    return res
  }
  for (const [e, r] of ctrls) {
    const cs = getComputedStyle(e)
    if (cs.display !== 'inline' && !cuts(e) && e.scrollWidth > e.clientWidth + 2 && cs.overflowX === 'visible') out.push(`${name(e)}: ${e.clientWidth} px for ${e.scrollWidth} px of content`)
    for (const [what, q] of parts(e)) {
      if (q.left < r.left - 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.bottom > r.bottom + 1) { out.push(`${name(e)}: its ${what} lies outside it`); break }
    }
  }
  // over another control: an icon or words of one control inside another control's box
  for (let i = 0; i < ctrls.length; i++) {
    const [a] = ctrls[i]
    const pa = parts(a)
    for (let j = 0; j < ctrls.length; j++) {
      if (i === j) continue
      const [b, rb] = ctrls[j]
      if (a.contains(b) || b.contains(a)) continue
      const hit = pa.find(([, q]) => Math.min(q.right, rb.right) - Math.max(q.left, rb.left) > 2 && Math.min(q.bottom, rb.bottom) - Math.max(q.top, rb.top) > 2)
      if (hit) { out.push(`${name(a)}: its ${hit[0]} lies over ${name(b)}`); break }
    }
  }
  return [...new Set(out)]
}
