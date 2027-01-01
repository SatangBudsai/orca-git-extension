// Round 6 checks, run in the page for every screen of the tour (ui-shots.mjs, ONLY=tour):
//   covered  a control whose centre is under something else, unless it has scrolled out of its own scroll area
//            (or a whole page or menu lies over it, like a modal)
//   small    on a phone: a control that a 40 px finger cannot hit (its look may be smaller: a transparent ::before counts)
//   outside  on a phone: a toolbar button or tab outside the screen
//   cut      text clipped without "…" (or a line clamp, which ends in "…")
//   short    at 390 px or less: an MR title or repository name that shows fewer than 20 characters and not all of it
export function r6Scan(opts) {
  const { phone, narrow } = opts
  const out = { covered: [], small: [], outside: [], cut: [], short: [], edge: [], mono: [], pane: [], kinds: {} }
  const name = (e) => ((e.getAttribute('aria-label') || '').trim() || (e.textContent || '').replace(/\s+/g, ' ').trim() || (e.title || e.placeholder || '').trim() || e.tagName.toLowerCase() + '.' + [...e.classList].slice(0, 2).join('.')).slice(0, 32)
  const shown = (e) => {
    for (let x = e; x && x !== document.body; x = x.parentElement) {
      const cs = getComputedStyle(x)
      if (cs.visibility === 'hidden' || +cs.opacity < 0.05 || x.inert || x.hidden || x.getAttribute('aria-hidden') === 'true') return false
    }
    return true
  }
  // the part of r still visible inside every clipping ancestor
  const clipOf = (e) => {
    let r = e.getBoundingClientRect()
    let box = { l: r.left, t: r.top, r: r.right, b: r.bottom }
    for (let x = e.parentElement; x && x !== document.documentElement; x = x.parentElement) {
      const cs = getComputedStyle(x)
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      const q = x.getBoundingClientRect()
      box = { l: Math.max(box.l, q.left), t: Math.max(box.t, q.top), r: Math.min(box.r, q.right), b: Math.min(box.b, q.bottom) }
    }
    box = { l: Math.max(box.l, 0), t: Math.max(box.t, 0), r: Math.min(box.r, innerWidth), b: Math.min(box.b, innerHeight) }
    return box
  }
  const CONTROLS = 'button, a[href], input:not([type=hidden]), select, textarea, [role=tab], [role=button]:not(.review-row):not(.commit-row), [role=group][tabindex]:not(.review-row):not(.commit-row), summary'
  const controls = [...document.querySelectorAll(CONTROLS)].filter((e) => {
    if (e.closest('.sr-only, #__probe')) return false
    const r = e.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return false
    return !e.disabled && getComputedStyle(e).pointerEvents !== 'none' && shown(e)
  })
  const layerOver = (t, e) => {
    // a page (sheet), dialog or menu laid over the whole control: it is behind a modal layer, not covered by a stray element
    const layer = t.closest('.sheet, .overlay, .menu, .combo-list, .side-backdrop, #side.open, .tip, #toasts')
    if (!layer || layer.contains(e)) return false
    const a = layer.getBoundingClientRect(), b = e.getBoundingClientRect()
    // a page over another page: the one below is not in use while it is open (its parts may reach past the page's edge)
    return layer.matches('.sheet:not(.dock), .overlay, .side-backdrop') ? !e.closest('.sheet:not(.dock)') || e.closest('.sheet') !== layer : a.left <= b.left + 1 && a.right >= b.right - 1 && a.top <= b.top + 1 && a.bottom >= b.bottom - 1
  }
  // a sticky header or footer of the control's own scroll area is that area's edge: a control passing under it has scrolled out
  const stickyEdge = (t, e) => {
    const scs = []
    for (let x = e.parentElement; x; x = x.parentElement) if (/(auto|scroll)/.test(getComputedStyle(x).overflowY)) scs.push(x)
    for (let x = t; x && x !== document.body; x = x.parentElement) if (getComputedStyle(x).position === 'sticky') return !x.contains(e) && scs.some((sc) => sc.contains(x))
    return false
  }
  const hits = (e, t) => t && (t === e || e.contains(t) || (t.tagName === 'LABEL' && (t.control === e || t.contains(e))) || (e.labels && [...e.labels].some((l) => l === t || l.contains(t))))
  for (const e of controls) {
    const c = clipOf(e)
    if (c.r - c.l < 1 || c.b - c.t < 1) continue // scrolled out of its own scroll area
    const r = e.getBoundingClientRect()
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    if (cx < c.l || cx > c.r || cy < c.t || cy > c.b) continue // its centre is scrolled out of its own area
    if (cx < 0 || cy < 0 || cx > innerWidth - 1 || cy > innerHeight - 1) continue // cut by the screen edge: scrolling brings it up, nothing covers it
    const t = document.elementFromPoint(cx, cy)
    if (!hits(e, t) && !(t && (layerOver(t, e) || stickyEdge(t, e)))) out.covered.push(`${name(e)} under ${t ? name(t) : 'nothing'}${t ? '' : ` (${Math.round(cx)},${Math.round(cy)} of ${innerWidth}x${innerHeight} ${e.className})`}`)
    if (phone) {
      const ex = Math.min(Math.max(cx, 1), innerWidth - 1)
      const near = (y) => { if (y < 0 || y > innerHeight - 1 || y < c.t || y > c.b) return true /* cut by the screen or by its own scroll area's edge: scrolling shows the rest */; const q = document.elementFromPoint(ex, y); return hits(e, q) || (q && stickyEdge(q, e)) }
      const ok = r.height >= 39.5 || (near(cy - 19.5) && near(cy + 19.5))
      if (!ok && hits(e, t)) out.small.push(`${name(e)} ${Math.round(r.height)}px`)
    }
  }
  if (phone) {
    for (const e of document.querySelectorAll('#toolbar > button, #toolbar > .split, #tabs .tab, #tabs [role=tab]')) {
      const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || getComputedStyle(e).display === 'none') continue
      if (r.left < -0.5 || r.right > innerWidth + 0.5 || r.top < -0.5) out.outside.push(`${name(e)} ${Math.round(r.left)}..${Math.round(r.right)}`)
    }
  }
  // text cut without a sign
  const SKIP_CUT = '.dv, .pipe-log, pre, code, .md-body, .graph-svg, svg, canvas, textarea, input, select, .sr-only, #__probe, .commit-row .refs'
  for (const e of document.querySelectorAll('body *')) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
    if (e.closest(SKIP_CUT)) continue
    const r = e.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) continue
    const cs = getComputedStyle(e)
    const signed = cs.textOverflow === 'ellipsis' || (cs.webkitLineClamp && cs.webkitLineClamp !== 'none')
    const clipsX = cs.overflowX === 'hidden' || cs.overflowX === 'clip'
    if (clipsX && !signed && e.scrollWidth > e.clientWidth + 1 && shown(e)) out.cut.push(`${name(e)} (${e.scrollWidth}>${e.clientWidth})`)
    // text running past the screen edge
    else if (cs.whiteSpace === 'nowrap' && !signed && r.right > innerWidth + 1 && clipOf(e).r <= innerWidth && shown(e) && !e.closest('[style*="overflow"], .history-bar, .segmented, #tabs, #toolbar, .graph-head')) {
      // a sideways scroller shows the rest: only an edge with no way to see it counts
      let sc = false
      for (let x = e.parentElement; x; x = x.parentElement) { const s = getComputedStyle(x).overflowX; if (s === 'auto' || s === 'scroll') { sc = true; break } }
      if (!sc) out.cut.push(`${name(e)} past the edge`)
    }
  }
  // at 390 px: titles and repository names show 20 characters, or all of them
  if (narrow) {
    for (const e of document.querySelectorAll('.review-row .rv-t, .review-title > .ellipsis, .mrd-title, .rov-title > .ellipsis, #repoName, .rov-row .rov-name .ellipsis:first-child')) {
      const r = e.getBoundingClientRect(); if (r.width < 1 || r.bottom <= 0 || r.top >= innerHeight) continue
      const text = e.textContent.trim(); if (!text) continue
      if (e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1) continue
      // count the characters drawn inside the box (leaving room for the "…")
      const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
      let seen = 0
      const range = document.createRange()
      for (let n; (n = walker.nextNode());) for (let i = 0; i < n.length; i++) {
        range.setStart(n, i); range.setEnd(n, i + 1)
        const q = range.getBoundingClientRect()
        if (q.width && q.right <= r.right - 8 && q.bottom <= r.bottom + 1 && q.left >= r.left - 1) seen++
      }
      if (seen < Math.min(20, text.length)) out.short.push(`"${text.slice(0, 24)}" shows ${seen}`)
    }
  }
  // fields: their edge (or their fill) stands out 3:1 from what is behind them
  const parse = window.__pc
  if (parse) {
    const L = (c) => { const f = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2] }
    const over = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3])).concat(1)
    const bgBehind = (el) => { const st = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { st.push(c); if (c[3] >= 1) break } } let bg = parse(getComputedStyle(document.body).backgroundColor) || [0, 0, 0, 1]; for (let i = st.length - 1; i >= 0; i--) bg = over(st[i], bg); return bg }
    const ratio = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    for (const e of document.querySelectorAll('input[type=text], input[type=search], input:not([type]), select, textarea')) {
      const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= innerHeight || !shown(e)) continue
      // a field drawn by its wrapper (search boxes): the wrapper is the field
      let f = e; const cs0 = getComputedStyle(e)
      if (parseFloat(cs0.borderTopWidth) === 0 && parseFloat(cs0.borderBottomWidth) === 0 && e.parentElement && parseFloat(getComputedStyle(e.parentElement).borderTopWidth) > 0) f = e.parentElement
      const cs = getComputedStyle(f)
      const behind = bgBehind(f.parentElement)
      const fill = bgBehind(f)
      const bc = parse(cs.borderBottomColor)
      const edge = parseFloat(cs.borderBottomWidth) > 0 && bc ? ratio(over(bc, fill), behind) : 0
      const edge2 = parseFloat(cs.borderBottomWidth) > 0 && bc ? ratio(over(bc, fill), fill) : 0
      if (Math.max(edge, edge2) < 3 && ratio(fill, behind) < 3) out.edge.push(`${name(e)} ${Math.max(edge, edge2).toFixed(2)}`)
    }
  }
  // the look of each kind, to compare across views (item 19)
  const kind = (k, e, v) => { const m = (out.kinds[k] ||= {}); (m[v] ||= []).length < 2 && m[v].push(name(e)) }
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && shown(e) }
  const ROWS = '.review-row, .item, .rov-row, .pipe-row, .commit-row, .cf-file'
  // a wide transparent edge is only a larger target (phone chips): it is not part of the look
  const tb = (c, w) => (c === 'rgba(0, 0, 0, 0)' && parseFloat(w) > 2 ? parseFloat(w) : 0)
  const hOf = (e, cs) => Math.round(e.offsetHeight - tb(cs.borderTopColor, cs.borderTopWidth) - tb(cs.borderBottomColor, cs.borderBottomWidth))
  if (!phone) for (const e of document.querySelectorAll('.btn.primary:not(.rov-open)')) { if (!vis(e)) continue; const cs = getComputedStyle(e); kind(e.closest(ROWS) ? 'primary button in a row' : 'primary button', e, `${hOf(e, cs)}px ${cs.fontSize}`) }
  for (const e of document.querySelectorAll('.ref')) { if (!vis(e)) continue; kind('git ref radius', e, getComputedStyle(e).borderTopLeftRadius) }
  for (const e of document.querySelectorAll('.pill, .count, .rv-n, .rk, .ci:not(.pipe-dot):not(.pc-dot)')) { if (!vis(e)) continue; const cs = getComputedStyle(e); kind('badge', e, `${hOf(e, cs)}px r${parseFloat(cs.borderTopLeftRadius) >= hOf(e, cs) / 2 ? 'full' : cs.borderTopLeftRadius} ${cs.fontSize} ${cs.fontWeight}`) }
  for (const e of document.querySelectorAll('.section-head')) { if (!vis(e)) continue; const cs = getComputedStyle(e); kind('section heading', e, `${Math.round(e.getBoundingClientRect().height)}px ${cs.padding}`) }
  // round 9n, F5: one list of kinds, each with the parts of its look that must match in every view
  const mono = (cs) => (/mono|consolas|courier|menlo/i.test(cs.fontFamily) ? 'mono' : 'sans')
  const KINDS = [
    ['branch or tag name', '.ref:not(.ref-more):not(.pc-mr)', (e, cs) => `${mono(cs)} ${cs.fontSize} ${cs.fontWeight} r${cs.borderTopLeftRadius} ${e.querySelector('svg') ? 'icon' : 'no icon'}`],
    ['branch button', '.rov-branch', // round 9t, part 5, D: the tag is the graph's tag chip (checked with the branch and tag names)
    (e, cs) => `${mono(cs)} ${cs.fontSize} ${cs.fontWeight}`],
    ['folding group heading', '.fold-head, .side-fold, .rv-repo-head, .rov-group-head', (e, cs) => { const x = e.matches('.fold-head') ? e.querySelector('.fold-btn') || e : e; const c = getComputedStyle(x); return `${c.fontSize} ${c.fontWeight} ${c.textTransform} ${c.letterSpacing}` }],
    ['Explain', '.btn', (e) => (/^(Explain|Explicar|説明|설명|解释|อธิบาย)/.test(e.textContent.trim()) ? (e.querySelector('svg') && getComputedStyle(e.querySelector('svg')).display !== 'none' ? 'with icon' : 'no icon') : null)],
    ['Open in Repo Overview', '.rov-open', (e, cs) => `${e.classList.contains('primary') ? 'primary' : 'secondary'} ${hOf(e, cs)}px ${cs.fontSize}`],
    ['segmented control', '.segmented', (e, cs) => (phone ? null : `${hOf(e, cs)}px`)]
  ]
  for (const [k, sel, look] of KINDS) for (const e of document.querySelectorAll(sel)) { if (!vis(e)) continue; const v = look(e, getComputedStyle(e)); if (v) kind(k, e, v) }
  // monospace only for hashes, paths, addresses, code and config keys: never a branch name
  const BRANCHES = /^(main|feature\/[\w./-]+|fix\/[\w./-]+|release\/[\w./-]+|theme-tokens|origin\/[\w./-]+)$/
  for (const e of document.querySelectorAll('body *')) { if (e.children.length || !vis(e)) continue; const tx = e.textContent.trim(); if (!BRANCHES.test(tx) || e.closest('input, textarea, .dv, .diff, pre, code, .md, .git-raw, .cmd-c, .pipe-log')) continue; if (mono(getComputedStyle(e)) === 'mono') out.mono.push(tx) }
  // the buttons of one pane are one size (icon buttons aside)
  for (const p of document.querySelectorAll('.mrd-bar, .cd-acts, .commit-box, .rov-selbar, .cf-ready, .sheet-head, .op-actions, .rv-bulk')) {
    if (!vis(p)) continue
    const hs = new Set([...p.querySelectorAll('.btn')].filter((b) => vis(b) && !b.closest('.menu')).map((b) => hOf(b, getComputedStyle(b))))
    if (hs.size > 1) out.pane.push(`${p.className.split(' ')[0]}: ${[...hs].join('/')} px`)
  }
  for (const k of Object.keys(out).filter((k) => k !== 'kinds')) out[k] = [...new Set(out[k])]
  return out
}
// The scroll areas of the screen (more than a few pixels to scroll, taller than 100 px).
export function r6Scrollers() {
  const list = []
  for (const e of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(e)
    if (!/(auto|scroll)/.test(cs.overflowY) || e.scrollHeight <= e.clientHeight + 4 || e.clientHeight < 100) continue
    const r = e.getBoundingClientRect(); if (r.width < 50 || r.bottom <= 0 || r.top >= innerHeight) continue
    list.push(e)
  }
  window.__r6s = list
  return list.length
}
export function r6ScrollTo(p) {
  for (const e of window.__r6s || []) e.scrollTop = Math.round((e.scrollHeight - e.clientHeight) * p)
}

