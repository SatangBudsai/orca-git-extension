// Round 9 checks, run in the page.
//   r9Taps  (touch, up to 820 px) every target's real tap area, measured as the finger meets it: from its centre,
//           elementFromPoint walks left, right, up and down while it still hits the control. Under 40 x 40 is a fault,
//           so is a control another one lies over. (The method of the coordinator's probe, made permanent.)
export function r9Taps() {
  const sel = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=menuitem], [role=checkbox], .commit-row, summary'
  const out = []
  for (const e of document.querySelectorAll(sel)) {
    if (e.disabled) continue
    const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
    const mine = (px, py) => { const t = document.elementFromPoint(px, py); return !!t && (t === e || e.contains(t) || (!!t.closest('label') && t.closest('label').contains(e))) }
    if (!mine(x, y)) continue // under a layer: not in use while it is open
    // a control inside a row control (a row's buttons): the inner one counts, the row is what is left around them
    // content that scrolls under a pinned bar (sticky or fixed) is cut there like at the screen edge
    const pinned = (px, py) => { for (let t = document.elementFromPoint(px, py); t && t !== document.body; t = t.parentElement) { const p = getComputedStyle(t).position; if (p === 'sticky' || p === 'fixed') return !t.contains(e) } return false }
    let cut = { x: false, y: false }
    const go = (dx, dy) => { let n = 0; while (n < 200 && mine(x + dx * (n + 1), y + dy * (n + 1))) n++; const px = x + dx * (n + 1), py = y + dy * (n + 1); if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight || pinned(px, py)) cut[dx ? 'x' : 'y'] = true; return n }
    const w = go(-1, 0) + go(1, 0) + 1, h = go(0, -1) + go(0, 1) + 1
    // what the screen edge cuts is not the control's fault
    const maxW = Math.min(r.right, innerWidth) - Math.max(r.left, 0), maxH = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)
    if ((w < 39 && maxW >= 39 && !cut.x) || (h < 39 && maxH >= 39 && !cut.y)) {
      const k = ((e.className && String(e.className).split(' ').slice(0, 2).join('.')) || e.tagName) + ' "' + (e.getAttribute('aria-label') || e.title || e.textContent || e.type || '').replace(/\s+/g, ' ').trim().slice(0, 28) + '"'
      out.push(`${k} ${w}x${h} (box ${Math.round(r.width)}x${Math.round(r.height)})`)
    }
  }
  return [...new Set(out)]
}

// the tab rows: the first tab of each row (to compare between the stops of one width)
export function r9TabRows() {
  const tabs = [...document.querySelectorAll('#tabs .tab')].filter((e) => e.getBoundingClientRect().width > 0)
  const rows = []
  let top = null
  for (const e of tabs) { const y = Math.round(e.getBoundingClientRect().top); if (y !== top) { rows.push(e.dataset.tab || 'repos'); top = y } }
  return rows.join(' / ')
}

// the top of the first commit row in the graph, and graph labels cut without …
export function r9Graph() {
  const first = document.querySelector('.commit-row')
  const cut = []
  for (const r of document.querySelectorAll('.commit-row .ref')) {
    const b = r.getBoundingClientRect(), p = r.closest('.commit-subject, .commit-row').getBoundingClientRect()
    if (b.width > 0 && b.right > p.right + 1) cut.push(`"${r.textContent.trim().slice(0, 30)}" ends at ${Math.round(b.right)}, its row at ${Math.round(p.right)}`)
  }
  return { first: first ? Math.round(first.getBoundingClientRect().top) : null, cut }
}
