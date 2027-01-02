// Round 9 checks, run in the page.
//   r9Taps  (touch, up to 820 px) every target's real tap area, measured as the finger meets it: from its centre,
//           elementFromPoint walks left, right, up and down while it still hits the control. Under 40 x 40 is a fault,
//           so is a control another one lies over. (The method of the coordinator's probe, made permanent.)
export function r9Taps() {
  const sel = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=group][tabindex], [role=tab], [role=menuitem], [role=checkbox], .commit-row, summary'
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
    // round 9v: past the edge of the list it scrolls in (a palette item half under the list's end) is cut there too, as in R9c
    const scs = []; for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p); if (/(auto|scroll|hidden)/.test(ps.overflowY + ps.overflowX) && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) { const q = p.getBoundingClientRect(); scs.push({ left: q.left + p.clientLeft, top: q.top + p.clientTop, right: q.left + p.clientLeft + p.clientWidth, bottom: q.top + p.clientTop + p.clientHeight }) } } // its inner edge: the list's own border is past it
    const past = (px, py) => scs.some((q) => px < q.left || px >= q.right || py < q.top || py >= q.bottom)
    let cut = { x: false, y: false }
    const go = (dx, dy) => { let n = 0; while (n < 200 && mine(x + dx * (n + 1), y + dy * (n + 1))) n++; const px = x + dx * (n + 1), py = y + dy * (n + 1); if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight || pinned(px, py) || past(px, py)) cut[dx ? 'x' : 'y'] = true; return n }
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

// round 9, item 5: what every kind of control measures, for the size table (runs in the page)
export function r9Sizes() {
  const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight) return false; for (let x = e; x; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false } return !e.closest('[hidden], .sr-only') }
  const m = (e) => { const cs = getComputedStyle(e), r = e.getBoundingClientRect(); return { h: Math.round(r.height), fs: parseFloat(cs.fontSize), fw: +cs.fontWeight, pl: parseFloat(cs.paddingLeft), rad: parseFloat(cs.borderTopLeftRadius) } }
  const nm = (e) => (e.getAttribute('aria-label') || e.textContent || e.placeholder || e.className).replace(/\s+/g, ' ').trim().slice(0, 30)
  const kinds = {
    btn: '.btn:not(.sm):not(.icon-btn):not(.link)',
    'btn.sm': '.btn.sm:not(.icon-btn)',
    input: 'input[type=text]:not(.pal-input):not(.pp-input), input[type=search], input:not([type]), select, .pp-box', // round 9r, item 5: the people picker by its frame
    badge: '.count, .rv-group-n, .rov-group-n, .side-n:not(.side-chip .side-n), .rv-n, .tab .count', // round 9j: a conflict chip's .side-n is a branch name, not a count
    merge: '.review-row .rv-merge', // Merge now in the list: the same in every row (size and fill)
    label: '.field > label, .field-label, label.field-l',
    check: 'label.check, label:has(> input[type=checkbox])',
    row: innerWidth <= 820 ? '.commit-row, #side .item, .file-row, .cmp-file, .wt-row, .stash-row' : '.commit-row, #side .item, .file-row, .reflog-row, .cmp-file, .wt-row, .stash-row' // round 9j, item 2: a reflog entry on the phone takes two lines
  }
  const out = {}
  for (const [k, sel] of Object.entries(kinds)) for (const e of document.querySelectorAll(sel)) {
    if (!vis(e) || e.closest('#__probe')) continue
    const v = m(e)
    // round 9q, item 16: a field inside the one filter field's frame (.rv-search-wrap) is measured by its frame
    if (k === 'input' && e.closest('.rv-search-wrap')) v.h = Math.round(e.closest('.rv-search-wrap').getBoundingClientRect().height)
    // round 9p, item 8: a pane header's or bar's button is 30/13 whatever its class; it is measured as a button
    if (k === 'btn.sm' && (!e.closest('.item, .commit-row, .review-row, .pipe-row, .rov-row, .wt-row, .stash-row, .reflog-row, .pj-row, .job-row, .side-item, .branch-row, .ref-row, .mrd-commit, .note, .cf-file') || (e.closest('.history-bar, .sheet-head, .op-banner, .rov-selbar, .rov-counts') && matchMedia('(pointer: fine)').matches))) { ;((out.btn ||= {})[`h${v.h} fs${v.fs} fw${v.fw} p${v.pl} r${v.rad}`] ||= []).push(nm(e)); continue }
    const key = k === 'row' ? `${e.className.split(' ')[0]} h${v.h} fs${v.fs}` : k === 'badge' || k === 'label' || k === 'check' ? `h${v.h} fs${v.fs} fw${v.fw}` : `h${v.h} fs${v.fs} fw${v.fw} p${v.pl} r${v.rad}${e.closest('.mrd-bar') ? ' mr-bar' : ''}${k === 'merge' && e.classList.contains('primary') ? ' filled' : ''}`
    ;((out[k] ||= {})[key] ||= []).push(nm(e))
  }
  return out
}