// Item 30: with the made-up language qps every translated text shows between ⟦ and ⟧. Visible text without the marks
// that is not data from git or the server (names, messages, paths, numbers, dates, hashes) was never translated.
export function r6Untranslated() {
  const DATA = [
    '.commit-row', '.ref', '.mono', 'code', 'pre', '.dv', '.md', '.md-body', '.mrd-desc', '.mrd-thread', '.mrd-body',
    '.file-name', '.file-dir', '.rv-t', '.review-meta', '.mrd-title', '.mrd-h1', '.pc-title', '.pc-line', '.pc-id',
    '.pipe-job-name', '.rov-title > .ellipsis', '.rov-path', '.rov-branch', '.stash-branch', '#repoName', '.branch-chip',
    '.side-n', '#side .item', '.rv-label', '.mrd-avatar', '.mrd-person', '.pc-by', '.author', '.cf-name', '.item[data-path]',
    '.sheet-title .mono', '.rv-repo-head > b', '.rv-repo-name', '.rv-repo-chip', '.mr-pill', '.stash-row .ellipsis', '.wt-path', '.wt-branch',
    '.rl-msg', '.rl-ref', '.pipe-log', '.cfg-field input', '.side-chip', '.mrd-ref', '.cmp-file', '.date-float', '.col-date',
    '[data-hash]', '[data-ref]', '.pipes-src', '.rk', '.idp-title', '.pipe-failed .dim', '.item > .grow.ellipsis', '.item:has(.stash-actions) .ellipsis', '.pipe-stage', '.pipe-job', '.pipe-head', '.rov-group', '.rov-group-head', '.mrd-labels', '.mrd-side .pill', '.sheet.dock .sheet-body', '.reflog', '.rl-row', '.stash-row', '.cfg-identity', '.pp-name', '[data-path]:not(.rov-row)', '.tip', 'option', '.lang-pick', '.menu .hint', '.rov-group-name', '.rv-repo-head', '.commit-inline .inline-head .grow', '.commit-detail .kv > :not(.k):not(.kk)', '.sheet-sub', '.sheet-title .dim'
  ].join(', ')
  const out = new Set()
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n; (n = walker.nextNode());) {
    const text = n.textContent.replace(/\s+/g, ' ').trim()
    if (!text || /⟦|⟧/.test(text)) continue
    if (!/[A-Za-z]{2,}/.test(text)) continue
    if (/^[0-9a-f]{7,40} · [\dhms ]+$/.test(text)) continue // hash · duration // numbers, symbols, counts, times
    const el = n.parentElement
    if (el && el.closest('[class*="msg"], [class*="subject"], [class*="author"], [class*="date"], [class*="hash"], [class*="-name"], [class*="path"], [class*="branch"], [class*="person"], [class*="user"]')) continue
    if (!el || el.closest(DATA) || el.closest('script, style, svg, .sr-only, [aria-hidden="true"]')) continue
    // text inside a marked string's element (a translated sentence split by a value) counts as marked
    if (/⟦|⟧/.test(el.textContent)) continue
    const r = el.getBoundingClientRect()
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity < 0.05) continue
    // data that looks like data: hashes, versions, refs, paths, emails, URLs, ages like 2d
    if (/^(?:[0-9a-f]{7,40}|v?\d+(?:\.\d+)+|[!#]\d+|[\w.-]+\/[\w./-]+|\S+@\S+|https?:\/\/\S+|\d+[smhdwy])$/.test(text)) continue
    out.add(text.slice(0, 40))
  }
  return [...out]
}
