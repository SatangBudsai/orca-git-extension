// Round 8 checks, run in the page at every tour stop and in the state pictures. Each returns what is wrong, as text:
//   R8-cut      a Repo Overview cell is cut with … while its row still has free room on the right
//   R8-arrow    a Pipelines row (or its last cell, the arrow) reaches past the right edge of the screen
//   R8-route    a branch name in the merge banner is shortened
//   R8-sep      the separator after the counts has nothing after it
//   R8-bar      the graph bar: with 511 px or more the search field is shown and at least 160 px wide; with 371 px or more
//               HEAD shows its word; every item of the bar is on one row beside the conflicts page
//   R8-mrbar    the MR page's bottom bar at 821–1199 px: all actions on one row
//   R8-mrwidth  the MR page in one column: description, box and comments use the whole width of the page
export function r8Scan() {
  const out = []
  const W = innerWidth
  const shown = (e) => { if (!e) return false; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden') return false } const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 }
  const covered = () => !!document.querySelector('.sheet:not(.dock):not([hidden])')
  // Repo Overview: a cut cell while the row has room (more than 24 px free after its last cell)
  for (const row of document.querySelectorAll('.rov-row')) {
    if (!shown(row)) continue
    const cells = row.querySelector('.rov-cells') || row
    const kids = [...cells.children].filter(shown)
    if (!kids.length) continue
    const free = cells.getBoundingClientRect().right - Math.max(...kids.map((k) => k.getBoundingClientRect().right))
    if (free <= 24) continue
    for (const e of row.querySelectorAll('*')) {
      if (!shown(e) || getComputedStyle(e).textOverflow !== 'ellipsis') continue
      if (e.scrollWidth > e.clientWidth + 1) out.push(`R8-cut "${e.textContent.trim().slice(0, 30)}" ${e.clientWidth}/${e.scrollWidth} px with ${Math.round(free)} px free`)
    }
  }
  // Pipelines rows and their arrows inside the screen
  for (const row of document.querySelectorAll('.pipe-list .pipe-row')) {
    if (!shown(row)) continue
    const last = [...row.children].filter(shown).pop()
    const r = Math.max(row.getBoundingClientRect().right, last ? last.getBoundingClientRect().right : 0)
    if (r > W + 1) { out.push(`R8-arrow a pipeline row ends at ${Math.round(r)} px, screen ${W}`); break }
  }
  // the merge banner's branch names
  for (const e of document.querySelectorAll('.op-banner .side-n')) if (shown(e) && e.scrollWidth > e.clientWidth + 1) out.push(`R8-route "${e.textContent}" ${e.clientWidth}/${e.scrollWidth} px`)
  // a separator with nothing after it
  for (const s of document.querySelectorAll('.rov-count-sep')) {
    if (!shown(s)) continue
    let n = s.nextElementSibling; while (n && !shown(n)) n = n.nextElementSibling
    if (!n) out.push('R8-sep the separator after the counts has nothing after it')
  }
  // the graph bar
  const bar = [...document.querySelectorAll('.history-bar')].find((b) => b.querySelector('.head-btn') && shown(b))
  if (shown(bar) && !bar.closest('.pipes, .reviews') && !document.body.classList.contains('unborn')) {
    const host = document.getElementById('main') || bar.parentElement
    const w = host.getBoundingClientRect().width
    const wrap = bar.querySelector('.graph-search-wrap'), head = bar.querySelector('.head-btn')
    if (w >= 511 && !covered()) {
      if (!shown(wrap)) out.push(`R8-bar ${Math.round(w)} px: the search field is an icon`)
      else if (wrap.getBoundingClientRect().width < 159) out.push(`R8-bar ${Math.round(w)} px: the search field is ${Math.round(wrap.getBoundingClientRect().width)} px`)
    }
    if (w > 600 && shown(head) && !covered()) { // round 9r, item 21: below 600 px HEAD is an icon (its name in the title), so the density button has room
      const words = head.querySelector('.btn-words')
      if (!shown(words)) out.push(`R8-bar ${Math.round(w)} px: HEAD shows no word`)
    }
    if (shown(document.querySelector('.cf-sheet'))) {
      const items = [...bar.children].filter(shown)
      const tops = items.map((e) => e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)
      if (tops.length && Math.max(...tops) - Math.min(...tops) > 8) out.push(`R8-bar beside the conflicts page the bar takes ${Math.round(Math.max(...tops) - Math.min(...tops))} px more than one row`)
    }
  }
  // the MR page
  const mbar = document.querySelector('.mrd-bar')
  if (shown(mbar) && W > 820 && W < 1200) {
    const btns = [...mbar.children].filter((e) => shown(e) && e.matches('.btn, .mrd-bar-state'))
    const tops = btns.map((e) => Math.round(e.getBoundingClientRect().top))
    if (tops.length && Math.max(...tops) - Math.min(...tops) > 4) out.push(`R8-mrbar the bottom bar takes two rows: ${btns.filter((e, i) => tops[i] !== tops[0]).map((e) => e.textContent.trim().slice(0, 16)).join(', ')} below`)
  }
  const ov = document.querySelector('.mrd-overview')
  if (shown(ov) && getComputedStyle(ov).display === 'flex') {
    const cs = getComputedStyle(ov), ow = ov.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    for (const c of ov.querySelectorAll(':scope > .mrd-main, :scope > .mrd-activity')) if (shown(c) && c.getBoundingClientRect().width < ow - 2) out.push(`R8-mrwidth ${c.className.split(' ')[0]} uses ${Math.round(c.getBoundingClientRect().width)} of ${Math.round(ow)} px`)
  }
  return out
}