// round 9, item 5: faults against the size table (height, text size, weight); padding and radius are listed by r9Sizes
// runs in Node on r9Sizes' answer; env is { phone, rowH } read in the page
export const r9Env = () => ({ phone: matchMedia('(max-width: 820px), (pointer: coarse)').matches, coarse: matchMedia('(pointer: coarse)').matches, rowH: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--row-h')) || 28 })
export function r9SizeFaults(s, { phone, coarse, rowH }) {
  const out = []
  const want = { btn: [phone ? 40 : 30, 13, 500], 'btn.sm': [phone ? 40 : 24, 12, 500], input: [phone ? 40 : 30, phone && coarse ? 16 : 13, null], badge: [18, 11, 500], label: [null, 12, 500], check: [null, 13, 400] }
  for (const [k, [h, fs, fw]] of Object.entries(want)) for (const [v, who] of Object.entries(s[k] || {})) {
    const [, vh, vfs, vfw] = v.match(/h(\d+) fs([\d.]+) fw(\d+)/) || []
    // the phone's MR head bar keeps its buttons on one row with 12 px words (report: size table, exceptions)
    const okPhoneBar = phone && k === 'btn' && +vfs === 12 && / mr-bar$/.test(v)
    if (((h && +vh !== h && !(phone && +vh > h)) || +vfs !== fs || (fw && +vfw !== fw)) && !okPhoneBar) out.push(`${k} ${v} (want h${h ?? '-'} fs${fs} fw${fw ?? '-'}): ${who.slice(0, 3).join(', ')}`)
  }
  for (const [v, who] of Object.entries(s.row || {})) { const [, vh, vfs] = v.match(/h(\d+) fs([\d.]+)/); if (+vh !== rowH || +vfs !== 13) out.push(`row ${v} (want h${rowH} fs13): ${who.slice(0, 3).join(', ')}`) }
  if (Object.keys(s.merge || {}).length > 1) out.push(`Merge now has ${Object.keys(s.merge).length} looks: ${Object.keys(s.merge).join(' | ')}`)
  return out
}

// round 9, item 6: the graph's bar on one row whatever pane is open; at 1500 no button there loses its word;
// with the commit details docked the graph keeps its Author column when there is room
export function r9Bar() {
  const bar = document.querySelector('#main .graph-view .history-bar, #main .history-bar')
  if (!bar || !document.querySelector('#main .commit-row')) return null
  const kids = [...bar.querySelectorAll(':scope > *, :scope > .bar-group > *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden' })
  const mids = [...new Set(kids.map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 / 6) }))]
  // round 9r, item 21: HEAD is an icon in a bar of 600 px or less, on purpose
  const lost = [...bar.querySelectorAll('.btn-words')].filter((w) => w.closest('button')?.getClientRects().length && getComputedStyle(w).display === 'none' && !(w.closest('.head-btn') && (document.getElementById('main')?.getBoundingClientRect().width || 1e9) <= 600)).map((w) => w.textContent.trim())
  const a = document.querySelector('#main .commit-row .col-author')
  const author = !!a && a.getBoundingClientRect().width > 20 && getComputedStyle(a).display !== 'none'
  const docked = !!document.querySelector('.sheet.dock')
  return { rows: mids.length, lost, author, docked, w: Math.round(document.querySelector('#main .commit-row').getBoundingClientRect().width) }
}
// round 9b, item 1: the merge request page at 1200 px and wider keeps round 8's width: the right column beside the
// description (not above it), the bar on one row, the list beside it about 360 px
export function r9MrPage() {
  const s = document.querySelector('.sheet.mr-detail'); if (!s) return null
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== 'hidden' }
  const bar = s.querySelector('.mrd-bar')
  const kids = bar ? [...bar.querySelectorAll(':scope > *, :scope > .mrd-bar-state > *')].filter((e) => !e.classList.contains('mrd-bar-state') && vis(e)) : []
  const rows = new Set(kids.map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2 / 6) })).size
  const side = s.querySelector('.mrd-side'), main = s.querySelector('.mrd-main')
  const beside = !!side && !!main && side.getBoundingClientRect().left >= main.getBoundingClientRect().right - 1
  const list = Math.round(s.getBoundingClientRect().left - (document.querySelector('#main')?.getBoundingClientRect().left || 0))
  // round 9k, item 12: the merge state may take its own row (and the four buttons two) when the words would not fit whole
  const allowed = 1 + (bar?.classList.contains('acts-own') ? 1 : 0) + (bar?.classList.contains('acts-2x2') ? 1 : 0)
  return { rows, allowed, beside, list, items: kids.map((e) => { const r = e.getBoundingClientRect(); return `${e.textContent.trim().slice(0, 30)}@${Math.round(r.left)},${Math.round(r.top)} w${Math.round(r.width)}` }).join(' | '), sw: Math.round(s.getBoundingClientRect().width), mw: main && Math.round(main.getBoundingClientRect().width), ov: getComputedStyle(s.querySelector('.mrd-overview') || s).display }
}
// round 9b, item 5: framed neighbours keep a gap: the toolbar's dashed (disabled) buttons 4 px apart (they touched in an
// empty repository), the Repo Overview filter 8 px above what follows it (it sat on the group's line)
export function r9Gaps() {
  const out = []
  const bs = [...document.querySelectorAll('header .toolbar button')].filter((b) => b.getClientRects().length && getComputedStyle(b).borderStyle === 'dashed').map((b) => b.getBoundingClientRect())
  for (let i = 1; i < bs.length; i++) { const a = bs[i - 1], b = bs[i]; if (Math.abs(a.top - b.top) < 4 && b.left - a.right < 3.5) out.push(`toolbar buttons ${Math.round(b.left - a.right)} px apart`) }
  const s = document.querySelector('.rov-search')
  if (s && s.getClientRects().length) {
    const wrap = s.closest('.rov-filterbar-wrap') || s.parentElement
    const below = wrap.getBoundingClientRect().bottom - s.getBoundingClientRect().bottom
    if (below < 7.5) out.push(`the filter field is ${Math.round(below)} px above the line below it`)
  }
  return out
}
