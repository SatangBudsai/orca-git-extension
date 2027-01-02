// Git Control panel. Plain JS, no dependencies. Talks to worker/main.mjs through orca.plugin.request.
'use strict'

/* =========================================================================
   tiny DOM helpers
   ========================================================================= */
/** The modifier as this keyboard writes it: ⌘ on a Mac, Ctrl+ elsewhere (both keys work everywhere). */
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')
const MOD = IS_MAC ? '⌘' : 'Ctrl+'
const $ = (sel, root = document) => root.querySelector(sel)

function h(tag, props, ...children) {
  const el = document.createElement(tag)
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue
      if (k === 'class') el.className = v
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
      else if (k === '_aim') aim(el, v) // what to read on the way to a click
      else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v)
      else if (k in el && typeof v !== 'string') el[k] = v
      else el.setAttribute(k, v === true ? '' : v)
    }
  }
  append(el, children)
  return el
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue
    el.append(c instanceof Node ? c : document.createTextNode(String(c)))
  }
  return el
}
const clear = (el) => {
  el.replaceChildren()
  return el
}

/* =========================================================================
   i18n: the t function looks the English text up in the chosen language and falls back to English.
   The English text is the key, so the code stays readable. Translations live in panel/locales/<lang>.json;
   tools/build.mjs inlines them here (LOCALES) and tools/i18n.mjs checks every language has every key.
   ========================================================================= */
const LOCALES = /*@locales*/ {} /*@end*/
const LANGS = [
  ['en', 'English'],
  ['zh-CN', '简体中文'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['es', 'Español'],
  ['th', 'ไทย']
]
const LANG_KEY = 'gitx.lang'
// qps: a made-up language for checks (pseudo-localisation): every translated text is English between ⟦ and ⟧,
// so text shown without the marks was never translated
const pickLang = (v) => (LOCALES[v] || v === 'en' || v === 'qps' ? v : 'en')
// The worker keeps the choice; the last value is kept here so the first paint is already in that language.
let LANG = 'en'
try {
  LANG = pickLang(localStorage.getItem(LANG_KEY) || 'en')
} catch {}
const DICT = LOCALES[LANG] || {}
// round 9l, item 5: the page says its language, so line breaking follows it (Korean at spaces, Thai by word)
try { document.documentElement.lang = LANG === 'qps' ? 'en' : LANG } catch {}
/** Keys for the singular form of counts whose English word has no plural (never called: lists the keys for tools/i18n.mjs). */
// eslint-disable-next-line no-unused-vars
const ONE_FORMS = () => [
  t('{n} selected|one'), t('{n} changed|one'), t('{n} open|one'), t('{n} unreachable|one'), t('{n} joined|one'), t('{n} dropped|one'),
  t('{n} reworded|one'), t('{n} failed|one'), t('{n} recent on {branch}|one'), t('{n} recent on all branches|one'), t('{n} runs of commit {sha}|one'), t('{n} automatic|one'),
  t('opened by me|one')
]
function t(s, vars) {
  // a key with a context ("Open|state") reads as the part before the bar in English
  let out = DICT[s] || s.replace(/\|[a-z-]+$/, '')
  // round 9, item 7: a count of one reads the key's singular form where a language has one ('{n} selected|one')
  if (vars && vars.n === 1 && DICT[s + '|one']) out = DICT[s + '|one']
  if (LANG === 'qps') out = `⟦${out}⟧`
  // round 9d, item 2: a person reads a commit by its short hash; the full one stays in Copy, the details and git
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]).replace(/\b([0-9a-f]{7})[0-9a-f]{33}\b/gi, '$1') : m))
  return out
}
// every loading placeholder says so in words (item 23 of round 6): the CSS shows this text above the grey bars
document.documentElement.style.setProperty('--loading-text', JSON.stringify(t('Loading…')))
// The language button at the top right: a globe and the language's code. The choice belongs to Git Control
// (the plugin's own storage, and kept here for the next start), not to Orca's settings.
function langItems() {
  const pick = (v) => request('ui.language', { lang: v }, 10000).then(() => applyLang(v), () => applyLang(v))
  const NAMES = { en: 'English', 'zh-CN': 'Simplified Chinese', ja: 'Japanese', ko: 'Korean', es: 'Spanish', th: 'Thai' }
  return [{ header: t('Language') }, ...LANGS.map(([v, l]) => ({ label: l, hint: v === 'en' ? '' : NAMES[v], icon: v === LANG ? 'check' : 'globe', cls: v === LANG ? 'lang-on' : '', onClick: () => v !== LANG && pick(v) }))]
}
function langPicker() {
  const code = LANG === 'zh-CN' ? '中' : LANG.toUpperCase()
  const pick = (v) => request('ui.language', { lang: v }, 10000).then(() => applyLang(v), () => applyLang(v))
  // the app's own menu (like every other one), the current language ticked, its English name beside it
  const NAMES = { en: 'English', 'zh-CN': 'Simplified Chinese', ja: 'Japanese', ko: 'Korean', es: 'Spanish', th: 'Thai' }
  const open = (e) => menu(e.currentTarget, langItems())
  return h('button', { class: 'icon-btn lang-pick', title: t('Language'), 'aria-label': t('Language'), 'aria-haspopup': 'menu', onClick: open }, icon('globe', 14), h('span', { class: 'lang-code' }, code), icon('down', 11))
}
// Applies a language picked with the globe (or in another Git Control window): strings are built once, so reload.
function applyLang(v) {
  const next = pickLang(v || 'en')
  try {
    localStorage.setItem(LANG_KEY, next)
  } catch {}
  if (next !== LANG) location.reload()
}

const ICONS = {
  wand: '<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  swap: '<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>',
  rows: '<rect width="18" height="7" x="3" y="3" rx="1"/><rect width="18" height="7" x="3" y="14" rx="1"/>',
  listFlat: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
  listTree: '<path d="M21 12h-8"/><path d="M21 6H8"/><path d="M21 18h-8"/><path d="M3 6v4c0 1.1.9 2 2 2h3"/><path d="M3 10v6c0 1.1.9 2 2 2h3"/>',
  keyboard: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M6 8h.01"/><path d="M10 8h.01"/><path d="M14 8h.01"/><path d="M18 8h.01"/><path d="M7 16h10"/>',
  branch: '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  pull: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  push: '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>',
  fetch: '<path d="M12 13v8l-4-4"/><path d="m12 21 4-4"/><path d="M4.393 15.269A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.436 8.284"/>',
  stash: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  // discard (as VS Code draws it, unlike Undo): a full turn back, for throwing away changes in files
  discard: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m18 15-6-6-6 6"/>',
  pipeline: '<circle cx="5" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/><rect x="9.5" y="9" width="5" height="6" rx="1.2"/><path d="M7.2 12h2.3M14.5 12h2.3"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  commit: '<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>',
  history: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  worktree: '<circle cx="12" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><circle cx="18" cy="6" r="3"/><path d="M18 9v2c0 .6-.4 1-1 1H7c-.6 0-1-.4-1-1V9"/><path d="M12 12v3"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  tag: '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  open: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  pr: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M6 9v6"/><path d="M18 15V9a3 3 0 0 0-3-3h-4"/><path d="m13 3-3 3 3 3"/>',
  merge: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  compare: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M11 18H8a2 2 0 0 1-2-2V9"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  layers: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  current: '<circle cx="12" cy="12" r="10" fill="currentColor" stroke="none"/><path d="m8 12.5 2.6 2.6L16.5 9" stroke="var(--ref-head-ink, #14161b)" stroke-width="2.6"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  server: '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
  eye: '<path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  sparkle: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
  expand: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
  detach: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="M2 9h20"/><path d="M10 14h6v4"/><path d="m16 14-6 6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z"/>'
}
function icon(name, size = 14) {
  const span = document.createElement('span')
  span.style.display = 'inline-flex'
  span.dataset.i = name // round 9h, item 7: the size is set by where the icon sits (style.css), chevrons by their name
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`
  return span
}
// round 9o, item 25: a disabled button says why, in its tooltip and its accessible description
const iconBtn = (name, title, onClick, { why, ...extra } = {}) => {
  const off = extra.disabled && why
  return h('button', { class: 'icon-btn', title: off ? `${title}\n${why}` : title, 'aria-label': title, 'aria-description': off ? why : null, onClick, ...extra }, icon(name))
}
/** Round 9o, item 25: the reason a button is disabled, in its tooltip and accessible description (none when enabled). */
function whyOff(b, why, label = b.dataset.tip0 ?? (b.dataset.tip0 = b.title || '')) {
  if (b.disabled && why) { b.title = label ? `${label}\n${why}` : why; b.setAttribute('aria-description', why) }
  else { b.title = label; b.removeAttribute('aria-description') }
}

const basename = (p) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop()
const dirname = (p) => {
  const i = p.lastIndexOf('/')
  return i < 0 ? '' : p.slice(0, i)
}
// Round 9t, part 4, item 2: Git refuses to stash, pull or switch while files are unmerged: every door says so, with one reason
// Round 9t, part 5, A: a repository with no remote: Fetch, Pull and Push are refused with this reason at every door, and
// MR / PR and Pipelines show one notice with the one action that helps
function noRemoteWhy(st) { return st?.noRemote ? t('This repository has no remote') : null }
function noRemoteNotice() {
  return h('div', { class: 'banner no-remote', role: 'alert' }, h('div', { class: 'row' }, icon('alert'), h('span', { class: 'grow' }, t('This repository has no remote')), h('button', { class: 'btn sm', onClick: () => (setTab('settings'), setTimeout(() => addRemote(), 300)) }, icon('plus', 12), t('Add a remote…'))))
}
// Push with no remote publishes once there is one: it asks for the remote (the same door as the notice's Add a remote…)
function askRemote() { setTab('settings'); setTimeout(() => addRemote(), 300) }
function unmergedWhy(st) { return (st?.files || []).some((f) => f.conflict) ? t('Resolve the conflicts first') : null }
function ago(ts) {
  const s = Date.now() / 1000 - ts
  if (s < 60) return t('just now')
  const units = [
    [31536000, (n) => t('{n}y ago', { n })],
    [2592000, (n) => t('{n}mo ago', { n })],
    [604800, (n) => t('{n}w ago', { n })],
    [86400, (n) => t('{n}d ago', { n })],
    [3600, (n) => t('{n}h ago', { n })],
    [60, (n) => t('{n}m ago', { n })]
  ]
  for (const [n, u] of units) if (s >= n) return u(Math.floor(s / n))
  return ''
}
// round 9o, item 14: the short age for a narrow list (the branches); "… ago" stays in its tooltip and name
function agoShort(ts) {
  const s = Date.now() / 1000 - ts
  if (s < 60) return t('now|short')
  const units = [
    [31536000, (n) => t('{n}y|short', { n })],
    [2592000, (n) => t('{n}mo|short', { n })],
    [604800, (n) => t('{n}w|short', { n })],
    [86400, (n) => t('{n}d|short', { n })],
    [3600, (n) => t('{n}h|short', { n })],
    [60, (n) => t('{n}m|short', { n })]
  ]
  for (const [n, u] of units) if (s >= n) return u(Math.floor(s / n))
  return ''
}
const agoTag = (ts) => h('span', { class: 'dim br-age', style: { fontSize: 'var(--text-xs)' }, title: ago(ts), 'aria-label': ago(ts) }, agoShort(ts))
// Round 9t, part 5, D: one date formatter for the whole panel, in its language: "Dec 25, 2026, 7:45 AM", with seconds where
// they help ("Dec 25, 2026, 7:45:12 AM"); a day, a month or a time alone use the same formatter with fewer parts
function fmtDate(when, kind = 'min') {
  const d = when instanceof Date ? when : new Date(when)
  const o = typeof kind === 'object' ? kind : kind === 'sec' ? { dateStyle: 'medium', timeStyle: 'medium' } : kind === 'time' ? { timeStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' }
  return d.toLocaleString(LANG, o)
}
const fullDate = (t) => fmtDate(t * 1000, 'sec')

/* =========================================================================
   worker bridge
   ========================================================================= */
const hasOrca = typeof window.orca !== 'undefined'
// Opened as a full editor tab (custom editor for .gitgraph files) rather than the sidebar panel.
const IN_TAB = hasOrca && !!window.orca.document
let docRepo = null
let docTrust = null
/**
 * The tab file's content, and whether this plugin wrote it. A file is text anyone can put in a folder (a
 * repository can ship one), and what it names is acted on: git runs in its repository, and a view's requests
 * go to the host it names. So nothing is taken from it unless the worker's signature on it checks out.
 * `{ failed }` when the file cannot be read, `{ bad }` when it is not JSON, else `{ desc, ok }`.
 */
const trustedDoc = () =>
  (docTrust ||= (async () => {
    const doc = await readDoc()
    if (doc?.failed) return (docTrust = null), { failed: true }
    const text = doc?.content?.text
    if (!text?.trim()) return { desc: null, ok: false }
    let desc
    try {
      desc = JSON.parse(text)
    } catch {
      return { bad: true }
    }
    if (!desc || typeof desc !== 'object') return { desc: null, ok: false }
    // a check that cannot be made is tried three times, like the read; after that the answer stands for this
    // page (Reload asks again), so a repository never changes under a tab that already started without it
    for (let i = 0; ; i++) {
      try {
        return { desc, ok: (await request('tab.verify', { desc }, 15000))?.ok === true }
      } catch {
        if (i >= 2) return { desc, ok: false }
        await new Promise((r) => setTimeout(r, 300 * (i + 1)))
      }
    }
  })())
/** The repository a signed tab file names, or null. */
const trustedRepo = () => trustedDoc().then((t) => (t.ok && typeof t.desc.repo === 'string' && t.desc.repo) || null)
const ignoredGraphIn = new Set()
// A detached tab (a file in .git-control/): its { repo, folder?, sheet, key } once read. The tab shows that
// one view and starts none of the full tab's timers, listeners or requests.
let DETACHED = null
let docRead = null
/** The tab's document, read once (tried three times); `{ failed: true }` when it cannot be read, and then read anew next time. */
const readDoc = () =>
  (docRead ||= !IN_TAB
    ? Promise.resolve(null)
    : (async () => {
        for (let i = 0; ; i++) {
          try {
            return await window.orca.document.get()
          } catch {
            if (i >= 2) return (docRead = null), { failed: true }
            await new Promise((r) => setTimeout(r, 300 * (i + 1)))
          }
        }
      })())
// Round 9q, item 3: a control that takes the focus is never left under a sticky or fixed bar (a filter bar, a group
// heading, a Save bar): its scrolling pane moves just enough to show it whole, above or below the bar
function stuckOver(el) {
  const r = el.getBoundingClientRect()
  if (r.width < 1 || r.height < 1) return null
  const xs = [r.left + Math.min(8, r.width / 2), r.left + r.width / 2, r.right - Math.min(8, r.width / 2)]
  for (const y of [r.top + 1, r.bottom - 1]) for (const x of xs) {
    if (y < 0 || y >= innerHeight || x < 0 || x >= innerWidth) continue
    const top = document.elementFromPoint(x, y)
    if (!top || top === el || el.contains(top) || top.contains(el)) continue
    for (let b = top; b && b !== document.body; b = b.parentElement) {
      const pos = getComputedStyle(b).position
      if ((pos === 'sticky' || pos === 'fixed') && !b.contains(el)) return b.getBoundingClientRect()
    }
  }
  return null
}
function uncoverFocus(el) {
  if (!el || el === document.body || el.closest?.('.overlay, .menu, .toast')) return
  for (let i = 0; i < 3; i++) {
    const bar = stuckOver(el)
    if (!bar) return
    const r = el.getBoundingClientRect()
    let sc = el.parentElement
    while (sc && !(sc.scrollHeight > sc.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement
    if (!sc) sc = document.scrollingElement
    const before = sc.scrollTop
    // a bar above the control: scroll up by the overlap; a bar below it (a Save bar): scroll down
    sc.scrollTop += bar.top < r.top + r.height / 2 ? -(bar.bottom - r.top + 6) : r.bottom - bar.top + 6
    if (sc.scrollTop === before) return
  }
}
document.addEventListener('focusin', (e) => requestAnimationFrame(() => uncoverFocus(e.target)))
// Round 9q, items 9 and 10: a part of a name (a branch chip's remote, "not published") that would show fewer than about
// four letters shows its icon only; its whole name stays in the title and for screen readers. Measured, not guessed:
// the part's words are shown again first, then hidden where they would be cut that short.
// round 9r, items 2 and 3: a part shows its whole word or only its icon, never a cut word ("ori…", "not publish…").
// Clear, then read every part, then write: one layout for the lot. The text is measured unrounded through a Range
// (scrollWidth rounds, so "origin" at 29.6 px in 29 read as whole while the eye saw "ori…")
const TWO_LINE_MQ = matchMedia('(max-width: 600px)')
function fitParts(root = document) {
  const parts = [...root.querySelectorAll('.fit-part')]
  for (const part of parts) {
    part.classList.remove('fit-icon')
    if (fitPartsRo && !part.__ro && part.parentElement) { fitPartsRo.observe(part.parentElement); part.__ro = true }
  }
  const rg = document.createRange()
  let name, nameShort
  const icons = []
  for (const part of parts) {
    const w = part.querySelector(':scope > .fit-t')
    if (!w || !part.getClientRects().length) continue
    rg.selectNodeContents(w)
    const box = w.getBoundingClientRect(), cs = getComputedStyle(w)
    const room = box.width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0)
    let icon = w.scrollWidth > w.clientWidth + 1 || rg.getBoundingClientRect().width > room + 0.25
    // and "not published" gives way to the branch name: an icon wherever the branch would keep fewer than about 12 letters
    if (!icon && part.classList.contains('sync-unpub')) {
      if (name === undefined) {
        name = [...document.querySelectorAll('#branchLine .branch-chip .ellipsis, header .branch-chip .ellipsis')].find((e) => e.getClientRects().length) || null
        nameShort = !!name && name.scrollWidth > name.clientWidth + 1 && name.clientWidth / ((parseFloat(getComputedStyle(name).fontSize) || 12) * 0.58) < 12
      }
      icon = nameShort
    }
    if (icon) icons.push(part)
  }
  for (const part of icons) part.classList.add('fit-icon')
  // round 9r, item 16: "Open in browser" never stands alone on a line as a bare icon: where it wraps, it says its word
  const opens = [...root.querySelectorAll('.pd-open')]
  for (const o of opens) { o.classList.remove('pd-open-words', 'pd-open-icon'); if (fitPartsRo && !o.__ro && o.parentElement) { fitPartsRo.observe(o.parentElement); o.__ro = true } }
  const isAlone = (o) => { let f = o.previousElementSibling; while (f && !f.getClientRects().length) f = f.previousElementSibling; return o.getClientRects().length && f && o.getBoundingClientRect().top > f.getBoundingClientRect().bottom - 4 }
  // a job's head keeps its log high: there "Open in browser" first becomes its icon (it keeps its aria-label) to stay on the
  // line of the other actions, and says its word only if even the icon would stand alone
  const alone0 = opens.filter(isAlone)
  for (const o of alone0) if (o.closest('.pipe-jobhead')) o.classList.add('pd-open-icon')
  const alone = alone0.filter((o) => !o.classList.contains('pd-open-icon') || isAlone(o))
  for (const o of alone) { o.classList.remove('pd-open-icon'); o.classList.add('pd-open-words') }
  // round 9q, item 12: a file's folder gives way first; where it would keep fewer than about four letters it is not
  // shown at all (the full path stays in the row's title), so no "…" stands alone beside the name
  // Two files of one name in a list keep enough of their folders to tell them apart (round 9k, item 11).
  const dirs = [...root.querySelectorAll('.file-dir, .cmp-dir')]
  const nameOf = (d) => (d.closest('.item, .cmp-file, [data-path]')?.querySelector('.file-name, .cmp-name')?.textContent || d.previousElementSibling?.textContent || d.nextElementSibling?.textContent || '').trim()
  const count = new Map()
  for (const d of dirs) { const k = nameOf(d); count.set(k, (count.get(k) || 0) + 1) }
  // round 9r, item 24: a two-line row (a narrow pane) gives its folder the whole width, cut in the middle where it must:
  // the head, "…", and the folder from the part where it differs from the rows above and below ("src/…/region-007/…")
  const twoLine = TWO_LINE_MQ.matches
  const fullOf = (d) => d.dataset.full ?? d.textContent
  const cuts = []
  // round 9s, item 12: at every width (a folder beside its name is cut by its box too): first every folder whole, so its box
  // shows the room it really has (after a widening), then one read of every box, then the cuts
  for (const d of dirs) { const full = d.dataset.full; if (full != null && d.textContent !== full) d.textContent = full }
  {
    const ctx = (fitParts.ctx ||= document.createElement('canvas').getContext('2d'))
    const lists = new Map()
    for (const d of dirs) { const l = d.closest('.item, .cmp-file')?.parentElement; if (l) (lists.get(l) || lists.set(l, []).get(l)).push(d) }
    const common = (a, b) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i }
    for (const ds of lists.values()) ds.forEach((d, i) => {
      if (!d.getClientRects().length) return
      const full = fullOf(d)
      if (!full) return
      const cs = getComputedStyle(d)
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const room = d.clientWidth - 2
      const w = (x) => ctx.measureText(x).width
      let text = full
      if (w(full) > room) {
        const near = Math.max(i > 0 ? common(full, fullOf(ds[i - 1])) : 0, i < ds.length - 1 ? common(full, fullOf(ds[i + 1])) : 0)
        const from = Math.max(0, full.lastIndexOf('/', Math.min(near, full.length - 1) - 1) + 1) // the start of the part that differs
        let head = full.slice(0, full.indexOf('/') + 1)
        let tail = full.slice(from)
        if (from <= head.length) { head = ''; tail = full }
        while (head && w(head + '…' + tail) > room) head = head.slice(0, -1)
        text = (head || from > 0 ? head + '…' : '') + tail
        while (tail.length > 1 && w(text) > room) { tail = tail.slice(0, -1); text = (head || from > 0 ? head + '…' : '') + tail + '…' }
      }
      cuts.push([d, full, text])
    })
  }
  for (const [d, full, text] of cuts) { if (d.dataset.full !== full) d.dataset.full = full; if (d.textContent !== text) d.textContent = text; if (d.title !== full) d.title = full }
  for (const d of dirs) {
    d.classList.remove('fit-gone', 'fit-keep')
    if (twoLine || !d.getClientRects().length || !d.textContent.trim()) continue
    if (count.get(nameOf(d)) > 1) { d.classList.add('fit-keep'); continue }
    const fs = parseFloat(getComputedStyle(d).fontSize) || 12
    if (d.clientWidth < fs * 3.4 && (d.dataset.full || d.textContent).length > 4) d.classList.add('fit-gone')
  }
  // round 9q, item 13: a separator never ends or starts a wrapped line
  for (const sep of root.querySelectorAll('.rov-count-sep')) {
    sep.style.display = ''
    const a = sep.previousElementSibling, b = sep.nextElementSibling
    if (!a || !b || !sep.getClientRects().length) continue
    const mid = (el) => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2 }
    if (Math.abs(mid(a) - mid(sep)) > 6 || Math.abs(mid(b) - mid(sep)) > 6) sep.style.display = 'none'
  }
}
let fitPartsTick = 0
// round 9r, item 25: a field's frame is its target too: a tap on the frame around a search or people field (40 px on
// touch) focuses the field inside it
document.addEventListener('pointerdown', (e) => {
  const w = e.target?.closest?.('.rv-search-wrap, .graph-search-wrap, .pp-box, .combo')
  if (!w || e.target.closest('input, textarea, select, button, a')) return
  const f = w.querySelector('input:not([type=hidden]), textarea')
  if (f && !f.disabled) { e.preventDefault(); f.focus() }
}, true)
// round 9s, item 11: the frame has a click listener of its own, so a touch's target adjustment counts it as a target and a
// tap on its edge goes to the field, not to the nearest control beside it ("Select all" was ticked by a tap at x 46-50)
const FIELD_FRAMES = '.rv-search-wrap, .graph-search-wrap, .pp-box, .combo'
const frameClick = (e) => { const w = e.currentTarget; if (e.target.closest('input, textarea, select, button, a')) return; const f = w.querySelector('input:not([type=hidden]), textarea'); if (f && !f.disabled && document.activeElement !== f) f.focus() }
new MutationObserver(() => { for (const w of document.querySelectorAll(FIELD_FRAMES)) if (!w.__frameClick) { w.__frameClick = true; w.addEventListener('click', frameClick) } }).observe(document.documentElement, { childList: true, subtree: true })
const fitPartsSoon = () => fitPartsTick || (fitPartsTick = requestAnimationFrame(() => ((fitPartsTick = 0), fitParts())))
new MutationObserver(fitPartsSoon).observe(document.documentElement, { childList: true, subtree: true })
addEventListener('resize', fitPartsSoon)
// round 9r, item 3: a chip can change width with no DOM change and no window resize (fonts arriving, a pane opening):
// each part's box is watched, and the fonts once they are ready
const fitPartsRo = typeof ResizeObserver === 'function' ? new ResizeObserver(fitPartsSoon) : null
document.fonts?.ready?.then(fitPartsSoon)
const fullTabStarts = []
/** Boot work of the full tab and the sidebar (timers, listeners, requests): started once the page is known not to be a detached tab. */
const fullTab = (fn) => fullTabStarts.push(fn)

// Older reads can still fill a preview while the click checks for changes.
const AHEAD_MS = 4000
const aheadReads = lastAnswers(8) // what is read -> { at, p }
let aheadTimes = [] // when the last ones a resting pointer started: one swept over a long list asks for a few, not for all
// The focused path's status and refs, asked while it is still checked for being a folder of repositories (most paths
// are a repository). Only a path Orca has confirmed as the focus is read, and nothing is shown from the answers before
// its first refresh takes them, within two seconds.
let repoAhead = null // { repo, at, status, refs }
function readRepoAhead(repo) {
  if (DETACHED || !repo || (repoAhead?.repo === repo && Date.now() - repoAhead.at < 2000)) return
  const ask = (op) => {
    const p = request('git', { op, repo, args: {} })
    p.catch(() => {})
    return p
  }
  repoAhead = { repo, at: Date.now(), status: ask('status'), refs: ask('refs') }
}
/** The read of `op` ('status' or 'refs') started ahead for this repository, once; null when there is none to take. */
function takeRepoAhead(repo, op) {
  const a = repoAhead
  if (!a || a.repo !== repo || Date.now() - a.at > 2000 || !a[op]) return null
  const p = a[op]
  a[op] = null
  return p
}

// round 9n: the runtime's own error words (Node, the browser) in ours, with how long we waited where that is known
const RUNTIME_WORDS = [
  [/The operation was aborted due to timeout|TimeoutError|The operation timed out|signal timed out/gi, () => t('no answer after {s} seconds', { s: 60 })],
  [/This operation was aborted|AbortError: [^)]*|The user aborted a request\.?/gi, () => t('stopped before an answer came')],
  [/getaddrinfo (?:ENOTFOUND|EAI_AGAIN) ([^\s)]+)/g, (m, host) => t('the name {host} could not be found', { host })],
  [/\bconnect ECONNREFUSED [^\s)]+|\bECONNREFUSED\b/g, () => t('the server refused the connection')],
  // round 9o: undici's and Node's other words for a line that went down, and for TLS and the network
  [/\b(?:read |write )?(?:ECONNRESET|ECONNABORTED|EPIPE)\b|socket hang up|other side closed|\bSocketError\b:?\s*|\bterminated\b|socket closed|Client network socket disconnected before secure TLS connection was established/g, () => t('the connection was cut')],
  [/Headers Timeout Error|Body Timeout Error|UND_ERR_(?:HEADERS|BODY|CONNECT)_TIMEOUT/g, () => t('the server did not answer')],
  [/\b(?:connect )?(?:EHOSTUNREACH|ENETUNREACH|EADDRNOTAVAIL|ENETDOWN)(?: [^\s)]+)?/g, () => t('the network could not reach the server')],
  [/certificate has expired|CERT_HAS_EXPIRED|unable to get local issuer certificate|UNABLE_TO_GET_ISSUER_CERT_LOCALLY|Hostname\/IP does not match certificate's altnames[^)]*|ERR_TLS_CERT_ALTNAME_INVALID/g, () => t('its certificate is not trusted')],
  [/\bEPROTO\b[^)]*|wrong version number|ERR_SSL_[A-Z_]+/g, () => t('the secure connection failed')],
  [/\b(?:connect |read )?ETIMEDOUT(?: [^\s)]+)?|Connect Timeout Error/g, () => t('the server did not answer')],
  [/self[- ]signed certificate(?: in certificate chain)?|unable to verify the first certificate|UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT/g, () => t('its certificate is not trusted')],
  [/^fetch failed$|\(fetch failed\)|\bfetch failed\b/g, (m) => (m.startsWith('(') ? `(${t('the connection failed')})` : t('the connection failed'))]
]
// round 9q, item 1: only the part the worker marked as the runtime's own (between two U+2063) is put in our words;
// everything else (git, a hook, an editor, the forge's answer) is shown word for word, whatever words it uses
function runtimeWords(msg) {
  if (typeof msg !== 'string' || !msg.includes('\u2063')) return msg
  return msg.replace(/\u2063([^\u2063]*)\u2063/g, (m, part) => {
    let out = part
    for (const [re, fn] of RUNTIME_WORDS) out = out.replace(re, fn)
    return out
  }).split('\u2063').join('')
}
async function request(name, input, timeoutMs = 30000) {
  if (!hasOrca) throw new Error(t('Open this panel inside Orca'))
  input = JSON.parse(JSON.stringify(input ?? {})) // drop undefined values: Orca rejects them as invalid input
  const send = async (name, input) => {
    if (window.orca.plugin?.request) return await window.orca.plugin.request(name, input, { timeoutMs })
    const r = await window.orca.host.call('plugin.request', { name, input, timeoutMs })
    return r.output
  }
  // anything that may change what a read started ahead would answer drops those reads, when it starts and when it ends
  const changes = !AHEAD_KEEPS.has(name === 'git' ? `git:${input.op}` : name)
  if (changes) aheadReads.clear(), (repoAhead = null)
  try {
    const out = await send(name, input)
    // An answer over Orca's 1 MiB limit (refs with many tags) comes in parts: fetch the rest and join them
    if (!out || typeof out !== 'object' || !out.__parts) return wtAnswer(out)
    const { id, count } = out.__parts
    const parts = [out.part]
    let next = 1
    await Promise.all(Array.from({ length: Math.min(3, count - 1) }, async () => {
      while (next < count) {
        const index = next++
        parts[index] = (await send('answer.part', { id, index })).part
      }
    }))
    return wtAnswer(JSON.parse(parts.join('')))
  } catch (e) {
    if (/changed or is no longer approved/i.test(e?.message || '')) pluginUpdated()
    if (typeof e?.message === 'string' && MODEL_REFUSED.test(e.message)) e.modelRefused = true
    // what the worker wrote, for the checks that read its words (before any of it is put in this page's language)
    if (typeof e?.message === 'string') e.english = maskLogin(e.message)
    if (typeof e?.message === 'string') e.message = runtimeWords(maskLogin(e.message))
    const said = typeof e?.message === 'string' ? workerText(e.message) : null
    if (said != null) {
      e.message = said
      e.refusal = true // the worker's own words: never read as git's conflict text
    } else if (typeof e?.message === 'string') e.message = wt(e.message)
    throw e
  } finally {
    if (changes) aheadReads.clear(), (repoAhead = null)
  }
}
// The requests that only read (the ones made while a pointer is on its way): any other request is taken to change something
const AHEAD_KEEPS = new Set([
  'answer.part', 'ai.models', 'ui.language', 'ui.whatsNew', 'ui.changesDiffInTab', 'ui.pending', 'graph.visible', 'tab.touch', 'tab.verify', 'changes.layout', 'changes.select', 'servers.repos', 'repos.overview',
  'repo.resolve', 'repo.inside', 'repo.task', 'mr.branch', 'reviews.list', 'reviews.queueState', 'reviews.detail', 'reviews.diff', 'reviews.checkout', 'reviews.moreMerged', 'reviews.members',
  ...['status', 'refs', 'log', 'ciStatus', 'pipelines', 'pipeline', 'pipelineJobs', 'jobLog', 'commitShow', 'commitFileDiff', 'fileImage',
    'fileStatus', 'diff', 'fileText', 'conflictText', 'worktrees', 'stashList', 'reflog', 'configList', 'remotes', 'submodules'].map((op) => `git:${op}`)
])
const httpText = (host) => t('{host} uses http, not https, so the saved Git login would travel unencrypted. Git Control sends it there only after you allow it for this server.', { host })
const httpLocalText = (host, name) => t('{host} is an http address on the server, and Git Control would send the request from this computer, where {name} is this computer and not the server. The saved Git login is not sent there. Use the server\'s https address for the remote, or open the merge requests in the browser.', { host, name })
/**
 * The notice for a server that uses http (the worker's `http` answer or an error's data): in plain words why the
 * saved Git login is not sent, and one button that allows it for this server. `after` runs once it is allowed.
 * An http address on an SSH server that means the server itself has no button: it is never sent.
 */
function httpAllowBtn(n, after, extra = {}) {
  // a long host ends in … on a narrow card, the whole words in its title (round 9v: 320 px, a host with a port)
  return h('button', { type: 'button', class: 'btn sm http-allow', title: t('Allow http for {host}', { host: n.host }), ...extra, onClick: async (e) => {
    e.currentTarget.disabled = true
    try {
      await request('forge.httpAllow', { host: n.host, allow: true })
      toast(t('The saved Git login is now sent to {host} over http. You can take this back in the MR / PR tab.', { host: n.host }), 'ok', 6000)
      after?.()
    } catch (err) {
      e.currentTarget.disabled = false
      toast(err.message, 'error')
    }
  } }, icon('lock', 12), h('span', { class: 'ellipsis' }, t('Allow http for {host}', { host: n.host })))
}
function httpNotice(n, after) {
  if (n.kind === 'http-server-local') return h('div', { class: 'setup-problem http-notice' }, icon('alert', 12), h('span', null, httpLocalText(n.host, String(n.host).replace(/:\d+$/, ''))))
  return h('div', { class: 'setup-problem http-notice' }, icon('alert', 12), h('div', { class: 'grow' }, h('div', null, httpText(n.host)), httpAllowBtn(n, after, { style: { marginTop: '6px' } })))
}
// Round 9t, item 2: a list's http notice is the notice bar of offline and timed out: the edge, plain text, its one action on the right
function httpBar(n, after) {
  if (n.kind === 'http-server-local') return noticeBar(httpLocalText(n.host, String(n.host).replace(/:\d+$/, '')), null)
  return h('div', { class: 'banner http-bar', role: 'alert' }, h('div', { class: 'row' }, icon('alert'), h('span', { class: 'grow' }, httpText(n.host)), httpAllowBtn(n, after)))
}
/** An error box of a view: its message, with the http notice's button when the error is that one. */
const errorBox = (e, retry) => h('div', { class: 'empty' }, icon('alert', 28), e?.data?.kind === 'http-login' ? httpNotice(e.data, retry) : h('div', null, e.message))
/**
 * The worker's own refusals, which answer in English, in the panel's language; null for any other message.
 * The ones that end in a file name are matched by that ending first: the name may hold any text.
 */
const MODEL_REFUSED = /^The model (\S+) is not available for (.+?) with this account\. Choose "Agent default" under Model, or another model\.(\n[\s\S]*)?$/
// The worker's texts (say() and tr() in worker/*.mjs; tools/build.mjs puts them here): a message the worker wrote in
// English is found again by its template and shown in this page's language, with its values; Git's, gh's or a server's
// own words inside it stay as they are.
const WORKER_TEXTS = /*@workerTexts*/ [] /*@end*/
let wtList = null
function wtMatchers() {
  if (wtList) return wtList
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  wtList = WORKER_TEXTS.filter((k) => /[A-Za-z]{2}/.test(k.replace(/\{\w+\}/g, '')))
    .map((k) => {
      const names = []
      const en = k.replace(/\|[a-z-]+$/, '')
      const re = new RegExp('^' + esc(en).replace(/\\\{(\w+)\\\}/g, (m, n) => (names.push(n), '([^]*?)')) + '$')
      return { k, re, names, fixed: en.replace(/\{\w+\}/g, '').length }
    })
    // the template with the most words of its own first: "{error}" alone never wins over a fuller one
    .sort((a, b) => b.fixed - a.fixed)
  return wtList
}
// The fields of an answer that hold the worker's words (a repository's error in Repo Overview, a provider's problem,
// a merge queue note, why undo cannot), in this page's language. Not "reason": the merge views read its English
// words (mergeReason, mergeShort). Only the first levels, and no long lists: big answers (refs, history) hold none.
const WT_FIELDS = new Set(['error', 'problem', 'note', 'blocked'])
function wtAnswer(v, depth = 0) {
  if (LANG === 'en' || !v || typeof v !== 'object' || depth > 3) return v
  if (Array.isArray(v)) {
    if (v.length <= 300) for (const x of v) wtAnswer(x, depth + 1)
    return v
  }
  for (const k of Object.keys(v)) {
    if (WT_FIELDS.has(k) && typeof v[k] === 'string') v[k] = wt(v[k])
    else if (v[k] && typeof v[k] === 'object') wtAnswer(v[k], depth + 1)
  }
  return v
}
/** A worker text in this page's language; anything else (Git's own words, a name) as it is. */
function wt(m, depth = 0) {
  if (typeof m !== 'string' || !m || depth > 3 || LANG === 'en') return m
  for (const x of wtMatchers()) {
    const r = x.re.exec(m)
    if (!r) continue
    const vars = {}
    x.names.forEach((n, i) => (vars[n] = wtValue(r[i + 1], depth + 1)))
    return t(x.k, vars)
  }
  return m
}
// a value may itself be a worker text ("{error}" from another of ours), or numbered steps of them ("1. ...\n2. ...")
function wtValue(v, depth) {
  const one = wt(v, depth)
  if (one !== v || !/^1\. /.test(v)) return one
  return v.split(/\n(?=\d+\. )/).map((step) => step.replace(/^(\d+\. )([^]*)$/, (m, n, rest) => n + wt(rest, depth))).join('\n')
}
function workerText(m) {
  const ends = {
    ' is a folder now; nothing was discarded': (name) => t('{name} is a folder now; nothing was discarded', { name }),
    ' is a folder now; nothing was staged': (name) => t('{name} is a folder now; nothing was staged', { name }),
    ' is a folder now; nothing was unstaged': (name) => t('{name} is a folder now; nothing was unstaged', { name })
  }
  const end = Object.keys(ends).find((e) => m.endsWith(e) && m.length > e.length)
  if (end) return ends[end](m.slice(0, -end.length))
  if (m === 'The original project cannot be reached') return t('The original project cannot be reached')
  const http = /^(\S+) uses http, not https, so the saved Git login would travel unencrypted\. Git Control sends it there only after you allow it for this server\.$/.exec(m)
  if (http) return httpText(http[1])
  const local = /^(\S+) is an http address on the server, and Git Control would send the request from this computer, where (\S+) is this computer and not the server\./.exec(m)
  if (local) return httpLocalText(local[1], local[2])
  const refused = MODEL_REFUSED.exec(m)
  if (refused) return t('The model {model} is not available for {agent} with this account. Choose "Agent default" under Model, or another model.', { model: refused[1], agent: refused[2] }) + (refused[3] || '')
  if (m.startsWith('A model ID may hold only')) return t('A model ID may hold only letters, digits and . _ - / : @, may not start with -, and has at most 100 characters')
  const why = { 'it is a symbolic link': t('it is a symbolic link'), 'it is not a folder': t('it is not a folder'), 'the repository tracks files in it': t('the repository tracks files in it'), 'Git does not ignore it': t('Git does not ignore it') }
  const folder = /^The tab folder (\.git-control) cannot be used: (.+)$/.exec(m)
  return folder && Object.hasOwn(why, folder[2]) ? t('The tab folder {folder} cannot be used: {why}', { folder: folder[1], why: why[folder[2]] }) : null
}
/** The plugin was updated (or needs approving again): this page is the old one. Offer to reload it. */
let updateShown = false
function pluginUpdated() {
  if (updateShown) return
  updateShown = true
  const bar = h(
    'div',
    { class: 'update-bar' },
    icon('refresh', 13),
    h('span', { class: 'grow' }, t('Git Control was updated. Reload this tab to use the new version (approve it in Orca first if it asks).')),
    h('button', { class: 'btn sm primary', onClick: () => location.reload() }, icon('refresh', 12), t('Reload'))
  )
  document.body.prepend(bar)
}
const NET_OPS = new Set(['fetch', 'pull', 'push', 'remoteBranchDelete', 'tagPush', 'worktreeAdd', 'commit', 'pipelines', 'pipelineJobs', 'jobLog', 'pipelineAct'])
const call = (op, args = {}) =>
  request('git', { op, repo: state.repo, args }, NET_OPS.has(op) ? 120000 : 30000)

/* =========================================================================
   state
   ========================================================================= */
const store = {
  get(k, d) {
    try {
      const v = localStorage.getItem('gitx.' + k)
      return v == null ? d : JSON.parse(v)
    } catch {
      return d
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('gitx.' + k, JSON.stringify(v))
    } catch {}
  }
}

const state = {
  repo: null,
  followPreview: false, // lastRepo is only a hint until Follow resolves or a destination is chosen
  pinned: IN_TAB ? null : store.get('pinnedRepo', null), // null = follow the focused Orca workspace
  workspaces: [],
  servers: [], // SSH hosts searched for projects (from Orca, or added here)
  serverRepos: [], // the projects found on them, by locator
  serversAt: 0,
  status: null,
  tab: IN_TAB ? 'history' : store.get('tab', 'changes'),
  busy: 0,
  history: { all: store.get('historyAllV2', true), search: '', commits: [], done: false },
  configScope: store.get('configScope', 'global'),
  commitDraft: '',
  amend: false,
  sheets: [],
  branchMr: { key: '', at: 0, seq: 0, pending: false, answer: null, closed: new Set() } // the open merge requests of the checked-out branch (the branch row's button or pill)
}

/* =========================================================================
   zoom: Ctrl/Cmd + = - 0, Ctrl+wheel and trackpad pinch
   ========================================================================= */
/*
 * Orca's zoom does not reach this page: in a Git Control tab Orca's zoom keys resize the code
 * editor's font, and Ctrl+wheel is not handled for plugin pages at all. So the page zooms itself
 * with CSS zoom. When Orca did scale the page (its whole-window zoom, which shows up as a
 * devicePixelRatio change) the key is left to Orca, so the two never add up.
 * Under CSS zoom, rects, clientX/Y and innerWidth are screen pixels while CSS px are page pixels:
 * anything positioned from a rect or a pointer divides by ZOOM (see `zpx`).
 */
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5]
const ZOOM_KEY = IN_TAB ? 'zoomTab' : 'zoomSide'
let ZOOM = 1
/** A screen-pixel length (from a rect, a pointer or innerWidth) as a CSS px value for this page. */
const zpx = (v) => `${v / ZOOM}px`
let zoomBadge = null
let zoomBadgeTimer = 0
function setZoom(z, { save = true, badge = true } = {}) {
  z = Math.round(Math.min(2.5, Math.max(0.5, z)) * 100) / 100
  if (Math.abs(z - 1) < 0.02) z = 1
  if (z === ZOOM && !badge) return
  ZOOM = z
  document.documentElement.style.zoom = z === 1 ? '' : String(z)
  document.documentElement.style.setProperty('--zoom', String(z)) // CSS vh/vw divide by it
  if (save) store.set(ZOOM_KEY, z)
  if (document.querySelector('.menu')) closeOverlays('.menu')
  if (!badge || !document.body) return
  zoomBadge ??= h('button', { class: 'zoom-badge', title: t('Reset zoom'), onClick: () => setZoom(1) })
  zoomBadge.textContent = `${Math.round(z * 100)}%`
  if (!zoomBadge.isConnected) document.body.append(zoomBadge)
  clearTimeout(zoomBadgeTimer)
  zoomBadgeTimer = setTimeout(() => zoomBadge.remove(), 1500)
}
function stepZoom(dir) {
  if (dir === 0) return setZoom(1)
  const i = ZOOM_STEPS.findIndex((s) => s >= ZOOM - 0.001)
  const at = i < 0 ? ZOOM_STEPS.length - 1 : ZOOM_STEPS[i] > ZOOM + 0.001 && dir > 0 ? i - 1 : i
  setZoom(ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, at + dir))])
}
/** Which way a key zooms: 1 in, -1 out, 0 reset, null not a zoom key. Same keys as Orca's on Windows, Linux and macOS. */
function zoomKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null
  if (e.code === 'NumpadAdd' || e.key === '+' || e.key === '=' || e.code === 'Equal') return 1
  if (e.code === 'NumpadSubtract' || e.key === '-' || e.key === '_' || e.code === 'Minus') return -1
  if (!e.shiftKey && (e.code === 'Numpad0' || e.code === 'Digit0' || e.key === '0')) return 0
  return null
}
{
  const saved = Number(store.get(ZOOM_KEY, 1))
  if (saved > 0 && saved !== 1) setZoom(saved, { save: false, badge: false })
}
window.addEventListener(
  'keydown',
  (e) => {
    const dir = zoomKey(e)
    if (dir === null || e.repeat) return
    e.preventDefault()
    if (dir === 0) return setZoom(1)
    // Orca sees these keys too; if it zoomed the whole window (and this page with it), leave it at that
    const dpr = window.devicePixelRatio
    setTimeout(() => Math.abs(window.devicePixelRatio - dpr) < 0.001 && stepZoom(dir), 200)
  },
  true
)
let pinch = 0
window.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    // a mouse wheel notch is one step; a trackpad pinch (small deltas) zooms smoothly
    if (e.deltaMode === 0 && Math.abs(e.deltaY) < 40) {
      pinch += e.deltaY
      if (Math.abs(pinch) >= 2) setZoom(ZOOM * Math.exp(-pinch / 100)), (pinch = 0)
    } else if (e.deltaY) stepZoom(e.deltaY < 0 ? 1 : -1)
  },
  { passive: false, capture: true }
)

/* =========================================================================
   feedback: toasts, dialogs, menus
   ========================================================================= */
/** Any address in a text with its login hidden, as the worker does (maskLogin in worker/main.mjs; this is its copy). */
const maskLogin = (text) => replaceLogins(text, () => '•••')
const LOGIN_MAX = 4096
/**
 * Each login inside an address, as [start, after "scheme://", after "@"]: what the expression
 * \b(scheme://)(?:user:(?!port followed by a path)password|login)@ finds, each part up to LOGIN_MAX
 * characters, found by hand: a run of characters is read once and its end reused by the next address in
 * it, so a long odd text (a diff) takes linear time.
 */
function loginSpans(text) {
  const spans = []
  const ends = {} // class -> [start, end] of the last run read
  const run = (cls, re, i) => {
    const c = ends[cls]
    if (c && i >= c[0] && i <= c[1]) return c[1]
    let j = i
    while (j < text.length && re.test(text[j])) j++
    ends[cls] = [i, j]
    return j
  }
  const user = /[^\s/@:]/, pass = /[^\s@]/, login = /[^\s/@]/, digit = /\d/
  const scheme = /\b[a-z][a-z0-9+.-]{0,31}:\/\//gi
  for (let m; (m = scheme.exec(text)); ) {
    const q = m.index + m[0].length
    let end = -1
    const u = run('u', user, q)
    if (u - q <= LOGIN_MAX && text[u] === ':') {
      const d = run('d', digit, u + 1)
      const port = d - u - 1 <= 5 && (d === text.length || /[/?#\s]/.test(text[d]))
      const p = run('p', pass, u + 1)
      if (!port && p - u - 1 <= LOGIN_MAX && text[p] === '@') end = p + 1
    }
    if (end < 0) {
      const l = run('l', login, q)
      if (l > q && l - q <= LOGIN_MAX && text[l] === '@') end = l + 1
    }
    if (end < 0) scheme.lastIndex = m.index + 1
    else spans.push([m.index, q, end]), (scheme.lastIndex = end)
  }
  return spans
}
/** The text with each login of an address replaced by what `as(login, scheme)` gives. */
function replaceLogins(text, as) {
  text = String(text)
  let out = ''
  let at = 0
  for (const [s, q, e] of loginSpans(text)) out += text.slice(at, q) + as(text.slice(q, e - 1), text.slice(s, q)) + '@', (at = e)
  return out + text.slice(at)
}
// round 9u, part 5, A and E: a box that scrolls (a menu, a list, a toast, a notice) says so: a fade in its own background
// colour lies over the edge where more follows (CSS .fade-y.more-b / .more-t: a sticky overlay that takes no clicks), and
// goes away at that end. Never a mask: a mask would let what lies under a floating box show through its last line
function scrollFade(el) {
  if (!el || el.__fade) return el
  el.__fade = true
  el.classList.add('fade-y')
  const more = () => { const over = el.scrollHeight > el.clientHeight + 2; el.classList.toggle('more-b', over && el.scrollTop + el.clientHeight < el.scrollHeight - 2); el.classList.toggle('more-t', over && el.scrollTop > 2) }
  el.addEventListener('scroll', more, { passive: true }); requestAnimationFrame(more)
  if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(more); ro.observe(el); for (const k of el.children) ro.observe(k) }
  return el
}
// every box of this kind that can scroll, whenever it appears: lists in dialogs, the palette, choosers, Git's folded text
const FADE_BOXES = '.menu, .menu .scroll, .ref-more-pop, .toast-body, .pal-list, .combo-list, .pp-list, .rebase-list, .rb-list, .cleanup-list, .inline-files, .res-code, .local-review-out, .tm-table, .overlay .dialog, .git-said pre, .err-detail pre, details pre'
if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
  const scan = (n) => { if (n.nodeType !== 1) return; if (n.matches(FADE_BOXES)) scrollFade(n); for (const e of n.querySelectorAll(FADE_BOXES)) scrollFade(e) }
  const start = () => new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) scan(n) }).observe(document.body, { childList: true, subtree: true })
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start()
}
if (typeof window !== 'undefined') window.__toast = (m, k, ms) => toast(m, k, ms) // the tests show a toast as Git's error would
function toast(msg, kind = 'ok', ms, action) {
  if (typeof msg === 'string') msg = maskLogin(msg)
  // round 9u, part 5, E: whichever door a Git failure comes through, it is said in plain words with Git's text folded
  if (kind === 'error' && typeof msg === 'string' && GIT_SAID.test(msg)) msg = gitNextStep(msg)
  const body = h('div', { class: 'grow toast-body' }, msg)
  const el = h('div', { class: `toast ${kind}` }, icon(kind === 'error' ? 'alert' : 'check'), body, action && h('button', { class: 'toast-act', onClick: (e) => (e.stopPropagation(), el.remove(), action.run()) }, action.label))
  el.addEventListener('click', () => el.remove())
  $('#toasts').append(el)
  scrollFade(body) // round 9u, part 5, E: its words scroll inside it, and it shows that they do
  // round 9s: a menu on a phone ends above the toasts as tall as they really are (a toast with Git's message folded under it
  // is taller than the 64 px the menu used to leave)
  { const box = $('#toasts'); if (!box.__ro) { box.__ro = new ResizeObserver(() => document.documentElement.style.setProperty('--toasts-h', `${Math.ceil(box.getBoundingClientRect().height)}px`)); box.__ro.observe(box) } }
  watchToasts()
  setTimeout(() => el.remove(), ms ?? (kind === 'error' ? 9000 : 2600))
}
// round 9d, item 1: an open dialog or menu keeps clear of the toasts (they move to the top while it is open); watched
// from the start, so any toast counts, even the first
function watchToasts() {
  const box = $('#toasts')
  if (box && !box.dataset.watched && typeof ResizeObserver === 'function') {
    box.dataset.watched = '1'
    new ResizeObserver(() => document.documentElement.style.setProperty('--toasts-h', box.childElementCount ? `${box.offsetHeight + 8}px` : '0px')).observe(box)
    new MutationObserver(() => !box.childElementCount && document.documentElement.style.setProperty('--toasts-h', '0px')).observe(box, { childList: true })
  }
}
if (typeof document !== 'undefined') document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', watchToasts) : watchToasts()
// round 9g, item 5: a toolbar whose words do not fit (Japanese at 320) shows the icons of Fetch, Pull, Push and Stash
// instead of their words (the names stay in their titles and accessible names), so nothing runs off the screen
// round 9k, item 13: the tab rows' planned breaks (English lengths) give way to a second plan (Stash starts the last
// row) when that makes fewer rows (Japanese at 320 got a fourth row with one tab)
function fitTabs() {
  const nav = document.getElementById('tabs')
  if (!nav || !nav.getClientRects().length) return
  const rows = () => new Set([...nav.querySelectorAll(':scope > .tab')].filter((e) => e.getClientRects().length).map((e) => Math.round(e.getBoundingClientRect().top))).size
  // decided once per width and language, so every view breaks its rows the same way
  const key = `${innerWidth}|${document.documentElement.lang}`
  if (fitTabs.key === key) return nav.classList.toggle('tabs-alt', fitTabs.flow), nav.classList.toggle('tabs-tight', fitTabs.tight), fitLoneTab(nav)
  fitTabs.key = key
  nav.classList.remove('tabs-alt', 'tabs-tight')
  loneTab(nav, null)
  const planned = rows()
  nav.classList.add('tabs-alt')
  const plain = rows()
  if (plain >= planned) nav.classList.remove('tabs-alt')
  // round 9k: a row saved by 4 px less side padding per tab (long words: Japanese at 360) is worth it
  const before = Math.min(plain, planned)
  nav.classList.add('tabs-tight')
  if (rows() >= before) nav.classList.remove('tabs-tight')
  fitTabs.flow = nav.classList.contains('tabs-alt')
  fitTabs.tight = nav.classList.contains('tabs-tight')
  fitLoneTab(nav)
}
// round 9m, item 2: never one tab alone on a row: less padding first, then the tab before it moves down beside it
// (worked out on every call: the tabs' words and counts change after the first layout)
function fitLoneTab(nav) {
  loneTab(nav, null)
  const lone = () => { const by = new Map(); for (const e of nav.querySelectorAll(':scope > .tab')) { if (!e.getClientRects().length) continue; const y = Math.round(e.getBoundingClientRect().top); by.set(y, [...(by.get(y) || []), e]) } return by.size > 1 ? [...by.values()].find((r) => r.length === 1) : null }
  if (!lone()) return
  const hadTight = nav.classList.contains('tabs-tight')
  if (!hadTight) { nav.classList.add('tabs-tight'); if (!lone()) return; nav.classList.remove('tabs-tight') }
  const one = lone()
  const tabs = [...nav.querySelectorAll(':scope > .tab')].filter((e) => e.getClientRects().length)
  const i = tabs.indexOf(one[0])
  if (i > 0) { tabs[i - 1].before(Object.assign(document.createElement('span'), { className: 'tab-br br-lone' })); if (lone()) loneTab(nav, null) }
}
/** A break before the named tab (round 9m: so the tab after it is not alone on its row). */
function loneTab(nav, name) {
  nav.querySelector(':scope > .br-lone')?.remove()
  if (!name) return
  const tabs = [...nav.querySelectorAll(':scope > .tab')].filter((e) => e.getClientRects().length)
  const at = tabs.find((e) => e.dataset.tab === name) || tabs[+name]
  if (at) at.before(Object.assign(document.createElement('span'), { className: 'tab-br br-lone' }))
}
addEventListener('resize', () => requestAnimationFrame(fitTabs))
function fitToolbar() {
  const tb = document.getElementById('toolbar')
  if (!tb || fitToolbar.busy) return
  fitToolbar.busy = true
  // round 9k, item 13 (replaces 9g's icons): the words Fetch, Pull, Push and Stash always show. Ways, in this order: the
  // language button moves up to the header row, smaller side padding, then the word in 11 px under its icon
  const STEPS = ['tb-lang-up', 'tb-tight', 'tb-stack', 'tb-cmd-up']
  tb.classList.remove('tb-icons', ...STEPS)
  if (document.querySelector('header.fit-stack')) tb.classList.add('tb-stack') // the wide header's own step (fitHeader)
  const over = () => tb.getClientRects().length && tb.scrollWidth > tb.clientWidth + 1
  for (const s of STEPS) { if (!over()) break; tb.classList.add(s) }
  // round 9u, item 4: the language button never stands alone on a header row (no merge request or CI chip beside it):
  // then the header's first row keeps it, at its end (the branch name gives way)
  const line = document.getElementById('branchLine')
  line?.classList.remove('lang-row1')
  const alt = line?.querySelector('.lang-pick-alt')
  const lone = () => {
    if (!alt || !alt.getClientRects().length) return false
    const a = alt.getBoundingClientRect()
    return ![...alt.parentElement.children].some((k) => k !== alt && k.getClientRects().length && getComputedStyle(k).visibility !== 'hidden' && (() => { const r = k.getBoundingClientRect(); return r.width > 1 && r.top < a.bottom - 2 && r.bottom > a.top + 2 })())
  }
  if (lone()) line.classList.add('lang-row1')
  fitToolbar.busy = false
}
function watchToolbar() {
  const tb = document.getElementById('toolbar')
  if (!tb || tb.dataset.fitWatched || typeof ResizeObserver !== 'function') return
  tb.dataset.fitWatched = '1'
  new ResizeObserver(() => fitToolbar()).observe(tb)
  new MutationObserver(() => requestAnimationFrame(fitToolbar)).observe(tb, { childList: true, subtree: true, characterData: true })
  // round 9v: the branch line's chips come and go (a merge request found, another tab): the lone-language test runs again then
  const line = document.getElementById('branchLine')
  if (line) { new ResizeObserver(() => requestAnimationFrame(fitToolbar)).observe(line); new MutationObserver((ms) => ms.some((m) => m.target !== line) && requestAnimationFrame(fitToolbar)).observe(line, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] }) } // its own lang-row1 class is fitToolbar's answer, no new question
  fitToolbar()
}
if (typeof document !== 'undefined') document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', watchToolbar) : watchToolbar()
if (typeof document !== 'undefined') document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', () => kbInstall()) : setTimeout(() => kbInstall(), 0)

/**
 * Every overlay and menu carries `dispose`: its own close (removes its key listeners, resolves its
 * promise). closeOverlays runs each one, so nothing is left waiting on a removed element.
 */
function closeOverlays(sel = '.menu, .overlay') {
  document.querySelectorAll(sel).forEach((e) => {
    const d = e.dispose
    e.dispose = null
    if (d) d()
    e.remove()
  })
}
/** Key handlers act only for the topmost overlay, and not while a menu is open over it. */
const isTopOverlay = (o) => {
  if (document.querySelector('.menu')) return false
  const all = document.querySelectorAll('.overlay')
  return all[all.length - 1] === o
}
/** Mount an overlay: stacked over an open one, or replacing whatever is open. */
function mountOverlay(overlay, dispose, stack = false) {
  overlay.dispose = dispose
  if (stack) overlay.classList.add('stacked')
  document.body.append(overlay)
  // taller than the window: the dialog scrolls and keeps its footer (only then, so a short dialog's lists are never cut)
  const box = overlay.querySelector(':scope > .dialog')
  if (box && typeof ResizeObserver === 'function') {
    const fit = () => (overlay.isConnected ? (box.classList.toggle('fit-scroll', box.scrollHeight > box.clientHeight + 1 || box.offsetHeight >= parseFloat(getComputedStyle(box).maxHeight) - 1), (box.style.scrollPaddingBottom = box.classList.contains('fit-scroll') ? `${([...box.querySelectorAll('.buttons')].at(-1)?.offsetHeight || 0) + 12}px` : '')) : (ro.disconnect(), removeEventListener('resize', fit)))
    // round 9d, item 4: a control reached by Tab comes into view above the kept footer (scroll-padding alone missed it)
    box.addEventListener('focusin', (e) => {
      const foot = box.classList.contains('fit-scroll') && [...box.querySelectorAll('.buttons')].at(-1)
      if (!foot || foot.contains(e.target)) return
      const over = e.target.getBoundingClientRect().bottom + 6 - foot.getBoundingClientRect().top
      if (over > 0) box.scrollTop += over
    })
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    // the box stops at its height limit: what grows inside it (a notice that comes later) is watched too
    for (const c of box.children) ro.observe(c)
    for (const c of box.querySelectorAll(':scope > form > *')) ro.observe(c)
    addEventListener('resize', fit)
    const done = overlay.dispose
    overlay.dispose = (...a) => (ro.disconnect(), removeEventListener('resize', fit), done?.(...a))
    fit()
  }
  return overlay
}

/** fields: [{ key, label, value, placeholder, type: 'text'|'textarea'|'select'|'check', options: [[value,label]], hint }] */
function dialog({ title, message, content, fields = [], ok = t('OK'), danger = false, cancel = t('Cancel'), stack = false }) {
  if (stack) closeOverlays('.menu')
  else closeOverlays()
  return new Promise((resolve) => {
    const inputs = {}
    const form = h('form', { class: 'dialog', onSubmit: (e) => (e.preventDefault(), done(true)) })
    let closed = false
    const done = (okd) => {
      if (closed) return
      closed = true
      overlay.remove()
      document.removeEventListener('keydown', onKey)
      if (!okd) return resolve(null)
      const out = {}
      for (const [k, el] of Object.entries(inputs)) out[k] = el.type === 'checkbox' ? el.checked : el.value
      resolve(out)
    }
    const onKey = (e) => e.key === 'Escape' && isTopOverlay(overlay) && (e.preventDefault(), done(false))
    append(form, [h('h3', null, title), message && h('p', null, message), content])
    for (const f of fields) {
      let el
      if (f.type === 'check') {
        el = h('input', { type: 'checkbox', checked: !!f.value })
        form.append(h('label', { class: 'check' }, el, f.label))
      } else {
        if (f.type === 'select')
          el = h('select', null, f.options.map(([v, l]) => h('option', { value: v, selected: v === f.value }, l)))
        else if (f.type === 'textarea') el = h('textarea', { placeholder: f.placeholder || '' }, f.value || '')
        else el = h('input', { type: 'text', value: f.value || '', placeholder: f.placeholder || '', spellcheck: 'false', autocomplete: 'off' })
        // suggestions: a list under the field, filtered as the person types
        const box = f.suggestions?.length ? combo(el, f.suggestions, f.combo) : el
        form.append(h('div', { class: 'field' }, h('label', null, f.label), box, f.hint && h('div', { class: 'hint' }, f.hint)))
      }
      inputs[f.key] = el
    }
    form.append(
      h(
        'div',
        { class: 'buttons' },
        cancel && h('button', { type: 'button', class: 'btn', onClick: () => done(false) }, cancel),
        h('button', { type: 'submit', class: `btn ${danger ? 'danger solid' : 'primary'}` }, ok)
      )
    )
    const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && done(false) }, form)
    mountOverlay(overlay, () => done(false), stack)
    document.addEventListener('keydown', onKey)
    const first = form.querySelector('input:not([type=checkbox]), textarea, select') || form.querySelector('button[type=submit]')
    first?.focus()
    first?.select?.()
  })
}
/**
 * A text field with suggestions below it: { value, detail?, disabled?, badge? }. Typing filters them
 * (by value or detail); ↑ ↓ move, Enter or a click picks one, Esc closes the list (not the dialog).
 * A pick sets the value and sends a synthetic (untrusted) `input` event; typing sends trusted ones.
 * `allOnFocus`: focusing lists every item, even when the field already holds one of them.
 * `showEmpty`: typing something that matches nothing shows the `empty` text instead of closing the list.
 * `limit`: draw at most this many, then a line saying how many more there are (typing narrows them).
 * Items may arrive later: push them into `items` and call `items.refresh()`; an open list redraws.
 */
function combo(input, items, { empty = t('No match: type the host or user@host'), allOnFocus = false, showEmpty = false, limit = Infinity } = {}) {
  const list = h('div', { class: 'combo-list', role: 'listbox' })
  const caret = h('button', { type: 'button', class: 'combo-caret', tabindex: '-1', 'aria-label': t('Show suggestions'), onMousedown: (e) => (e.preventDefault(), input.disabled || (list.hidden ? (input.focus(), show(true)) : hide())) }, icon('down', 12))
  const wrap = h('div', { class: 'combo' }, input, caret, list)
  input.setAttribute('role', 'combobox')
  input.setAttribute('aria-autocomplete', 'list')
  list.hidden = true
  let shown = []
  let more = 0
  let all0 = false
  let active = -1
  let dismissed = false // Esc or a choice closed it: items that arrive later do not open it again
  items.refresh = () => (!list.hidden || (document.activeElement === input && !dismissed)) && show(all0)
  const pick = (it) => {
    input.value = it.value
    dismissed = true
    hide()
    input.dispatchEvent(new Event('input'))
  }
  const draw = () => {
    clear(list)
    if (!shown.length) return list.append(h('div', { class: 'combo-empty' }, empty))
    shown.forEach((it, i) =>
      list.append(
        h(
          'div',
          { class: `combo-item${i === active ? ' active' : ''}${it.disabled ? ' disabled' : ''}`, role: 'option', 'aria-selected': String(i === active), onMousedown: (e) => (e.preventDefault(), !it.disabled && pick(it)), onMousemove: () => active !== i && ((active = i), draw()) },
          h('span', { class: 'combo-value' }, it.value),
          it.detail && h('span', { class: 'combo-detail' }, it.detail),
          it.badge && h('span', { class: 'pill' }, it.badge)
        )
      )
    )
    if (more) list.append(h('div', { class: 'combo-empty' }, t('{count} more: type to narrow the list', { count: more })))
    list.children[active]?.scrollIntoView({ block: 'nearest' })
  }
  const show = (all = false) => {
    const q = all ? '' : input.value.trim().toLowerCase()
    all0 = all
    shown = items.filter((it) => !q || it.value.toLowerCase().includes(q) || (it.detail || '').toLowerCase().includes(q))
    more = Math.max(0, shown.length - limit)
    if (more) shown = shown.slice(0, limit)
    // what was typed exactly: nothing left to suggest
    const exact = !all && shown.length === 1 && shown[0].value === input.value.trim()
    if (exact) shown = []
    if (!shown.length && q && !all && (exact || !showEmpty)) return hide()
    // the exact name wins over a longer match that comes first
    const typed = input.value.trim()
    active = shown.findIndex((it) => !it.disabled && it.value === typed)
    if (active < 0) active = shown.findIndex((it) => !it.disabled)
    list.hidden = false
    wrap.classList.add('open')
    // drawn on top of the page, not inside its row: rows below and scrolling tables can't cover or clip it
    if (list.parentNode !== document.body) document.body.append(list)
    place()
    draw()
    addEventListener('scroll', place, true)
    addEventListener('resize', place)
  }
  const place = () => {
    const r = input.getBoundingClientRect()
    const below = innerHeight - r.bottom - 8
    const up = below < 160 && r.top > below
    Object.assign(list.style, { position: 'fixed', left: zpx(r.left), width: zpx(r.width), right: 'auto', top: up ? 'auto' : zpx(r.bottom + 6), bottom: up ? zpx(innerHeight - r.top + 6) : 'auto', maxHeight: zpx(Math.min(232 * ZOOM, (up ? r.top : below) - 8)) })
  }
  const hide = () => {
    list.hidden = true
    wrap.classList.remove('open')
    removeEventListener('scroll', place, true)
    removeEventListener('resize', place)
    if (list.parentNode === document.body) wrap.append(list)
  }
  const move = (d) => {
    if (!shown.length) return
    let i = active
    for (let n = 0; n < shown.length; n++) {
      i = (i + d + shown.length) % shown.length
      if (!shown[i].disabled) break
    }
    active = i
    draw()
  }
  input.addEventListener('input', (e) => e.isTrusted && ((dismissed = false), show()))
  input.addEventListener('focus', () => ((dismissed = false), show(allOnFocus || !input.value.trim())))
  input.addEventListener('blur', hide)
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') (e.preventDefault(), list.hidden ? show(true) : move(1))
    else if (e.key === 'ArrowUp') (e.preventDefault(), !list.hidden && move(-1))
    else if (e.key === 'Enter' && !list.hidden && shown[active] && !shown[active].disabled) (e.preventDefault(), pick(shown[active]))
    else if (e.key === 'Escape' && !list.hidden) (e.preventDefault(), e.stopPropagation(), (dismissed = true), hide())
    else if (e.key === 'Tab') hide()
  })
  return wrap
}

/** Asked from inside an open modal, the confirm stacks over it: Cancel returns to the modal intact. */
// round 9q, item 20: a confirm that starts work leaves its opener busy from the click on, until the work is done
// (no quiet seconds between "Commit all" and the result); the loading bar runs meanwhile
function busyFromConfirm(opener) {
  if (!opener || opener === document.body || !opener.isConnected) opener = null
  opener?.setAttribute('aria-busy', 'true')
  opener?.classList.add('is-busy')
  setProgress(1)
  const t0 = Date.now()
  let seen = false
  const tick = () => {
    if (repoActions || state.busy) seen = true
    const done = Date.now() - t0 > 120000 || (seen ? !repoActions && !state.busy : Date.now() - t0 > 400)
    if (!done) return setTimeout(tick, 80)
    setProgress(-1)
    opener?.removeAttribute('aria-busy')
    opener?.classList.remove('is-busy')
  }
  setTimeout(tick, 0)
}
const confirmBox = (title, message, ok = t('Confirm'), danger = false) => {
  const opener = document.activeElement?.closest?.('button, [role=menuitem]')
  return dialog({ title, message, ok, danger, stack: !!document.querySelector('.overlay') }).then((r) => {
    if (r !== null) busyFromConfirm(opener?.closest('.menu') ? null : opener)
    return r !== null
  })
}

/** A right-click opens the row's menu at the pointer; `menu` reads it once. */
let menuPoint = null
/**
 * items: { label, icon, onClick, danger, disabled, hint, items } | '-' | { header }. anchor: an element
 * or { x, y }. An item with `items` is a cascading sub-menu: pointing at it opens the next level
 * beside it (Enter or → from the keyboard), and choosing anything closes every level.
 */
// round 9, item 4: was the last input a key? (a menu opened from the keyboard takes the focus; one opened by a click does not)
const KBD = { on: false }
addEventListener('keydown', (e) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) KBD.on = true }, true)
addEventListener('pointerdown', () => (KBD.on = false), true)
// round 9v, part 1, point 3: what the keyboard focuses is wholly in view, its frame too, inside every scroller and clear
// of a sticky heading or bar (the scrollers' scroll-padding), also where the browser itself leaves it at an edge
addEventListener('focusin', (e) => {
  if (!KBD.on || !(e.target instanceof Element) || e.target === document.body) return
  requestAnimationFrame(() => {
    if (document.activeElement !== e.target) return
    e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    // a pinned heading or bar (sticky, not the notices) still over it after that: scroll its list on by the overlap
    {
      const el = e.target, r = el.getBoundingClientRect(), x = r.left + Math.min(r.width / 2, 24)
      let sc = el.parentElement; while (sc && sc !== document.body && !(/(auto|scroll)/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight + 1)) sc = sc.parentElement
      if (sc && sc !== document.body) for (const [y, dir] of [[r.top - 3, -1], [r.bottom + 3, 1]]) {
        if (y < 0 || y >= innerHeight) continue
        const hit = document.elementFromPoint(x, y)
        if (!hit || el.contains(hit) || hit.contains(el) || hit.closest('#toasts')) continue
        let pin = hit; while (pin && pin !== sc && !/sticky|fixed/.test(getComputedStyle(pin).position)) pin = pin.parentElement
        if (!pin || pin === sc || pin.contains(el) || !sc.contains(pin)) continue
        const q = pin.getBoundingClientRect()
        sc.scrollTop += dir < 0 ? -(q.bottom - r.top + 6) : r.bottom - q.top + 6
        break
      }
    }
    // a notice over what the keyboard reached steps to the other end of the window
    const box = document.getElementById('toasts'), r = e.target.getBoundingClientRect()
    if (!box || e.target.closest('#toasts')) return
    const over = [...box.children].some((x) => { const q = x.getBoundingClientRect(); return q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top })
    if (!over) return
    const upper = (r.top + r.bottom) / 2 < innerHeight / 2
    const below = Math.round((document.querySelector('body > header, header')?.getBoundingClientRect().bottom || 0) + 8) // under the header, never over the repository or branch picker (R9k-16)
    box.style.setProperty('top', upper ? 'auto' : below + 'px', 'important'); box.style.setProperty('bottom', upper ? '8px' : 'auto', 'important')
  })
}, true)
addEventListener('pointerdown', () => { const box = document.getElementById('toasts'); if (box) box.style.removeProperty('top'), box.style.removeProperty('bottom') }, true)
/** After a choice the focus goes back to the opener, or to the control drawn in its place (same first class). */
// round 9n, F2: the row a menu opened from, found again if the list redrew it while the menu was open
const ROW_KEYS = ['data-hash', 'data-url', 'data-path', 'data-wt', 'data-stash', 'data-name', 'data-ref', 'data-id']
function rowKeyOf(e) {
  for (let x = e; x && x !== document.body; x = x.parentElement) for (const k of ROW_KEYS) if (x.hasAttribute?.(k)) return [k, x.getAttribute(k), x.className.split(' ')[0]]
  return null
}
function rowAgain(e, key) {
  if (e?.isConnected && e.getClientRects().length) return e
  if (!key) return e
  const [k, v, cls] = key
  const row = [...document.querySelectorAll(`${cls ? '.' + CSS.escape(cls) : ''}[${k}="${CSS.escape(v)}"]`)].find((x) => x.getClientRects().length && !x.closest('.menu'))
  if (!row) return e
  return row.matches('button, a, [tabindex]') ? row : (row.setAttribute('tabindex', '-1'), row)
}
// round 9n, F6: a placeholder wider than its box gives way to its short words (data-ph-short)
const phRO = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => es.forEach((e) => fitPlaceholder(e.target, true))) : null
function fitPlaceholder(el, measured) {
  if (!measured) { el._phLong ||= el.placeholder; phRO?.observe(el); return }
  if (!el.isConnected) return phRO?.unobserve(el)
  const cs = getComputedStyle(el)
  const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
  if (room <= 0) return
  const c = (fitPlaceholder.c ||= document.createElement('canvas').getContext('2d'))
  c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  el.placeholder = c.measureText(el._phLong).width <= room ? el._phLong : el.dataset.phShort || el._phLong
}
function focusOpener(anchor) {
  const cls = anchor?.classList?.[0]
  // round 9b, item 3: a waiting branch button (disabled while the refs load) still takes the focus back
  const take = (el) => el?.focus?.()
  if (KBD.on && anchor?.isConnected && (document.activeElement === document.body || !document.activeElement)) take(anchor)
  setTimeout(() => {
    const a = document.activeElement
    if (a && a !== document.body && a.isConnected) return
    const to = anchor?.isConnected ? anchor : cls && document.querySelector(`.${CSS.escape(cls)}:not([disabled])`)
    take(to)
  }, 450)
}
function menu(anchor, items, parent = null) {
  if (!parent) closeOverlays('.menu') // a menu may open from inside a dialog: leave dialogs alone
  const el = h('div', { class: 'menu', role: 'menu' })
  // a menu opened at a point (a row's right-click or Shift+F10) gives the focus back to what had it
  el.prevFocus = document.activeElement !== document.body ? document.activeElement : null
  el.closeAll = () => {
    let root = el
    while (root.parentMenu) root = root.parentMenu
    root.closeChild?.()
    root.remove()
    root.cleanup?.()
  }
  if (!parent) el.dispose = () => el.closeAll()
  el.parentMenu = parent
  el.closeChild = () => {
    el.child?.closeChild?.()
    el.child?.remove()
    el.child = null
    el.querySelectorAll('button.open').forEach((b) => b.classList.remove('open'))
  }
  let hoverTimer = 0
  const openSub = (btn, it) => {
    if (el.child?.owner === btn) return
    el.closeChild()
    btn.classList.add('open')
    const r = btn.getBoundingClientRect()
    el.child = menu({ x: r.right - 2, y: r.top - 5, side: r.left + 2 }, it.items, el)
    el.child.owner = btn
  }
  for (const it of items) {
    if (!it) continue
    if (it === '-') el.append(h('hr'))
    else if (it.header) el.append(h('div', { class: 'label' }, it.header))
    else {
      const empty = it.items && !it.items.filter(Boolean).length
      const btn = h(
        'button',
        {
          class: [it.danger ? 'danger' : '', it.items ? 'has-sub' : '', it.cls || ''].join(' ').trim(),
          disabled: it.disabled || empty,
          'data-id': it.id || null,
          'aria-haspopup': it.items ? 'menu' : null,
          onMouseenter: () => {
            clearTimeout(hoverTimer)
            // A short pause lets the pointer cross other items on its way to an open sub-menu.
            hoverTimer = setTimeout(() => (it.items ? openSub(btn, it) : el.closeChild()), it.items ? 80 : 160)
          },
          onKeydown: (e) => {
            if (it.items && e.key === 'ArrowRight') (e.preventDefault(), openSub(btn, it), el.child?.querySelector('button:not(:disabled)')?.focus())
            if (e.key === 'ArrowLeft' && parent) (e.preventDefault(), el.owner?.focus(), parent.closeChild())
          },
          onClick: () => {
            if (it.items) return openSub(btn, it)
            let root = el
            while (root.parentMenu) root = root.parentMenu
            const opener = root.anchorEl || root.prevFocus
            el.closeAll()
            it.onClick()
            focusOpener(opener)
          }
        },
        it.icon ? icon(it.icon) : h('span', { style: { width: '14px' } }),
        h('span', { class: 'grow ellipsis', title: it.full || it.label }, it.label), // round 9n: an entry that opens a dialog keeps its …
        it.badge && h('span', { class: 'menu-badge' }, it.badge),
        it.hint && h('span', { class: 'dim', style: { fontSize: 'var(--text-sm)' } }, it.hint),
        it.items && h('span', { class: 'dim sub-arrow', 'aria-hidden': 'true' }, '›')
      )
      el.append(btn)
    }
  }
  el.addEventListener('mouseenter', () => clearTimeout(hoverTimer))
  document.body.append(el)
  const point = menuPoint ?? (typeof anchor?.x === 'number' && !anchor.getBoundingClientRect ? anchor : null)
  menuPoint = null
  const mw = el.offsetWidth * ZOOM
  const mh = el.offsetHeight * ZOOM
  let left, top
  if (parent) {
    // Beside the item; to its left when there is no room on the right.
    left = point.x + mw > window.innerWidth - 8 ? Math.max(8, point.side - mw) : point.x
    top = Math.max(8, Math.min(point.y, window.innerHeight - mh - 8))
  } else {
    const r = point ? { left: point.x, right: point.x + mw, top: point.y, bottom: point.y } : anchor.getBoundingClientRect()
    left = Math.min(r.right - mw, window.innerWidth - mw - 8)
    if (left < 8) left = 8
    top = r.bottom + 4
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 4)
  }
  // round 9v: whatever the anchor (a row half below the fold), the menu stays in the window; taller than it, it scrolls inside
  top = Math.max(8, Math.min(top, window.innerHeight - mh - 8))
  if (mh > window.innerHeight - 16) { el.style.setProperty('max-height', zpx(window.innerHeight - 16), 'important'); el.style.overflowY = 'auto' }
  el.style.left = zpx(left)
  el.style.top = zpx(top)
  // round 9s: a menu ends above the toasts showing at the bottom (a taller toast covered its last entries); it scrolls inside
  {
    const tb = [...document.querySelectorAll('#toasts > .toast')].filter((t) => t.getClientRects().length).map((t) => t.getBoundingClientRect().top)
    const r = el.getBoundingClientRect()
    const floor = tb.length ? Math.min(...tb) - 8 : window.innerHeight - 8
    if (tb.length && r.bottom > floor && r.top < floor) { el.style.setProperty('max-height', zpx(Math.max(120, floor - r.top)), 'important'); el.style.overflowY = 'auto' }
  }
  // round 9t, part 5, C: a menu that scrolls says so with a fade at the edge where more follows (as Repo Overview's counts)
  scrollFade(el); for (const s of el.querySelectorAll('.scroll')) scrollFade(s)
  if (!parent) {
    // One outside-click and one key listener for the whole cascade, removed when it closes.
    const off = (e) => {
      if (![...document.querySelectorAll('.menu')].some((m) => m.contains(e.target))) el.closeAll()
    }
    const onKey = (e) => {
      const menus = [...document.querySelectorAll('.menu')]
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        let root = el
        while (root.parentMenu) root = root.parentMenu
        const focusBack = root.anchorEl || root.prevFocus
        const key = root.backKey
        el.closeAll()
        rowAgain(focusBack, key)?.focus?.()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const cur = menus.find((m) => m.contains(document.activeElement)) || menus[menus.length - 1]
        const btns = [...cur.querySelectorAll(':scope > button:not(:disabled)')]
        if (!btns.length) return
        e.preventDefault()
        const i = btns.indexOf(document.activeElement)
        const next = e.key === 'ArrowDown' ? (i + 1) % btns.length : i <= 0 ? btns.length - 1 : i - 1
        btns[next].focus()
      }
    }
    const timer = setTimeout(() => document.addEventListener('mousedown', off, true))
    document.addEventListener('keydown', onKey, true)
    el.anchorEl = anchor instanceof Element ? anchor : null
    el.backKey = rowKeyOf(el.anchorEl || el.prevFocus)
    // opened from the keyboard: the focus moves to its search field or first item (Tab no longer walks past it)
    if (KBD.on) setTimeout(() => el.isConnected && !el.contains(document.activeElement) && (el.querySelector('input') || el.querySelector(':scope > button:not(:disabled), button:not(:disabled)'))?.focus(), 0)
    el.cleanup = () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', off, true)
      document.removeEventListener('keydown', onKey, true)
      el.cleanup = null
    }
  }
  return el
}

/* =========================================================================
   running git operations
   ========================================================================= */
// A dialog can close before the last Git request in its action has been issued.
let repoActions = 0
function repoAction(action) {
  return async (...args) => {
    repoActions++
    try {
      return await action(...args)
    } finally {
      repoActions--
      if (!repoActions) resumeFocus()
    }
  }
}

function setBusy(delta) {
  state.busy += delta
  if (delta < 0 && !state.busy) resumeFocus()
  setProgress(delta)
}

// Preparing a destination and looking up an MR show progress without holding the selection.
let progress = 0
function setProgress(delta) {
  progress += delta
  const bar = $('.loading')
  if (progress > 0 && !bar) $('#main').prepend(h('div', { class: 'loading' }))
  if (progress <= 0) bar?.remove()
}

/**
 * Open a web link outside Orca. Desktop: the worker hands it to the system default browser (no Orca
 * prompt, no in-app tab). Orca's web client (e.g. on a phone): a new tab of that browser.
 */
// Orca's plugin frames do not always say "Electron", so only a phone or tablet counts as the web client;
// everywhere else the worker opens the link on this computer.
const isDesktop = /Electron/i.test(navigator.userAgent) || !/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
async function openLink(url) {
  if (!/^https?:\/\//.test(String(url))) return
  if (isDesktop) {
    try {
      const r = await request('shell.open', { url }, 15000)
      if (r?.opened) return
    } catch {}
  }
  const w = window.open(url, '_blank', 'noopener')
  if (!w) {
    await copy(url)
    toast(t('The link was copied: paste it into your browser.'))
  }
}
/** Run an op with a spinner and error toast, then refresh. Returns the result, or undefined on failure. */
/** Git's error text, with what to do next for the failures people meet most (round 6, item 23). Round 9u, part 5, E:
 *  the one function for the whole family (commit, push, pull, switch branch, merge, rebase, stash pop, cherry-pick, tag
 *  and fetch): one plain sentence that says what to do, Git's own text folded under it; a failure it does not know
 *  shows Git's text with its hard line breaks taken out of the middle of its sentences. */
function gitUnwrap(msg) {
  // Git wraps its hints at 72 columns: a line that does not end a sentence runs on into the next one
  const lines = String(msg).replace(/\r/g, '').split('\n')
  const out = []
  for (const raw of lines) {
    const hint = /^hint: ?/.test(raw)
    const line = raw.replace(/^hint: ?/, '')
    const prev = out[out.length - 1]
    const start = /^(fatal|error|warning|remote|To |From |\s*[-*!+]|\s*\d+\.|\s{2,}|CONFLICT|Auto-merging)/.test(raw)
    if (prev != null && line.trim() && prev.text.trim() && !start && prev.hint === hint && !/[.:!?)]$/.test(prev.text.trim())) prev.text += ' ' + line.trim()
    else out.push({ text: line, hint })
  }
  return out.map((x) => x.text).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
const GIT_SAID = /^(fatal|error|hint|warning):|\n(fatal|error|hint):|! \[rejected\]|CONFLICT \(|Please tell me who you are|nothing to commit|nothing added to commit|index\.lock/m
function gitNextStep(msg) {
  // round 9v, part 6, A1: a hook stopped it (the worker decided): our sentence, and the hook's own words folded open below
  const hk = typeof msg === 'string' && /^The (pre-commit|prepare-commit-msg|commit-msg|pre-push) hook stopped the (commit|push)\. Fix what it reports, then (?:commit|push) again\.(?:\n([^]*))?$/.exec(msg)
  if (hk) return h('div', { class: 'git-next' },
    h('div', null, hk[2] === 'commit' ? t('The {hook} hook stopped the commit. Fix what it reports, then commit again.', { hook: hk[1] }) : t('The {hook} hook stopped the push. Fix what it reports, then push again.', { hook: hk[1] })),
    (hk[3] || '').trim() && h('details', { class: 'git-raw', open: true, onClick: (e) => e.stopPropagation() }, foldSummary(t("The hook's message")), h('pre', null, gitUnwrap(maskLogin(hk[3].trim())))))
  const host = (msg.match(/(?:resolve host|unable to access 'https?:\/\/)([^/':]+)/) || [])[1]
  const next = /Unable to create '[^']*\.lock': File exists|index\.lock': File exists|Another git process seems to be running/i.test(msg) // round 9o, item 26; round 9u
    ? t('Another Git process is using this repository. Wait for it to finish, then try again. If nothing is running, delete .git/index.lock.')
    : /Could not resolve host|unable to access|Connection (?:refused|timed out)|Failed to connect|Network is unreachable|Could not read from remote repository/i.test(msg)
      ? t("Git could not reach {host}. Check the network or VPN, and the remote's address in Settings, Remotes; then try again.", { host: host || t('the server') })
      : /Authentication failed|could not read Username|terminal prompts disabled|HTTP Basic: Access denied|403|Permission denied \(publickey/i.test(msg)
        ? t('The server refused your Git login. Sign in again (Settings, Servers), then try again.')
        : /\[rejected\]|non-fast-forward|fetch first|Updates were rejected/i.test(msg)
          ? t('The remote has commits you do not have. Pull first, then push again.')
          : /Your local changes .* would be overwritten|commit your changes or stash them|untracked working tree files would be overwritten/i.test(msg)
            ? t('Your uncommitted changes are in the way. Commit or stash them, then try again.')
            : /Please tell me who you are|Author identity unknown|empty ident name|unable to auto-detect email address/i.test(msg)
              ? t('Git does not know your name and email yet. Set them in Settings, Identity, then try again.')
              : /hook declined|hook exited|pre-commit hook|commit-msg hook|pre-push hook|husky .*(failed|exit)|hook .*failed/i.test(msg)
                ? t("A hook of this repository stopped it. Read its message below, fix what it names, then try again.")
                : /nothing to commit|nothing added to commit|no changes added to commit/i.test(msg)
                  ? t('There is nothing to commit. Stage the changes you want first.')
                  : /a branch named '[^']+' already exists|branch '[^']+' already exists/i.test(msg)
                    ? t('A branch with this name exists already. Choose another name, or switch to that branch.')
                    : /tag '[^']+' already exists/i.test(msg)
                      ? t('A tag with this name exists already. Choose another name.')
                      : /is not fully merged/i.test(msg)
                        ? t('This branch has commits that are on no other branch. Merge it first, or delete it anyway to lose them.')
                        : /previous cherry-pick is now empty|cherry-pick is now empty/i.test(msg)
                          ? t("This commit's changes are on this branch already, so picking it changes nothing. Skip it, or abort.")
                          : ''
  if (!next) return GIT_SAID.test(msg) ? gitUnwrap(maskLogin(msg)) : msg
  // round 9h, item 8: our words, once; Git's own text only on request (it says the same thing in Git's words)
  const raw = gitUnwrap(maskLogin(msg.trim()))
  return h('div', { class: 'git-next' },
    h('div', null, next),
    h('details', { class: 'git-raw', onClick: (e) => e.stopPropagation() }, foldSummary(t("Git's message")), h('pre', null, raw)))
}
/** Round 9u, part 5, B: what a refused login means, in one sentence: what it cannot read here (pipelines or pull requests). */
function loginSentence(p, pipes = state.tab === 'pipelines') {
  if (p.provider === 'bitbucket') return pipes ? t('The saved Git login for {host} cannot read pipelines.', { host: p.host }) : t('The saved Git login for {host} cannot read pull requests.', { host: p.host })
  return String(p.problem === true ? '' : p.problem || '').replace(/\s*\(HTTP [^)]*\)/, '') || t('Not signed in to {host}', { host: p.host })
}
/** The server's own answer (HTTP 401: Unauthorized), folded as Git's message is. */
function loginAnswer(p) {
  const raw = p.raw || (String(p.problem || '').match(/HTTP \d{3}(?:: [^)]*)?/) || [])[0]
  if (!raw) return null
  const pre = h('pre', { hidden: true }, maskLogin(String(raw))) // hidden while folded: nothing of it is measured or read out
  return h('details', { class: 'git-raw', onClick: (e) => e.stopPropagation(), onToggle: (e) => (pre.hidden = !e.currentTarget.open) }, foldSummary(t("The server's answer")), pre)
}
/** Replace the saved Bitbucket login: the Atlassian email the API needs beside the token is asked here and stored where
 *  the command stored it (git config --global gitcontrol.bitbucketEmail); then Git asks for the user name and token. */
async function replaceBbLogin(p, run) {
  let now = ''
  try { const l = await call('configList', { scope: 'global' }); now = (Array.isArray(l) ? l : l?.entries || []).find((x) => /^gitcontrol\.bitbucketemail$/i.test(x.key || x.name || ''))?.value || '' } catch {}
  const r = await dialog({
    title: t('Replace the saved login for {host}?', { host: p.host }),
    message: t('Git forgets the login it keeps for {host}, then asks for your Bitbucket user name and the API token and saves them. With Git Credential Manager, it is set to ask for them instead of signing in with the browser. Pushing and pulling over HTTPS use the new login too.', { host: p.host }),
    fields: [{ key: 'email', label: t('Atlassian email (the API uses it with the token)'), value: now, placeholder: 'you@example.com', type: 'email' }],
    ok: t('Replace')
  })
  if (!r) return
  const email = String(r.email || '').trim()
  if (email && email !== now) await call('configSet', { scope: 'global', key: 'gitcontrol.bitbucketEmail', value: email }).catch((e) => toast(e.message, 'error'))
  run()
}
/** Round 9p, item 5: the one way to sign in to a host, the same box in the MR tab, Pipelines and wherever a login is
 *  missing or refused: it names only that host's tool (glab for GitLab, gh for GitHub, an API token for Bitbucket). */
function signInCard(p, { onCheck, onHttp } = {}) {
  // round 9q, item 7: in the Pipelines tab the box says what signing in gives there (its pipelines), in the same order
  const pipes = state.tab === 'pipelines'
  const step = (name) => () =>
    request('reviews.setup', { host: p.host, step: name }, 30000).then(
      (r) => toast(r.ran ? t('Running in a new terminal: {command}\nFollow it there, then press Refresh.', { command: r.command }) : t('Run this in a terminal, then press Refresh:\n{command}', { command: r.command }), 'ok', 10000),
      (e) => toast(e.message, 'error')
    )
  return (
      h(
        'div',
        { class: 'card setup-card' },
        h('div', { class: 'row' }, icon('globe', 14), h('strong', { class: 'grow' }, t('Connect {host}', { host: p.host })), h('a', { href: `https://${p.host}/`, class: 'linkish srv-open', onClick: (ev) => (ev.preventDefault(), openLink(`https://${p.host}/`)) }, t('Open {host}', { host: p.host }))),
        // round 9u, part 5, B: one short sentence for a refused login (pipelines or pull requests, as the tab is), the
        // server's own answer folded under it, as Git's message is; never a shell command or "HTTP 401" in the sentence
        p.problem && h('div', { class: 'setup-problem' }, icon('alert', 12), h('span', null, loginSentence(p, pipes))),
        p.problem && loginAnswer(p),
        p.http && onHttp && httpNotice(p.http, onHttp),
        !p.problem && !(p.http && onHttp) && h('div', { class: 'dim' }, p.provider === 'bitbucket' ? (false ? '' : (pipes ? t('See its pipelines here, with the login Git keeps for {host}: create a Bitbucket API token (repositories and pipelines), then save your Bitbucket user name and the token in Git once.', { host: p.host }) : t('See and approve its pull requests here, with the login Git keeps for {host}: create a Bitbucket API token (repositories and pull requests), then save your Bitbucket user name and the token in Git once.', { host: p.host }))) : p.provider === 'github' ? (pipes ? t('See its pipelines here. Needs {cli}, set up once.', { cli: p.cli }) : t('See and approve its pull requests here. Needs {cli}, set up once.', { cli: p.cli })) : (pipes ? t('See its pipelines here. Needs {cli}, set up once.', { cli: p.cli }) : t('See and approve its merge requests here. Needs {cli}, set up once.', { cli: p.cli }))),
        h(
          'div',
          { class: 'actions-wrap' },
          p.provider === 'bitbucket' && h('button', { class: 'btn', onClick: () => openLink('https://id.atlassian.com/manage-profile/security/api-tokens') }, icon('open', 12), t('Create an API token')),
          p.provider === 'bitbucket' && !p.problem && h('button', { class: 'btn', onClick: step('bb-login') }, icon('user', 12), t('Save it in Git')),
          p.provider === 'bitbucket' && p.problem && h('button', { class: 'btn primary', onClick: () => replaceBbLogin(p, step('bb-relogin')) }, icon('user', 12), t('Replace the saved login')),
          p.provider !== 'bitbucket' && !p.installed && p.canInstall && h('button', { class: 'btn', onClick: step(`${p.cli}-install`) }, icon('download', 12), t('1. Install {cli}', { cli: p.cli })),
          p.provider !== 'bitbucket' && h('button', { class: 'btn', disabled: !p.installed, onClick: step(`${p.cli}-login`) }, icon('user', 12), p.installed ? t('Sign in') : t('2. Sign in')),
          onCheck && h('button', { class: 'btn', onClick: onCheck }, icon('refresh', 12), t('Check again'))
        )
      )
  )
}
/** For a refused login (HTTP 401): the web page of that server, and how to replace the saved login (nothing is stored here). */
function loginHelp(msg) {
  const host = (String(msg).match(/^(\S+) refused the saved Git login/) || [])[1]
  if (!host) return null
  return signInCard(providerOf(host)) // round 9p, item 5: the one box
}
/** What the panel knows of a host's sign-in (from the last MR list), else what its name suggests. */
// Round 9p, item 12: GitHub and Bitbucket call them pull requests; a text that names them without one host says
// pull requests when no GitLab host is in the list
function prOnly(d = state.reviews) {
  const kinds = (d?.providers || []).map((p) => p.provider)
  if (!kinds.length && d?.repoHost) kinds.push(providerOf(d.repoHost).provider)
  return kinds.length > 0 && !kinds.includes('gitlab')
}
function providerOf(host) {
  const known = (state.reviews?.providers || []).find((p) => p.host === host)
  if (known) return { ...known, signedIn: false }
  const provider = /bitbucket/i.test(host) ? 'bitbucket' : /github/i.test(host) ? 'github' : 'gitlab'
  return { host, provider, cli: provider === 'github' ? 'gh' : provider === 'gitlab' ? 'glab' : '', installed: true, canInstall: false, signedIn: false }
}
// Round 9h, item 4: every failing server once: its line and its own "Open …" link, the repository's own server first;
// then how to sign in again (once, when a login was refused) and one Try again
// the server an error is about: the first word that looks like a host name (with a dot, maybe a port)
const hostOfError = (msg) => (String(msg).match(/\b((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*(?::\d+)?)\b/i) || [])[1] || ''
// Round 9r, item 1: one notice for a list that could not be read, the same in MR / PR and Pipelines: a bar with the
// alert edge, what is wrong on the left, a quiet Try again on the right (and the login help where it applies)
function noticeBar(text, retry, raw = text) {
  return h('div', { class: 'banner', role: 'alert' }, h('div', { class: 'row' }, icon('alert'), h('span', { class: 'grow' }, text), retry && h('button', { class: 'btn sm', onClick: retry }, t('Try again')), loginHelp(raw)))
}
/** The notices for these errors: a refused login is the sign-in box itself (no box around it), the rest notice bars. */
function problemNotices(errors, retry, ownHost) {
  const box = serverProblems(errors, ownHost, retry)
  const cards = [...box.children].filter((c) => !c.matches('.srv-list, button'))
  const lines = [...box.querySelectorAll('.srv-what')].map((e) => e.textContent)
  return [...lines.map((x) => noticeBar(x, retry)), ...cards]
}
function serverProblems(errors, ownHost, retry) {
  const own = String(ownHost || '').toLowerCase()
  // round 9o, item 11: a refused login (HTTP 401) is said as the MR tab says it
  const signedOut = (e) => {
    for (const k of ['The saved Git login for {host} was refused (HTTP 401: {detail}): it has expired or was revoked. Sign in again.', 'The saved Git login for {host} was refused (HTTP 401): it has expired or was revoked. Sign in again.']) {
      const re = new RegExp('^' + t(k).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace('\\{host\\}', '(\\S+?)').replace('{host}', '(\\S+?)').replace('{detail}', '.*').replace('\\{detail\\}', '.*') + '$')
      const m = String(e).match(re)
      if (m) return t('{host} is not signed in, or the login expired', { host: m[1] })
    }
    return e
  }
  const list = [...new Set((errors || []).map((e) => runtimeWords(wt(signedOut(String(e))))))].sort((a, b) => (hostOfError(b).toLowerCase() === own) - (hostOfError(a).toLowerCase() === own))
  // round 9o: Pipelines' "not signed in" is the MR tab's, in the same words and with the same way in
  // round 9u, part 5, B: a refused login is known by the worker's own (English) words, whatever the panel's language
  const rawOut = (errors || []).map(String).filter((e) => /refused the saved Git login|no saved Git login|was refused \(HTTP 401/.test(e))
  const outHosts = new Set(rawOut.map(hostOfError).filter(Boolean).map((x) => x.toLowerCase()))
  const outOf = (e) => /refused the saved Git login|no saved Git login/.test(e) || (!!hostOfError(e) && (outHosts.has(hostOfError(e).toLowerCase()) || e === t('{host} is not signed in, or the login expired', { host: hostOfError(e) })))
  const refused = list.some(outOf)
  const cardFor = (host) => { const p = providerOf(host); const raw = rawOut.find((e) => hostOfError(e).toLowerCase() === host.toLowerCase()); return p.provider === 'bitbucket' && raw && /refused the saved Git login/.test(raw) ? { ...p, problem: true, raw: (raw.match(/\(HTTP ([^)]*)\)/) || [])[1] ? 'HTTP ' + raw.match(/\(HTTP ([^)]*)\)/)[1] : '' } : p }
  return h('div', { class: 'srv-problems' },
    h('ul', { class: 'srv-list' }, list.filter((e) => !outOf(e)).map((e) => {
      const host = hostOfError(e)
      return h('li', { class: 'srv-line' },
        h('span', { class: 'srv-what' }, e),
        // the phone: the server and what is wrong in a few words (the whole text in its title)
        h('span', { class: 'srv-short', title: e }, ...(outOf(e) ? [host && h('b', null, host), ' ', t('not signed in, or the login expired')] : [e])), // round 9q, item 7: the same words as the full line (no second wording)
        host && h('a', { href: `https://${host}/`, class: 'linkish srv-open', onClick: (ev) => (ev.preventDefault(), openLink(`https://${host}/`)) }, t('Open {host}', { host })))
    })),
    // round 9p, item 5: a refused login gets the MR tab's box for that host (its tool only), not a second way
    refused && [...new Set(list.filter(outOf).map(hostOfError).filter(Boolean))].map((host) => signInCard(cardFor(host), { onCheck: retry })),
    retry && !list.every(outOf) && h('button', { class: 'btn primary', onClick: retry }, icon('refresh', 14), t('Try again')))
}
// Round 9h, item 5: the Pipelines table gives the title the free width; Branch, Stages and Started by take what their
// widest cell needs (the branch at most 220 px, cut with an ellipsis after that), as GitLab's list does
function fitPipeColumns(list) {
  if (list._fit) return
  const fit = () => {
    const rows = [...list.querySelectorAll(':scope > .pipe-row')]
    if (!rows.length || getComputedStyle(rows[0]).gridTemplateColumns.split(' ').length < 6) return
    const need = (sel, cap) => {
      let w = 0
      for (const r of rows) {
        const c = r.querySelector(sel)
        if (!c) continue
        const s = c.style.width
        c.style.width = 'max-content'
        const k = c.getBoundingClientRect().width
        c.style.width = s
        w = Math.max(w, k)
      }
      return Math.ceil(Math.min(cap, w))
    }
    const hd = [...(list.querySelector('.pc-head')?.children || [])].map((x) => { const s = x.style.width; x.style.width = 'max-content'; const v = x.getBoundingClientRect().width; x.style.width = s; return Math.ceil(v) })
    list.style.setProperty('--pc-c1', Math.max(112, Math.min(200, need('.pc-status', 200) + 8), hd[0] || 0) + 'px') // round 9o: room for the longest status and time
    list.style.setProperty('--pc-c3', Math.max(need('.pc-ref', 220), hd[2] || 0, 80) + 'px')
    list.style.setProperty('--pc-c4', Math.max(need('.pc-stages', 220), hd[3] || 0) + 'px')
    list.style.setProperty('--pc-c5', Math.max(need('.pc-by', 180), hd[4] || 0) + 'px')
  }
  list._fit = new ResizeObserver(() => requestAnimationFrame(fit))
  list._fit.observe(list)
}
const run = repoAction(async (op, args, { success, refresh = true, quiet = false } = {}) => {
  // round 9t, part 4, item 2: whichever door it came from, a command Git refuses while files are unmerged says why
  if (/^(stashSave|pull|checkout)$/.test(op) && unmergedWhy(state.status)) return toast(unmergedWhy(state.status), 'error')
  if (/^(push|tagPush)$/.test(op) && noRemoteWhy(state.status)) return askRemote() // round 9t, part 5, A: Push asks for the remote itself
  if (/^(fetch|pull)$/.test(op) && noRemoteWhy(state.status)) return toast(noRemoteWhy(state.status), 'error') // round 9t, part 5, A
  const t0 = Date.now()
  setBusy(1)
  setWorking(op, true)
  // fetch, pull and push say what they changed once the view is fresh ("3 new commits", "up to date")
  const before = SYNC_NOTE[op] && state.status ? { oid: state.status.oid, ahead: state.status.ahead || 0, behind: state.status.behind || 0, upstream: state.status.upstream } : null
  let ok = false
  try {
    const out = await call(op, args)
    ok = true
    if (success && !before) toast(success)
    else if (!before && !quiet && typeof out === 'string' && out.trim() && NET_OPS.has(op)) toast(out.trim().split('\n').slice(-3).join('\n'))
    return out ?? ''
  } catch (e) {
    const msg = e?.message || String(e)
    // A conflict is a normal step, not a failure: say what happens next instead of git's error text.
    const files = [...msg.matchAll(/CONFLICT \([^)]*\): (?:Merge conflict in )?(\S+)/g)].map((m) => m[1])
    if (!e?.refusal && (files.length || /fix conflicts and then commit|could not apply|after resolving the conflicts/i.test(msg)))
      toast(files.length > 1 ? t('{n} files changed on both sides. Pick what to keep in each, then commit.', { n: files.length }) : files.length ? t('{n} file changed on both sides. Pick what to keep in each, then commit.', { n: files.length }) : t('Some files changed on both sides. Pick what to keep in each, then commit.'), 'ok', 7000)
    else toast(gitNextStep(msg), 'error')
    return undefined
  } finally {
    setBusy(-1)
    if (refresh) await refreshAll()
    if (ok && (op === 'push' || op === 'tagPush' || args?.push)) loadBranchMr({ force: true }) // the merge request may exist now
    setWorking(op, false, ok)
    if (ok && before) toast(SYNC_NOTE[op](before, state.status || {}, success, args || {}))
    cmdNote(t0)
  }
})
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const SYNC_NOTE = {
  fetch: (b, a, done) => {
    const n = (a.behind || 0) - b.behind
    done = done || t('Fetched')
    if (!a.upstream) return t('{done} · this branch has no remote branch', { done })
    if (n > 0) return n === 1 ? t('{done} · {n} new commit on {upstream} to pull', { done, n, upstream: a.upstream }) : t('{done} · {n} new commits on {upstream} to pull', { done, n, upstream: a.upstream })
    if (a.behind) return a.behind === 1 ? t('{done} · nothing new · {n} commit still to pull', { done, n: a.behind }) : t('{done} · nothing new · {n} commits still to pull', { done, n: a.behind })
    return t('{done} · already up to date', { done })
  },
  pull: (b, a, done) => (a.oid && a.oid !== b.oid ? (!b.behind ? t('{done} · now at {hash}', { done: done || t('Pulled'), hash: a.oid.slice(0, 7) }) : b.behind === 1 ? t('{done} · {n} commit · now at {hash}', { done: done || t('Pulled'), n: b.behind, hash: a.oid.slice(0, 7) }) : t('{done} · {n} commits · now at {hash}', { done: done || t('Pulled'), n: b.behind, hash: a.oid.slice(0, 7) })) : t('Already up to date · nothing to pull')),
  push: (b, a, done, args) => (args.branch && args.branch !== a.branch ? done || t('Pushed') : b.ahead > 0 || !b.upstream ? (!b.ahead ? done || t('Pushed') : b.ahead === 1 ? t('{done} · {n} commit', { done: done || t('Pushed'), n: b.ahead }) : t('{done} · {n} commits', { done: done || t('Pushed'), n: b.ahead })) : t('{done} · {remote} was already up to date', { done: done || t('Pushed'), remote: a.upstream || t('the remote') }))
}
/** Which toolbar buttons are busy (spinning) and which just finished (a short tick). */
const working = new Set()
const justDone = new Map()
const OP_BTN = { fetch: 'fetch', pull: 'pull', push: 'push', stashSave: 'stash', refresh: 'refresh', undoLast: 'undo' }
function setWorking(op, on, ok) {
  const key = OP_BTN[op]
  if (!key) return
  clearTimeout(justDone.get(key))
  justDone.delete(key)
  if (on) working.add(key)
  else {
    working.delete(key)
    if (ok) justDone.set(key, setTimeout(() => (justDone.delete(key), paintWorking()), 1300))
  }
  paintWorking()
}
function paintWorking() {
  for (const b of document.querySelectorAll('#toolbar [data-op]')) {
    b.classList.toggle('working', working.has(b.dataset.op))
    b.classList.toggle('done', !working.has(b.dataset.op) && justDone.has(b.dataset.op))
  }
}

/* =========================================================================
   repository selection
   ========================================================================= */
// Focus invalidates lookups, a toolbar command also owns its feedback, and
// only a choice of destination cancels opening a clone, init or worktree.
let pickSeq = 0
let lastCommand = 0
let lastChoice = 0
let pendingOpen = null
let pendingPick = null
let following = null
let pendingFocus = false
function beginChoice(full = false) {
  const seq = ++pickSeq
  lastCommand = seq
  if (!full) {
    lastChoice = seq
    pendingOpen = null
  }
  if (working.has('refresh')) setWorking('refresh', false)
  following = null
  pendingFocus = false
  pendingPick?.resume?.() // let a superseded waiter exit
  pendingPick = null
  return seq
}

// Work with its own destination can run while focus and Refresh keep working.
// Only the finished result needs to wait for the panel to be free to switch.
async function prepareRepo(prepare) {
  const seq = beginChoice()
  flushUi()
  const current = () => seq === lastChoice
  setProgress(1)
  try {
    const path = await prepare(current)
    if (path && current()) {
      // Keep the finished destination independent of Refresh until it can apply.
      pendingOpen = path
      if (!focusBlocked()) return openPrepared()
    }
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    setProgress(-1)
  }
}

function openPrepared() {
  if (!pendingPick) return pinRepo(pendingOpen)
  // Only a full read can coexist with pendingOpen. Restart it on the known
  // destination so the old lookup is stale and F5 still gets its confirmation.
  return working.has('refresh') ? manualRefresh() : chooseRepo({ full: true })
}

// A known path, a proposed pin (null for Follow), or a full refresh.
async function chooseRepo(choice) {
  if (DETACHED) return // a detached tab keeps the repository of its file
  const seq = beginChoice(choice.full)
  try {
    return await applyChoice(choice, seq)
  } catch (e) {
    if (seq === lastCommand) toast(e.message, 'error')
    // Leave the preview with Refresh available, without retrying startup in finishPick.
    if (seq === pickSeq && choice.full && initialLoadPending) {
      initialLoadPending = false
      if (!state.repo) state.followPreview = true // allow a retry even without a saved path
      state.loadingRepo = false
      state.statusError = e.message
      await renderAll()
    }
  } finally {
    // Report a failed choice before resuming startup.
    if (seq === pickSeq && pendingPick) finishPick()
  }
}

function finishPick() {
  pendingPick = null
  resumeFocus()
  flushUi()
}

async function applyChoice(choice, seq) {
  const pick = { startup: choice.full && initialLoadPending }
  pendingPick = pick
  if (choice.startup) await choice.startup(seq)
  if (typeof choice === 'function') choice = await choice(seq)
  if (!choice) return
  const allowAhead = !choice.full || !!choice.startup
  while (seq === pickSeq) {
    if (!repoBlocked() && (choice.full || !overlayOpen())) {
      // When an action held both requests, Refresh can read the new destination.
      // Under a dialog it can only refresh the current repository.
      if (choice.full && pendingOpen && !overlayOpen()) {
        applyPin(pendingOpen)
        pendingOpen = null
        break
      }
      if (choice.path) {
        if (!applyPin(choice.path, choice.tab)) return
        break
      }
      const resolved = await resolveRepo(seq, choice.pinned, allowAhead)
      if (seq !== pickSeq) return
      if (pick.recheck && !fixedRepo()) continue // never make a superseded startup result live
      if (!focusBlocked()) {
        if (choice.full && pendingOpen) continue // the destination became ready during the lookup
        if (resolved) applyRepo(resolved, choice.pinned)
        break
      }
      // A dialog can stay open for a Refresh of the same repository.
      if (choice.full && !state.followPreview && !repoBlocked() && (!resolved || resolved.target === state.repo)) break
    }
    // An action or a dialog may have started during the lookup. Resolve
    // afresh when it ends. A full refresh waiting on an action can retry
    // under a dialog, but a switch must wait for the dialog itself.
    pick.blocked = choice.full && repoBlocked() ? repoBlocked : focusBlocked
    await new Promise((resume) => { pick.resume = resume })
    pick.resume = null
  }
  if (seq !== pickSeq) return
  initialLoadPending = false // committed to reading status, even if focus resolved to no repository
  finishPick() // Focus can move while the new status loads.
  const generation = repoGeneration
  await refreshAll(choice.full, allowAhead)
  return generation === repoGeneration && !!state.status
}

function savePin(p) {
  state.pinned = p
  if (!IN_TAB || p === null) store.set('pinnedRepo', p)
}
function pinRepo(path, tab) {
  return chooseRepo({ path, tab })
}
function applyPin(p, tab) {
  // Picking a child keeps its folder, including when the tab is already selected.
  const child = state.folder?.children.some((c) => sameRepoPath(c.path, p))
  // A checkout of the focused task, picked from All repositories, keeps Follow on: the next
  // Orca focus change returns to the focused worktree.
  const group = !child && !state.pinned && !IN_TAB ? taskGroup() : null
  const member = group?.children.find((c) => sameRepoPath(c.path, p))
  if (member) taskPick = sameRepoPath(member.path, group.anchor) ? null : { anchor: group.anchor, path: member.path }
  // A focus event queued behind this click predates the applied selection.
  // The next live focus event can still leave an unpinned folder.
  if (child || member) pendingFocus = false
  if (tab === 'reviews') store.set('reviewsAllRepos', false)
  if ((child || member) && !state.followPreview && sameRepoPath(p, state.repo || '')) {
    if (tab) setTab(tab)
    return false
  }
  if (member) p = member.path
  if (child) store.set(folderKey(state.folder.path), p)
  else if (!member) {
    taskPick = null
    state.folder = null
    savePin(p)
  }
  setRepo(p)
  if (!state.loadingRepo) renderHeader() // no cached preview on the first open
  renderFolderBar()
  if (tab) setTab(tab)
  return true
}

/* A folder of repositories (ABC with A, B and C inside, no .git of its own) */
const folderCache = new Map() // path → { at, value }
async function folderInside(p, seq) {
  const hit = folderCache.get(p)
  if (hit && Date.now() - hit.at < 60000) return hit.value
  const value = await request('repo.inside', { path: p }).catch(() => null)
  if (seq === pickSeq) folderCache.set(p, { at: Date.now(), value })
  return value
}
const folderKey = (p) => 'folderRepo:' + String(p).replace(/\\/g, '/').toLowerCase()
/**
 * The open folder's repositories as tabs right under the header (up to 8; more go in a menu), so
 * switching is one click and you always see which one you are in.
 */
function renderFolderBar() {
  let bar = document.getElementById('folderBar')
  const f = state.folder
  if (!f) return bar?.remove()
  if (!bar) {
    bar = h('div', { id: 'folderBar', class: 'folder-bar', role: 'tablist', 'aria-label': t('Repositories in this folder') })
    const header = document.querySelector('header') || document.querySelector('#toolbar')?.closest('header, .header, .top')
    if (header) header.after(bar)
    else document.body.prepend(bar)
  }
  const shown = f.children.slice(0, 8)
  const rest = f.children.slice(8)
  const cur = (c) => sameRepoPath(c.path, state.repo || '')
  append(clear(bar), [
    h('span', { class: 'folder-bar-name', title: f.path }, icon('folder', 12), basename(f.path)),
    ...shown.map((c) =>
      h(
        'button',
        { class: `folder-tab ${cur(c) ? 'on' : ''}`, role: 'tab', 'aria-selected': cur(c) ? 'true' : 'false', title: c.branch ? t('{path}\non {branch}', { path: c.path, branch: c.branch }) : c.path, onClick: () => pinRepo(c.path) },
        h('span', { class: 'folder-tab-name' }, c.name),
        c.branch ? h('span', { class: 'folder-tab-branch' }, c.branch) : null
      )
    ),
    rest.length
      ? h('button', { class: `folder-tab more ${rest.some(cur) ? 'on' : ''}`, title: t('More repositories in this folder'), onClick: (e) => menu(e.currentTarget, rest.map((c) => ({ label: c.name, hint: c.branch, icon: cur(c) ? 'check' : 'branch', onClick: () => pinRepo(c.path) }))) }, `+${rest.length}`, icon('down', 10))
      : null,
  ].filter(Boolean))
}

/* A multi-repo Orca task. Its other checkouts are looked up in the background, after the
   focused repository is shown, and only add Changes > All repositories. */
const taskCache = new Map() // anchor → { at, value }
let taskPick = null // { anchor, path }: a companion opened from All repositories while following
let taskSeq = 0
function taskGroup() {
  const g = state.task
  return g && !state.pinned && !state.folder && g.children.some((c) => sameRepoPath(c.path, state.repo || '')) ? g : null
}
function setTask(next) {
  const shown = !!taskGroup()
  state.task = next
  if ((shown || taskGroup()) && state.tab === 'changes' && state.status && !state.followPreview && !state.loadingRepo) renderView()
}
async function lookUpTask(target) {
  const anchor = taskPick?.anchor || target
  const seq = ++taskSeq
  if (IN_TAB || DETACHED || state.pinned || state.folder || !anchor || isRemotePath(anchor)) return state.task && setTask(null)
  const hit = taskCache.get(anchor)
  if (hit && Date.now() - hit.at < 60000) return state.task?.source !== hit.value && setTask(hit.value && { ...hit.value, anchor, source: hit.value })
  if (state.task && state.task.anchor !== anchor) setTask(null)
  const value = await request('repo.task', { path: anchor }).catch(() => null)
  taskCache.set(anchor, { at: Date.now(), value })
  // A late answer for an anchor that is no longer focused is ignored.
  if (seq !== taskSeq || state.pinned || state.folder || (taskPick?.anchor || state.repo) !== anchor) return
  setTask(value && { ...value, anchor, source: value })
}

/** Resolve against a proposed pin without changing the displayed or remembered repository. */
async function resolveRepo(seq, pinned = state.pinned, allowAhead = true) {
  if (IN_TAB && !docRepo) {
    // The tab's file names the repository it was opened from: a fallback when focus is unknown.
    const named = await trustedRepo()
    if (seq !== pickSeq || DETACHED) return // the file turned out to be a detached view: no repository to choose
    docRepo = named
  }
  let res = { focused: null, workspaces: state.workspaces }
  // A tab whose file names its project (or that the person pointed elsewhere) has nothing to look up:
  // asking Orca which workspace is focused costs a process launch, so only follow focus otherwise.
  if (!(IN_TAB && (pinned || docRepo))) {
    try {
      // This lookup covers every wakeup so far, including visibility and tab reporting.
      if (pendingPick?.startup) pendingPick.recheck = false
      res = await request('repo.resolve', { focusOnly: true })
    } catch (e) {
      res = { unresolved: true, error: e.message, workspaces: state.workspaces }
    }
    if (seq !== pickSeq) return
    // A failure goes through the same recheck and action guards as a successful lookup.
    // An explicit path needs no focus information.
    if (!pinned && (!res || res.unresolved)) return { error: res?.error || t('Could not read this repository') }
    if (!res) throw new Error(t('Could not read this repository'))
  }
  let target = pinned || (IN_TAB && docRepo) || res.focused
  // a folder that is not a repository but holds some (ABC with A, B, C): show the one used there last
  let folder = null
  if (target) {
    // the focus Orca just named (not a pin, not a tab's own file), with nothing of it read yet
    if (allowAhead && res.focused === target && !folderCache.has(target) && (target !== state.repo || (!state.status && !state.statusError))) readRepoAhead(target)
    const inside = await folderInside(target, seq)
    if (seq !== pickSeq) return
    if (inside && !inside.isRepo && inside.children.length) {
      folder = inside
      const last = store.get(folderKey(inside.path), null)
      target = (inside.children.find((c) => sameRepoPath(c.path, last || '')) || inside.children[0]).path
    }
  }
  // A companion chosen from Changes > All repositories stays shown until Orca focuses something else.
  if (!pinned && !folder && taskPick && target === taskPick.anchor) target = taskPick.path
  return { target, folder, workspaces: res.workspaces }
}

function applyRepo({ target, folder, workspaces, error }, pinned) {
  if (error) {
    if (pendingPick) toast(error, 'error')
    if (fixedRepo()) return // a failed attempt to start following cannot clear a pin
    if (state.followPreview && state.statusError === error && !state.loadingRepo) return
    repoGeneration++ // a late status or poll must not make the old workspace writable again
    state.followPreview = true
    state.loadingRepo = false
    state.status = null
    setRefs(null)
    invalidateHistory() // same-path recovery has no previous HEAD or refs to compare
    state.statusError = error
    if (pendingPick) clearSheets()
    renderAll()
    return
  }
  if (pinned !== undefined) savePin(pinned)
  const known = new Map(state.workspaces.map((w) => [w.path, w]))
  state.workspaces = (workspaces || []).map((w) => {
    const prev = known.get(w.path)
    return !w.repoName && prev?.namedAt && prev.id === w.id ? { ...w, repoName: prev.repoName, main: prev.main, namedAt: prev.namedAt } : w
  })
  const folderChanged = state.folder?.path !== folder?.path
  state.folder = folder
  state.followPreview = false
  if (target !== state.repo) setRepo(target)
  else if (pinned !== undefined || folderChanged) renderHeader()
  renderFolderBar()
  if (taskPick && target !== taskPick.path) taskPick = null
  lookUpTask(target)
  // A Git Control tab file (untitled.gitgraph from the + menu) must never show up as a change.
  if (IN_TAB && target && !ignoredGraphIn.has(target)) {
    ignoredGraphIn.add(target)
    request('repo.ignoreGraphFiles', { repo: target }).catch(() => {})
  }
}

let repoGeneration = 0
/** Show cached text while loading, never install a snapshot as the live repository. */
function setRepo(p, followPreview = false) {
  if (DETACHED || (p && p === state.repo && state.status && !state.followPreview)) return
  const preview = !!p && (!!state.repo || !!snap.load(p)?.status)
  if (p !== state.repo) {
    repoGeneration++
    state.amend = false // it was about the last commit of the project left
    state.changesSel = null
    reviewsLoading = null
    state.rvPartial = null
    mergedLoading = null // let the new repository load immediately and ignore the old page
    clearTimeout(scrollSaveTimer)
    rowCache?.clear()
  }
  state.repo = p
  state.followPreview = followPreview
  state.loadingRepo = preview
  document.body.classList.toggle('is-loading-repo', preview)
  state.status = null
  setRefs(null)
  resetHistory()
  state.history.open = null
  clearSheets()
  if (p) store.set('lastRepo', p)
  // come back where this repository was left: its tab, scroll position and open commit
  if (p) {
    const m = viewMem.get()
    if (m.tab && TABS.some(([id]) => id === m.tab)) state.tab = m.tab
    state.history.open = m.open || null
    viewRestore = m.scroll || m.open ? { ...m } : null
  }
  if (preview) {
    renderHeader()
    renderTabs()
    clear($('#banner'))
    return showLoadingSkeleton()
  }
}

/** What each repository's view looked like when it was left (tab, scroll, open commit). */
let viewRestore = null
const viewMem = {
  key: () => 'view.' + String(state.repo || '').replace(/\\/g, '/').toLowerCase(),
  get() {
    const v = state.repo ? store.get(viewMem.key(), null) : null
    return v && typeof v === 'object' ? v : {}
  },
  set(patch) {
    if (state.repo) store.set(viewMem.key(), { ...viewMem.get(), ...patch })
  }
}
let scrollSaveTimer = null
document.addEventListener(
  'scroll',
  (e) => {
    if (e.target?.id !== 'main' || viewRestore) return
    clearTimeout(scrollSaveTimer)
    scrollSaveTimer = setTimeout(() => viewMem.set({ scroll: Math.round($('#main').scrollTop), scrollTab: state.tab }), 300)
  },
  true
)

/* The preview only needs the branch, changed paths and commit subjects. */
const snap = {
  key: (p) => 'gitx.snap.' + p,
  load(p) {
    try {
      const saved = JSON.parse(localStorage.getItem(snap.key(p)) || 'null')
      // A symlink can have a different Git toplevel. Only legacy entries lack the selected path.
      return (saved?.repo ?? saved?.status?.toplevel) === p ? saved : null
    } catch {
      return null
    }
  },
  save() {
    if (!state.repo || !state.status) return
    const key = snap.key(state.repo)
    const legacyKey = snap.key(state.repo.replace(/\\/g, '/').toLowerCase())
    if (legacyKey !== key) {
      try {
        const old = JSON.parse(localStorage.getItem(legacyKey) || 'null')
        if ((old?.repo ?? old?.status?.toplevel) === state.repo) localStorage.removeItem(legacyKey)
      } catch {}
    }
    const H = state.history
    const prev = snap.load(state.repo) || {}
    const commits = !H.search && H.commits.length ? H.commits.slice(0, 12).map(({ subject }) => ({ subject })) : prev.all === H.all ? prev.commits : null
    try {
      const { branch, toplevel, files } = state.status
      const status = { branch, toplevel, files: files.slice(0, 12).map(({ path }) => ({ path })) }
      localStorage.setItem(key, JSON.stringify({ repo: state.repo, status, all: H.all, commits }))
    } catch {}
  }
}

/** Paths on a server (ssh://…) are told apart by case, as Linux does; local ones are not (Windows, macOS). */
const isRemotePath = (p) => /^ssh:\/\//.test(String(p || ''))
const sameRepoPath = (a, b) => {
  if (isRemotePath(a) || isRemotePath(b)) return String(a).replace(/\/+$/, '') === String(b).replace(/\/+$/, '')
  return a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase()
}
/** Where a repository lives when it is not on this computer: the SSH host's name, else null. */
function hostOf(repo) {
  const m = typeof repo === 'string' && repo.match(/^ssh:\/\/([^/]+)\//)
  if (!m) return null
  const w = [...state.workspaces, ...state.serverRepos].find((x) => {
    if (!x.host) return false
    const base = x.path.replace(/\/+$/, '')
    return repo === base || repo.startsWith(base + '/')
  })
  let host = m[1]
  try {
    host = decodeURIComponent(m[1])
  } catch {}
  return w?.hostLabel || state.servers.find((x) => x.id === host)?.label || host
}
/** Workspaces grouped by repository name (and host), repositories A–Z, the main folder first in each. */
function repoGroups(ws) {
  const groups = new Map()
  for (const w of ws) {
    // the same repository on this computer and on a server are two entries
    const name = (w.repoName || basename(w.path)) + (w.host ? ` · ${w.hostLabel || w.host}` : '')
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name).push(w)
  }
  for (const list of groups.values()) list.sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0) || String(a.branch).localeCompare(String(b.branch)))
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))
}
async function repoMenu(anchor) {
  if (!state.workspaces.length) {
    const loading = menu(anchor, [{ label: t('Loading…'), disabled: true }])
    const res = await request('repo.resolve', { focusOnly: true }).catch(() => null)
    if (!loading.isConnected) return
    if (res?.workspaces) state.workspaces = res.workspaces
  }
  // Use folder names immediately. New group labels apply on the next open, never under the pointer.
  const rows = state.workspaces
  if (!repoMenu.naming && rows.some((w) => !w.namedAt || Date.now() - w.namedAt >= 60_000)) {
    repoMenu.naming = request('repo.resolve', {}).then(({ workspaces }) => {
      const names = new Map(workspaces.map((w) => [w.path, w]))
      state.workspaces = state.workspaces.map((w) => {
        const info = names.get(w.path)
        return info && info.id === w.id ? { ...w, repoName: info.repoName, main: info.main, plain: info.plain, namedAt: Date.now() } : w
      })
    }).catch(() => {}).finally(() => { repoMenu.naming = null })
  }
  // projects found on servers: the menu opens at once; it is drawn again (still open, same place) when they
  // arrive, a slow server's with a later answer.
  const scanning = () => state.servers.some((x) => x.scanning && !x.hidden)
  const found = () => [...state.serverRepos.map((r) => r.path), scanning(), serversHint()].join('|')
  let shown = found()
  let open = repoMenu.draw(anchor, rows)
  if (Date.now() - state.serversAt > 60_000) {
    repoMenu.loading ||= loadServerRepos().finally(() => { repoMenu.loading = null })
    await repoMenu.loading
  }
  while (open.isConnected) {
    if (found() !== shown && !open.child) { // never under an open sub-menu
      shown = found()
      const top = open.scrollTop
      // a repository is known by its path, another item by its group and its name: the hint beside it can change
      const key = (b) => {
        if (b.dataset.id) return b.dataset.id
        let head = b
        while (head && !head.matches('.label, hr')) head = head.previousElementSibling
        return head?.textContent + '\n' + b.querySelector('.grow')?.textContent
      }
      const at = open.contains(document.activeElement) && key(document.activeElement)
      open = repoMenu.draw(anchor, rows)
      open.scrollTop = top
      const same = [...open.querySelectorAll('button')].filter((b) => key(b) === at)
      if (same.length === 1) same[0].focus() // scrolls only when it is out of sight
    }
    if (!scanning() && found() === shown) return
    await new Promise((r) => setTimeout(r, 250)) // loadServerRepos asks again by itself while a server is searched
  }
}
repoMenu.draw = (anchor, rows) => {
  // a plain folder (no repository, none inside) has nothing to choose, unless it is the one open now
  const open = rows.filter((w) => (w.kind === 'worktree' || w.kind === 'folder') && (!w.plain || (state.repo && sameRepoPath(state.repo, w.path))))
  const ws = [...open, ...state.serverRepos.filter((r) => !open.some((w) => sameRepoPath(w.path, r.path)))]
  const scanning = state.servers.some((x) => x.scanning && !x.hidden)
  const f = state.folder
  return menu(anchor, [
    ...(f
      ? [
          { header: t('In {folder}', { folder: basename(f.path) }) },
          ...f.children.map((c) => ({ label: c.name, hint: c.branch || '', icon: sameRepoPath(c.path, state.repo || '') ? 'check' : 'branch', onClick: () => pinRepo(c.path) })),
          '-'
        ]
      : []),
    { label: t('Repo Overview'), icon: 'grid', onClick: () => reposOverview() },
    '-',
    { header: t('Repository') },
    {
      label: t('Follow focused workspace'),
      icon: state.pinned ? null : 'check',
      onClick: () => chooseRepo({ pinned: null })
    },
    '-',
    // grouped by repository (its worktrees under it), so many "dev" or "main" can be told apart
    // round 9u, part 5, G: a heading with the same name as its only item is left out ("acme-admin" over "acme-admin"); it
    // stays where a repository has more than one folder or the names differ
    ...repoGroups(ws).flatMap(([repoName, list]) => [
      !(list.length === 1 && (list[0].branch || list[0].name) === repoName) && { header: repoName },
      ...list.map((w) => ({
        id: `${w.path}\n${w.id || ''}`, // two workspaces can share a folder
        label: w.branch || w.name,
        hint: list.length > 1 && w.main ? t('main folder') : '',
        icon: state.repo && sameRepoPath(state.repo, w.path) ? 'check' : w.host ? 'server' : w.kind === 'worktree' ? 'branch' : 'folder',
        onClick: () => pinRepo(w.path)
      }))
    ]),
    ws.length ? '-' : null,
    scanning ? { label: t('Looking for projects on servers…'), icon: 'refresh', disabled: true } : null,
    { label: t('Servers…'), icon: 'server', hint: serversHint(), onClick: openServers },
    { label: t('Clone repository…'), icon: 'download', onClick: cloneRepo },
    {
      label: t('Open path…'),
      icon: 'folder',
      onClick: async () => {
        const r = await dialog({
          title: t('Open repository'),
          fields: [{ key: 'path', label: t('Folder path'), value: state.repo || '', placeholder: 'C:\\code\\my-repo' }],
          ok: t('Open')
        })
        if (!r?.path?.trim()) return
        chooseRepo(async (seq) => {
          // the folder as typed (a name may end in a space), then without the spaces around it
          const exact = r.path.replace(/[\r\n]+/g, '')
          let path = exact.trim()
          let found = false
          for (const p of path === exact ? [exact] : [exact, path]) {
            const chk = await request('repo.check', { path: p })
            if (seq !== pickSeq) return
            if (chk.ok) return folderCache.clear(), { path: chk.toplevel } // a folder kept as plain may be this repository
            // typed now: the folder as it is now, not a minute-old answer
            const inside = await request('repo.inside', { path: p, fresh: true }).catch((e) => ({ error: e.message }))
            if (seq !== pickSeq) return
            folderCache.delete(p)
            if (inside.error) return toast(inside.error, 'error') // a server that cannot be reached: said, nothing offered
            folderCache.set(p, { at: Date.now(), value: inside })
            if (inside?.children?.length) return { pinned: p }
            if (inside?.isDir && !found) [path, found] = [p, true] // git init goes in the first folder that exists
            // a file there, and no folder of either spelling: the file was meant, and it is not a folder
            if (inside?.taken && (p === exact || !found)) return toast(t('{path} is not a folder', { path: p }), 'error')
          }
          // no folder of either spelling: git init makes the one without the spaces around it
          // quoted when spaces start or end it, kept as spaces the dialog does not fold, so the question shows which folder it is
          const shown = path === path.trim() ? path : `"${path.replace(/^ +| +$/g, (m) => '\u00a0'.repeat(m.length))}"`
          const init = await confirmBox(t('Not a Git repository'), t('{path}\n\nInitialize a new repository here?', { path: shown }), 'git init')
          if (init) createRepo('init', { path })
        })
      }
    }
  ])
}
/* =========================================================================
   Repos overview: every local repository at once
   ========================================================================= */
const ROV_FILTERS = [
  ['failed', t('last command failed'), (r) => rovState.errors.has(r.path)],
  ['attention', t('need attention'), (r) => rovScore(r) >= 3],
  ['changes', t('with changes'), (r) => r.changes > 0],
  ['behind', t('behind'), (r) => r.behind > 0],
  ['ahead', t('to push'), (r) => r.ahead > 0],
  ['clean', t('up to date'), (r) => !r.error && !rovState.errors.has(r.path) && rovScore(r) === 0]
]
/** Higher first: something to fix, then something to do, then clean ones. */
/** round 9s, item 2: a fold's summary with the panel's chevron (▸, turned down when open), whatever its display: a
 *  summary that is a flex box has no marker of its own */
function foldSummary(...kids) {
  return h('summary', { class: 'fold-sum' }, h('span', { class: 'fold-chev', 'aria-hidden': 'true' }, icon('right', 12)), ...kids)
}
function rovScore(r) {
  if (r.conflicts || r.state) return 5
  if (r.error) return 4
  if (r.ci === 'failed') return 3
  return r.behind || r.changes || r.ahead ? 2 : 0
}
/** A long folder path as its last two parts ("…\work\api"); the full one is in the tooltip. */
function shortPath(p) {
  const parts = String(p).split(/[\\/]/).filter(Boolean)
  const sep = String(p).includes('\\') ? '\\' : '/'
  return parts.length > 2 ? `…${sep}${parts.slice(-2).join(sep)}` : p
}
/** Merge requests waiting for my review in this repository (from the last Review & MR list). */
function rovReviews(r) {
  const d = state.reviews
  if (!d?.items) return []
  // by the remote's project path (GitLab's "group/web" for a folder named acme-web), else by name
  const same = (it) => (r.remote ? String(it.repo).toLowerCase() === r.remote.toLowerCase() && (!r.remoteHost || it.host === r.remoteHost) : String(it.repo).split('/').pop().toLowerCase() === String(r.name).toLowerCase())
  return d.items.filter((it) => isOpenMr(it) && same(it))
}

/**
 * Tag one or several repositories, read like a sentence: "Create uat_v* tags on branch sandbox".
 * Everything is filled in: the naming pattern the repos already use, the branch most of them are on,
 * and per repo its newest tag and the next version. Each row can take another branch; a repo without
 * the chosen branch uses the one it has checked out, and says so. The tag goes on the branch as origin
 * has it (what is pushed), and a commit that already has such a tag is left alone.
 */
async function tagManyModal(repos, onDone) {
  closeOverlays('.menu')
  // two worktrees of one repository share its tags: one row per repository (the main folder first)
  const seenRepo = new Set()
  repos = [...repos]
    .sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0))
    .filter((r) => {
      const k = r.remote ? `${r.remoteHost}|${r.remote}`.toLowerCase() : r.path
      return seenRepo.has(k) ? false : seenRepo.add(k)
    })
  const paths = repos.map((r) => r.path)
  const byPath = new Map(repos.map((r) => [r.path, r]))
  const prefs = store.get('tagManyPrefs', { pattern: '', branch: '', push: true })
  let pattern = ''
  let top = '' // the branch for every repo that has it
  const own = new Map() // repo → a branch picked on its row
  const branchesOf = new Map() // repo → Set of branch names (local and on origin)
  const checkedOut = new Map() // repo → the branch checked out now
  let plan = null
  let planSeq = 0
  let busy = false

  // round 9r, item 26: every field has a name a screen reader says, not only a placeholder
  const patternSel = h('select', { class: 'tm-sel mono', 'aria-label': t('Tag pattern') })
  const branchItems = []
  const branchIn = h('input', { type: 'text', class: 'tm-branch-in mono', spellcheck: 'false', placeholder: 'branch', 'aria-label': t('Branch to tag') })
  const branchBox = combo(branchIn, branchItems, { empty: t('No branch by that name in these repositories') })
  const branchSel = { disabled: false, set disabled(v) { branchIn.disabled = v } } // enabled with the pattern
  const table = h('div', { class: 'tm-table' }, h('div', { class: 'inline-skeleton', style: { margin: '12px' } }, h('span'), h('span')))
  const status = h('div', { class: 'tm-status dim' })
  const push = h('input', { type: 'checkbox', checked: prefs.push !== false }) // named by its label
  const msgIn = h('input', { type: 'text', placeholder: t('A message makes annotated tags'), 'aria-label': t('Tag message') })
  const okBtn = h('button', { type: 'button', class: 'btn primary', disabled: true, onClick: () => apply() }, icon('tag', 13), t('Create tags'))

  const close = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e) => e.key === 'Escape' && !busy && isTopOverlay(overlay) && close()
  const box = h(
    'div',
    { class: 'dialog tag-many-dialog', role: 'dialog' },
    h('div', { class: 'ai-title' }, h('div', null, h('h3', null, repos.length === 1 ? t('Tag {name}', { name: repos[0].name }) : t('Tag {n} repositories', { n: repos.length })), h('p', null, t('Everything is filled in: check the new tag, then create.')))),
    // the whole choice as one sentence
    h('div', { class: 'tm-sentence' }, t('Create'), patternSel, t('tags on branch'), branchBox, h('span', { class: 'dim tm-fetch-note' }, t('fetched from origin first'))),
    table,
    h('div', { class: 'tm-opts' }, h('label', { class: 'check' }, push, t('Push the tags')), h('details', { class: 'tm-more' }, foldSummary(t('Message')), msgIn), h('span', { class: 'grow' }), status),
    h('div', { class: 'buttons' }, h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn', onClick: () => !busy && close() }, t('Close')), okBtn)
  )
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && !busy && close() }, box)
  mountOverlay(overlay, close)
  document.addEventListener('keydown', onKey)
  patternSel.disabled = branchSel.disabled = true // until the repos' patterns and branches are read
  // what to ask the server for each repo: its own pick, else the shared branch when it has it, else
  // the branch it has checked out
  const branchFor = (p) => own.get(p) || (branchesOf.get(p)?.has(top) ? top : checkedOut.get(p) || byPath.get(p)?.branch || top)

  // 1. the patterns these repos use and their branches, both at once
  const [patterns] = await Promise.all([
    request('repos.tagPatterns', { repos: paths }, 60000).catch(() => []),
    Promise.all(
      paths.map(async (p) => {
        const refs = await request('git', { op: 'refs', repo: p, args: {} }).catch(() => null)
        const set = new Set((refs?.local || []).map((b) => b.branch || b.name))
        const now = (refs?.local || []).find((b) => b.current)
        const cur = now?.branch || now?.name
        if (cur) checkedOut.set(p, cur) // what is checked out now (the overview's copy may be older)
        for (const b of refs?.remote || []) if (b.name.includes('/')) set.add((b.branch || b.name).replace(/^[^/]+\//, ''))
        set.delete('HEAD')
        branchesOf.set(p, set)
      })
    )
  ])
  patternSel.disabled = branchSel.disabled = false
  const pats = patterns.length ? patterns.map((x) => x.pattern) : []
  pattern = prefs.pattern && pats.includes(prefs.pattern) ? prefs.pattern : pats[0] || 'v*'
  const fillPatterns = () => {
    clear(patternSel)
    for (const p of [...new Set([...pats, pattern, 'v*'])]) patternSel.append(h('option', { value: p, selected: p === pattern }, p))
    patternSel.append(h('option', { value: '__new' }, t('Another pattern…')))
  }
  fillPatterns()
  patternSel.addEventListener('change', async () => {
    if (patternSel.value === '__new') {
      const r = await dialog({ title: t('Tag pattern'), message: t('The part before the version, then *, e.g. v*, dev_v*, release-*'), fields: [{ key: 'p', label: t('Pattern'), value: pattern }], ok: t('Use'), stack: true })
      if (r?.p && /^[\w.*/-]+$/.test(r.p.trim())) pattern = r.p.trim()
      fillPatterns()
    } else pattern = patternSel.value
    loadPlan()
  })
  // the shared branch: the one most repos are on (the one used last, when they all have it)
  const count = new Map()
  for (const set of branchesOf.values()) for (const b of set) count.set(b, (count.get(b) || 0) + 1)
  const onNow = new Map()
  for (const r of repos) {
    const b = checkedOut.get(r.path) || r.branch
    if (b) onNow.set(b, (onNow.get(b) || 0) + 1)
  }
  top = prefs.branch && count.get(prefs.branch) === paths.length ? prefs.branch : [...onNow.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || [...count.keys()][0] || 'main'
  const names = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([b]) => b).slice(0, 300)
  branchItems.push(...names.map((b) => ({ value: b, detail: paths.length > 1 ? t('{n} of {total}', { n: count.get(b), total: paths.length }) : '' })))
  branchIn.value = top
  // a branch typed or picked that exists somewhere: the plan follows it (after a short pause while typing)
  let branchT = null
  branchIn.addEventListener('input', () => {
    clearTimeout(branchT)
    branchT = setTimeout(() => {
      const v = branchIn.value.trim()
      if (v && v !== top && count.has(v)) (top = v), own.clear(), loadPlan()
    }, 350)
  })

  async function loadPlan() {
    const my = ++planSeq
    const branches = Object.fromEntries(paths.map((p) => [p, branchFor(p)]))
    okBtn.disabled = true
    clear(table).append(h('div', { class: 'tm-empty dim tm-fetching' }, h('span', { class: 'spinner sm' }), ' ' + t('Fetching {branch} from origin…', { branch: top })))
    try {
      const r = await request('repos.tagPlan', { repos: paths, pattern, base: { kind: 'branch', name: top }, branches, fetch: true }, 150000)
      if (my !== planSeq) return
      plan = r.rows
      drawTable()
    } catch (e) {
      if (my !== planSeq) return
      clear(table).append(h('div', { class: 'ai-error tm-empty' }, icon('alert', 12), e.message))
    }
  }
  const inputs = new Map()
  function drawTable() {
    inputs.clear()
    clear(table).append(h('div', { class: 'tm-row tm-head' }, h('span'), h('span', null, t('Repository')), h('span', null, t('Branch')), h('span', null, t('Newest {pattern}', { pattern })), h('span', null, t('New tag'))))
    for (const row of plan) {
      const done = row.already?.length
      const b = branchFor(row.repo)
      const take = h('input', { type: 'checkbox', checked: !row.error && !done, disabled: !!row.error || !!done, 'aria-label': t('Tag {name}', { name: byPath.get(row.repo)?.name || row.repo }) })
      const name = h('input', { type: 'text', class: 'tm-name mono', value: row.next || '', spellcheck: 'false', 'aria-label': t('New tag in {name}', { name: byPath.get(row.repo)?.name || row.repo }) })
      name.addEventListener('input', () => ((take.checked = !!name.value.trim()), countUp()))
      take.addEventListener('change', countUp)
      const own_ = branchesOf.get(row.repo) || new Set()
      const rowIn = h('input', { type: 'text', class: 'tm-row-branch mono', value: b, spellcheck: 'false', title: t('The branch to tag in this repository'), 'aria-label': t('The branch to tag in this repository') })
      const sel = combo(rowIn, [...own_].sort((a, c) => (a === b ? -1 : c === b ? 1 : a.localeCompare(c))).map((x) => ({ value: x })), { empty: t('No branch by that name here') })
      let rowT = null
      rowIn.addEventListener('input', () => {
        clearTimeout(rowT)
        rowT = setTimeout(() => {
          const v = rowIn.value.trim()
          if (v && v !== b && own_.has(v)) own.set(row.repo, v), loadPlan()
        }, 350)
      })
      const fallback = !own.has(row.repo) && b !== top
      inputs.set(row.repo, { take, name, row })
      table.append(
        h(
          'div',
          { class: `tm-row ${done ? 'done' : ''} ${row.error ? 'err' : ''}`, 'data-repo': row.repo },
          take,
          h('span', { class: 'tm-repo', title: row.repo }, byPath.get(row.repo)?.name || row.name),
          h(
            'span',
            { class: 'tm-branch' },
            sel,
            row.error
              ? h('span', { class: 'bad' }, icon('alert', 11), wt(row.error))
              : h('span', { class: `ellipsis ${row.fetchError ? 'tm-warn' : 'dim'}`, title: `${row.at} · ${(row.hash || "").slice(0, 7)}\n${row.subject || ''}${row.fetchError ? '\n' + t('Could not fetch: {error}', { error: row.fetchError }) : ''}` }, (row.fetchError ? t('not fetched (as last fetched) · ').trimEnd() + '\u00a0' : '') + (fallback ? t('no {branch} here · ', { branch: top }).trimEnd() + '\u00a0' : '') + `${(row.hash || '').slice(0, 7)} ${row.subject || ''}`) // one text: the · goes to a new line only with the id after it
          ),
          h('span', { class: 'tm-latest mono' }, row.latest || h('span', { class: 'dim' }, t('none yet'))),
          h('span', { class: 'tm-new' }, done ? h('span', { class: 'pill tm-already', title: t('That commit already has {tag}: nothing to do', { tag: row.already[0] }) }, icon('check', 10), t('Already {tag}', { tag: row.already[0] })) : row.error ? h('span', { class: 'dim' }, '–') : [h('span', { class: 'tm-arrow dim' }, '→'), name])
        )
      )
    }
    countUp()
  }
  function countUp() {
    const take = [...inputs.values()].filter((x) => x.take.checked && x.name.value.trim())
    okBtn.disabled = busy || !take.length
    clear(okBtn).append(icon('tag', 13), take.length ? (take.length > 1 ? (push.checked ? t('Create {n} tags and push', { n: take.length }) : t('Create {n} tags', { n: take.length })) : push.checked ? t('Create {n} tag and push', { n: take.length }) : t('Create {n} tag', { n: take.length })) : t('Nothing to tag'))
    const done = plan ? plan.filter((r) => r.already?.length).length : 0
    status.textContent = plan ? [done ? t('{n} already tagged', { n: done }) : '', plan.some((r) => r.error) ? t('{n} cannot', { n: plan.filter((r) => r.error).length }) : ''].filter(Boolean).join(' · ') : ''
  }
  push.addEventListener('change', countUp)

  async function apply() {
    const take = [...inputs.values()].filter((x) => x.take.checked && x.name.value.trim())
    if (!take.length) return
    const list = take.map((x) => t('  • {repo}: {tag} on {branch} ({hash})', { repo: byPath.get(x.row.repo)?.name || x.row.name, tag: x.name.value.trim(), branch: x.row.at, hash: x.row.hash.slice(0, 7) })).join('\n')
    if (!(await confirmBox(take.length > 1 ? t('Create {n} tags?', { n: take.length }) : t('Create {n} tag?', { n: take.length }), `${list}${push.checked ? '\n\n' + t('Each is pushed to its remote.') : ''}`, push.checked ? t('Create and push') : t('Create')))) return
    store.set('tagManyPrefs', { pattern, branch: top, push: push.checked })
    busy = true
    countUp()
    for (const x of take) x.take.closest('.tm-row').classList.add('working')
    let res = []
    try {
      res = await request('repos.tagApply', { items: take.map((x) => ({ repo: x.row.repo, name: x.name.value.trim(), hash: x.row.hash })), push: push.checked, message: msgIn.value.trim() }, 300000)
    } catch (e) {
      toast(e.message, 'error')
    }
    busy = false
    for (const r of res) {
      const el = [...table.querySelectorAll('.tm-row')].find((x) => x.dataset.repo === r.repo)
      if (!el) continue
      el.classList.remove('working')
      el.classList.add(r.ok ? 'made' : 'failed')
      el.querySelector('.tm-new').replaceChildren(r.ok ? h('span', { class: 'pill tm-made' }, icon('check', 10), r.pushed ? t('{tag} · pushed', { tag: r.name }) : r.name) : h('span', { class: 'bad', title: wt(r.error) }, icon('alert', 11), wt(r.error)))
    }
    const good = res.filter((r) => r.ok).length
    toast(good === res.length ? (good === 1 ? t('Tagged {n} repository', { n: good }) : t('Tagged {n} repositories', { n: good })) : t('Tagged {n} of {total}', { n: good, total: res.length }), good === res.length ? 'ok' : 'error')
    okBtn.disabled = true
    clear(okBtn).append(icon('check', 13), t('Done'))
    onDone?.()
  }

  loadPlan()
}

/** Repos overview lives in its own tab; this opens it. */
function reposOverview() {
  if (state.tab === 'repos') return
  store.set('lastTabBeforeRepos', state.tab || 'history')
  setTab('repos')
}
// kept between visits: the tab draws at once from the last answer and refreshes behind it
const rovState = { data: null, at: 0, loading: null, busy: new Map(), filter: '', text: '', sel: new Set(), errors: new Map() }
async function viewRepos() {
  const root = h('div', { class: 'view rov-page' })
  const body = h('div', { class: 'rov' })
  const busy = rovState.busy // path → what runs there now
  let data = rovState.data
  let filter = rovState.filter
  let text = rovState.text
  root.append(
    h('div', { class: 'rov-top' }, h('div', { class: 'rov-heading sr-only' }, h('h2', null, t('Repo Overview')), h('span', { class: 'dim' }, t('Every repository at once'))), h('span', { class: 'grow' })),
    body
  )
  // what a command acts on: the ticked repos, or every one shown when none is ticked
  const targets = () => {
    const all = (rovState.data?.repos || []).filter((r) => !r.error)
    return rovState.sel.size ? all.filter((r) => rovState.sel.has(r.path)) : shownRepos()
  }
  const summary = h('div', { class: 'rov-summary' })
  const fbar = h('div', { class: 'rov-filterbar-wrap' }) // sticky: selection and commands stay in view
  const list = h('div', { class: 'rov-list' })

  viewReloadSet('rov', root, () => load())
  async function load() {
    if (rovState.loading) return rovState.loading
    if (!data) clear(body).append(h('div', { class: 'skeleton-list' }, ...Array.from({ length: 6 }, () => h('div', { class: 'skeleton-row' }, h('span', { class: 'bar' })))))
    rovState.loading = (async () => {
      try {
        const prevCi = new Map((rovState.data?.repos || []).map((r) => [r.path, [r.ci, r.ciUrl]]))
        const fresh = await request('repos.overview', {}, 120000)
        for (const r of fresh.repos) if (prevCi.has(r.path)) [r.ci, r.ciUrl] = prevCi.get(r.path)
        Object.assign(rovState, { data: fresh, at: Date.now() })
      } catch (e) {
        if (!rovState.data && root.isConnected) clear(body).append(h('div', { class: 'empty' }, icon('alert', 28), h('div', null, e.message)))
        else toast(e.message, 'error')
        return
      } finally {
        rovState.loading = null
      }
      if (state.tab === 'repos') renderView({ force: true }) // draws the fresh answer
      loadCi()
    })()
    return rovState.loading
  }
  // CI comes after the rows (it asks GitHub / GitLab), 3 at a time
  async function loadCi() {
    const todo = (rovState.data?.repos || []).filter((r) => !r.error && r.branch) // the latest answer, not this page's copy
    let i = 0
    await Promise.all(
      [0, 1, 2].map(async () => {
        while (i < todo.length && state.tab === 'repos') {
          const r = todo[i++]
          const c = await request('git', { op: 'ciStatus', repo: r.path, args: {} }, 40000).catch(() => null)
          r.ci = c?.state || null
          r.ciUrl = c?.url || null
          paintRow(r)
        }
      })
    )
    if (state.tab === 'repos') document.querySelector('.rov-page')?.dispatchEvent(new Event('rov-summary'))
  }
  async function refreshOne(r) {
    const fresh = await request('repos.overview', {}, 120000).catch(() => null)
    const n = fresh?.repos.find((x) => x.path === r.path)
    if (n) Object.assign(r, n, { ci: r.ci, ciUrl: r.ciUrl })
  }

  // open merge / pull requests across every repo, from the Review & MR list (no extra requests): counts in the one row,
  // zeros hidden, each opens the MR / PR list
  function mrCounts() {
    const d = state.reviews
    const again = () => document.querySelector('.rov-page')?.dispatchEvent(new Event('rov-summary'))
    // round 9o: when they could not be read (offline, signed out), it says so quietly in their place, with Try again
    // round 9t, item 1: what could not be read is a notice of its own, whole, above the list (the other tabs' notice bar)
    const tagged = (cls, el) => (el?.classList.add(...cls.split(' ')), el)
    const unread = (said) => [tagged('rov-mr-unread rov-mr-err', noticeBar(said || (typeof state.rovMrFailed === 'string' ? runtimeWords(wt(state.rovMrFailed)) : null) || (prOnly() ? t('Pull requests could not be loaded') : t('Merge requests could not be loaded')), () => ((state.rovMrFailed = false), loadReviews(true).then(again, () => ((state.rovMrFailed = true), again())))))]
    if (!d) {
      if (state.rovMrFailed) return unread()
      loadReviews().then(() => state.tab === 'repos' && again(), (e) => ((state.rovMrFailed = (typeof e?.message === 'string' && e.message) || true), state.tab === 'repos' && again())) // round 9q, item 7: the same words as the MR tab
      return [h('span', { class: 'rov-count dim' }, h('span', { class: 'spinner sm' }), ' ', t('Merge requests loading'))]
    }
    const open = (d.items || []).filter(isOpenMr)
    // round 9p, item 4: signed out it says so in the same place, with the way to sign in (the MR tab's box)
    const out = !(d.items || []).length && (d.providers || []).find((p) => p.signedIn === false && !p.implied)
    // round 9q, item 7: an http address not yet allowed says that (the real reason), as the MR and Pipelines tabs do
    if (out?.http) return [tagged('rov-mr-http', httpBar(typeof out.http === 'object' ? out.http : { host: out.host }, () => loadReviews(true).then(again, again)))]
    // round 9u, part 5, B: the MR tab's own box, in the same words and with the same ways out (no second wording)
    if (out) return [tagged('rov-mr-out', signInCard(out, { onCheck: () => loadReviews(true).then(again, again) }))]
    if (!open.length && (d.errors || []).length && !(d.items || []).length) return unread(runtimeWords(wt(d.errors[0]))) // round 9q, item 7: the MR tab's words
    // round 9v, part 5, item 3: a count opens exactly what it counted: the MR list with the same rows ("to review" in
    // For me, "opened by me" in By me, the others in Everyone), narrowed by the count's own test until another filter is chosen
    const go = (who, label, fn) => () => ((state.reviewFilter = 'todo'), store.set('rvWho', who), (state.rvOnly = { label, fn }), store.set('reviewsAllRepos', true), setTab('reviews'))
    const item = (label, fn, tone, title, who = 'all') => { const n = open.filter(fn).length; return n ? h('button', { class: `rov-count rov-mr-i ${tone ? 'tone-' + tone : ''}`, title, onClick: go(who, label, (it) => isOpenMr(it) && fn(it)) }, tone && h('span', { class: 'rov-dot' }), h('b', null, String(n)), ' ', label) : null }
    return [
      item(t('to review'), needsMe, 'warn', t('Waiting for your approval'), 'me'),
      item(t('opened by me', { n: open.filter(isMine).length }), isMine, '', t('Your open merge requests'), 'mine'),
      item(t('approved, not merged'), (it) => it.myApproved && !isMine(it), '', t('You approved them; waiting to be merged')),
      item(t('pipeline running'), ciBusy, '', t('Their pipeline is still running')),
      item(t('with conflicts'), (it) => it.conflicts, 'bad', t('Need their conflicts resolved'))
    ]
  }
  // selected repos: what can be done to all of them at once
  const selBarEl = h('div', { class: 'rov-selbar' })
  rovState.bar = selBarEl // this page is the newest
  // rovState.data, not this page's copy: a row drawn again later may still call these
  const shownRepos = () => [...document.querySelectorAll('.rov-row')].map((x) => rovState.data?.repos.find((r) => r.path === x.dataset.path)).filter((r) => r && !r.error)
  // the page on screen, drawn again from what is known (no reading of the repos)
  const redrawPage = () => state.tab === 'repos' && renderView({ force: true })
  function drawSelBar() {
    if (!rovState.data) return
    // the newest page's bar (a row drawn by an earlier copy of the page calls this too)
    const selBar = rovState.bar || selBarEl
    for (const p of [...rovState.sel]) if (!rovState.data.repos.some((r) => r.path === p)) rovState.sel.delete(p)
    const n = rovState.sel.size
    const all = shownRepos()
    const failed = [...rovState.errors.keys()].filter((p) => rovState.data.repos.some((r) => r.path === p)).length
    const cmd = (ic, label, title, fn, cls = '') => h('button', { class: `btn sm ${cls}`, title, onClick: fn }, icon(ic, 12), label)
    const pick = h('input', { type: 'checkbox', class: 'rov-pick rov-pick-all', title: n ? t('Clear the selection') : t('Select every repository shown'), 'aria-label': t('Select all') })
    pick.checked = n > 0 && n >= all.length
    pick.indeterminate = n > 0 && n < all.length
    pick.addEventListener('change', () => (n ? rovState.sel.clear() : all.forEach((r) => rovState.sel.add(r.path)), redrawPage()))
    append(clear(selBar), [
      pick,
      n
        ? [
            h('span', { class: 'rov-sel-n' }, t('{n} selected', { n })),
            cmd('fetch', t('Fetch'), t('Fetch the {n} selected', { n }), () => fetchAll(), 'rov-fetch-sel'),
            cmd('pull', t('Pull…'), t('Pull the selected, where it is safe'), () => pullAll(), 'rov-pull-all'),
            cmd('push', t('Push…'), t('Push the selected, where it is safe'), () => pushAll(), 'rov-push-all'), // round 9o: it asks first, so its label ends in …
            cmd('tag', t('Tag…'), t('Tag the selected, each with its next version'), () => tagManyModal(targets(), () => load()), 'rov-tag-btn'),
            cmd('branch', t('Switch branch…'), t('Switch the selected to one branch'), () => switchAll(), 'rov-switch-all'),
            cmd('plus', t('New branch…'), t('Create the same branch in the selected'), () => newBranchMany(), 'rov-new-branch'),
            h('button', { class: 'btn sm ghost', title: t('Clear the selection'), onClick: () => (rovState.sel.clear(), redrawPage()) }, t('Clear'))
          ]
        : [h('span', { class: 'rov-sel-hint', title: t('Tick repositories to fetch, pull, push, tag or switch them together'), onClick: () => pick.click() }, t('Select all')), h('span', { class: 'grow' }), h('button', { class: 'btn sm rov-fetch-all', title: t('Fetch every repository shown (4 at a time)'), 'aria-label': t('Fetch every repository'), onClick: () => fetchAll() }, icon('fetch', 12), h('span', { class: 'rov-fa-lbl' }, t('Fetch every repository'))), // round 9t, item 1: on the phone its icon, in the room beside Select all
          ],
      failed ? h('button', { class: `btn sm rov-failed ${filter === 'failed' ? 'on' : ''}`, title: t('Show only the repositories whose last command failed'), onClick: () => ((filter = rovState.filter = filter === 'failed' ? '' : 'failed'), draw()) }, icon('alert', 12), t('{n} failed', { n: failed })) : null
    ].flat().filter(Boolean))
  }
  // the summary: one row of counts that filter the list
  function drawSummary() {
    const rs = data.repos
    const branches = new Set(rs.filter((r) => r.branch).map((r) => r.branch))
    const setFilter = (k) => ((filter = filter === k ? '' : k), (rovState.filter = filter), draw())
    const sum = (f) => rs.reduce((n, r) => n + (r[f] || 0), 0)
    const count = (k) => rs.filter(ROV_FILTERS.find(([x]) => x === k)[2]).length
    // one row of counts instead of tiles, a health bar and a merge request box: each count filters the list
    // (pressed again: every repository), zeros are hidden, colour only where something needs action
    const cnt = (k, n, label, tone, title) => (k && !n) ? null : h('button', { class: `rov-count ${tone ? 'tone-' + tone : ''} ${filter === k ? 'on' : ''}`, 'data-k': k || 'all', 'aria-pressed': String(filter === k), title, 'aria-label': title ? `${n} ${label} · ${title}` : null, onClick: () => setFilter(k) }, tone && h('span', { class: 'rov-dot' }), h('b', null, String(n)), ' ', label)
    const mrOwn = mrCounts(), mrNotes = mrOwn.filter((e) => e?.matches?.('.banner, .setup-card')) // round 9u, part 5, B: the sign-in box too, on its own line
    const counts = h(
      'div',
      { class: 'rov-counts', role: 'toolbar', 'aria-label': t('Repo Overview') },
      cnt('', rs.length, rs.length === 1 ? t('repository') : t('repositories'), '', branches.size > 1 ? t('on {n} branches', { n: branches.size }) : t('Show every repository')),
      cnt('attention', count('attention'), count('attention') === 1 ? t('needs attention') : t('need attention'), 'bad', t('Show only these: {label}', { label: t('conflicts or failed CI') })),
      cnt('changes', count('changes'), t('with changes'), '', (sum('changes') === 1 ? t('{n} file changed', { n: 1 }) : t('{n} files changed', { n: sum('changes') }))),
      cnt('behind', count('behind'), t('to pull'), '', (sum('behind') === 1 ? t('{n} commit behind', { n: 1 }) : t('{n} commits behind', { n: sum('behind') }))),
      cnt('ahead', count('ahead'), t('to push'), '', (sum('ahead') === 1 ? t('{n} commit ahead', { n: 1 }) : t('{n} commits ahead', { n: sum('ahead') }))),
      cnt('clean', count('clean'), t('up to date'), 'muted', t('Clean and up to date')),
      // round 8: the separator only stands between two groups (none when the merge request counts are missing)
      ...((mr) => (mr.filter(Boolean).length ? [h('span', { class: 'rov-count-sep', 'aria-hidden': 'true' }), ...mr] : []))(mrOwn.filter((e) => e && !e.matches?.('.banner, .setup-card')))
    )
    const search = h('input', { class: 'rov-search rv-search', type: 'search', placeholder: matchMedia('(max-width: 400px)').matches ? t('Filter…') : t('Filter by name or branch…'), 'aria-label': t('Filter by name or branch…'), value: text }) // round 9t: the short word where the field is narrow
    // round 9m: wide enough for its whole placeholder in every language (Japanese was cut at 1024)
    // round 9q, item 16: one filter field everywhere (the MR list's: a frame with the magnifier, the field inside)
    const rovSearchWrap = h('div', { class: 'rv-search-wrap rov-search-wrap' }, icon('search', 12), search)
    rovSearchWrap.style.minWidth = `${Math.min(340, Math.max(200, 26 + [...search.placeholder].reduce((w, c) => w + (c.codePointAt(0) > 0x2e80 ? 15 : 7.5), 0)))}px`
    search.addEventListener('input', () => ((text = search.value), (rovState.text = text), drawList()))
    const label = ROV_FILTERS.find(([x]) => x === filter)?.[1]
    // round 9k, item 5: the totals behind the counts, on one dim line (zeros left out)
    const totals = [
      sum('changes') && (sum('changes') === 1 ? t('{n} file changed', { n: 1 }) : t('{n} files changed', { n: sum('changes') })),
      sum('behind') && (sum('behind') === 1 ? t('{n} commit to pull', { n: 1 }) : t('{n} commits to pull', { n: sum('behind') })),
      sum('ahead') && (sum('ahead') === 1 ? t('{n} commit to push', { n: 1 }) : t('{n} commits to push', { n: sum('ahead') })),
      branches.size && (branches.size === 1 ? t('{n} branch', { n: 1 }) : t('{n} branches', { n: branches.size }))
    ].filter(Boolean)
    append(clear(summary), [...mrNotes.map((n) => (n.classList.add('rov-notice'), n)), counts]) // round 9n: no totals line; the counts' tooltips and names carry the totals, each row its own
    // round 9s, item 10: below 400 px the counts are one row that scrolls sideways; a fade at the edge says there is more
    const more = () => { const over = counts.scrollWidth > counts.clientWidth + 2; counts.classList.toggle('more-r', over && counts.scrollLeft + counts.clientWidth < counts.scrollWidth - 2); counts.classList.toggle('more-l', over && counts.scrollLeft > 2) }
    counts.addEventListener('scroll', more, { passive: true })
    requestAnimationFrame(more); new ResizeObserver(more).observe(counts)
    append(clear(fbar), [
      h('div', { class: 'rov-filterbar' }, selBarEl, label ? h('button', { class: 'rov-chip on', title: t('Show every repository'), onClick: () => setFilter(filter) }, t('Only {label}', { label }), icon('x', 10)) : null, h('span', { class: 'grow' }), rovSearchWrap)
    ])
    drawSelBar()
  }
  function draw() {
    clear(body)
    drawSummary()
    body.append(summary, fbar, list)
    body.append(
      data.roots?.length
        ? h('div', { class: 'rov-foot dim', title: data.roots.join('\n') }, icon('folder', 12), t('Also listing the repositories inside {folders}', { folders: data.roots.map(shortPath).join('; ') }), ' · ', h('button', { class: 'linkish', onClick: () => scanFolders() }, t('Change…')))
        : h('div', { class: 'rov-foot dim' }, data.servers ? t('Lists the repositories opened in Orca and the ones on your servers. ') : t('Lists the repositories opened in Orca. '), h('button', { class: 'linkish', onClick: () => scanFolders() }, t('Scan a folder')), t(' to add the repositories inside it too.')) // i18n: "[Scan a folder] to add the repos inside it too."
    )
    drawList()
  }
  function drawList() {
    const fn = ROV_FILTERS.find(([k]) => k === filter)?.[2] || (() => true)
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    const rows = data.repos
      .filter(fn)
      .filter((r) => words.every((w) => `${r.name} ${r.branch || ''} ${r.path}`.toLowerCase().includes(w)))
      .sort((a, b) => rovScore(b) - rovScore(a) || a.name.localeCompare(b.name))
    clear(list)
    if (!rows.length) list.append(h('div', { class: 'empty' }, !data.repos.length && icon('check', 24), h('div', null, data.repos.length ? t('Nothing matches') : t('No repositories yet: open some in Orca, or scan a folder')), data.repos.length > 0 && h('div', { class: 'dim' }, t('Clear the filter to see every repository.'))))
    // one branch column for every row: as wide as the longest name shown (140–320 px), so names show
    // in full when there is room and the columns line up
    const longest = Math.max(4, ...rows.map((r) => (r.branch || `detached ${r.oid || ''}`).length))
    const want = Math.max(140, Math.round(longest * 7.6 + 52))
    list.style.setProperty('--rov-bw', `${Math.min(320, want)}px`)
    // round 9v, part 1, point 4: past 320 px when the rows have the room (the name column keeps its 150 px): a long
    // branch is cut only when nothing is left beside it
    if (want > 320) requestAnimationFrame(() => {
      const row = list.querySelector('.rov-row'), cells = row?.querySelector('.rov-cells'), br = cells?.firstElementChild
      if (!row || !br || getComputedStyle(cells).display !== 'grid') return
      // the name column takes what is left (1fr, at least 150 px): what it holds beyond its own words is room to spare
      const nm = row.querySelector('.rov-name'); if (!nm) return
      const need = Math.max(150, ...[...list.querySelectorAll('.rov-row > .rov-name')].map((n) => Math.min(n.scrollWidth, 260)))
      const gap = Math.max(0, Math.floor(nm.getBoundingClientRect().width - need - 4))
      if (gap > 0) list.style.setProperty('--rov-bw', `${Math.min(want, Math.round(br.getBoundingClientRect().width + gap))}px`)
    })
    // round 9v, part 1, point 4: the merge request chip's column as wide as the widest chip needs (ja: 3 件オープン・2 件レビュー…),
    // up to 320 px, the same for every row; it is cut only when the row has no room left
    requestAnimationFrame(() => { if (!list.isConnected) return; const w = Math.max(0, ...[...list.querySelectorAll('.rov-rv .pill')].map((p) => { const was = p.style.maxWidth; p.style.maxWidth = 'none'; const sp = p.querySelector('.ellipsis'); const n = p.getBoundingClientRect().width + (sp ? sp.scrollWidth - sp.clientWidth : 0); p.style.maxWidth = was; return n /* round 9v: the words its ellipsis hides count too */ })); if (w) list.style.setProperty('--rov-rvw', `${Math.min(320, Math.max(180, Math.ceil(w) + 2))}px`) })
    const put = (r) => {
      const row = h('div', { class: 'rov-row', 'data-path': r.path })
      fillRow(row, r)
      list.append(row)
    }
    // grouped like Orca's sidebar (its Project Groups, in their order); the rest under "Other"
    // and a server's repos under that server
    if ((data.grouped || data.servers) && rows.some((r) => r.group)) {
      const groups = new Map()
      for (const r of rows) {
        const k = r.group?.id || ''
        if (!groups.has(k)) groups.set(k, { name: r.group ? r.group.name || t('Project group') : data.grouped ? t('Not in a project group') : t('On this computer'), server: !!r.group?.server, order: r.group ? r.group.order : data.grouped ? 1e9 : -1, rows: [] })
        groups.get(k).rows.push(r)
      }
      for (const g of [...groups.values()].sort((a, b) => a.order - b.order)) {
        // inside a group: Orca's own order, as its sidebar lists them
        g.rows.sort((a, b) => (a.group?.repoOrder ?? 1e9) - (b.group?.repoOrder ?? 1e9) || a.name.localeCompare(b.name))
        // round 9r, item 13: the group counts what the top's "need attention" counts (conflicts, errors, failed CI), in its words
        const grp = h('div', { class: 'rov-grp' }, icon(g.server ? 'server' : 'folder', 12), h('span', { class: 'rov-grp-name' }, g.name), h('span', { class: 'rov-group-n' }, String(g.rows.length)), h('span', { class: 'rov-grp-need' }))
        grp.__rows = g.rows
        paintGroup(grp)
        list.append(grp)
        g.rows.forEach(put)
      }
    } else rows.forEach(put)
  }
  // round 9s, item 1: the top, a group and a row's dot count from one function (rovScore) and are drawn in one step,
  // also when something arrives late (CI states, merge requests): a group's count is never left from before
  function paintGroup(grp) {
    const need = grp.__rows.filter((r) => rovScore(r) >= 3).length
    const el = grp.querySelector('.rov-grp-need')
    const said = need ? (need === 1 ? t('{n} needs attention', { n: need }) : t('{n} need attention', { n: need })) : ''
    if (el.textContent !== said) el.textContent = said
    el.hidden = !need
  }
  function paintCounts() {
    if (!root.isConnected || !data) return
    for (const grp of root.querySelectorAll('.rov-grp')) if (grp.__rows) paintGroup(grp)
    drawSummary()
  }
  function paintRow(r, alone = true) {
    // the row on screen now (the tab may have been drawn again since this one was built)
    const row = [...document.querySelectorAll('.rov-row')].find((x) => x.dataset?.path === r.path)
    if (row) fillRow(row, r)
    // the live page counts (this closure may belong to a page drawn over since: its root is gone, its data an older copy)
    if (alone) document.querySelector('.rov-page')?.dispatchEvent(new Event('rov-counts'))
  }
  function paintAll() {
    for (const r of data?.repos || []) paintRow(r, false)
    paintCounts()
  }
  function fillRow(row, r) {
    const doing = busy.get(r.path)
    const here = state.repo && sameRepoPath(state.repo, r.toplevel || r.path)
    const tone = r.error || r.conflicts || r.state || r.ci === 'failed' ? 'bad' : r.behind || r.changes || r.ahead ? 'warn' : 'ok'
    const reviews = rovReviews(r)
    row.classList.toggle('busy', !!doing)
    const failure = rovState.errors.get(r.path)
    row.classList.toggle('failed', !!failure)
    const pick = h('input', { type: 'checkbox', class: 'rov-pick', 'aria-label': t('Select {name}', { name: r.name }), checked: rovState.sel.has(r.path), disabled: !!r.error })
    pick.addEventListener('change', () => (pick.checked ? rovState.sel.add(r.path) : rovState.sel.delete(r.path), row.classList.toggle('sel', pick.checked), drawSelBar()))
    row.classList.toggle('sel', rovState.sel.has(r.path))
    clear(row).append(
      // round 9, item 3: the box sits in a label so a finger has 40 x 40 to hit (the label only stops the row opening)
      h('label', { class: 'rov-pick-hit', onClick: (e) => e.stopPropagation() }, pick),
      h('span', { class: `rov-dot ${tone}`, title: tone === 'ok' ? t('Clean and up to date') : tone === 'bad' ? t('Needs fixing') : t('Something to do') }),
      h(
        'div',
        { class: 'rov-name', title: r.path },
        h(
          'div',
          { class: 'rov-title' },
          h('span', { class: 'ellipsis' }, r.name),
          here && h('span', { class: 'pill' }, t('open here')),
          r.source === 'scan' && h('span', { class: 'pill', title: t('Found by scanning a folder; not opened in Orca') }, t('scanned'))
        ),
        failure
          ? h('div', { class: 'rov-fail', title: failure.message }, icon('alert', 11), h('span', { class: 'ellipsis' }, t('{op} failed: {error}', { op: { fetch: t('Fetch'), pull: t('Pull'), push: t('Push'), checkout: t('Switch'), branchCreate: t('New branch') }[failure.op] || t('Last command'), error: failure.message })))
          : h('div', { class: 'rov-path dim mono ellipsis' }, shortPath(r.host ? r.path.replace(/^ssh:\/\/[^/]+/, '') : r.path))
      ),
      r.error
        ? h('span', { class: 'rov-err', title: wt(r.error) }, icon('alert', 12), h('span', { class: 'ellipsis' }, wt(r.error)))
        : h(
            'div',
            { class: 'rov-cells' },
            h('button', { class: 'rov-branch', title: t('Switch branch'), disabled: !!doing, onClick: (e) => switchMenu(e.currentTarget, r) }, icon('branch', 11), h('span', { class: 'ellipsis' }, r.branch || t('detached {oid}', { oid: r.oid })), icon('down', 10)),
            h(
              'span',
              { class: 'rov-sync', title: r.upstream ? t('Compared with {upstream}', { upstream: r.upstream }) : t('This branch has no upstream') },
              r.ahead ? h('span', { class: 'up' }, `↑${r.ahead}`) : null,
              r.behind ? h('span', { class: 'down' }, `↓${r.behind}`) : null,
              !r.ahead && !r.behind ? h('span', { class: 'dim rov-sync-w' }, r.upstream ? t('up to date') : t('not published')) : null
            ),
            h(
              'span',
              { class: `rov-changes ${r.changes ? 'has' : ''}` },
              r.conflicts ? h('span', { class: 'bad' }, r.conflicts > 1 ? t('{n} conflicts', { n: r.conflicts }) : t('{n} conflict', { n: r.conflicts })) : r.changes ? t('{n} changed', { n: r.changes }) : h('span', { class: 'dim' }, t('clean')),
              r.state ? h('span', { class: 'pill rv-conflict', title: t('A {op} is in progress', { op: opWord(r.state) }) }, opWord(r.state)) : null
            ),
            h('span', { class: 'rov-tagcol' }, r.tag ? h('button', { class: 'rov-tag', title: r.tagAt ? t('Latest tag {tag} ({when}). Click to tag again', { tag: r.tag, when: ago(r.tagAt) }) : t('Latest tag {tag}. Click to tag again', { tag: r.tag }), onClick: () => tagManyModal([r], () => load()) }, h('span', { class: 'ref tag' }, icon('tag', 10), h('span', { class: 'ref-t' }, r.tag))) : h('span', { class: 'dim' }, t('no tags'))), // round 9t, part 5, D: the graph's tag chip in a button that is a whole target on touch
            h('span', { class: 'rov-ci' }, r.ci ? h('button', { class: `ci ci-${r.ci}`, title: r.ciUrl ? t('Open the pipeline') : t('CI {state}', { state: ciWord(r.ci) }), onClick: () => r.ciUrl && openLink(r.ciUrl) }, ciIcon(r.ci), ciLabel(r.ci)) : null),
            h(
              'span',
              { class: 'rov-rv' },
              // its open merge requests, and how many wait for me; a click shows them
              reviews.length
                ? h('button', { class: `pill ${reviews.some(needsMe) ? 'rv-new' : 'rov-mr-open'}`, title: reviews.map((it) => `${mrRef(it)} ${it.title}`).join('\n'), onClick: () => openRepo(r, 'reviews') }, icon('pr', 10), h('span', { class: 'ellipsis' }, `${t('{n} open', { n: reviews.length })}${reviews.some(needsMe) ? ` · ${t('{n} to review', { n: reviews.filter(needsMe).length })}` : ''}`))
                : null
            )
          ),
      h(
        'div',
        { class: 'rov-actions' },
        doing
          ? h('span', { class: 'rov-doing dim' }, h('span', { class: 'spinner sm' }), doing)
          : [
              !r.error && iconBtn('fetch', t('Fetch {name}', { name: r.name }), () => act(r, 'fetch'), { class: 'icon-btn rov-fetch' }),
              !r.error && iconBtn('tag', t('Tag {name}: its next version', { name: r.name }), () => tagManyModal([r], () => load()), { class: 'icon-btn rov-tag-one' }),
              !r.error && r.behind > 0 ? h('button', { class: 'btn sm rov-pull', title: r.behind > 1 ? t('Pull {n} commits into {branch}', { n: r.behind, branch: r.branch }) : t('Pull {n} commit into {branch}', { n: r.behind, branch: r.branch }), onClick: () => act(r, 'pull') }, icon('pull', 12), t('Pull')) : null,
              h('button', { class: 'btn sm rov-open', title: t('Open {name} in Git Control', { name: r.name }), onClick: () => openRepo(r) }, t('Open')),
              iconBtn('more', t('More for {name}', { name: r.name }), (e) => rowMenu(e.currentTarget, r), { class: 'icon-btn rov-row-more' })
            ]
      )
    )
  }
  function rowMenu(anchor, r) {
    menu(anchor, [
      { label: t('Merge requests'), icon: 'pr', onClick: () => openRepo(r, 'reviews') },
      { label: t('Pipelines'), icon: 'pipeline', onClick: () => openRepo(r, 'pipelines') },
      { label: t('Commit tab'), icon: 'commit', onClick: () => openRepo(r, 'changes') },
      '-',
      !r.error && r.ahead > 0 ? { label: r.ahead > 1 ? t('Push {n} commits', { n: r.ahead }) : t('Push {n} commit', { n: r.ahead }), icon: 'push', onClick: () => act(r, 'push') } : null,
      { label: t('Copy path'), icon: 'copy', onClick: () => navigator.clipboard?.writeText(r.path).then(() => toast(t('Path copied')), () => toast(r.path)) }
    ].filter(Boolean))
  }
  // the branches of every repo: name → { local, remote }, each repo → the name Git lists it by
  async function branchMap(rs) {
    const map = new Map()
    const add = (name, kind, r, listed) => {
      if (!map.has(name)) map.set(name, { local: new Map(), remote: new Map() })
      map.get(name)[kind].set(r.path, listed)
    }
    let i = 0
    await Promise.all(
      [0, 1, 2, 3].map(async () => {
        while (i < rs.length) {
          const r = rs[i++]
          const refs = await request('git', { op: 'refs', repo: r.path, args: {} }).catch(() => null)
          for (const b of refs?.local || []) add(b.branch || b.name, 'local', r, b.name)
          for (const b of refs?.remote || []) if (/^origin\//.test(b.branch || b.name)) add((b.branch || b.name).slice(7), 'remote', r, b.name)
        }
      })
    )
    return map
  }
  async function switchAll() {
    const rs = targets()
    toast(t('Reading the branches of every repository…'))
    const map = await branchMap(rs)
    // branches found in two repos or more first: those are the ones worth switching together
    const names = [...map.entries()]
      .map(([n, v]) => [n, new Set([...v.local.keys(), ...v.remote.keys()]).size])
      .filter(([, c]) => c > 0)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    if (!names.length) return toast(t('No branches found'))
    const res = await dialog({
      title: t('Switch all to a branch'),
      message: t('Every repository that has this branch (here or on origin) switches to it. The others stay where they are.'),
      fields: [{ key: 'name', label: t('Branch'), type: 'select', value: names[0][0], options: names.slice(0, 200).map(([n, c]) => [n, c > 1 ? t('{branch}  ({n} repositories)', { branch: n, n: c }) : t('{branch}  ({n} repository)', { branch: n, n: c })]) }],
      ok: t('Next'),
      stack: true
    })
    if (!res?.name) return
    const name = res.name
    const v = map.get(name)
    const on = rs.filter((r) => r.branch === name)
    const go = rs.filter((r) => r.branch !== name && (v.local.has(r.path) || v.remote.has(r.path)))
    const none = rs.filter((r) => !v.local.has(r.path) && !v.remote.has(r.path))
    if (!go.length) return toast(on.length ? t('Every repository that has {branch} is already on it', { branch: name }) : t('No repository has {branch}', { branch: name }))
    const msg = [
      `${t('Switch to {branch}:', { branch: name })}\n${go.map((r) => `  • ${r.name} (${v.local.has(r.path) ? t('from {branch}', { branch: r.branch || t('detached') }) : t('from {branch}, new from origin', { branch: r.branch || t('detached') })})${r.changes ? ` · ${r.changes > 1 ? t('{n} uncommitted changes kept when they do not clash', { n: r.changes }) : t('{n} uncommitted change kept when they do not clash', { n: r.changes })}` : ''}`).join('\n')}`,
      on.length ? `\n${t('Already on it: {repos}', { repos: on.map((r) => r.name).join(', ') })}` : '',
      none.length ? `\n${t('No such branch, left as they are: {repos}', { repos: none.map((r) => r.name).join(', ') })}` : ''
    ].join('\n')
    if (!(await confirmBox(t('Switch {repos} to {branch}?', { repos: plural(go.length), branch: name }), msg, t('Switch')))) return
    const errs = await runEach(go, (r) => act(r, 'checkout', v.local.has(r.path) ? { ref: name } : { ref: v.remote.get(r.path), track: true }, true))
    errs.length ? toast(`${t('Switched {n} of {total}', { n: go.length - errs.length, total: go.length })}\n${errs.join('\n')}`, 'error') : toast(t('{repos} now on {branch}', { repos: plural(go.length), branch: name }))
  }
  async function newBranchMany() {
    const rs = targets()
    const shown = new Set([...list.children].map((x) => x.dataset?.path).filter(Boolean))
    const res = await dialog({
      title: t('New branch in several repositories'),
      message: t('Creates the branch from the commit each repository is on now.'),
      fields: [
        { key: 'name', label: t('Branch name'), value: '', placeholder: 'feature/new-thing' },
        { key: 'checkout', label: t('Checkout the new branch'), type: 'check', value: true },
        ...rs.map((r, i) => ({ key: `r${i}`, label: t('{name}  (on {branch})', { name: r.name, branch: r.branch || t('detached') }), type: 'check', value: shown.has(r.path) }))
      ],
      ok: t('Create'),
      stack: true
    })
    const name = res?.name?.trim()
    if (!name) return
    const pick = rs.filter((r, i) => res[`r${i}`])
    if (!pick.length) return toast(t('No repository picked'))
    const errs = await runEach(pick, (r) => act(r, 'branchCreate', { name, checkout: !!res.checkout }, true))
    errs.length ? toast(`${t('Created {branch} in {n} of {total}', { branch: name, n: pick.length - errs.length, total: pick.length })}\n${errs.join('\n')}`, 'error') : toast(t('Created {branch} in {repos}', { branch: name, repos: plural(pick.length) }))
  }
  async function pushAll() {
    const ahead = targets().filter((r) => r.ahead > 0)
    if (!ahead.length) return toast(t('Nothing to push: no repository has commits waiting'))
    const why = (r) => (r.behind ? (r.behind > 1 ? t('gone its own way: {n} commits to pull first', { n: r.behind }) : t('gone its own way: {n} commit to pull first', { n: r.behind })) : r.state || r.conflicts ? t('a merge or rebase is in progress') : !r.branch ? t('not on a branch') : '')
    const safe = ahead.filter((r) => !why(r))
    const skip = ahead.filter((r) => why(r))
    const msg = [
      safe.length ? `${t('Push:')}\n${safe.map((r) => `  • ${r.name} (${r.branch}) ↑${r.ahead}`).join('\n')}` : t('No repository can be pushed safely.'),
      skip.length ? `\n${t('Skipped (open them to sort it out):')}\n${skip.map((r) => `  • ${r.name}: ${why(r)}`).join('\n')}` : ''
    ].join('\n')
    if (!safe.length) return confirmBox(t('Push all'), msg, t('OK'))
    if (!(await confirmBox(t('Push {repos}?', { repos: plural(safe.length) }), msg, t('Push')))) return
    const errs = await runMany(safe, 'push')
    errs.length ? toast(`${t('Pushed {n} of {total}', { n: safe.length - errs.length, total: safe.length })}\n${errs.join('\n')}`, 'error') : toast(t('Pushed {repos}', { repos: plural(safe.length) }))
  }
  async function runEach(rs, fn) {
    let i = 0
    const errs = []
    await Promise.all(
      [0, 1, 2, 3].map(async () => {
        while (i < rs.length) {
          const r = rs[i++]
          const e = await fn(r)
          if (e) errs.push(`${r.name}: ${e}`)
        }
      })
    )
    return errs
  }
  async function act(r, op, args = {}, quiet = false) {
    busy.set(r.path, { fetch: t('Fetching…'), pull: t('Pulling…'), push: t('Pushing…'), checkout: t('Switching…'), branchCreate: t('Creating…') }[op])
    paintRow(r)
    let err = null
    try {
      // one slow or unreachable remote must not hold the others: fetch gives up after 45 s
      await request('git', { op, repo: r.path, args: op === 'pull' ? { ffOnly: true, ...args } : op === 'fetch' ? { timeout: 45, ...args } : args }, 180000)
    } catch (e) {
      err = e.message
    }
    busy.delete(r.path)
    if (err) rovState.errors.set(r.path, { op, message: String(err).split('\n')[0] })
    else rovState.errors.delete(r.path)
    await refreshOne(r)
    if (!err && op === 'push' && state.repo && sameRepoPath(r.path, state.repo)) loadBranchMr({ force: true })
    if (!root.isConnected) return err
    paintRow(r)
    drawSummary()
    drawSelBar()
    if (!quiet) err ? toast(`${r.name}: ${err}`, 'error') : toast(`${r.name}: ${{ fetch: t('fetched'), pull: t('pulled'), push: t('pushed'), branchCreate: t('created {branch}', { branch: args.name }), checkout: t('now on {branch}', { branch: r.branch }) }[op]}`)
    return err
  }
  async function runMany(rs, op) {
    let i = 0
    const errs = []
    await Promise.all(
      [0, 1, 2, 3].map(async () => {
        while (i < rs.length) {
          const r = rs[i++]
          const e = await act(r, op, {}, true)
          if (e) errs.push(`${r.name}: ${e}`)
        }
      })
    )
    return errs
  }
  const plural = (n) => (n === 1 ? t('{n} repository', { n }) : t('{n} repositories', { n }))
  async function fetchAll() {
    const rs = targets().filter((r) => !busy.has(r.path))
    const errs = await runMany(rs, 'fetch')
    errs.length ? toast(`${t('Fetched {n} of {total}', { n: rs.length - errs.length, total: rs.length })}\n${errs.join('\n')}`, 'error') : toast(t('Fetched {repos}', { repos: plural(rs.length) }))
  }
  async function pullAll() {
    const behind = targets().filter((r) => r.behind > 0)
    if (!behind.length) return toast(t('Nothing to pull: no repository is behind (Fetch all first to check)'))
    const why = (r) =>
      r.conflicts || r.state ? t('a merge or rebase is in progress') : r.changes ? (r.changes > 1 ? t('{n} uncommitted changes', { n: r.changes }) : t('{n} uncommitted change', { n: r.changes })) : r.ahead ? (r.ahead > 1 ? t('gone its own way: {n} local commits not pushed', { n: r.ahead }) : t('gone its own way: {n} local commit not pushed', { n: r.ahead })) : !r.branch ? t('not on a branch') : ''
    const safe = behind.filter((r) => !why(r))
    const skip = behind.filter((r) => why(r))
    const msg = [
      safe.length ? `${t('Pull, fast-forward only:')}\n${safe.map((r) => `  • ${r.name} (${r.branch}) ↓${r.behind}`).join('\n')}` : t('No repository can be pulled safely.'),
      skip.length ? `\n${t('Skipped (open them to pull by hand):')}\n${skip.map((r) => `  • ${r.name}: ${why(r)}`).join('\n')}` : ''
    ].join('\n')
    if (!safe.length) return confirmBox(t('Pull all'), msg, t('OK'))
    if (!(await confirmBox(t('Pull {repos}?', { repos: plural(safe.length) }), msg, t('Pull')))) return
    const errs = await runMany(safe, 'pull')
    errs.length ? toast(`${t('Pulled {n} of {total}', { n: safe.length - errs.length, total: safe.length })}\n${errs.join('\n')}`, 'error') : toast(t('Pulled {repos}', { repos: plural(safe.length) }))
  }
  async function switchMenu(anchor, r) {
    let refs
    try {
      refs = await request('git', { op: 'refs', repo: r.path, args: {} })
    } catch (e) {
      return toast(e.message, 'error')
    }
    const locals = refs.local.filter((b) => !b.current).slice(0, 30)
    menu(
      anchor,
      [
        { header: t('Switch {name} to', { name: r.name }) },
        ...locals.map((b) => ({ label: b.name, icon: 'branch', hint: b.behind ? `↓${b.behind}` : '', onClick: () => doSwitch(r, b.name) })),
        !locals.length && { label: t('No other local branch'), disabled: true },
        '-',
        { label: t('Open in Git Control (remote branches, new branch)'), icon: 'open', onClick: () => openRepo(r) }
      ].filter(Boolean)
    )
  }
  async function doSwitch(r, name) {
    if (r.changes && !(await confirmBox(t('Switch {name} to {branch}?', { name: r.name, branch: name }), r.changes > 1 ? t('{name} has {n} uncommitted changes. Git keeps them when they do not clash with {branch}; otherwise it stops and changes nothing.', { name: r.name, n: r.changes, branch: name }) : t('{name} has {n} uncommitted change. Git keeps them when they do not clash with {branch}; otherwise it stops and changes nothing.', { name: r.name, n: r.changes, branch: name }), t('Switch')))) return
    act(r, 'checkout', { ref: name })
  }
  /** Open that repo in Git Control, on a tab (its merge requests, pipelines…) when asked. */
  function openRepo(r, tab) {
    pinRepo(r.toplevel || r.path, tab || 'history')
  }
  async function scanFolders() {
    const res = await dialog({
      title: t('Scan folders for repositories'),
      message: t('Repo Overview also lists the Git repositories inside these folders (up to two levels deep), for repositories not opened in Orca. Separate folders with ;'),
      fields: [{ key: 'folders', label: t('Folders'), value: (data?.roots || []).join('; '), placeholder: 'C:\\work\\project' }],
      ok: t('Save'),
      stack: true
    })
    if (!res) return
    try {
      await request('repos.setScan', { folders: res.folders || '' })
    } catch (e) {
      return toast(e.message, 'error')
    }
    load()
  }
  root.addEventListener('rov-summary', () => data && paintAll())
  root.addEventListener('rov-counts', () => data && paintCounts())
  if (data) draw()
  if (!data || Date.now() - rovState.at > 30000) load() // stale: read again behind what is shown
  return root
}

/* ---------- servers: SSH hosts whose projects the repository menu lists ---------- */
let serverPoll = null
/** Ask the worker which projects the servers have; while a server is still being searched, ask again. */
async function loadServerRepos({ refresh = false } = {}) {
  clearTimeout(serverPoll)
  try {
    const r = await request('servers.repos', { refresh }, refresh ? 60_000 : 30_000)
    state.servers = r.servers || []
    state.serverRepos = r.repos || []
    state.serversAt = Date.now()
  } catch (e) {
    state.serversAt = Date.now()
    if (refresh) toast(e.message, 'error')
  }
  if (state.servers.some((x) => x.scanning)) serverPoll = setTimeout(() => loadServerRepos().then(() => document.querySelector('.servers-sheet') && renderServers()), 3000)
  return state.servers
}
function serversHint() {
  const shown = state.servers.filter((x) => !x.hidden)
  const bad = shown.filter((x) => x.error).length
  return bad ? t('{n} unreachable', { n: bad }) : shown.length ? `${shown.length}` : ''
}
function openServers() {
  openSheet(t('Servers'), h('div', { class: 'servers-sheet' }), [
    h('button', { class: 'btn sm', title: t('Look for projects on every server again'), onClick: async () => (await loadServerRepos({ refresh: true }), renderServers()) }, icon('refresh', 13), h('span', null, t('Search again'))), // round 9v, part 4, W-5: one word for both
    h('button', { class: 'btn sm primary srv-add-head', onClick: addServer }, icon('plus', 13), h('span', null, t('Add server')))
  ])
  renderServers()
  loadServerRepos().then(renderServers)
}
function renderServers() {
  const root = document.querySelector('.servers-sheet')
  if (!root) return
  const intro = h('p', { class: 'servers-intro' }, t('Projects on these servers show up in the repository menu.'))
  // round 9t, part 4, item 1: one Add server: the empty state's while there is no server, the head's once there is one (Rescan too)
  for (const b of document.querySelectorAll('.srv-add-head')) b.hidden = !state.servers.length
  for (const b of [...document.querySelectorAll('.sheet-head button, .sheet .sheet-actions button')].filter((x) => /Rescan|Search again|\u21bb/.test(x.textContent) || x.title === t('Look for projects on every server again'))) b.hidden = !state.servers.length
  if (!state.servers.length)
    return clear(root).append(intro, h('div', { class: 'empty' }, icon('server', 28), h('div', null, t('No servers yet')), h('div', { class: 'empty-actions' }, h('button', { class: 'btn primary', onClick: addServer }, icon('plus', 13), h('span', null, t('Add server'))))))
  const row = (x) => {
    const status = x.scanning
      ? h('span', { class: 'pill' }, t('Searching…'))
      : x.error
        ? h('span', { class: 'pill server-bad' }, t("Can't connect"))
        : x.hidden
          ? h('span', { class: 'pill' }, t('Hidden'))
          : x.repoCount != null
            ? h('span', { class: 'pill on' }, x.repoCount === 1 ? t('{n} project', { n: x.repoCount }) : t('{n} projects', { n: x.repoCount }))
            : h('span', { class: 'pill' }, t('Not searched'))
    const rescan = async () => {
      await request('servers.update', { id: x.id, roots: x.roots })
      await loadServerRepos({ refresh: true })
      renderServers()
    }
    const more = (anchor) =>
      menu(anchor, [
        { label: t('Search again'), icon: 'refresh', onClick: rescan },
        { label: t('Folders to search…'), icon: 'folder', hint: x.roots.join('; '), onClick: () => editServerRoots(x) },
        {
          label: x.hidden ? t('Show in the menu') : t('Hide from the menu'),
          icon: x.hidden ? 'eye' : 'eyeOff',
          onClick: async () => {
            state.servers = await request('servers.update', { id: x.id, hidden: !x.hidden })
            await loadServerRepos()
            renderServers()
          }
        },
        x.source === 'manual' ? '-' : null,
        x.source === 'manual'
          ? {
              label: t('Remove'),
              icon: 'trash',
              danger: true,
              onClick: async () => {
                if (!(await confirmBox(t('Remove {name}?', { name: x.label }), t('Its projects leave the repository menu. Nothing on the server changes.'), t('Remove'), true))) return
                const at = state.servers.findIndex((s) => s.id === x.id)
                state.servers = await request('servers.remove', { id: x.id })
                await loadServerRepos()
                renderServers()
                // round 9u, item 6: focus stays in the list: the next server's More button, or the empty list's Add server
                const sheet = document.querySelector('.servers-sheet')
                const mores = sheet ? [...sheet.querySelectorAll('.server-more')] : []
                ;(mores[Math.min(Math.max(at, 0), mores.length - 1)] || sheet?.querySelector('.empty-actions button'))?.focus()
              }
            }
          : null
      ])
    const fix =
      x.error &&
      !x.scanning &&
      h('div', { class: 'server-error' }, h('div', { class: 'server-error-text' }, wt(x.error)), h('div', { class: 'row server-error-actions' }, h('button', { class: 'btn sm', onClick: rescan }, icon('refresh', 13), h('span', null, t('Try again')))))
    return h(
      'div',
      { class: `server-row${x.hidden ? ' hidden-server' : ''}`, title: x.orcaName ? t('{name} (in Orca: {orca})', { name: x.label, orca: x.orcaName }) : x.label },
      h('div', { class: 'row' }, icon('server', 16), h('div', { class: 'grow server-name' }, x.label), status, iconBtn('more', t('More for {name}', { name: x.label }), (e) => more(e.currentTarget), { class: 'icon-btn server-more' })),
      fix
    )
  }
  clear(root).append(intro, ...state.servers.map(row))
}
async function addServer() {
  const aliases = await request('servers.sshAliases', {}).catch(() => [])
  const r = await dialog({
    title: t('Add a server'),
    message: t('Its Git projects will show up in the repository menu.'),
    stack: true,
    fields: [{ key: 'dest', label: t('Server'), placeholder: 'my-server', suggestions: aliases.map((a) => ({ value: a.name, detail: a.detail, disabled: a.added, badge: a.added ? t('Added') : '' })) }],
    ok: t('Add')
  })
  if (!r?.dest?.trim()) return
  toast(t('Connecting to {server}…', { server: r.dest.trim() }))
  try {
    const res = await request('servers.add', { dest: r.dest.trim() }, 90_000)
    toast(res.error ? t('Added {server}, but searching it failed: {error}', { server: res.id, error: res.error }) : res.repoCount === 1 ? t('{n} project found on {server}', { n: res.repoCount, server: res.id }) : t('{n} projects found on {server}', { n: res.repoCount, server: res.id }), res.error ? 'error' : 'ok')
  } catch (e) {
    await dialog({ title: t('Could not add the server'), message: e.message, cancel: null, stack: true })
    return
  }
  await loadServerRepos()
  renderServers()
}
async function editServerRoots(x) {
  const r = await dialog({
    title: t('Folders to search on {server}', { server: x.label }),
    stack: true,
    fields: [{ key: 'roots', label: t('Folders'), value: x.roots.join('; '), hint: t('Separate folders with ; (~ is your home folder there). Searched 4 levels deep.') }],
    ok: t('Search')
  })
  if (!r) return
  try {
    state.servers = await request('servers.update', { id: x.id, roots: r.roots })
  } catch (e) {
    return toast(e.message, 'error')
  }
  renderServers()
  await loadServerRepos({ refresh: true })
  renderServers()
}

/** The server a repository is on, as a badge beside its name in the header: it never truncates (the name does). */
function renderHostBadge() {
  const el = $('#repoHost')
  if (!el) return
  const where = hostOf(state.repo)
  el.hidden = !where
  if (!where) return clear(el)
  clear(el).append(icon('server', 12), h('span', null, where))
  el.title = t('On {server}: git runs on that server', { server: where })
}

/* =========================================================================
   header
   ========================================================================= */
function renderHeader() {
  const st = state.status
  // Drafts and sheets survive a missed focus check, but their actions need live status too.
  const draft = $('#main .view[data-editing]')
  if (draft) draft.inert = !st
  // Keep the sheet itself hit-testable so a press inside cannot dismiss it as an outside click.
  for (const { el } of state.sheets) {
    for (const child of el.children) child.inert = !st
  }
  // on a server: its icon, so it is clear that actions run on another machine
  clear($('#repoIcon')).append(icon(hostOf(state.repo) ? 'server' : state.pinned ? 'folder' : 'worktree', 14))
  $('#repoName').textContent = state.repo ? (state.folder ? `${basename(state.folder.path)} › ` : '') + basename(st?.toplevel || state.repo) : t('No repository')
  renderHostBadge()
  $('#repoBtn').title = state.repo || t('Choose a repository')
  clear($('#repoCaret')).append(icon('down', 12))
  const side = $('#sideToggle')
  if (side && !side.querySelector('svg')) clear(side).append(icon('menu', 16))
  // round 9u, part 2: the static title and name of index.html / tab.html, in the panel's language
  if (side) { side.title = t('Branches'); side.setAttribute('aria-label', t('Show branches')) }

  const tbKeep = $('#toolbar')?.scrollLeft || 0 // a toolbar scrolled by hand stays where it was
  const tb = clear($('#toolbar'))
  const dis = !state.repo || !st
  // An empty repository (no commit yet): only what can work is offered; Pull, Push, Stash and Undo need a commit.
  const unborn = !!st && !st.oid && !!st.branch
  const whyDis = !state.repo ? t('Open a repository first') : !st ? t('The repository is still being read') : null
  // round 9r, item 18: said only when true; an orphan branch of a repository with commits has no commits of its own
  const whyUnborn = whyDis || (unborn ? (st.unborn?.repoCommits ? t('This branch has no commits yet') : t('The repository has no commits yet')) : null)
  // Pull needs something to pull from, not a commit: a repository cloned while empty pulls a colleague's first commit
  const pullDis = dis || (unborn && !st.upstream) || (st?.files || []).some((f) => f.conflict) || !!st?.noRemote
  const unm = unmergedWhy(st)
  const nor = noRemoteWhy(st)
  const whyPull = whyDis || unm || nor || (pullDis ? t('This branch has no upstream to pull from') : null)
  document.body.classList.toggle('unborn', unborn)
  // In the full tab the main actions carry a label, like a toolbar; in the narrow panel icons only.
  const phoneLbl = (b, text) => (b.append(h('span', { class: 'tb-label tb-phone' }, text)), b) // only phones show it
  const lbl = (b, text) => (b.append(h('span', { class: 'tb-label' }, text)), b) // narrow screens hide it, except on a button with work waiting
  // Pull/Push carry how many commits wait (↓ to pull, ↑ to push) and stand out while any do.
  const diverged = st?.ahead > 0 && st?.behind > 0
  const counted = (b, n, title) => {
    if (n > 0) {
      const up = (b.getAttribute('aria-label') || b.title) === t('Push')
      b.append(h('span', { class: `tb-count ${up ? 'ab-up' : 'ab-down'}`, title: diverged ? t('{title}. The branch and its remote have gone separate ways: pull before pushing', { title }) : title }, h('span', { class: 'tb-arrow' }, up ? '↑' : '↓'), String(n)))
      b.classList.add('tb-hot')
      if (diverged) b.classList.add('diverged')
    }
    return b
  }
  const st0 = st || {}
  const sep = () => IN_TAB && h('span', { class: 'tb-sep' })
  append(tb, [
    lbl(iconBtn('fetch', t('Fetch all (prune)'), () => run('fetch', {}, { success: t('Fetched') }), { disabled: dis || !!nor, why: whyDis || nor }), t('Fetch')),
    counted(lbl(iconBtn('pull', t('Pull'), (e) => pullMenu(e.currentTarget), { disabled: pullDis, why: whyPull }), t('Pull')), st0.behind, st0.behind > 1 ? t('Pull: {n} commits on {upstream}', { n: st0.behind, upstream: st0.upstream || t('the remote') }) : t('Pull: {n} commit on {upstream}', { n: st0.behind, upstream: st0.upstream || t('the remote') })),
    counted(lbl(iconBtn('push', t('Push'), (e) => (nor ? askRemote() : pushMenu(e.currentTarget)), { disabled: dis || unborn, why: whyUnborn || (nor ? t('Add a remote…') : null) }), t('Push')), st0.ahead, st0.ahead > 1 ? t('Push: {n} commits not on {upstream} yet', { n: st0.ahead, upstream: st0.upstream || t('the remote') }) : t('Push: {n} commit not on {upstream} yet', { n: st0.ahead, upstream: st0.upstream || t('the remote') })),
    sep(),
    lbl(iconBtn('stash', t('Stash changes'), () => run('stashSave', { untracked: true }, { success: t('Stashed') }), { disabled: dis || unborn || !st0.files?.length || !!unm, why: whyUnborn || unm || t('No changes to stash') }), t('Stash')),
    sep(),
    phoneLbl(iconBtn('refresh', t('Refresh'), () => manualRefresh(), { disabled: !state.repo && !state.followPreview && state.tab !== 'repos' }), t('Refresh')),
    phoneLbl(iconBtn('undo', t('Undo the last action (commit, reset, merge, rebase…)'), undoLast, { disabled: dis || unborn, why: whyUnborn }), t('Undo')),
    // round 9, item 2: Commands and Language take one tap at every width and in the side panel, as on main
    iconBtn('search', t('Commands ({key})', { key: MOD + '.' }), () => commandPalette(), { disabled: dis, why: whyDis, class: 'icon-btn tb-cmds' }),
    !IN_TAB && iconBtn('expand', t('Open Git Control in a full tab'), openTab, { disabled: dis, why: whyDis }),
    langPicker(),
  ])
  const ops = { [t('Fetch all (prune)')]: 'fetch', [t('Pull')]: 'pull', [t('Push')]: 'push', [t('Stash changes')]: 'stash', [t('Refresh')]: 'refresh', [t('Undo the last action (commit, reset, merge, rebase…)')]: 'undo' }
  for (const b of tb.querySelectorAll('button')) { const k = b.getAttribute('aria-label') || b.title; if (ops[k]) b.dataset.op = ops[k] } // round 9o: a disabled button's title carries its reason too
  paintWorking()

  // round 9b, item 3: the branch button is updated in place (never drawn again), so a keyboard user who switched
  // branches keeps the focus on it; while the refs load it is aria-disabled (a disabled button would drop the focus)
  const blEl = $('#branchLine')
  let chip = blEl.querySelector(':scope > .branch-chip')
  for (const c of [...blEl.children]) if (c !== chip) c.remove()
  const bl = blEl
  if (!st) { if (chip && document.activeElement === chip) chipWait(chip, true); else chip?.remove(); return } // a focused one waits for the status in place
  const chipName = st.branch || t('detached @ {sha}', { sha: (st.oid || '').slice(0, 7) })
  if (!chip) chip = h('button', { class: 'branch-chip', title: t('Switch branch'), onClick: (e) => { if (e.currentTarget.getAttribute('aria-disabled') !== 'true') quickSwitch(e.currentTarget) } }, icon('branch', 12), h('span', { class: 'ellipsis' }), icon('down', 11))
  chip.title = t('Switch branch')
  chipWait(chip, !refsReady)
  const chipWords = chip.querySelector('.ellipsis')
  if (chipWords.textContent !== chipName) chipWords.textContent = chipName
  if (chip.parentElement !== bl) bl.prepend(chip) // never moved once there: moving a node drops its focus
  append(bl, [
    // ahead/behind live on the Pull and Push buttons; here only what they cannot say
    !st.upstream && st.branch && h('span', { class: 'sync sync-unpub fit-part', title: t('This branch has no remote branch yet: Push publishes it'), 'aria-label': t('not published') }, icon('cloud', 11), h('span', { class: 'fit-t' }, t('not published'))),
    branchMrChip(),
    ciBadge(),
    // round 9, item 2: where the toolbar has no room for it (320 px), Language sits at the end of this row
    // round 9k, item 13: the last way to keep the toolbar's words: Commands moves up beside Language
    iconBtn('search', t('Commands ({key})', { key: MOD + '.' }), () => commandPalette(), { class: 'icon-btn tb-cmds-alt' }),
    Object.assign(langPicker(), { className: 'icon-btn lang-pick lang-pick-alt' }),
    // round 9, item 3: on a phone the branch stays on the repository row (shortened) and the pills start the next row
    h('span', { class: 'hdr-br', 'aria-hidden': 'true' })
  ])
  tb.scrollLeft = tbKeep
  sideScroll(tb)
  fitHeader()
}

/**
 * The wide header on one line at any width: the branch name shortens first (ellipsis, CSS); if the
 * row still does not fit, Repo Overview becomes its icon, then the toolbar drops its words (icons keep
 * their tooltips). Measured, so it holds in every language and when the CI or MR badge arrives later.
 */
// round 9m: tighter gaps and the words in 11 px under their icons come before any word goes; then the words go
// from the buttons in one fixed order (Stash, Fetch, Pull), Push last
// round 9o: the repository's and branch's names count for more than a button's word: Stash, Fetch, then Pull lose
// their words before the names are squeezed
// round 9o, item 13: first the language code, the gaps, the CI pill's words (its mark stays, the words in its name)
const FIT_STEPS = ['fit-rov', 'fit-gaps', 'fit-ci-mark', 'fit-tb-stash', 'fit-tb-fetch', 'fit-tb-pull', 'fit-tight', 'fit-stack', 'fit-tb']
let fitWatch = false
function fitHeader() {
  const head = document.querySelector('header')
  const line = document.querySelector('#branchLine')
  if (!head || !line || !IN_TAB) return
  const run = () => {
    head.classList.remove(...FIT_STEPS)
    // the branch button's floor: 108px only while a longer name is being shortened; a short name keeps its own width
    const chip = line.querySelector('.branch-chip')
    if (chip) { chip.style.minWidth = '0'; chip.style.flexShrink = '0'; const own = chip.getBoundingClientRect().width; chip.style.flexShrink = ''; chip.style.minWidth = `${Math.ceil(Math.min(108, own))}px` }
    if (!document.body.classList.contains('wide') || innerWidth <= 820) return
    const cut = (e) => !!e && e.getClientRects().length > 0 && e.scrollWidth > e.clientWidth + 1
    const over = () => line.scrollWidth > line.clientWidth + 1 || [...line.children].some((c) => c.getBoundingClientRect().right > line.getBoundingClientRect().right + 1) || cut(document.querySelector('#repoBtn .repo-label, #repoBtn .ellipsis, #repoBtn > span:not(.icon)')) || ((line.querySelector('.branch-chip .ellipsis')?.textContent.length || 99) <= 24 && cut(line.querySelector('.branch-chip .ellipsis')))
    const tbar = document.getElementById('toolbar')
    tbar?.classList.remove('tb-stack')
    for (const step of FIT_STEPS) {
      if (!over()) break
      head.classList.add(step)
      if (step === 'fit-stack') tbar?.classList.add('tb-stack')
    }
  }
  run()
  if (!fitWatch) {
    fitWatch = true
    new MutationObserver(() => requestAnimationFrame(run)).observe(line, { childList: true, subtree: true, characterData: true })
    addEventListener('resize', () => requestAnimationFrame(run))
  }
}

/**
 * A row that scrolls sideways on a narrow screen (the toolbar, the tabs): .more-l / .more-r say which
 * side has more (CSS fades that edge), a mouse wheel scrolls it, and a focused button scrolls into view.
 */
const sideScrolled = new WeakSet()
function sideScroll(el) {
  if (!el) return
  const mark = () => {
    const more = el.scrollWidth - el.clientWidth > 1
    el.classList.toggle('more-l', more && el.scrollLeft > 1)
    el.classList.toggle('more-r', more && el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
  }
  if (!sideScrolled.has(el)) {
    sideScrolled.add(el)
    el.addEventListener('scroll', mark, { passive: true })
    el.addEventListener('wheel', (e) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
      e.preventDefault()
      el.scrollLeft += e.deltaY
    }, { passive: false })
    el.addEventListener('focusin', (e) => {
      if (el.scrollWidth > el.clientWidth && e.target !== el) e.target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    })
    if (typeof ResizeObserver === 'function') new ResizeObserver(mark).observe(el)
  }
  requestAnimationFrame(mark)
}

async function openTab() {
  setBusy(1)
  try {
    await request('tab.open', { repo: state.repo }, 20000)
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    setBusy(-1)
  }
}

/** round 9, item 1: the one Refresh (toolbar, F5, palette) also reloads what the open view shows: the MR list and page,
 *  Pipelines and a pipeline, Repo Overview. Each view registers its reload with the element it lives in. */
const viewReload = new Map()
function viewReloadSet(key, el, run) { viewReload.set(key, { el, run }) }
function viewReloadAll() {
  const runs = []
  for (const [k, v] of viewReload) {
    if (!v.el.isConnected) { viewReload.delete(k); continue }
    runs.push(Promise.resolve().then(v.run).catch(() => {}))
  }
  return Promise.all(runs)
}

/** Refresh from the button or F5: the icon spins, then a short tick and what changed. */
async function manualRefresh() {
  taskCache.clear()
  const views = viewReloadAll()
  const before = state.status ? state.status.oid + '|' + (state.status.files?.length || 0) + '|' + (state.status.ahead || 0) + '|' + (state.status.behind || 0) : ''
  repoAhead = null
  const refresh = chooseRepo({ full: true })
  const seq = lastCommand
  setWorking('refresh', true)
  const ok = await refresh
  await views
  if (seq !== lastCommand) return
  setWorking('refresh', false, ok)
  const after = state.status ? state.status.oid + '|' + (state.status.files?.length || 0) + '|' + (state.status.ahead || 0) + '|' + (state.status.behind || 0) : ''
  if (ok) toast(after === before ? t('Refreshed · no changes') : t('Refreshed · updated'), 'ok', 1800)
}

/** Ask the AI agent (Settings → Plugins → Git Control) to resolve the current conflicts in a terminal. */
async function resolveWithAi(repo = state.repo) {
  setBusy(1)
  try {
    const r = await request('ai.resolve', { repo }, 30000)
    // the button that is really there: Commit merge in a merge, Continue otherwise
    toast(t('{agent} is resolving the conflicts in a new terminal. Review its work, then press {button}.', { agent: r.agent, button: state.status?.state === 'merge' ? t('Commit merge') : t('Continue') }), 'ok', 7000)
  } catch (e) {
    toast(e.message, 'error')
  } finally {
    setBusy(-1)
  }
}

function pullMenu(anchor) {
  menu(anchor, [
    { label: t('Pull (merge)'), icon: 'pull', onClick: () => run('pull', {}, { success: t('Pulled') }) },
    { label: t('Pull (rebase)'), icon: 'pull', onClick: () => run('pull', { rebase: true }, { success: t('Pulled with rebase') }) },
    { label: t('Pull (fast-forward only)'), icon: 'pull', onClick: () => run('pull', { ffOnly: true }, { success: t('Pulled') }) },
    '-',
    { label: t('Fetch all'), icon: 'fetch', onClick: () => run('fetch', {}, { success: t('Fetched') }) }
  ])
}
function pushMenu(anchor) {
  menu(anchor, [
    { label: t('Push'), icon: 'push', onClick: () => run('push', {}, { success: t('Pushed') }) },
    '-',
    {
      label: t('Force push (with lease)…'),
      icon: 'alert',
      danger: true,
      onClick: async () => {
        if (await confirmBox(t('Force push?'), t('This overwrites the remote branch if nobody else pushed since your last fetch.'), t('Force push'), true))
          run('push', { force: true }, { success: t('Force pushed') })
      }
    }
  ])
}

const quickSwitch = repoAction(async (anchor) => {
  let r
  try {
    r = await call('refs')
  } catch (e) {
    return toast(e.message, 'error')
  }
  if (!refsReady) return
  const local = r.local.filter((b) => !b.current).slice(0, 15)
  menu(anchor, [
    { header: t('Switch to') },
    ...local.map((b) => ({ label: b.name, icon: 'branch', onClick: () => checkout(b.name) })),
    local.length ? '-' : null,
    { label: t('New branch…'), icon: 'plus', onClick: () => newBranch() },
    { label: t('All branches'), icon: 'right', onClick: () => setTab('branches') }
  ])
})

function renderBanner() {
  const b = clear($('#banner'))
  const st = state.status
  if (st?.bisect && !st.state) return b.append(bisectBanner(st))
  if (!st?.state) return
  const conflicts = st.files.filter((f) => f.conflict).length
  const labels = { merge: opNoun('merge'), rebase: opNoun('rebase'), 'cherry-pick': opNoun('cherry-pick'), revert: opNoun('revert') }
  b.append(
    h(
      'div',
      { class: 'banner op-banner' },
      h('div', { class: 'row' }, icon('alert'), h('strong', null, t('{op} in progress', { op: labels[st.state] })), st.sides && h('span', { class: 'cf-route sm' }, sideChip('incoming', st.sides.incoming), icon('right', 12), sideChip('current', st.sides.current))),
      h(
        'div',
        { class: 'dim op-hint', style: { fontSize: 'var(--text-sm)' } },
        conflicts ? (st.state === 'merge' ? (conflicts > 1 ? t('{n} conflicted files. Resolve them, then commit the merge.', { n: conflicts }) : t('{n} conflicted file. Resolve it, then commit the merge.', { n: conflicts })) : conflicts > 1 ? t('{n} conflicted files. Resolve them, then continue.', { n: conflicts }) : t('{n} conflicted file. Resolve it, then continue.', { n: conflicts })) : st.state === 'merge' ? t('No conflicts left. Commit the merge to finish.') : t('No conflicts left. Continue to finish.')
      ),
      // panel closed: the next step and Abort (AI and the rest live in the conflicts panel); panel open: no buttons here
      h(
        'div',
        { class: 'row op-actions' },
        conflicts > 0 && h('button', { class: 'btn primary op-open', onClick: openConflicts }, icon('edit', 12), t('Resolve conflicts')),
        // round 9f, item 1: the whole job handed to the AI agent in a terminal (the panel's AI resolve does one file at a time)
        conflicts > 0 && h('button', { class: 'btn op-ai', title: t('Opens your AI agent in a terminal to resolve every conflict'), 'aria-label': t('Resolve with AI') + ': ' + t('Opens your AI agent in a terminal to resolve every conflict'), onClick: () => resolveWithAi() }, icon('wand', 12), t('Resolve with AI')),
        !conflicts && h('button', { class: 'btn primary', onClick: () => run('continue', {}, { success: st.state === 'merge' ? t('Merge committed') : t('Continued') }) }, st.state === 'merge' ? t('Commit merge') : t('Continue')),
        st.state !== 'merge' && h('button', { class: 'btn', onClick: () => run('skip', {}, { success: t('Skipped') }) }, t('Skip')),
        h(
          'button',
          {
            class: 'btn danger',
            onClick: async () => (await confirmBox(t('Abort {op}?', { op: opNoun(st.state) }), t('Your branch goes back to how it was before.'), t('Abort'), true)) && run('abort', {}, { success: t('Aborted') })
          },
          t('Abort…')
        )
      )
    )
  )
}

/* =========================================================================
   tabs
   ========================================================================= */
const TABS = [
  ['history', IN_TAB ? t('Graph') : t('History'), 'layers'],
  ['changes', IN_TAB ? t('Commit') : t('Changes'), 'commit'],
  ['reviews', t('MR / PR'), 'pr'],
  ['pipelines', t('Pipelines'), 'pipeline'],
  ['branches', t('Branches'), 'branch'],
  ['worktrees', t('Worktrees'), 'worktree'],
  ['stash', t('Stash'), 'stash'],
  ['reflog', t('Reflog'), 'history'],
  ['settings', t('Settings'), 'settings']
].filter(([id]) => !(IN_TAB && id === 'branches')) // the tab shows branches in its sidebar
function renderTabs() {
  const keep = $('#tabs')?.scrollLeft || 0 // emptying the row resets its scroll
  // a tab that has the focus keeps it through the redraw (its button is replaced): by its place in the row
  const old = $('#tabs')
  const hadFocus = old ? [...old.querySelectorAll('.tab')].indexOf(document.activeElement) : -1
  // round 9, item 4: the row is drawn apart and then copied onto the buttons already there, so a count that changes
  // does not replace the tab that has the focus (screen readers do not read the whole row again)
  const fresh = document.createElement('div')
  const st = state.status
  for (const [id, label, ic] of TABS) {
    const count = id === 'changes' ? (st?.filesTotal ?? st?.files.length) : id === 'stash' ? st?.stashCount : id === 'reviews' ? reviewCount() : 0
    fresh.append(
      h('button', { class: `tab ${state.tab === id ? 'active' : ''}`, 'data-tab': id, onClick: () => setTab(id) }, icon(ic, 13), label, count ? h('span', { class: `badge tb-${id} ${id === 'reviews' && reviewForMe() ? 'hot' : ''}`, title: id === 'reviews' ? (reviewForMe() ? t('{n} open, {waiting} waiting for you', { n: count, waiting: reviewForMe() }) : t('{n} open', { n: count })) : null, 'aria-label': count > 99 ? String(count) : null }, count > 99 ? '99+' : count) : null)
    )
    // round 9, item 3: the tab rows break at the same tab on every screen of one width, whatever the counts say (CSS turns these on)
    if (id === 'changes') fresh.append(h('span', { class: 'tab-br br-commit', 'aria-hidden': 'true' }))
    if (id === 'reviews') fresh.append(h('span', { class: 'tab-br br-reviews', 'aria-hidden': 'true' }))
    if (id === 'stash') fresh.append(h('span', { class: 'tab-br br-stash', 'aria-hidden': 'true' }))
    if (id === 'worktrees') fresh.append(h('span', { class: 'tab-br br-worktrees', 'aria-hidden': 'true' }))
    requestAnimationFrame(fitTabs)
  }
  // on a narrow screen the tabs scroll: keep the chosen one in view
  // Repo Overview first, set apart by a thin divider: it covers every repository, not only this one (like GitLab's group overview before a project's tabs)
  fresh.prepend(
    h('button', { class: `tab tab-repos ${state.tab === 'repos' ? 'active on' : ''}`, title: t('Repo Overview: every repository, its changes, pipelines and merge requests'), onClick: (e) => (state.tab !== 'repos' ? reposOverview() : e.detail > 0 && setTab(store.get('lastTabBeforeRepos', 'history'))) /* round 9o, item 23: Enter and Space on the open tab do nothing; a click still goes back */ }, icon('grid', 13), h('span', { class: 'rov-nav-t' }, t('Repo Overview'))),
    h('span', { class: 'tab-div', 'aria-hidden': 'true' })
  )
  const same = old.children.length === fresh.children.length && [...old.children].every((o, i) => o.tagName === fresh.children[i].tagName && o.className.split(' ')[0] === fresh.children[i].className.split(' ')[0] && (o.dataset.tab || '') === (fresh.children[i].dataset.tab || ''))
  if (same) for (const [i, o] of [...old.children].entries()) {
    const n = fresh.children[i]
    for (const at of [...o.attributes]) if (!n.hasAttribute(at.name) && !['role', 'aria-selected', 'tabindex'].includes(at.name)) o.removeAttribute(at.name)
    for (const at of [...n.attributes]) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value)
    if (o.innerHTML !== n.innerHTML) o.replaceChildren(...n.childNodes)
  }
  else old.replaceChildren(...fresh.childNodes)
  const nav = old
  // only when the chosen tab changes: a row scrolled by hand stays put when a count changes
  const on = nav.querySelector('.tab.active')
  // round 5: scroll only as far as needed (a tab already in view leaves the row where it is, so Repo Overview stays readable at the start)
  if (on && nav.dataset.centred !== state.tab) {
    nav.dataset.centred = state.tab
    nav.scrollLeft = keep
    const l = on.offsetLeft, r = l + on.offsetWidth
    if (l < nav.scrollLeft) nav.scrollLeft = Math.max(0, l - 24)
    else if (r > nav.scrollLeft + nav.clientWidth) nav.scrollLeft = r - nav.clientWidth + 24
  }
  else nav.scrollLeft = keep
  // a tab list for screen readers and the keyboard: the chosen tab is selected and the one stop; arrows, Home and End move
  nav.setAttribute('role', 'tablist')
  nav.setAttribute('aria-label', t('Views'))
  for (const b of nav.querySelectorAll('.tab')) { const on = b.classList.contains('active'); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1 }
  if (!nav.querySelector('.tab[tabindex="0"]')) nav.querySelector('.tab')?.setAttribute('tabindex', '0')
  if (hadFocus >= 0) nav.querySelectorAll('.tab')[hadFocus]?.focus({ preventScroll: true })
  if (!nav.dataset.keys) {
    nav.dataset.keys = '1'
    nav.addEventListener('keydown', (e) => {
      const tabs = [...nav.querySelectorAll('.tab')]
      const i = tabs.indexOf(document.activeElement)
      if (i < 0) return
      const j = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i - 1 + tabs.length) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1
      if (j < 0) return
      e.preventDefault()
      nav._keyAt = Date.now() // the focus keeper leaves a tab reached by the arrows alone
      // a tab already chosen is only focused (a click would close Repo Overview); the row may redraw, so the
      // target is found again by its place among all the tabs (the divider is not a tab)
      if (tabs[j].getAttribute('aria-selected') !== 'true') tabs[j].click()
      const again = [...document.querySelectorAll('#tabs .tab')][j]
      again?.focus()
      // a view that draws later (Pipelines, MR) replaces the row: bring the focus back while nothing else took it
      const seq = (nav._keySeq = (nav._keySeq || 0) + 1)
      const back = () => { if (seq !== nav._keySeq) return; const t2 = [...document.querySelectorAll('#tabs .tab')][j]; const a2 = document.activeElement; if (t2 && a2 !== t2 && (!a2 || a2 === document.body || !a2.isConnected || a2.closest('#tabs'))) t2.focus() }
      requestAnimationFrame(back)
      for (let ms = 50; ms <= 1500; ms += 50) setTimeout(back, ms)
    })
  }
  sideScroll(nav)
}
function setTab(id) {
  if (id !== 'reviews') state.rvOnly = null // round 9v, part 5, item 3: a count's narrowing lasts while its list is open
  if (DETACHED) return // the tab shows its one view; the panel's saved view stays as it is
  state.tab = id
  document.querySelector('.tab-repos')?.classList.toggle('on', id === 'repos'), document.querySelector('.tab-repos')?.classList.toggle('active', id === 'repos')
  clearSheets()
  if (id !== 'history') state.history.open = null
  store.set('tab', id)
  viewRestore = null
  viewMem.set({ tab: id, scroll: 0, scrollTab: id, open: id === 'history' ? state.history.open : null })
  renderTabs()
  renderView({ force: true })
}

/* =========================================================================
   refresh
   ========================================================================= */
let refreshing = null
let pendingRefs = null
// Polls and views reuse this result until the branch, commit or refs change, or the user presses Refresh.
const mismatchedRefs = Promise.resolve(null)
/** round 9b, item 3: while the refs load the branch button waits: aria-disabled, never disabled, so it keeps or takes back the focus */
function chipWait(chip, wait) {
  if (wait) chip.setAttribute('aria-disabled', 'true'); else chip.removeAttribute('aria-disabled')
}
let refsReady = false
function enableRefActions(ready) {
  refsReady = ready
  if (DETACHED) return
  const chip = $('.branch-chip')
  if (chip) chipWait(chip, !ready)
  for (const { el } of state.sheets) {
    for (const item of el.querySelectorAll('.commit-detail, .commit-row')) item.inert = !ready
  }
}
function setRefs(refs) {
  pendingRefs = null
  state.refs = refs
  state.localNames = refs ? new Set(refs.local.map((b) => b.branch || b.name)) : null // as the graph's labels name them
  enableRefActions(!!refs)
}
// Git may qualify a short ref as heads/name when a tag shares the branch name. Status never adds it.
const matchesBranch = (name, branch) => {
  const listed = state.refs?.local.find((b) => b.name === name)?.branch
  return listed ? listed === branch : name === branch || name === 'heads/' + branch
}
/** The branch a listed name stands for: what a server, a dialog or a new name takes. */
const plainName = (name) => (state.refs?.local.find((b) => b.name === name) || state.refs?.remote?.find((b) => b.name === name))?.branch || name
/** A remote branch without its remote: what a local copy or a merge request calls it. */
const remoteBranch = (name) => plainName(name).replace(/^[^/]+\//, '')
/** A commit's labels. A remote branch that shares its name with a local one goes by remotes/name, as Git lists it. */
const labelsOf = (c) => {
  const refs = [...(c.refs || [])]
  for (const r of c.remotes || []) {
    if (!state.localNames?.has(r)) continue
    const i = refs.lastIndexOf(r)
    refs.splice(i < 0 ? refs.length : i, 1, 'remotes/' + r)
  }
  return refs
}
/** A label of the graph (always short) as the lists name it: that name reads the branch or the tag, never the other one. */
const listedName = (name, kind) =>
  (kind === 'tag' ? state.refs?.tags?.find((x) => x.name === 'tags/' + name) : (kind === 'remote' ? state.refs?.remote : kind === 'branch' && state.refs?.local)?.find?.((b) => b.branch === name))?.name || name
/** The checked-out branch by the name that reads its commit, also when a tag shares it. */
const currentRef = () => state.refs?.local.find((b) => matchesBranch(b.name, state.status?.branch))?.name || state.status?.branch || 'HEAD'
function refsMatch(refs, { branch, oid }) {
  const current = refs?.local.find((b) => b.current)
  // An unborn branch, like a detached HEAD, has no current local ref.
  return refs && (branch && oid ? (current?.branch || current?.name) === branch && current.hash && oid.startsWith(current.hash) : !current)
}
// Changes needs only status. The branch picker, sidebar and graph must wait for this refresh's refs.
function installRefs(read = call('refs').catch(() => null)) {
  const generation = repoGeneration
  enableRefActions(false) // keep this repository's last labels visible but inert, even if the retry fails
  const active = () => pendingRefs === pending && generation === repoGeneration && state.status
  const pending = pendingRefs = read.then(async (refs) => {
    if (!active()) return
    if (!refsMatch(refs, state.status)) {
      refs = await call('refs', { fresh: true }).catch(() => null)
      if (!active()) return
    }
    if (!refs) {
      pendingRefs = null // a later poll or tab visit may try again even if status hasn't changed
      return
    }
    // A checkout may have happened after status was read. Catch up once without starting another refs read.
    const before = state.status
    let st = before
    if (!refsMatch(refs, before)) {
      st = await call('status', { fresh: true }).catch(() => null)
      if (!active()) return
      // If the checkout already switched back, confirm the mismatch once before waiting for a change.
      if (st && state.status === before && !refsMatch(refs, st)) {
        refs = await call('refs', { fresh: true }).catch(() => null)
        if (!active()) return
      }
    }
    if (state.status !== before || !st || !refs) {
      pendingRefs = null
      return
    }
    if (!refsMatch(refs, st)) {
      pendingRefs = mismatchedRefs
      return
    }
    setRefs(refs)
    if (st !== before) {
      pollingStatus = null
      state.status = st
      invalidateHistory()
      loadBranchMr()
      renderAll()
    } else if (IN_TAB) renderSide()
    return refs
  })
  return pending
}
function refsForView() {
  return refsReady ? state.refs : pendingRefs || installRefs()
}
async function refreshAll(full = false, allowAhead = !full) {
  if (DETACHED) {
    // after an action or before a menu only: the view's actions need the current branch and changes
    state.status = await call('status').catch(() => state.status)
    return
  }
  if (state.followPreview) return
  // Selection has already applied. Coalesce only reads of this repository:
  // a delayed refresh must never start a new repository choice.
  if (refreshing?.generation === repoGeneration) {
    const job = refreshing
    job.full ||= full
    job.pending ||= job.promise.catch(() => {}).then(() => {
      if (job.generation === repoGeneration) return refreshAll(job.full)
    })
    return job.pending
  }
  const job = { generation: repoGeneration }
  refreshing = job
  job.promise = (async () => {
    const repo = state.repo
    if (repo) {
      try {
        pollingStatus = null // a poll asked before this refresh must not overwrite its answer
        // this repository's first read may have been started before it was chosen
        const early = (op) => allowAhead && !state.status ? takeRepoAhead(repo, op) : null
        const status = early('status')?.catch(() => job.generation === repoGeneration && call('status')) || call('status', full ? { fresh: true } : {})
        const refs = pendingRefs === mismatchedRefs && !full ? undefined : (early('refs') || call('refs')).catch(() => null)
        if (full && !allowAhead) invalidateHistory() // ignore an idle page still in flight, even for the same repository
        // the History tab with nothing to show yet: its first page is read beside the status, not after it
        const ahead = state.tab === 'history' && !state.history.commits.length && !state.history.done && !state.history.search
        if (ahead) loadHistory().catch(() => {})
        const st = await status
        if (job.generation !== repoGeneration || job.full) return
        // any branch, tag or remote moving (our own push, fetch, commit…) redraws the graph's labels
        const headMoved = st.oid !== state.status?.oid || st.branch !== state.status?.branch || st.refsSig !== state.status?.refsSig
        if (state.status && headMoved) invalidateHistory()
        // it may have been read a moment before this status: checked once, quietly, past the worker's short memory
        if (ahead) setTimeout(() => state.repo === repo && job.generation === repoGeneration && (state.tab === 'history' ? reloadHistoryQuietly() : invalidateHistory()), 400)
        state.status = st
        if (refs || headMoved) installRefs(refs)
        state.loadingRepo = false
        prefetchReviews()
        readHistoryAhead()
      } catch (e) {
        if (job.generation !== repoGeneration) return
        state.status = pendingRefs = null
        enableRefActions(false)
        state.statusError = e.message
        state.loadingRepo = false
      }
    } else state.status = null
    loadBranchMr({ force: full })
    if (full) state.ci = null // an explicit Refresh asks CI again too
    await renderAll()
    if (job.generation !== repoGeneration) return
    snap.save()
    loadCi()
    readPipesAhead()
  })()
  try {
    await job.promise
  } finally {
    if (refreshing === job) refreshing = null
  }
}

async function renderAll() {
  renderHeader()
  renderBanner()
  renderTabs()
  if (IN_TAB) renderSide()
  await renderView()
}

/** Light status poll: only re-render when something changed. */
/** Is this tab on screen? Orca hides other projects' tabs, sometimes only by shrinking them to nothing. */
const isShown = () => document.visibilityState === 'visible' && window.innerWidth > 0 && window.innerHeight > 0
let pollingStatus = null
async function pollStatus(force) {
  if (DETACHED || state.followPreview || state.loadingRepo || (!force && pollingStatus?.generation === repoGeneration)) return
  if (!force && (!isShown() || !state.repo || state.busy || refreshing || document.querySelector('.overlay'))) return
  // A completed hunk action needs a newer answer than any pre-action poll.
  const poll = { generation: repoGeneration }
  pollingStatus = poll
  try {
    const st = await call('status')
    if (poll !== pollingStatus || poll.generation !== repoGeneration) return
    if (JSON.stringify(st) === JSON.stringify(state.status)) {
      $('#main .workspace-changes')?.refreshMembers()
    } else {
      // HEAD moving, or any branch/tag/remote moving (an agent committing, a fetch), redraws the graph
      const headMoved = st.oid !== state.status?.oid || st.branch !== state.status?.branch || st.refsSig !== state.status?.refsSig
      state.status = st
      if (headMoved) {
        invalidateHistory()
        installRefs()
      }
      if (IN_TAB && headMoved) renderSide()
      renderHeader()
      renderBanner()
      renderTabs()
      if ((!state.sheets.length || state.sheets.at(-1)?.changesDiff || force || state.tab === 'history' || state.tab === 'branches') && (state.tab === 'changes' || headMoved)) renderView()
    }
    if (!refsReady && !pendingRefs) {
      const refs = await installRefs()
      if (poll !== pollingStatus || poll.generation !== repoGeneration) return
      if (refs && (state.tab === 'history' || state.tab === 'branches')) renderView()
    }
    loadBranchMr()
  } catch {} finally {
    if (pollingStatus === poll) pollingStatus = null
  }
}

/* =========================================================================
   view host + sheets
   ========================================================================= */
let lastTabRendered = null
let renderSeq = 0
// A form the person is typing into (Settings and the like) must not be redrawn under them by a
// background refresh. Typing marks it; switching tabs or saving (which re-renders by tab) clears it.
document.addEventListener('input', (e) => {
  if (e.target.closest?.('#main .form')) e.target.closest('.view')?.setAttribute('data-editing', '1')
})
/**
 * A place in a view being built for an element that is on the page now (a search box being typed in):
 * the element stays where it is until the new view goes in, then moves in the same moment, so no key is lost.
 */
const liveSlot = (el) => Object.assign(h('span', { class: 'live-slot' }), { _live: el })
const SNAP_TABS = new Set(['worktrees', 'stash', 'reflog', 'branches'])
let staleTimer = null
const tabSnaps = new Map() // repo|tab → that tab's last view (shown at once when switching back)
// Check progress at replacement time: an operation can start or finish while a view builds.
function replaceView(main, view) {
  main.replaceChildren(view)
  setProgress(0)
}

async function renderView({ force = false } = {}) {
  const main = $('#main')
  const draft = state.repo && lastTabRendered === state.tab && main.querySelector('.view[data-editing]')
  if (draft && (!force || !state.status)) {
    if (!state.status) {
      renderSeq++ // A pending redraw must not replace the draft, even after focus returns.
      draft.cancelScope?.()
    }
    return
  }
  const keepScroll = main.scrollTop
  // the field being typed in, taken before the new view is built: building it moves a reused search box
  // out of the page, which drops its focus; it gets focus and caret back once the view is in
  const typing = document.activeElement?.matches?.('input, textarea') ? document.activeElement : null
  const typed = typing?.value
  if (!state.repo && !state.followPreview) {
    renderSeq++ // a view still on its way must not land over this page
    replaceView(main, emptyRepo())
    return
  }
  if (state.loadingRepo) return showLoadingSkeleton()
  document.body.classList.remove('is-loading-repo')
  if (!state.status) {
    renderSeq++
    replaceView(main,
      h('div', { class: 'empty' }, icon('alert', 28), h('div', null, /not a git repository/i.test(state.statusError || '') || !state.statusError ? t('Not a Git repository') : t('Could not read this repository')), h('div', { class: 'dim mono', style: { marginTop: '6px' } }, state.statusError || state.repo))
    )
    return
  }
  // An old graph or branch list can stay visible during refresh, but its controls belong to the old refs.
  if ((lastTabRendered === 'history' || lastTabRendered === 'branches') && (!refsReady || state.history.stale)) {
    const old = main.querySelector('.view')
    if (old) old.inert = true
  }
  const views = { changes: viewChanges, history: viewHistory, branches: viewBranches, worktrees: viewWorktrees, stash: viewStash, reflog: viewReflog, reviews: viewReviews, pipelines: viewPipelinesTab, repos: viewRepos, settings: viewSettings }
  if (!views[state.tab]) state.tab = 'history'
  // Nothing on screen yet (first open, no snapshot): show placeholder rows instead of a blank area.
  if (!main.querySelector('.view')) {
    replaceView(main, h('div', { class: 'view skeleton-list' }, Array.from({ length: 14 }, (_, i) => h('div', { class: 'skeleton-row', style: { animationDelay: `${i * 40}ms` } }, h('span', { class: 'dot' }), h('span', { class: 'bar', style: { width: `${35 + ((i * 37) % 45)}%` } })))))
  }
  // Switching tabs: show that tab as it was last time at once (it is replaced as soon as the fresh one
  // is built), or placeholder rows if it takes a moment, so a click never waits on git or the network.
  const snapKey = `${state.repo}|${state.tab}`
  // only plain lists: tabs with forms, menus or their own caches (Graph, Commit, Review, Pipelines,
  // Settings) are fast already and must never show an old copy
  const snapshots = SNAP_TABS.has(state.tab)
  const switching = lastTabRendered !== state.tab
  let placeholder = null
  if (switching) {
    const snap = snapshots && tabSnaps.get(snapKey)
    if (snap) {
      snap.classList.remove('view-enter')
      snap.inert = true
      // looked at, not used, until the fresh one lands: a click or edit here would act on old data
      main.classList.add('stale')
      clearTimeout(staleTimer)
      staleTimer = setTimeout(() => main.classList.remove('stale'), 3000) // never stuck
      replaceView(main, snap)
      lastTabRendered = state.tab
    } else if (!main.querySelector('.skeleton-list')) // rows of this project already loading stay
      placeholder = setTimeout(() => {
        if (seq !== renderSeq || state.tab !== snapKey.split('|').pop()) return
        replaceView(main, h('div', { class: 'view skeleton-list' }, Array.from({ length: 10 }, (_, i) => h('div', { class: 'skeleton-row', style: { animationDelay: `${i * 40}ms` } }, h('span', { class: 'dot' }), h('span', { class: 'bar', style: { width: `${35 + ((i * 37) % 45)}%` } })))))
      }, 80)
  }
  // Views load asynchronously; when renders overlap, only the newest may land. An older one
  // (built for another tab, scope or repository) would otherwise replace it.
  const seq = ++renderSeq
  let el
  try {
    el = await views[state.tab]()
  } catch (e) {
    if (seq !== renderSeq) return // an older draw that failed: its error page would take the search box in use
    el = h('div', { class: 'view' }, state.tab === 'history' && searchBox && h('div', { class: 'history-bar' }, h('div', { class: 'graph-search-wrap rv-search-wrap' }, icon('search', 12), searchBox, iconBtn('x', t('Clear search'), () => ((searchBox.value = ''), (state.history.search = ''), resetHistory(), renderView()), { class: 'icon-btn search-clear' }))), h('div', { class: 'empty' }, icon('alert', 28), h('div', null, e.message)))
  }
  clearTimeout(placeholder)
  if (seq !== renderSeq || !state.status) return
  if (lastTabRendered !== state.tab) el.classList.add('view-enter')
  main.classList.remove('stale')
  if (snapshots) {
    tabSnaps.delete(snapKey)
    tabSnaps.set(snapKey, el)
    if (tabSnaps.size > 12) tabSnaps.delete(tabSnaps.keys().next().value)
  }
  lastTabRendered = state.tab
  // a field being typed in (the graph's search box is reused across redraws) keeps focus and caret
  // the caret as it is now (typing may have gone on while the view was built)
  const caret = typing?.isConnected ? [typing.selectionStart, typing.selectionEnd] : null
  replaceView(main, el)
  el.refreshMembers?.()
  el._restoreChanges?.()
  el.querySelectorAll('.live-slot').forEach((s) => s.replaceWith(s._live))
  // a field the new view built again (the commit message) takes over the focus and caret of the old one
  const key = typing?.dataset.focusKey
  const field = typing && !typing.isConnected && key ? el.querySelector(`[data-focus-key="${key}"]`) : typing
  // with what was typed while the new view was being built; otherwise the new view is right (a commit empties the message)
  if (field && field !== typing && typing.value !== typed && field.value !== typing.value) {
    field.value = typing.value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  }
  // only when the focus was lost with the old view: not when the person moved on to another field meanwhile (a dialog's next one)
  const now = document.activeElement
  if (field && field.isConnected && now !== field && (!now || now === document.body || !now.isConnected)) {
    field.focus({ preventScroll: true })
    try {
      if (caret) field.setSelectionRange(caret[0], caret[1])
    } catch {}
  }
  if (state.sheets.length) placeSheet(state.sheets[state.sheets.length - 1].el)
  main.scrollTop = keepScroll
  applyViewRestore()
}
/** Once the remembered tab has its content: scroll back and reopen the commit that was open. */
function applyViewRestore() {
  const m = viewRestore
  if (!m) return
  const main = $('#main')
  if (state.tab === 'history' && (!refsReady || !state.history.commits.length)) return // wait for the list
  viewRestore = null
  if (m.scroll && (m.scrollTab || m.tab) === state.tab) main.scrollTop = m.scroll
  if (state.tab === 'history' && m.open && dockMode() && !state.sheets.length) {
    const c = state.history.commits.find((x) => x.hash === m.open)
    if (c) openDock(c)
  }
}

/** Placeholder rows over the whole page (list, header, sidebar) while another project loads. */
function showLoadingSkeleton() {
  const main = $('#main')
  if (!main) return
  renderSeq++ // a view of the project left behind, still on its way, must not land over this
  const rows = (n, w0 = 35) => Array.from({ length: n }, (_, i) => h('div', { class: 'skeleton-row', style: { animationDelay: `${i * 40}ms` } }, h('span', { class: 'dot' }), h('span', { class: 'bar', style: { width: `${w0 + ((i * 37) % 45)}%` } })))
  // Show text only. Cached rows must never dispatch actions against a different working tree.
  const cached = snap.load(state.repo)
  const preview = h('div', { class: 'view skeleton-list repo-loading' })
  const st = cached?.status
  if (st) {
    const items = state.tab === 'changes' ? st.files?.slice(0, 12).map((f) => f.path)
      : state.tab === 'history' && !state.history.search && cached.all === state.history.all
        ? cached.commits?.slice(0, 12).map((c) => c.subject) : null
    preview.append(h('div', { class: 'row', role: 'status' }, h('span', { class: 'spinner sm' }), t('Loading…'), h('span', { class: 'ellipsis' }, st.branch)))
    if (items?.length) preview.append(...items.map((text) => h('div', { class: 'mono ellipsis dim' }, text)))
    else preview.append(...rows(8))
  } else preview.append(h('div', { class: 'skeleton-bar-row' }, h('span', { class: 'bar wide' }), h('span', { class: 'bar short' })), ...rows(16))
  replaceView(main, preview)
  const side = document.getElementById('side')
  if (side) clear(side).append(h('div', { class: 'skeleton-list side-skel' }, rows(6, 40)))
  const bl = document.getElementById('branchLine')
  if (bl) clear(bl).append(h('span', { class: 'skeleton-chip' }))
}

function emptyRepo() {
  return h(
    'div',
    { class: 'empty' },
    icon('worktree', 32),
    h('div', null, t('No repository for this workspace')),
    h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn', onClick: (e) => repoMenu(e.currentTarget) }, icon('repo', 12), t('Choose repository')))
  )
}

// round 9r, item 15: in a narrow pane what a row opens below its list (Commit's diff at y 683 of 844, a sheet) is
// brought up to its start, as the Graph's details are, with its head (Back, Close) on top and the focus in it
function liftOpened(el) {
  const lift = () => {
    if (!el.isConnected || innerWidth > 600) return
    const r = el.getBoundingClientRect()
    if (r.top <= innerHeight * 0.35 && r.top >= 0) return
    // a pane still loading is short, and the page cannot scroll it up: it gets the scroller's height first
    let sc = el.parentElement
    while (sc && sc !== document.body && !/(auto|scroll)/.test(getComputedStyle(sc).overflowY)) sc = sc.parentElement
    if (el.matches('.diff-pane') && sc && sc !== document.body) el.style.minHeight = `${sc.clientHeight}px`
    // only up and down, in its own scroller: scrollIntoView would also scroll the bars beside it sideways
    if (sc && sc !== document.body) sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top
    else scrollBy(0, el.getBoundingClientRect().top)
    const b = el.querySelector('.sheet-body')
    if (b && !el.contains(document.activeElement)) { if (!b.hasAttribute('tabindex')) b.setAttribute('tabindex', '-1'); b.focus({ preventScroll: true }) }
  }
  requestAnimationFrame(() => requestAnimationFrame(lift)); setTimeout(lift, 400); setTimeout(lift, 1000)
}
function openSheet(title, body, actions = []) {
  const under = state.sheets[state.sheets.length - 1]
  // stacked on another sheet: Back returns to it (Esc too); Close shuts them all
  const back = under && h('button', { class: 'sheet-back', title: t('Back (Esc)'), 'aria-label': t('Back'), onClick: closeSheet }, icon('left', 14), h('span', { class: 'sheet-back-t' }, under.dock ? t('Details') : t('Back')))
  const closeAll = () => {
    while (state.sheets.length && !state.sheets[state.sheets.length - 1].base) closeSheet()
  }
  // the first view of a detached tab is the tab itself: nothing closes it
  const base = !!DETACHED && !under
  const el = h(
    'div',
    { class: 'sheet' },
    h('div', { class: 'sheet-head' }, back, h('div', { class: 'sheet-title', title }, title), ...actions, !base && actions.length > 0 && h('span', { class: 'sheet-sep' }), !base && iconBtn('x', under ? t('Close all') : t('Close (Esc)'), under ? closeAll : closeSheet, { class: 'icon-btn sheet-close' })),
    h('div', { class: 'sheet-body' }, body)
  )
  document.querySelectorAll('.sheet').forEach((x) => x.remove())
  state.sheets.push(base ? { el, base } : { el })
  placeSheet(el)
  syncDock()
  // round 9k: a sheet over the whole view (phone) takes the focus when the control that opened it went under it
  const lost = () => { const a = document.activeElement; return !a || a === document.body || !a.isConnected || !!a.closest('[inert]') || !a.getClientRects().length || (a !== el && !el.contains(a) && el.contains(document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, a.getBoundingClientRect().left + 2)), Math.min(innerHeight - 1, Math.max(0, a.getBoundingClientRect().top + 2))))) }
  const take = () => { if (!el.isConnected || !lost()) return; const f = [...el.querySelectorAll('.sheet-head button, .sheet-body button, .sheet-body a[href], .sheet-body [tabindex="0"]')].find((x) => !x.disabled && x.getClientRects().length); f?.focus() }
  requestAnimationFrame(take); setTimeout(take, 120)
  liftOpened(el)
}
// Round 9j, item 10: the row whose item is open in a sheet is marked as the commit list marks its open commit (ground,
// 2 px edge, aria-current), apart from the ticks for bulk actions
function syncOpenRows() {
  const keys = new Set(state.sheets.map((s) => s.openKey).filter(Boolean))
  for (const r of document.querySelectorAll('[data-open-key]')) {
    const on = keys.has(r.dataset.openKey)
    if (r.classList.contains('is-open') !== on) r.classList.toggle('is-open', on)
    if (on) r.setAttribute('aria-current', 'true')
    else if (r.hasAttribute('aria-current')) r.removeAttribute('aria-current')
  }
}
function closeSheet() {
  if (state.sheets[state.sheets.length - 1]?.base) return
  const gone = state.sheets.pop()
  gone?.dispose?.()
  gone?.el.remove()
  if (gone?.dock) {
    state.history.open = null
    viewMem.set({ open: null })
    document.querySelectorAll('#main .commit-row.selected').forEach((r) => r.classList.remove('selected'))
  }
  const prev = state.sheets[state.sheets.length - 1]
  if (prev) placeSheet(prev.el)
  syncDock()
  if (gone?.prevFocus) focusOpener(gone.prevFocus)
}
// A press outside the open sheet closes it (the merge request page, pipelines, diffs), like a modal.
// The docked commit details stay: the graph beside them is meant to be clicked while they are open.
// The header, menus, dialogs and toasts never count as outside.
document.addEventListener(
  'mousedown',
  (e) => {
    const top = state.sheets[state.sheets.length - 1]
    if (!top || top.dock || e.button !== 0) return
    if (e.target.closest?.('.sheet, .overlay, .menu, .combo-list, .tip, #toasts, header, .side-backdrop')) return
    if (!e.target.isConnected) return
    closeSheet()
  },
  true
)
/** Drop every sheet (tab or repository switch). */
function clearSheets() {
  for (const sheet of state.sheets) sheet.dispose?.()
  state.sheets = []
  document.querySelectorAll('.sheet-host > .sheet').forEach((x) => x.remove())
  syncDock()
}

/* ---------- split view: on a wide graph the commit details dock to the right ---------- */
const dockMode = () => IN_TAB && state.tab === 'history' && window.innerWidth >= 1000
/** While the details are docked the graph makes room for them instead of sliding under. */
function syncDock() {
  const host = $('#main')?.parentElement
  if (!host) return
  const d = state.sheets.find((s) => s.dock)
  host.classList.toggle('docked', !!d)
  // a page open over a list (merge request, pipeline): the list lays out for the width still in view
  const top = state.sheets[state.sheets.length - 1]
  // round 7, item 7: a list squeezed under 220 px is no use: the page then takes the whole width
  if (top && !top.dock && !top.base && top.el.isConnected) { top.el.classList.remove('fill'); if (host.clientWidth - top.el.offsetWidth < 220) top.el.classList.add('fill') }
  const cw = top && !top.dock && !top.base && top.el.isConnected ? top.el.offsetWidth : 0
  const cover = !DETACHED && cw > 0 && cw < host.clientWidth - 40
  host.classList.toggle('covered', cover)
  // round 9, item 4: a page that covers the whole list makes the list inert (no Tab, no screen reader, no click)
  const full = !!top && !top.dock && !top.base && top.el.isConnected && !cover
  const main = $('#main'); if (main) { main.inert = full; main.toggleAttribute('data-covered', full) }
  for (const s of state.sheets) if (s !== top && !s.dock && s.el.isConnected) s.el.inert = full
  if (top?.el) top.el.inert = false
  if (cover) host.style.setProperty('--cover-w', `${cw}px`)
  if (d) host.style.setProperty('--dock-w', `${(d.el.isConnected ? d.el.offsetWidth : 0) || store.get('sheetWidth', 0) || Math.min(560, host.clientWidth * 0.45)}px`)
}
/** Show a commit in the docked pane (opening it if needed); the list keeps its place. */
async function openDock(c) {
  const H = state.history
  H.open = c.hash
  viewMem.set({ open: c.hash })
  document.querySelectorAll('#main .commit-row.selected').forEach((r) => r.classList.remove('selected'))
  document.querySelector(`#main .commit-row[data-hash="${c.hash}"]`)?.classList.add('selected')
  document.querySelector('#main .commit-inline')?.remove()
  let top = state.sheets[state.sheets.length - 1]
  if (!top?.dock) {
    clearSheets()
    openSheet('', null)
    top = state.sheets[state.sheets.length - 1]
    top.dock = true
    top.el.classList.add('dock')
  }
  const title = top.el.querySelector('.sheet-title')
  title.textContent = t('Commit') // round 9k, item 1: the hash stands once, in the Commit row with its copy action
  title.title = c.subject || ''
  top.el.querySelector('.sheet-head > .detach-btn')?.remove()
  const detach = detachBtn(() => commitDesc(c.hash), () => H.open === c.hash && state.sheets[state.sheets.length - 1] === top && closeSheet())
  if (detach) top.el.querySelector('.sheet-head > .sheet-close').before(detach)
  const body = clear(top.el.querySelector('.sheet-body'))
  body.append(h('div', { class: 'inline-skeleton', style: { margin: '12px' } }, h('span'), h('span'), h('span')))
  syncDock()
  // round 9k, item 17: details that open out of sight (a short window, 200 % zoom) are brought into view at their start
  requestAnimationFrame(() => { const r = top.el.getBoundingClientRect(); if (r.top > innerHeight * 0.6 || r.bottom < 40) top.el.scrollIntoView({ block: 'start' }) })
  try {
    const full = await commitDetails(c.hash)
    if (H.open !== c.hash || !top.el.isConnected) return
    clear(body).append(commitBody(full))
  } catch (e) {
    if (H.open === c.hash && top.el.isConnected) clear(body).append(h('div', { class: 'dim', style: { padding: '12px' } }, e.message))
  }
}
/**
 * A sheet sits beside the scrolling area, not inside it, so it stays whole while the graph scrolls
 * behind it. It starts right under the tabs; its left edge drags to resize (remembered).
 */
function placeSheet(el) {
  const main = $('#main')
  const host = main.parentElement
  host.classList.add('sheet-host')
  if (DETACHED) {
    if (el.parentElement !== host) host.append(el)
    return
  }
  el.style.top = `${main.offsetTop}px`
  // wide pages (merge request, pipelines, review diff) remember their own width, apart from the side sheets
  const wkey = el.classList.contains('wide-sheet') ? 'wideSheetWidth' : 'sheetWidth'
  const w = store.get(wkey, 0)
  el.style.width = w ? `${Math.min(w, host.clientWidth - 120)}px` : ''
  if (!el.querySelector('.sheet-grip')) {
    const grip = h('div', { class: 'sheet-grip', title: t('Drag to resize') })
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      grip.setPointerCapture(e.pointerId)
      const right = host.getBoundingClientRect().right
      const move = (ev) => ((el.style.width = `${Math.max(320, Math.min((right - ev.clientX) / ZOOM, host.clientWidth - 120))}px`), syncDock())
      const up = () => {
        grip.removeEventListener('pointermove', move)
        store.set(el.classList.contains('wide-sheet') ? 'wideSheetWidth' : 'sheetWidth', el.offsetWidth)
      }
      grip.addEventListener('pointermove', move)
      grip.addEventListener('pointerup', up, { once: true })
    })
    el.prepend(grip)
  }
  if (el.parentElement !== host) host.append(el)
  syncDock()
}

/* =========================================================================
   diff rendering
   ========================================================================= */
/** Split a unified diff into hunks, each a standalone patch (file header + one hunk). */
function splitHunks(text) {
  const hunks = []
  let header = []
  let cur = null
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git')) {
      header = [line]
      cur = null
    } else if (line.startsWith('@@')) {
      cur = { lines: [line], header: header.slice() }
      hunks.push(cur)
    } else if (cur) {
      if (line !== '') cur.lines.push(line)
    } else header.push(line)
  }
  return hunks.map((x) => [...x.header, ...x.lines].join('\n') + '\n')
}

/*@compare-rows*/
const UTF8_ENC = new TextEncoder()
const UTF8_DEC = new TextDecoder()

function unquoteGitPath(s) {
  if (!(s.startsWith('"') && s.endsWith('"') && s.length >= 2)) return s
  const bytes = []
  const esc = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 }
  for (let i = 1; i < s.length - 1; ) {
    if (s[i] !== '\\') {
      let j = i
      while (j < s.length - 1 && s[j] !== '\\') j++
      for (const b of UTF8_ENC.encode(s.slice(i, j))) bytes.push(b)
      i = j
      continue
    }
    const c = s[i + 1]
    if (c >= '0' && c <= '7') {
      const m = s.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)[0]
      bytes.push(parseInt(m, 8))
      i += 1 + m.length
    } else if (c in esc) {
      bytes.push(esc[c])
      i += 2
    } else {
      for (const b of UTF8_ENC.encode(c)) bytes.push(b)
      i += 2
    }
  }
  return UTF8_DEC.decode(new Uint8Array(bytes))
}

function readGitToken(s, start) {
  if (s[start] !== '"') return null
  for (let i = start + 1; i < s.length; ) {
    if (s[i] === '\\') i += 2
    else if (s[i] === '"') return [unquoteGitPath(s.slice(start, i + 1)), i + 1]
    else i++
  }
  return null
}

function parseDiffGitPaths(rest) {
  if (rest.startsWith('"')) {
    const t1 = readGitToken(rest, 0)
    if (t1 && rest[t1[1]] === ' ') {
      const second = rest.slice(t1[1] + 1)
      const t2 = second.startsWith('"') ? readGitToken(second, 0)?.[0] : second
      if (t2 != null) return [t1[0].replace(/^a\//, ''), t2.replace(/^b\//, '')]
    }
  } else if (rest.endsWith('"')) {
    const idx = rest.indexOf(' "')
    if (idx !== -1) {
      const t2 = readGitToken(rest, idx + 1)?.[0]
      if (t2 != null) return [rest.slice(0, idx).replace(/^a\//, ''), t2.replace(/^b\//, '')]
    }
  } else if (rest.startsWith('a/') && rest.length % 2 === 1) {
    const mid = (rest.length - 1) >> 1
    if (rest.startsWith(' b/', mid)) {
      const p = rest.slice(2, mid)
      if (p === rest.slice(mid + 3)) return [p, p]
    }
  }
  const m = rest.match(/^a\/(.*) b\/(.*)$/)
  return m ? [m[1], m[2]] : null
}

/** Parse a unified diff into files → hunks → lines. */
function parseDiff(text, keepPaths = null) {
  const files = []
  let file = null
  let hunk = null
  let o = 0
  let n = 0
  let oldSeen = 0
  let newSeen = 0
  let patch = -1
  const newFile = () => {
    file = { path: '', oldPath: '', newId: undefined, badges: [], hunks: [], add: 0, del: 0, binary: false }
    files.push(file)
    hunk = null
    oldSeen = 0
    newSeen = 0
  }
  for (const rawLine of text.split('\n')) {
    const hline = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine
    if (hline.startsWith('diff --git')) {
      newFile()
      const pair = parseDiffGitPaths(hline.slice(11))
      if (pair) [file.oldPath, file.path] = pair
      continue
    }
    const inHunk = hunk && (oldSeen < hunk.oldCount || newSeen < hunk.newCount)
    if (!file && (hline.startsWith('--- ') || hline.startsWith('@@'))) newFile()
    if (!file) continue
    const pushHunkLine = () => {
      if (rawLine.startsWith('+')) {
        hunk.lines.push({ k: 'add', n: n++, t: rawLine.slice(1) })
        file.add++
        newSeen++
      } else if (rawLine.startsWith('-')) {
        hunk.lines.push({ k: 'del', o: o++, t: rawLine.slice(1) })
        file.del++
        oldSeen++
      } else if (rawLine.startsWith(' ')) {
        hunk.lines.push({ k: 'ctx', o: o++, n: n++, t: rawLine.slice(1) })
        oldSeen++
        newSeen++
      } else if (rawLine.startsWith('\\')) {
        hunk.lines.at(-1) && (hunk.lines.at(-1).noEol = true)
      } else return false
      return true
    }
    if (inHunk && pushHunkLine()) continue
    if (hline.startsWith('index ')) {
      const m = hline.match(/^index \S+\.\.([^\s]+)/)
      if (m) file.newId = m[1]
    } else if (hline.startsWith('--- ')) {
      const p = unquoteGitPath(hline.slice(4).replace(/\t$/, '')).replace(/^a\//, '')
      if (p !== '/dev/null' && p !== 'NUL') file.oldPath = p
      else if (!file.badges.includes('new')) file.badges.push('new')
    } else if (hline.startsWith('+++ ')) {
      const p = unquoteGitPath(hline.slice(4).replace(/\t$/, '')).replace(/^b\//, '')
      if (p !== '/dev/null' && p !== 'NUL') file.path = p
      else {
        file.path = file.oldPath
        if (file.oldPath && !file.badges.includes('deleted')) file.badges.push('deleted')
      }
    } else if (hline.startsWith('new file')) !file.badges.includes('new') && file.badges.push('new')
    else if (hline.startsWith('deleted file')) !file.badges.includes('deleted') && file.badges.push('deleted')
    else if (hline.startsWith('old mode ') || hline.startsWith('new mode ')) file.modeChanged = true
    else if (hline.startsWith('rename from ')) {
      !file.badges.includes('renamed') && file.badges.push('renamed')
      file.oldPath = unquoteGitPath(hline.slice(12))
    } else if (hline.startsWith('rename to ')) {
      !file.badges.includes('renamed') && file.badges.push('renamed')
      file.path = unquoteGitPath(hline.slice(10))
    } else if (hline.startsWith('similarity')) !file.badges.includes('renamed') && file.badges.push('renamed')
    else if (hline.startsWith('Binary files')) file.binary = true
    else if (hline.startsWith('@@')) {
      const m = hline.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/)
      if (m) [o, n] = [+m[1], +m[3]]
      hunk = { oldStart: o, newStart: n, newCount: m ? +(m[4] ?? 1) : 0, oldCount: m ? +(m[2] ?? 1) : 0, context: m ? m[5] : hline, lines: [], patch: ++patch }
      oldSeen = 0
      newSeen = 0
      file.hunks.push(hunk)
    } else if (hunk) pushHunkLine()
  }
  return files.filter((f) => {
    const standard = Boolean(f.hunks.length || f.binary || f.badges.length || f.modeChanged || (f.oldPath && f.path && f.oldPath !== f.path))
    if (standard) return true
    if (keepPaths && f.path && keepPaths.has(f.path)) {
      f._cutStub = true
      return true
    }
    return false
  })
}

/** Text with the changed middle part marked, against its paired line (common prefix/suffix kept plain). */
function markChange(text, other) {
  if (other == null || text === other) return [text]
  let p = 0
  while (p < text.length && p < other.length && text[p] === other[p]) p++
  let q = 0
  while (q < text.length - p && q < other.length - p && text[text.length - 1 - q] === other[other.length - 1 - q]) q++
  const mid = text.slice(p, text.length - q)
  // a near-total rewrite reads better without marks
  if (!mid || mid.length > text.length * 0.85) return [text]
  return [text.slice(0, p), h('mark', null, mid), text.slice(text.length - q)]
}

/** Pair runs of removed and added lines, so each changed line can be shown against its counterpart. */
function pairLines(lines) {
  const out = []
  for (let i = 0; i < lines.length; ) {
    if (lines[i].k !== 'del') {
      out.push({ left: lines[i].k === 'ctx' ? lines[i] : null, right: lines[i] })
      i++
      continue
    }
    const dels = []
    while (i < lines.length && lines[i].k === 'del') dels.push(lines[i++])
    const adds = []
    while (i < lines.length && lines[i].k === 'add') adds.push(lines[i++])
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) out.push({ left: dels[k] || null, right: adds[k] || null, changed: true })
  }
  return out
}

const stripCr = (s) => (s.endsWith('\r') ? s.slice(0, -1) : s)

function splitLines(text) {
  if (text === '') return []
  const body = text.endsWith('\r\n') ? text.slice(0, -2) : text.endsWith('\n') ? text.slice(0, -1) : text
  return body.split(/\r?\n/)
}

/** Classify a parsed diff file as added, deleted, renamed, or changed. */
function fileKind(f) {
  if (f.hunks.length === 1) {
    const hk = f.hunks[0]
    if (hk.oldStart === 0 && hk.oldCount === 0) return 'added'
    if (hk.newStart === 0 && hk.newCount === 0) return 'deleted'
  }
  if (!f.hunks.length) {
    if (f.badges.includes('new')) return 'added'
    if (f.badges.includes('deleted')) return 'deleted'
    if (f.oldPath !== f.path) return 'renamed'
  }
  return 'changed'
}

/** Build whole-file rows from a parsed diff file and its new-side text, verifying every hunk against the text. */
function wholeRows(f, text, cut) {
  if (cut) return { why: 'cut' }
  if (!f || !f.hunks.length) return { why: 'mismatch' }
  const textNoEol = text.length > 0 && !text.endsWith('\n')
  const textLines = splitLines(text)
  // only the headers prove a file new or deleted: a zero-context hunk at the top has the same shape (diff.context=0)
  if (f.badges?.includes('deleted')) {
    if (textLines.length !== 0) return { why: 'mismatch' }
  }
  if (f.badges?.includes('new')) {
    const hk = f.hunks[0]
    if (f.hunks.length !== 1 || hk.oldStart !== 0 || hk.oldCount !== 0 || hk.newStart !== 1 || hk.newCount !== textLines.length) {
      return { why: 'mismatch' }
    }
  }
  const out = []
  let cursor = 1
  let oldCursor = 1
  let offset = 0
  for (const hk of f.hunks) {
    let oCnt = 0
    let nCnt = 0
    for (const ln of hk.lines) {
      if (ln.k === 'del') oCnt++
      else if (ln.k === 'add') nCnt++
      else {
        oCnt++
        nCnt++
      }
    }
    if (oCnt !== hk.oldCount || nCnt !== hk.newCount) return { why: 'mismatch' }
    const minNew = hk.newCount === 0 ? cursor - 1 : cursor
    const minOld = hk.oldCount === 0 ? oldCursor - 1 : oldCursor
    if (hk.newStart < minNew || hk.oldStart < minOld) return { why: 'mismatch' }
    if (hk.newCount === 0 ? hk.newStart > textLines.length : hk.newStart + hk.newCount - 1 > textLines.length) return { why: 'mismatch' }
    const expectedOld = (hk.newCount === 0 ? hk.newStart + 1 : hk.newStart) - offset
    if ((hk.oldCount === 0 ? hk.oldStart + 1 : hk.oldStart) !== expectedOld) return { why: 'mismatch' }

    const fillEnd = hk.newCount === 0 ? hk.newStart : hk.newStart - 1
    while (cursor <= fillEnd) {
      out.push({ k: 'ctx', o: cursor - offset, n: cursor, t: textLines[cursor - 1] })
      cursor++
    }
    for (const ln of hk.lines) {
      if (ln.k !== 'del') {
        if (ln.n < 1 || ln.n > textLines.length || stripCr(ln.t) !== textLines[ln.n - 1]) return { why: 'mismatch' }
        if (ln.noEol && (ln.n !== textLines.length || !textNoEol)) return { why: 'mismatch' }
        if (ln.n === textLines.length && textNoEol && !ln.noEol) return { why: 'mismatch' }
      }
      out.push(ln)
    }
    if (hk.newCount > 0) cursor = hk.newStart + hk.newCount
    oldCursor = hk.oldStart + hk.oldCount
    offset += hk.newCount - hk.oldCount
  }
  while (cursor <= textLines.length) {
    out.push({ k: 'ctx', o: cursor - offset, n: cursor, t: textLines[cursor - 1] })
    cursor++
  }
  return { lines: out }
}

/** Split whole-file rows into visible { lines } and folded { hidden } parts around changes. */
function foldRows(lines, keep = 3, min = 8) {
  const parts = []
  let vis = []
  const flush = () => {
    if (vis.length) parts.push({ lines: vis }), (vis = [])
  }
  for (let i = 0; i < lines.length; ) {
    if (lines[i].k !== 'ctx') {
      vis.push(lines[i++])
      continue
    }
    const start = i
    while (i < lines.length && lines[i].k === 'ctx') i++
    const left = start > 0 ? keep : 0
    const right = i < lines.length ? keep : 0
    const rest = i - start - left - right
    if (rest > min) {
      vis.push(...lines.slice(start, start + left))
      flush()
      parts.push({ hidden: lines.slice(start + left, i - right) })
      vis.push(...lines.slice(i - right, i))
    } else {
      vis.push(...lines.slice(start, i))
    }
  }
  flush()
  return parts
}

/** Return line counts and UTF-8 byte sizes for old and new sides of a file. */
function sideSize(f, text) {
  const lines = splitLines(text)
  const newLines = lines.length
  const oldLines = Math.max(0, newLines - f.add + f.del)
  let newBytes = newLines ? newLines - (text.endsWith('\n') ? 0 : 1) : 0
  for (const line of lines) newBytes += UTF8_ENC.encode(line).length
  let addBytes = 0
  let delBytes = 0
  for (const hk of f.hunks) {
    for (const ln of hk.lines) {
      if (ln.k === 'add') addBytes += UTF8_ENC.encode(stripCr(ln.t)).length + (ln.noEol ? 0 : 1)
      else if (ln.k === 'del') delBytes += UTF8_ENC.encode(stripCr(ln.t)).length + (ln.noEol ? 0 : 1)
    }
  }
  return { oldLines, newLines, oldBytes: Math.max(0, newBytes - addBytes + delBytes), newBytes }
}
/*@compare-rows-end*/

/**
 * A readable diff: per file a header (+added −removed), hunks labelled by their lines, unified or
 * side by side (remembered), changed words marked, optional wrapping.
 * hunkActions: [{ label, icon, run(patch) }] on every hunk; onLine({ path, side, line, text }) makes lines clickable.
 */
let cmpListSeq = 0

/** `openIn`: the repository Open file uses (default: the panel's); null when the files are not checked out here;
 * a promise of either while it is being looked for (Open file waits, the diff does not). */
function renderDiff(text, hunkActions, { onLine, images, keep, whole, openIn, fileNav } = {}) {
  const openLater = typeof openIn?.then === 'function' ? openIn : null
  if (openLater) openIn = null
  if (!text.trim() && !whole?.cutFiles?.length) return emptyDiff(t('No changes to show (binary or identical file)'), fileNav)
  const TRUNC_MARK = '\n… (truncated)'
  const textCut = text.endsWith(TRUNC_MARK)
  const cleanText = textCut ? text.slice(0, -TRUNC_MARK.length) : text
  const cutPathSet = whole?.cutFiles?.length ? new Set(whole.cutFiles) : null
  const files = parseDiff(cleanText, cutPathSet)
  const cutFileSet = new Set()
  if ((whole?.cut || textCut) && files.length) cutFileSet.add(files[files.length - 1])
  if (whole?.cutFiles?.length) {
    const byPath = new Map(files.map((f) => [f.path, f]))
    for (const p of whole.cutFiles) {
      const existing = byPath.get(p)
      if (existing) {
        cutFileSet.add(existing)
      } else {
        const stub = { path: p, oldPath: p, newId: undefined, badges: [], hunks: [], add: 0, del: 0, binary: false, _cutStub: true }
        files.push(stub)
        byPath.set(p, stub)
        cutFileSet.add(stub)
      }
    }
  }
  const patches = hunkActions?.length ? splitHunks(cleanText) : []
  if (textCut && patches.length) patches[patches.length - 1] = null
  const root = h('div', { class: 'dv' })
  const body = h('div')
  const MIN_COMPARE = 720
  const LIST_MIN = 160
  const WHOLE_MAX_LINES = 20_000
  const WHOLE_MAX_BYTES = 2 * 1024 * 1024
  const wholeCache = new Map()
  const wholeDone = new Map()
  const patchCache = new Map()
  let loadSeq = 0
  let mode = store.get('diffMode', 'unified')
  let wrapOn = store.get('diffWrap', false)
  let wide = false
  // round 9r, item 14: below SPLIT_MIN both sides have no room ("use inline view when space is limited", as VS Code
  // does): Split shows as Unified and stays the chosen mode for when the pane is wide again
  const SPLIT_MIN = 600
  let roomy = true
  let measured = false
  let ro = null
  let hbarRo = null
  let selIdx = -1
  let listWidth = Number(store.get('compareListWidth', 260)) || 260
  let syncListWidth = null
  let cmpJump = null
  const activeMode = () => ((mode === 'compare' && !wide) || (mode === 'split' && !roomy) ? 'unified' : mode)
  const seg = h('div', { class: 'segmented' })
  const wrapBtn = h('button', { type: 'button', class: 'btn sm dv-wrap', title: t('Wrap long lines') }, icon('layers', 12), t('Wrap'))
  const prevChangeBtn = h('button', { type: 'button', class: 'btn sm cmp-nav-btn', title: t('Previous change'), 'aria-label': t('Previous change'), disabled: true, onClick: () => cmpJump?.(-1) }, icon('up', 13))
  const nextChangeBtn = h('button', { type: 'button', class: 'btn sm cmp-nav-btn', title: t('Next change'), 'aria-label': t('Next change'), disabled: true, onClick: () => cmpJump?.(1) }, icon('down', 13))
  const setNavEnabled = (on) => {
    prevChangeBtn.disabled = !on
    nextChangeBtn.disabled = !on
  }
  const cmpNavSlot = h('span', { class: 'cmp-nav', hidden: true })
  const openSlot = h('span', { class: 'dv-open-slot' })
  let openTargetPath = null
  const openBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn sm',
      disabled: openIn === null,
      onClick: () => openTargetPath && openIn !== null && openRepoFile(openTargetPath, openIn)
    },
    icon('file', 12),
    t('Open file')
  )
  const isDeletedFile = (f) => !f || f.badges.includes('deleted')
  const updateOpenBtn = () => {
    const cur = activeMode()
    let target = null
    if (cur === 'compare') {
      const idx =
        selIdx >= 0 && selIdx < files.length
          ? selIdx
          : files.length
            ? Math.max(0, keep?.path ? files.findIndex((f) => f.path === keep.path) : 0)
            : -1
      const f = idx >= 0 ? files[idx] : null
      if (f && !isDeletedFile(f)) target = f
    } else if (files.length === 1 && !isDeletedFile(files[0])) {
      target = files[0]
    }
    if (target) {
      openTargetPath = target.path
      openBtn.title = openIn === null ? t('This project is not checked out here') : t('Open {file} in the editor', { file: target.path })
      if (!openSlot.contains(openBtn)) openSlot.append(openBtn)
    } else {
      openTargetPath = null
      clear(openSlot)
    }
  }
  const drawBar = () => {
    const cur = activeMode()
    const btns = [
      h('button', { class: cur === 'unified' ? 'on' : '', onClick: () => ((mode = 'unified'), store.set('diffMode', mode), draw()) }, t('Unified')),
      h('button', { class: cur === 'split' ? 'on' : mode === 'split' ? 'later' : '', title: roomy ? '' : t('The pane is too narrow for two sides, so Split shows as Unified until it is wider'), onClick: () => ((mode = 'split'), store.set('diffMode', mode), draw()) }, t('Split'))
    ]
    if (wide) btns.push(h('button', { class: cur === 'compare' ? 'on' : '', onClick: () => ((mode = 'compare'), store.set('diffMode', mode), draw()) }, t('Compare')))
    clear(seg).append(...btns)
    wrapBtn.classList.toggle('on', wrapOn)
    if (cur === 'compare' && files.length > 0) {
      if (!cmpNavSlot.contains(prevChangeBtn)) cmpNavSlot.append(prevChangeBtn, nextChangeBtn)
      cmpNavSlot.hidden = false
    } else {
      clear(cmpNavSlot)
      cmpNavSlot.hidden = true
    }
    updateOpenBtn()
  }
  wrapBtn.addEventListener('click', () => ((wrapOn = !wrapOn), store.set('diffWrap', wrapOn), draw()))
  const total = files.reduce((t, f) => [t[0] + f.add, t[1] + f.del], [0, 0])
  const counts = (add, del) => [h('span', { class: 'a' }, `+${add}`), h('span', { class: 'd' }, `−${del}`)]
  const totals = h('span', { class: 'dv-count' })
  const updateTotals = () => clear(totals).append(...counts(...total), ...(cutFileSet.size ? ['…'] : []))
  updateTotals()
  root.append(
    h(
      'div',
      { class: 'dv-bar' },
      seg,
      wrapBtn,
      cmpNavSlot,
      fileNav,
      h('span', { class: 'grow' }),
      files.length > 1 && h('span', { class: 'dim' }, t('{n} files', { n: files.length })),
      openSlot,
      files.length > 1 && totals // round 9q, item 19: one file shows its +/− once, on its own header
    ),
    // 0.29.3: a diff over the limit (8 MB) comes cut: said in words above it, not only by the "…" after the counts
    ...(textCut ? [h('div', { class: 'dv-cut-note', role: 'note' }, icon('alert', 12), h('span', null, t('This diff is too large to show whole: the end is cut. Open the file to see all of it.')))] : []), // native append: a false would be written as text
    body
  )
  const cell = (ln, side, f) => {
    if (!ln) return [h('span', { class: 'n' }), h('span', { class: 'c empty-cell' })]
    return [h('span', { class: 'n' }, side === 'old' ? ln.o : ln.n), h('span', { class: 'c' }, ...(ln.mark || [ln.t]))]
  }
  const kbFirst = new Set() // round 9p, item 15: the files whose first commentable line holds the tab stop
  const clickable = (el, f, ln, side) => {
    if (!onLine || !ln) return el
    el.classList.add('commentable')
    el.title = t('Click to comment on this line')
    const open = () => onLine({ path: f.path, side, line: side === 'old' ? ln.o : ln.n, text: ln.t })
    el.addEventListener('click', open)
    // round 9p, item 15: a line takes a comment by keyboard too: one tab stop per file (the first line), ↑/↓ move
    // between its lines, Enter or Space opens the comment box
    el.setAttribute('role', 'button')
    el.setAttribute('aria-label', side === 'old' ? t('Comment on removed line {n}', { n: ln.o }) : t('Comment on line {n}', { n: ln.n })) // round 9v, part 4, W-1
    el.tabIndex = -1
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); return open() }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      const all = [...(el.closest('.dv-file') || document).querySelectorAll('.commentable')]
      const next = all[all.indexOf(el) + (e.key === 'ArrowDown' ? 1 : -1)]
      if (!next) return
      e.preventDefault(); e.stopPropagation()
      el.tabIndex = -1; next.tabIndex = 0; next.focus()
    })
    if (!kbFirst.has(f.path)) kbFirst.add(f.path), (el.tabIndex = 0)
    return el
  }
  // A huge file (a lockfile, generated code) shows its first lines; the rest on request.
  const MAX_LINES = 3000
  const expanded = new Set()
  const fileBadgeKind = (f) => {
    if (f.badges.includes('new')) return 'new'
    if (f.badges.includes('deleted')) return 'deleted'
    if (f.badges.includes('renamed') || (f.oldPath && f.oldPath !== f.path)) return 'renamed'
    return ''
  }
  const updateFileMeta = (row, f) => {
    if (!row) return
    row.title = f.oldPath && f.oldPath !== f.path ? `${f.oldPath} → ${f.path}` : f.path
    const bk = fileBadgeKind(f)
    append(clear($('.cmp-file-meta', row)), [
      bk && h('span', { class: `pill dv-${bk}` }, { new: t('new'), deleted: t('deleted'), renamed: t('renamed') }[bk]),
      h('span', { class: 'dv-count' }, cutFileSet.has(f) && !f.hunks.length ? '…' : counts(f.add, f.del))
    ])
  }
  const scrollToFirstChange = (panesEl, setTop) => {
    const first = panesEl.querySelector('.cmp-line.add, .cmp-line.del, .ds-side.add, .ds-side.del')
    if (!first) {
      if (setTop) setTop(0)
      else panesEl.scrollTop = 0
      return
    }
    const pr = panesEl.getBoundingClientRect()
    const fr = first.getBoundingClientRect()
    const target = Math.max(0, panesEl.scrollTop + (fr.top - pr.top) / ZOOM - 40)
    if (setTop) setTop(target)
    else panesEl.scrollTop = target
  }
  const escHtml = (s) => (/[&<>]/.test(s) ? s.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;')) : s)
  const escAttr = (s) => escHtml(s).replace(/"/g, '&quot;')
  const cmpRowCls = onLine ? ' commentable' : ''
  const cmpRowAttrs = onLine ? ` role="button" tabindex="0" title="${escAttr(t('Click to comment on this line'))}"` : ''
  const cmpOldLabel = onLine ? escAttr(t('Comment on old line {n}')) : ''
  const cmpNewLabel = onLine ? escAttr(t('Comment on new line {n}')) : ''
  const renderCmpLineHtml = (ln, side, extraCls = '') => {
    if (!ln) return `<div class="cmp-line fill${extraCls}"><span class="n"></span><span class="c"></span></div>`
    const num = side === 'old' ? ln.o : ln.n
    const k = ln.k === 'add' || ln.k === 'del' ? ln.k : 'ctx'
    const body = ln.mark
      ? ln.mark.map((p) => (typeof p === 'string' ? escHtml(p) : `<mark>${escHtml(p.textContent)}</mark>`)).join('')
      : escHtml(ln.t)
    if (!onLine || !Number.isFinite(num)) return `<div class="cmp-line ${k}${extraCls}" data-n="${num}"><span class="n">${num}</span><span class="c">${body}</span></div>`
    const snippet = ln.t ? `: ${escAttr(ln.t.slice(0, 120))}` : ''
    const aria = (side === 'old' ? cmpOldLabel : cmpNewLabel).replace('{n}', String(num)) + snippet
    return `<div class="cmp-line ${k}${extraCls}${cmpRowCls}" data-n="${num}"${cmpRowAttrs} aria-label="${aria}"><span class="n">${num}</span><span class="c">${body}</span></div>`
  }
  function drawCompare() {
    if (!files.length) {
      body.classList.remove('cmp-host')
      syncListWidth = null
      cmpJump = null
      setNavEnabled(false)
      clear(body)
      return
    }
    if (selIdx < 0 || selIdx >= files.length) {
      const idx = keep?.path ? files.findIndex((f) => f.path === keep.path) : -1
      selIdx = idx >= 0 ? idx : 0
    }
    if (keep) keep.path = files[selIdx].path
    updateOpenBtn()
    body.classList.add('cmp-host')
    const wrap = h('div', { class: 'cmp-body' })
    const panesEl = h('div', { class: 'cmp-panes', role: 'region', tabindex: '0', 'aria-label': t('File diff') })
    panesEl.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End'].includes(e.key)) e.stopPropagation()
    })
    if (onLine) {
      const openLine = (row) => {
        if (!row || !panesEl.contains(row)) return
        const sideEl = row.closest('.cmp-side')
        const side = sideEl
          ? (sideEl.classList.contains('old') ? 'old' : 'new')
          : row.classList.contains('old')
            ? 'old'
            : row.classList.contains('new')
              ? 'new'
              : null
        if (!side) return
        const line = Number(row.dataset.n)
        const text = row.querySelector('.c')?.textContent ?? ''
        const f = files[selIdx]
        if (!f || !Number.isFinite(line)) return
        const prev = document.activeElement
        Promise.resolve(onLine({ path: f.path, side, line, text })).finally(() => {
          if (prev && prev.isConnected && typeof prev.focus === 'function') prev.focus({ preventScroll: true })
        })
      }
      panesEl.addEventListener('click', (e) => {
        const row = e.target.closest?.('.cmp-line.commentable')
        if (!row) return
        const sel = window.getSelection()
        if (sel && !sel.isCollapsed && sel.containsNode(row, true)) return
        openLine(row)
      })
      panesEl.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        const row = e.target.closest?.('.cmp-line.commentable')
        if (!row || !panesEl.contains(row)) return
        e.preventDefault()
        e.stopPropagation()
        openLine(row)
      })
    }

    let panesRaf = 0
    let onPaneScroll = null
    let previewFile = null
    panesEl.addEventListener('scroll', () => onPaneScroll?.(), { passive: true })
    const drawPanes = (f, parts, note, moreEl) => {
      if (panesRaf) {
        cancelAnimationFrame(panesRaf)
        panesRaf = 0
      }
      onPaneScroll = null
      cmpJump = null
      setNavEnabled(false)
      hbarRo?.disconnect()
      hbarRo = null
      panesEl.style.removeProperty('--cmp-w-old')
      panesEl.style.removeProperty('--cmp-w-new')
      const frag = document.createDocumentFragment()
      const kind = fileKind(f)
      const isRenamed = kind === 'renamed' || f.badges.includes('renamed') || (f.oldPath && f.oldPath !== f.path)
      if (isRenamed) {
        frag.append(
          h(
            'div',
            { class: 'cmp-paths' },
            h('div', { class: 'cmp-path old mono', title: f.oldPath }, f.oldPath),
            h('div', { class: 'cmp-path new mono', title: f.path }, f.path)
          )
        )
      }
      if (note) frag.append(note instanceof Node ? note : h('div', { class: 'dv-note cmp-note' }, note))
      if (f.binary) {
        frag.append((images && imagePreview(f, images)) || h('div', { class: 'dv-note' }, t('Binary file: no text to compare')))
        clear(panesEl).append(frag)
        panesEl.scrollTop = 0
        return
      }
      if (!parts.length) {
        if (!note) {
          if (isRenamed) {
            frag.append(h('div', { class: 'dv-note' }, t('File renamed with no content changes')))
          } else if (kind === 'added' || kind === 'deleted') {
            const msg = kind === 'added' ? t('Empty new file') : t('Empty deleted file')
            frag.append(
              h(
                'div',
                { class: 'cmp-block cmp-empty-block' },
                h('div', { class: `cmp-side old${kind === 'added' ? ' empty-side' : ''}` }, kind === 'deleted' && h('div', { class: 'dv-note' }, msg)),
                h('div', { class: `cmp-side new${kind === 'deleted' ? ' empty-side' : ''}` }, kind === 'added' && h('div', { class: 'dv-note' }, msg))
              )
            )
          } else {
            frag.append(h('div', { class: 'dv-note' }, t('No content changes')))
          }
        }
        clear(panesEl).append(frag)
        panesEl.scrollTop = 0
        return
      }
      const CHUNK_SIZE = 400
      const CHUNK_MIN = 500
      const activeCols = []
      const xPeers = []
      const pendingX = new WeakMap()
      const changes = []
      let curChangeIdx = -1
      let manualScroll = false
      let autoScrollTarget = null
      let autoScrollClearRaf = 0
      const setPaneScrollTop = (y) => {
        const max = Math.max(0, panesEl.scrollHeight - panesEl.clientHeight)
        const clamped = Math.max(0, Math.min(y, max))
        if (Math.abs(panesEl.scrollTop - clamped) <= 0.5) {
          autoScrollTarget = null
          return
        }
        autoScrollTarget = clamped
        panesEl.scrollTop = clamped
        autoScrollTarget = panesEl.scrollTop
        if (autoScrollClearRaf) cancelAnimationFrame(autoScrollClearRaf)
        autoScrollClearRaf = requestAnimationFrame(() => {
          autoScrollClearRaf = requestAnimationFrame(() => {
            autoScrollClearRaf = 0
            autoScrollTarget = null
          })
        })
      }
      let hasChunks = false
      let curScrollX = 0
      const isColVisible = (c, pr) => {
        const blk = c.parentElement
        if (!blk?.classList.contains('cmp-chunk')) return true
        const r = blk.getBoundingClientRect()
        return r.bottom >= pr.top - 400 && r.top <= pr.bottom + 400
      }
      const setX = (el, x) => {
        const prev = el.scrollLeft
        if (Math.abs(prev - x) <= 0.5) return
        el.scrollLeft = x
        if (el.scrollLeft !== prev) pendingX.set(el, el.scrollLeft)
      }
      let syncingX = false
      const syncX = (src) => {
        if (syncingX) return
        const x = src.scrollLeft
        if (pendingX.has(src)) {
          const exp = pendingX.get(src)
          pendingX.delete(src)
          if (Math.abs(x - exp) <= 1) return
        }
        syncingX = true
        curScrollX = x
        const pr = hasChunks ? panesEl.getBoundingClientRect() : null
        for (const el of xPeers) {
          if (el !== src && (!hasChunks || !el.parentElement?.classList.contains('cmp-chunk') || isColVisible(el, pr))) setX(el, x)
        }
        syncingX = false
      }
      const addPeer = (el) => {
        xPeers.push(el)
        el.addEventListener('scroll', () => syncX(el), { passive: true })
      }
      const registerCols = (oldCol, newCol) => {
        if (!oldCol || !newCol) return
        for (const c of [oldCol, newCol]) {
          if (!c.classList.contains('empty-side')) {
            activeCols.push(c)
            addPeer(c)
          }
        }
      }
      const buildOneBlock = (pairs, start, end, chunked) => {
        if (wrapOn) {
          const block = document.createElement('div')
          block.className = chunked ? 'cmp-block cmp-grid cmp-wchunk' : 'cmp-block cmp-grid'
          if (chunked) block.style.setProperty('--cmp-h', `${(end - start) * 20}px`)
          const partsHtml = new Array((end - start) * 2)
          const oldExtra = kind === 'added' ? ' old empty-side' : ' old'
          const newExtra = kind === 'deleted' ? ' new empty-side' : ' new'
          for (let i = start; i < end; i++) {
            const idx = (i - start) * 2
            partsHtml[idx] = renderCmpLineHtml(kind === 'added' ? null : pairs[i].left, 'old', oldExtra)
            partsHtml[idx + 1] = renderCmpLineHtml(kind === 'deleted' ? null : pairs[i].right, 'new', newExtra)
          }
          block.innerHTML = partsHtml.join('')
          return { block, oldCol: null, newCol: null }
        }
        const oldCol = document.createElement('div')
        oldCol.className = `cmp-side old${kind === 'added' ? ' empty-side' : ''}`
        const newCol = document.createElement('div')
        newCol.className = `cmp-side new${kind === 'deleted' ? ' empty-side' : ''}`
        if (kind !== 'added') {
          const oldLines = document.createElement('div')
          oldLines.className = 'cmp-lines'
          const partsHtml = new Array(end - start)
          for (let i = start; i < end; i++) partsHtml[i - start] = renderCmpLineHtml(pairs[i].left, 'old')
          oldLines.innerHTML = partsHtml.join('')
          oldCol.append(oldLines)
        }
        if (kind !== 'deleted') {
          const newLines = document.createElement('div')
          newLines.className = 'cmp-lines'
          const partsHtml = new Array(end - start)
          for (let i = start; i < end; i++) partsHtml[i - start] = renderCmpLineHtml(pairs[i].right, 'new')
          newLines.innerHTML = partsHtml.join('')
          newCol.append(newLines)
        }
        const block = document.createElement('div')
        block.className = chunked ? 'cmp-block cmp-chunk' : 'cmp-block'
        if (chunked) block.style.setProperty('--cmp-h', `${(end - start) * 20}px`)
        block.append(oldCol, newCol)
        return { block, oldCol, newCol }
      }
      let hbarRaf = 0
      const scheduleHbar = () => {
        if (wrapOn || hbarRaf) return
        hbarRaf = requestAnimationFrame(() => {
          hbarRaf = 0
          if (panesEl.isConnected) syncHbar?.()
        })
      }
      const buildBlocks = (lines, collectChanges = false) => {
        const pairs = pairLines(lines)
        for (const pr of pairs) {
          if (pr.changed && pr.left && pr.right) {
            pr.left.mark = markChange(pr.left.t, pr.right.t)
            pr.right.mark = markChange(pr.right.t, pr.left.t)
          }
        }
        const outFrag = document.createDocumentFragment()
        const cols = []
        const chunked = pairs.length > CHUNK_MIN
        if (chunked && !wrapOn) hasChunks = true
        const step = chunked ? CHUNK_SIZE : pairs.length || 1
        let activeRun = null
        for (let i = 0; i < pairs.length; i += step) {
          const end = Math.min(i + step, pairs.length)
          const { block, oldCol, newCol } = buildOneBlock(pairs, i, end, chunked)
          outFrag.append(block)
          if (oldCol && newCol) cols.push([oldCol, newCol])
          if (collectChanges) {
            const oldKids = wrapOn ? null : oldCol?.firstElementChild?.children
            const newKids = wrapOn ? null : newCol?.firstElementChild?.children
            const gridKids = wrapOn ? block.children : null
            for (let p = i; p < end; p++) {
              const pr = pairs[p]
              const isChg = pr.left?.k === 'del' || pr.right?.k === 'add'
              if (!isChg) {
                activeRun = null
                continue
              }
              const local = p - i
              const oldEl = wrapOn ? gridKids[local * 2] : oldKids?.[local] || null
              const newEl = wrapOn ? gridKids[local * 2 + 1] : newKids?.[local] || null
              if (!activeRun) {
                const anchor =
                  (pr.left?.k === 'del' && oldEl) ||
                  (pr.right?.k === 'add' && newEl) ||
                  oldEl ||
                  newEl
                activeRun = { anchor, els: [] }
                changes.push(activeRun)
              }
              if (oldEl) activeRun.els.push(oldEl)
              if (newEl) activeRun.els.push(newEl)
            }
          }
        }
        return { frag: outFrag, cols, chunked }
      }
      let syncHbar = null
      let tailEl = null
      let tailH = 0
      let hasBlocksOrFolds = false
      for (const part of parts) {
        if (part.head != null) {
          frag.append(
            h(
              'div',
              { class: 'dv-hunk cmp-head' },
              h('span', { class: 'dv-range' }, part.head),
              part.context && h('span', { class: 'dv-ctx mono' }, part.context)
            )
          )
        } else if (part.hidden) {
          hasBlocksOrFolds = true
          const hiddenLines = part.hidden
          const btn = h('button', { type: 'button', class: 'cmp-fold' }, (hiddenLines.length === 1 ? t('{n} hidden line', { n: 1 }) : t('{n} hidden lines', { n: hiddenLines.length })))
          btn.addEventListener('click', () => {
            if (panesRaf) {
              cancelAnimationFrame(panesRaf)
              panesRaf = 0
            }
            const wasFocused = document.activeElement === btn
            let anchor = btn.nextElementSibling
            while (anchor && (anchor.classList.contains('cmp-hbar') || anchor.classList.contains('cmp-tail') || anchor.classList.contains('dv-more'))) {
              anchor = anchor.nextElementSibling
            }
            const beforeTop = anchor ? anchor.getBoundingClientRect().top : null
            const prevScroll = panesEl.scrollTop
            const { frag: blockFrag, cols, chunked } = buildBlocks(hiddenLines, false)
            btn.replaceWith(blockFrag)
            for (const [oldCol, newCol] of cols) registerCols(oldCol, newCol)
            if (!chunked) syncHbar?.()
            if (anchor) {
              const afterTop = anchor.getBoundingClientRect().top
              const target = Math.max(0, panesEl.scrollTop + (afterTop - beforeTop) / ZOOM)
              const maxScroll = Math.max(0, panesEl.scrollHeight - panesEl.clientHeight)
              if (tailEl) {
                if (target > maxScroll) {
                  tailH += Math.ceil(target - maxScroll)
                  tailEl.style.height = `${tailH}px`
                } else if (tailH > 0) {
                  tailH = Math.max(0, tailH - Math.floor(maxScroll - target))
                  tailEl.style.height = tailH ? `${tailH}px` : ''
                }
              }
              setPaneScrollTop(target)
            } else if (tailEl && tailH > 0) {
              const maxScroll = Math.max(0, panesEl.scrollHeight - panesEl.clientHeight)
              if (maxScroll > prevScroll) {
                tailH = Math.max(0, tailH - Math.floor(maxScroll - prevScroll))
                tailEl.style.height = tailH ? `${tailH}px` : ''
              }
              setPaneScrollTop(prevScroll)
            }
            if (chunked) scheduleHbar()
            if (wasFocused) panesEl.focus({ preventScroll: true })
          })
          frag.append(btn)
        } else if (part.lines) {
          hasBlocksOrFolds = true
          const { frag: blockFrag, cols } = buildBlocks(part.lines, true)
          for (const [oldCol, newCol] of cols) registerCols(oldCol, newCol)
          frag.append(blockFrag)
        }
      }
      if (moreEl) frag.append(moreEl)
      if (hasBlocksOrFolds) {
        tailEl = h('div', { class: 'cmp-tail', 'aria-hidden': 'true' })
        frag.append(tailEl)
        if (!wrapOn) {
          const oldSpacer = h('div', { class: 'cmp-hspacer' })
          const newSpacer = h('div', { class: 'cmp-hspacer' })
          const hOld = h('div', { class: 'cmp-hscroll old' }, oldSpacer)
          const hNew = h('div', { class: 'cmp-hscroll new' }, newSpacer)
          const hbar = h('div', { class: 'cmp-hbar' }, hOld, hNew)
          frag.append(hbar)
          addPeer(hOld)
          addPeer(hNew)
          let maxChunkScroll = 0
          let lastPaneW = 0
          syncHbar = () => {
            if (!hbar.isConnected) {
              hbarRo?.disconnect()
              hbarRo = null
              return
            }
            const paneW = panesEl.clientWidth
            if (paneW !== lastPaneW) {
              maxChunkScroll = 0
              lastPaneW = paneW
            }
            const pr = hasChunks ? panesEl.getBoundingClientRect() : null
            const visCols = hasChunks ? activeCols.filter((c) => isColVisible(c, pr)) : activeCols
            const curX = curScrollX || xPeers.reduce((m, el) => (el.parentElement?.classList.contains('cmp-chunk') ? m : Math.max(m, el.scrollLeft)), 0)
            panesEl.style.removeProperty('--cmp-w-old')
            panesEl.style.removeProperty('--cmp-w-new')
            let maxScroll = 0
            let oldW = 0
            let newW = 0
            for (const c of visCols) {
              const cw = c.clientWidth
              if (!oldW && c.classList.contains('old')) oldW = cw
              if (!newW && c.classList.contains('new')) newW = cw
              const sc = c.scrollWidth - cw
              if (sc > maxScroll) maxScroll = sc
            }
            if (hasChunks) {
              if (maxScroll > maxChunkScroll) maxChunkScroll = maxScroll
              else maxScroll = maxChunkScroll
            }
            const hOldW = hOld.clientWidth
            const hNewW = hNew.clientWidth
            if (maxScroll > 0) {
              panesEl.style.setProperty('--cmp-w-old', `${(oldW || hOldW) + maxScroll}px`)
              panesEl.style.setProperty('--cmp-w-new', `${(newW || hNewW) + maxScroll}px`)
            }
            oldSpacer.style.width = maxScroll > 0 ? `${hOldW + maxScroll}px` : '0px'
            newSpacer.style.width = maxScroll > 0 ? `${hNewW + maxScroll}px` : '0px'
            if (curX > 0) {
              const target = Math.min(curX, maxScroll)
              curScrollX = target
              for (const el of xPeers) {
                if (!hasChunks || !el.parentElement?.classList.contains('cmp-chunk') || isColVisible(el, pr)) setX(el, target)
              }
            }
          }
          if (typeof ResizeObserver === 'function') {
            hbarRo = new ResizeObserver(syncHbar)
            hbarRo.observe(panesEl)
          }
        }
        onPaneScroll = () => {
          if (autoScrollTarget !== null && Math.abs(panesEl.scrollTop - autoScrollTarget) <= 1.5) {
            autoScrollTarget = null
          } else {
            autoScrollTarget = null
            manualScroll = true
          }
          if (!hasChunks) return
          const pr = panesEl.getBoundingClientRect()
          syncingX = true
          for (const c of activeCols) {
            if (c.parentElement?.classList.contains('cmp-chunk') && isColVisible(c, pr)) setX(c, curScrollX)
          }
          syncingX = false
          scheduleHbar()
        }
      }
      const JUMP_PAD = 40
      setNavEnabled(changes.length > 0)
      cmpJump = (dir) => {
        if (!changes.length || !panesEl.isConnected) return
        const pr = panesEl.getBoundingClientRect()
        const pathsEl = panesEl.querySelector('.cmp-paths')
        const topEdge = pr.top + (pathsEl ? pathsEl.getBoundingClientRect().height : 0)
        const topOf = (i) => changes[i].anchor.getBoundingClientRect().top
        const lastAbove = () => {
          let lo = 0
          let hi = changes.length
          while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (topOf(mid) < topEdge - 1) lo = mid + 1
            else hi = mid
          }
          return lo - 1
        }
        let nextIdx = -1
        if (manualScroll) {
          if (dir > 0) {
            let lo = 0
            let hi = changes.length
            while (lo < hi) {
              const mid = (lo + hi) >> 1
              if (topOf(mid) > topEdge + 1) hi = mid
              else lo = mid + 1
            }
            if (lo < changes.length && lo === curChangeIdx && (topOf(lo) - topEdge) / ZOOM <= JUMP_PAD + 2) lo++
            nextIdx = lo < changes.length ? lo : -1
          } else {
            nextIdx = lastAbove()
          }
        } else if (dir > 0) {
          if (curChangeIdx < 0) nextIdx = 0
          else if (curChangeIdx + 1 < changes.length) nextIdx = curChangeIdx + 1
        } else {
          if (curChangeIdx > 0) nextIdx = curChangeIdx - 1
          else if (curChangeIdx < 0) nextIdx = lastAbove()
        }
        if (nextIdx < 0 || nextIdx >= changes.length) return
        if (curChangeIdx >= 0 && changes[curChangeIdx]) {
          for (const el of changes[curChangeIdx].els) el.classList.remove('cmp-cur')
        }
        curChangeIdx = nextIdx
        const ch = changes[curChangeIdx]
        for (const el of ch.els) el.classList.add('cmp-cur')
        if (ch.anchor) {
          const ar = ch.anchor.getBoundingClientRect()
          const target = Math.max(0, panesEl.scrollTop + (ar.top - topEdge) / ZOOM - JUMP_PAD)
          setPaneScrollTop(target)
        }
        manualScroll = false
      }
      // Keep the reader's line in place when the whole file replaces the patch preview.
      const wasScrolled = panesEl.scrollTop > 0
      let anchor = null
      if (previewFile === f) {
        anchor = $('.cmp-line:focus', panesEl)
        if (!anchor && wasScrolled) {
          const top = panesEl.getBoundingClientRect().top
          anchor = [...panesEl.querySelectorAll('.cmp-line[data-n]')].find((el) => el.getBoundingClientRect().bottom > top)
        }
      }
      const anchorTop = anchor?.getBoundingClientRect().top
      const focused = anchor === document.activeElement
      const side = anchor?.closest('.old') ? 'old' : 'new'
      clear(panesEl).append(frag)
      const line = anchor && $(`.${side}${wrapOn ? '' : ' '}.cmp-line[data-n="${anchor.dataset.n}"]`, panesEl)
      if (line) {
        if (focused) line.focus({ preventScroll: true })
        setPaneScrollTop(panesEl.scrollTop + (line.getBoundingClientRect().top - anchorTop) / ZOOM)
        manualScroll = true
      } else if (wasScrolled) {
        autoScrollTarget = 0
        panesEl.scrollTop = 0
        autoScrollClearRaf = requestAnimationFrame(() => {
          autoScrollClearRaf = requestAnimationFrame(() => {
            autoScrollClearRaf = 0
            autoScrollTarget = null
          })
        })
      } else {
        panesEl.scrollTop = 0
      }
      panesRaf = requestAnimationFrame(() => {
        panesRaf = 0
        if (!panesEl.isConnected) return
        if (!manualScroll) scrollToFirstChange(panesEl, setPaneScrollTop)
        syncHbar?.()
      })
    }

    const drawHunks = (f, note = null) => {
      if (f.binary) return drawPanes(f, [], note)
      const lineCount = f.hunks.reduce((acc, hk) => acc + hk.lines.length, 0)
      let budget = expanded.has(f) ? Infinity : MAX_LINES
      const parts = []
      for (const hk of f.hunks) {
        if (budget <= 0) break
        const last = hk.newStart + Math.max(0, hk.newCount - 1)
        const head = hk.newCount
          ? last > hk.newStart
            ? t('Lines {from}–{to}', { from: hk.newStart, to: last })
            : t('Line {n}', { n: hk.newStart })
          : t('Removed at line {n}', { n: hk.oldStart })
        parts.push({ head, context: hk.context })
        const lines = hk.lines.length > budget ? hk.lines.slice(0, budget) : hk.lines
        budget -= lines.length
        parts.push({ lines })
      }
      const moreEl =
        !expanded.has(f) && lineCount > MAX_LINES
          ? h(
              'div',
              { class: 'dv-note dv-more' },
              t('Showing the first {shown} of {total} lines.', { shown: MAX_LINES, total: lineCount }) + ' ',
              h('button', { class: 'btn sm', onClick: () => (expanded.add(f), drawHunks(f, note)) }, t('Show all {n} lines', { n: lineCount }))
            )
          : null
      drawPanes(f, parts, note, moreEl)
    }

    const drawFileContent = (f) => {
      const mySeq = ++loadSeq
      previewFile = null
      if (!whole) return drawHunks(f)
      const current = () => mySeq === loadSeq && files[selIdx] === f && root.contains(panesEl) && activeMode() === 'compare'
      const loading = () => h('div', { class: 'dv-note cmp-progress', role: 'status' }, t('Loading file…'))
      const retry = (message) => drawHunks(f, [message, ' ', h('button', {
        class: 'btn sm', type: 'button', onClick: () => {
          panesEl.focus({ preventScroll: true })
          wholeCache.delete(f)
          wholeDone.delete(f)
          drawFileContent(f)
        }
      }, t('Try again'))])
      const noteLarge = () => t('This file is too large to show whole. Showing its changed parts.')
      const noteChanged = () => t('This file changed after the diff was made. Refresh to see it whole.')
      const noteCut = () => t('This diff was cut because it is very large. Showing the parts that arrived.')
      const noteErr = (reason) => t('The whole file could not be loaded ({reason}). Showing its changed parts.', { reason })
      if (f.binary) return drawPanes(f, [])
      if (cutFileSet.has(f) && whole.collapsed?.has(f.path)) {
        drawHunks(f, loading())
        if (!patchCache.has(f)) patchCache.set(f, whole.patch(f))
        patchCache.get(f).then(({ diff, changed, tooLarge, unavailable }) => {
          if (!current()) return
          if (changed) return drawHunks(f, t('The merge request changed. Reopen the diff to refresh it.'))
          if (tooLarge || unavailable) return drawHunks(f, noteCut())
          const [patch] = parseDiff(diff || '')
          if (patch?.path !== f.path || (!patch.hunks.length && !patch.binary)) return drawHunks(f, noteCut())
          total[0] += patch.add - f.add
          total[1] += patch.del - f.del
          Object.assign(f, patch, { _cutStub: false })
          cutFileSet.delete(f)
          patchCache.delete(f)
          updateTotals()
          updateFileMeta($('.cmp-file.sel', wrap), f)
          updateOpenBtn()
          drawFileContent(f)
        }).catch((err) => {
          patchCache.delete(f)
          if (current()) retry(t('Could not load changes: {error}', { error: err.message }))
        })
        return
      }
      if (cutFileSet.has(f)) return drawHunks(f, noteCut())
      const kind = fileKind(f)
      if (!f.hunks.length) return drawPanes(f, [])
      // the hunks are the whole file only when the headers say new or deleted, not from the hunk shape alone
      if ((kind === 'added' && f.badges.includes('new')) || (kind === 'deleted' && f.badges.includes('deleted'))) {
        let lines = 0
        let bytes = 0
        for (const hk of f.hunks) {
          for (const ln of hk.lines) {
            lines++
            bytes += UTF8_ENC.encode(stripCr(ln.t)).length + (ln.noEol ? 0 : 1)
            if (lines > WHOLE_MAX_LINES || bytes > WHOLE_MAX_BYTES) break
          }
          if (lines > WHOLE_MAX_LINES || bytes > WHOLE_MAX_BYTES) break
        }
        if (lines > WHOLE_MAX_LINES || bytes > WHOLE_MAX_BYTES) return drawHunks(f, noteLarge())
        return drawPanes(f, f.hunks.map((hk) => ({ lines: hk.lines })))
      }
      const applyWholeResult = (settled) => {
        if (!settled.ok) {
          const reason = settled.val?.message || String(settled.val)
          const transient = settled.val?.code === 'timeout' || /timed? ?out|network|could not be reached|could not reach|temporar|ECONNRESET|HTTP (?:429|5\d\d)\b/i.test(reason)
          return whole.preview && transient ? retry(noteErr(reason)) : drawHunks(f, noteErr(reason))
        }
        const ans = settled.val
        if (!ans) return drawHunks(f, noteErr(t('empty response')))
        if (ans.tooLarge) return drawHunks(f, noteLarge())
        if (ans.binary) return drawHunks(f, noteErr(t('binary file')))
        if (ans.bytes > WHOLE_MAX_BYTES) return drawHunks(f, noteLarge())
        if (typeof ans.text !== 'string') return drawHunks(f, noteErr(t('invalid content')))
        const sz = sideSize(f, ans.text)
        if (Math.max(sz.oldLines, sz.newLines) > WHOLE_MAX_LINES || Math.max(sz.oldBytes, sz.newBytes) > WHOLE_MAX_BYTES) {
          return drawHunks(f, noteLarge())
        }
        if (f.newId ? !(ans.id && ans.id.startsWith(f.newId)) : !whole.pinned) {
          return drawHunks(f, noteChanged())
        }
        const res = wholeRows(f, ans.text, false)
        if (res.why === 'cut') return drawHunks(f, noteCut())
        if (res.why) return drawHunks(f, noteChanged())
        drawPanes(f, foldRows(res.lines))
      }
      if (wholeDone.has(f)) return applyWholeResult(wholeDone.get(f))
      if (whole.preview) {
        drawHunks(f, loading())
        previewFile = f
      } else drawPanes(f, [],
        h(
          'div',
          { class: 'cmp-loading', role: 'status', 'aria-live': 'polite' },
          h('div', { class: 'inline-skeleton', 'aria-hidden': 'true' }, h('span'), h('span'), h('span')),
          h('span', { class: 'cmp-loading-text' }, t('Loading file…'))
        )
      )
      let p = wholeCache.get(f)
      if (!p) {
        try {
          p = Promise.resolve(whole.get(f))
        } catch (err) {
          p = Promise.reject(err)
        }
        wholeCache.set(f, p)
        p.then(
          (val) => wholeDone.set(f, { ok: true, val }),
          (err) => wholeDone.set(f, { ok: false, val: err })
        )
      }
      p.then(
        (val) => {
          if (!current()) return
          applyWholeResult({ ok: true, val })
        },
        (err) => {
          if (!current()) return
          applyWholeResult({ ok: false, val: err })
        }
      )
    }

    if (files.length > 1) {
      const listId = ++cmpListSeq
      const listEl = h('div', { class: 'cmp-list', role: 'listbox', tabindex: '0', 'aria-label': t('Changed files') })
      const rows = []
      const selectFile = (idx) => {
        if (idx < 0 || idx >= files.length) return
        selIdx = idx
        if (keep) keep.path = files[selIdx].path
        updateOpenBtn()
        rows.forEach((r, i) => {
          const on = i === selIdx
          r.classList.toggle('sel', on)
          r.setAttribute('aria-selected', on ? 'true' : 'false')
        })
        listEl.setAttribute('aria-activedescendant', rows[selIdx].id)
        rows[selIdx].scrollIntoView({ block: 'nearest' })
        drawFileContent(files[selIdx])
      }
      files.forEach((f, i) => {
        const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : ''
        const name = f.path.slice(dir.length)
        const row = h(
          'div',
          {
            id: `cmp-opt-${listId}-${i}`,
            class: `cmp-file${i === selIdx ? ' sel' : ''}`,
            role: 'option',
            'aria-selected': i === selIdx ? 'true' : 'false',
            'data-path': f.path,
            onClick: () => {
              selectFile(i)
              listEl.focus({ preventScroll: true })
            }
          },
          h('div', { class: 'cmp-file-main' }, h('span', { class: 'cmp-name' }, name), dir && h('span', { class: 'cmp-dir dim' }, dir)),
          h('div', { class: 'cmp-file-meta' })
        )
        updateFileMeta(row, f)
        rows.push(row)
        listEl.append(row)
      })
      listEl.setAttribute('aria-activedescendant', rows[selIdx].id)
      listEl.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return
        e.preventDefault()
        e.stopPropagation()
        const next =
          e.key === 'ArrowDown' ? Math.min(files.length - 1, selIdx + 1)
          : e.key === 'ArrowUp' ? Math.max(0, selIdx - 1)
          : e.key === 'Home' ? 0
          : files.length - 1
        if (next === selIdx) return
        selectFile(next)
      })

      const grip = h('div', {
        class: 'cmp-grip',
        role: 'separator',
        'aria-orientation': 'vertical',
        tabindex: '0',
        'aria-label': t('Resize file list'),
        'aria-valuemin': String(LIST_MIN),
        title: t('Drag to resize')
      })
      const maxListW = () => Math.max(LIST_MIN, Math.floor((root.parentElement?.clientWidth || root.clientWidth || 1000) / 2))
      const applyW = (w) => {
        const max = maxListW()
        const cw = Math.round(Math.max(LIST_MIN, Math.min(w, max)))
        listEl.style.width = `${cw}px`
        grip.setAttribute('aria-valuemax', String(max))
        grip.setAttribute('aria-valuenow', String(cw))
        return cw
      }
      applyW(listWidth)
      syncListWidth = () => applyW(listWidth)
      grip.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return
        const start = listEl.offsetWidth
        let last = start
        dragEdge(e, grip, {
          start,
          size: (w) => {
            last = applyW(w)
            listWidth = last
          },
          done: () => store.set('compareListWidth', last)
        })
      })
      grip.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return
        e.preventDefault()
        e.stopPropagation()
        const step = e.shiftKey ? 40 : 16
        const target =
          e.key === 'ArrowLeft' ? listEl.offsetWidth - step
          : e.key === 'ArrowRight' ? listEl.offsetWidth + step
          : e.key === 'Home' ? LIST_MIN
          : maxListW()
        listWidth = applyW(target)
        store.set('compareListWidth', listWidth)
      })
      wrap.append(listEl, grip, panesEl)
    } else {
      syncListWidth = null
      wrap.append(panesEl)
    }
    clear(body).append(wrap)
    drawFileContent(files[selIdx])
  }
  function draw() {
    const cur = activeMode()
    drawBar()
    root.classList.toggle('dv-wrapped', wrapOn)
    root.classList.toggle('dv-split', cur === 'split')
    root.classList.toggle('cmp', cur === 'compare')
    if (cur === 'compare') return drawCompare()
    loadSeq++
    cmpJump = null
    setNavEnabled(false)
    hbarRo?.disconnect()
    hbarRo = null
    body.classList.remove('cmp-host')
    syncListWidth = null
    const frag = document.createDocumentFragment()
    for (const f of files) {
      if (f._cutStub) continue
      const showHead = files.length > 1 || !!onLine || f.badges.length > 0 // one plain file: the panel title names it
      const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : ''
      if (showHead) frag.append(
        h(
          'div',
          { class: 'dv-file' },
          icon('file', 13),
          h(
            'span',
            { class: openIn === null ? 'dv-path' : 'dv-path link', 'data-open': f.path, title: openIn === null ? null : t('Open {file} in the editor', { file: f.path }), onClick: () => openIn !== null && openRepoFile(f.path, openIn) },
            dir && h('span', { class: 'dim' }, dir),
            h('strong', null, f.path.slice(dir.length))
          ),
          ...f.badges.map((b) => h('span', { class: `pill dv-${b}` }, { new: t('new'), deleted: t('deleted'), renamed: t('renamed') }[b] || b)),
          f.badges.includes('renamed') && f.oldPath !== f.path && h('span', { class: 'dim mono' }, t('from {path}', { path: f.oldPath })),
          h('span', { class: 'grow' }),
          h('span', { class: 'dv-count' }, h('span', { class: 'a' }, `+${f.add}`), h('span', { class: 'd' }, `−${f.del}`))
        )
      )
      if (f.binary) frag.append((images && imagePreview(f, images)) || h('div', { class: 'dv-note' }, t('Binary file: no text to compare')))
      const lineCount = f.hunks.reduce((t, hk) => t + hk.lines.length, 0)
      let budget = expanded.has(f) ? Infinity : MAX_LINES
      for (const hk of f.hunks) {
        if (budget <= 0) break
        const patch = patches[hk.patch]
        const last = hk.newStart + Math.max(0, hk.newCount - 1)
        frag.append(
          h(
            'div',
            { class: 'dv-hunk' },
            h('span', { class: 'dv-range' }, hk.newCount ? (last > hk.newStart ? t('Lines {from}–{to}', { from: hk.newStart, to: last }) : t('Line {n}', { n: hk.newStart })) : t('Removed at line {n}', { n: hk.oldStart })),
            hk.context && h('span', { class: 'dv-ctx mono' }, hk.context),
            h('span', { class: 'grow' }),
            // one file with one hunk: the header's whole-file pair does the same, so the hunk row shows none
            patch && !(files.length === 1 && f.hunks.length === 1) && hunkActions.map((a) => h('button', { class: `hunk-btn ${a.danger ? 'danger' : ''}`, title: t('{action} this hunk', { action: a.label }), onClick: () => a.run(patch) }, icon(a.icon, 11), a.label))
          )
        )
        const lines = hk.lines.length > budget ? hk.lines.slice(0, budget) : hk.lines
        budget -= lines.length
        const pairs = pairLines(lines)
        for (const pr of pairs) {
          if (pr.changed && pr.left && pr.right) {
            pr.left.mark = markChange(pr.left.t, pr.right.t)
            pr.right.mark = markChange(pr.right.t, pr.left.t)
          }
        }
        if (cur === 'split') {
          for (const pr of pairs) {
            const lk = pr.left ? pr.left.k : 'none'
            const rk = pr.right ? (pr.right.k === 'ctx' && pr.left ? 'ctx' : pr.right.k) : 'none'
            frag.append(
              h(
                'div',
                { class: 'ds' },
                clickable(h('div', { class: `ds-side ${lk}` }, ...cell(pr.left, 'old', f)), f, pr.left, 'old'),
                clickable(h('div', { class: `ds-side ${rk}` }, ...cell(pr.right, 'new', f)), f, pr.right, 'new')
              )
            )
          }
        } else {
          for (const ln of lines) {
            const side = ln.k === 'del' ? 'old' : 'new'
            frag.append(
              clickable(
                h('div', { class: `l ${ln.k}` }, h('span', { class: 'n' }, ln.k === 'add' ? '' : ln.o), h('span', { class: 'n' }, ln.k === 'del' ? '' : ln.n), h('span', { class: 'sg' }, ln.k === 'add' ? '+' : ln.k === 'del' ? '−' : ''), h('span', { class: 'c' }, ...(ln.mark || [ln.t]))),
                f,
                ln,
                side
              )
            )
          }
        }
      }
      if (!expanded.has(f) && lineCount > MAX_LINES)
        frag.append(
          h(
            'div',
            { class: 'dv-note dv-more' },
            t('Showing the first {shown} of {total} lines.', { shown: MAX_LINES, total: lineCount }) + ' ',
            h('button', { class: 'btn sm', onClick: () => (expanded.add(f), draw()) }, t('Show all {n} lines', { n: lineCount }))
          )
        )
    }
    clear(body).append(frag)
  }
  const attachHost = () => {
    const host = root.parentElement
    if (!host || !root.isConnected) {
      if (!ro) requestAnimationFrame(() => root.isConnected && attachHost())
      return
    }
    const syncWidth = () => {
      // a sheet covered by another one is detached and comes back on Back: keep observing
      if (!root.isConnected) return
      const next = host.clientWidth >= MIN_COMPARE
      const nextRoomy = host.clientWidth >= SPLIT_MIN
      if (nextRoomy !== roomy) { roomy = nextRoomy; if (mode === 'split') { draw(); if (next === wide) { measured = true; return } } else drawBar() }
      const first = !measured
      measured = true
      if (!first && next === wide) {
        if (wide && mode === 'compare') syncListWidth?.()
        return
      }
      wide = next
      if (mode === 'compare') draw()
      else if (!first || wide) drawBar()
    }
    syncWidth()
    if (typeof ResizeObserver === 'function' && !ro) {
      ro = new ResizeObserver(syncWidth)
      ro.observe(host)
    }
  }
  if (mode === 'compare') drawBar()
  else draw()
  queueMicrotask(attachHost)
  root._dispose = () => (ro?.disconnect(), hbarRo?.disconnect()) // a view that draws a new diff in its place drops this one's observer
  // the checkout was found after the diff was drawn: Open file and the file names become links in place
  openLater?.then((p) => {
    if (p === null) return
    openIn = p
    openBtn.disabled = false
    updateOpenBtn()
    for (const el of root.querySelectorAll('.dv-path[data-open]')) {
      el.classList.add('link')
      el.title = t('Open {file} in the editor', { file: el.dataset.open })
    }
  }, () => {})
  return root
}

async function openRepoFile(file, repo) {
  try {
    await request('file.open', { repo: repo || state.repo, file }, 20000)
  } catch (e) {
    toast(e.message, 'error')
  }
}

/** The list on the left, the selected item's diff on the right (Commit and Stash tabs, full tab only). */
function splitWrap(root, hint) {
  const empty = () => h('div', { class: 'empty' }, icon('file', 26), h('div', null, hint), h('div', { class: 'dim kbd-hint' }, t('↑ ↓ move between files')))
  const pane = h('div', { class: 'diff-pane' }, empty())
  pane._empty = (keepSelection = false) => {
    // round 9r, item 15: Close takes a narrow pane back to the list, at the row that was open
    const lifted = !!pane.style.minHeight
    pane.style.minHeight = ''
    if (lifted) root.querySelector('.item.sel')?.scrollIntoView({ block: 'nearest' })
    clear(pane).append(empty())
    if (keepSelection) return
    root.querySelectorAll('.item.sel').forEach((x) => x.classList.remove('sel'))
    if (state.tab === 'changes') state.changesSel = null
  }
  root.classList.add('changes-list')
  root.classList.remove('view')
  return h('div', { class: 'view changes-split' }, root, pane)
}
const commitDiffs = lastAnswers(12) // repository|commit|file -> its diff, read or on its way: a commit does not change
/** One file's diff in a commit. A picture is read beside its diff, not after it. */
function commitFileDiffAt(hash, file) {
  if (!/^[0-9a-f]{40,64}$/.test(String(hash))) return call('commitFileDiff', { hash, file })
  if (IMAGE_RE.test(file)) pictureAt(hash, file).catch(() => {})
  const key = `${state.repo}|${hash}|${file}`
  let p = commitDiffs.get(key)
  if (!p) {
    p = call('commitFileDiff', { hash, file })
    commitDiffs.set(key, p)
    p.catch(() => commitDiffs.get(key) === p && commitDiffs.delete(key))
  }
  return p
}
// Before/after preview of a changed image. images = { old, new }: the revision of each side
// ('' working tree, ':' index, a commit), or null when that side does not exist.
const IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|ico|avif|svg)$/i
const pictures = lastAnswers(8) // repository|commit|file -> the read under way or done: a commit's picture never changes
/** A picture at a revision ('' the working file, ':' the staged one). Only a full commit hash is kept. */
function pictureAt(ref, file) {
  if (!/^[0-9a-f]{40,64}$/.test(String(ref))) return call('fileImage', { ref, file })
  const key = `${state.repo}|${ref}|${file}`
  let p = pictures.get(key)
  if (!p) {
    p = call('fileImage', { ref, file })
    pictures.set(key, p)
    p.catch(() => pictures.get(key) === p && pictures.delete(key))
  }
  return p
}
function imagePreview(f, images) {
  if (!IMAGE_RE.test(f.path)) return null
  const oldRef = f.badges.includes('new') ? null : images.old
  const newRef = f.badges.includes('deleted') ? null : images.new
  const side = (label, ref, file, del) => {
    const box = h('div', { class: 'img-side' }, h('div', { class: 'img-label ' + (del ? 'del' : 'add') }, label), h('div', { class: 'img-frame' }, h('div', { class: 'inline-skeleton' }, h('span'), h('span'))))
    const meta = h('div', { class: 'img-meta dim' })
    box.append(meta)
    pictureAt(ref, file).then(
      ({ src, size }) => {
        const img = h('img', { src, alt: file })
        img.onload = () => (meta.textContent = `${img.naturalWidth} × ${img.naturalHeight} · ${size < 1024 ? size + ' B' : size < 1048576 ? (size / 1024).toFixed(1) + ' KB' : (size / 1048576).toFixed(1) + ' MB'}`)
        img.onclick = () => openRepoFile(file)
        img.title = t('Open in the editor')
        clear(box.querySelector('.img-frame')).append(img)
      },
      (e) => clear(box.querySelector('.img-frame')).append(h('div', { class: 'dv-note' }, e.message))
    )
    return box
  }
  const sides = []
  if (oldRef != null) sides.push(side(newRef == null ? t('Deleted') : t('Before'), oldRef, f.oldPath || f.path, true))
  if (newRef != null) sides.push(side(oldRef == null ? t('Added') : t('After'), newRef, f.path, false))
  if (!sides.length) return null
  return h('div', { class: 'img-preview' + (sides.length > 1 ? ' two' : '') }, ...sides)
}

/**
 * A file's diff, in the full tab's pane or a sheet. `whole.spec` (a local diff's description) offers Detach;
 * `whole.live` (a detached working-tree or staged diff) reads it again when shown and every 4 seconds, and
 * shows `whole.empty` when nothing is left. `hunkActions` and `images` may be functions, asked at each read.
 */
let refilling = false // a redraw shows the selected file again
const emptyDiff = (message, fileNav) => {
  const empty = h('div', { class: 'empty' }, message)
  return fileNav ? h('div', null, h('div', { class: 'dv-bar' }, fileNav), empty) : empty
}

async function showDiff(title, loader, actions = [], hunkActions, images, whole) {
  // In the Commit and Stash tabs the diff opens beside the list, not over it (unless opened from inside an active sheet).
  const pane = IN_TAB && (refilling || !state.sheets.length) && (state.tab === 'changes' || state.tab === 'stash') ? document.querySelector('#main .diff-pane') : null
  let sheet
  const spec = whole?.spec
  // closes the view only while it still shows this diff (the pane may have moved on to another file)
  const inChanges = spec && whole.fileNav
  const detach = spec && detachBtn(() => ({ sheet: spec, label: diffLabel(spec), changes: inChanges && changesContext() }), () => {
    if (sheet.inPane ? !detach.isConnected : state.sheets.at(-1) !== sheet) return
    if (inChanges && sameChange(state.changesSel, spec)) state.changesSel.detached = true
    if (sheet.inPane) pane._empty?.(!!inChanges)
    else closeSheet()
  })
  if (detach) actions = [...actions, detach]
  if (pane) {
    clear(pane).append(
      h('div', { class: 'sheet-head' }, h('div', { class: 'sheet-title', title }, title), ...actions, h('span', { class: 'sheet-sep' }), iconBtn('x', t('Close'), () => pane._empty?.(), { class: 'icon-btn sheet-close' })),
      h('div', { class: 'sheet-body' }, h('div', { class: 'inline-skeleton' }, h('span'), h('span'), h('span')))
    )
    sheet = { el: pane, inPane: true }
    if (!refilling) liftOpened(pane)
  } else {
    openSheet(title, h('div', { class: 'empty' }, t('Loading…')), actions)
    sheet = state.sheets[state.sheets.length - 1]
  }
  if (inChanges) sheet.changesDiff = spec
  const keep = {}
  let loaded = false
  let failed = false
  let lastText = null
  let reading = false
  let again = false
  // this view's own body: once the pane moved on to another file (or was cleared), a late read draws nothing
  const viewBody = sheet.el.querySelector('.sheet-body')
  const wholeOpt = whole
    ? typeof whole.get === 'function'
      ? whole
      : {
          get: (f) => {
            const w = typeof whole === 'function' ? whole(f) : whole
            return call('fileText', { ref: w.ref, file: f.path })
          }
        }
    : undefined
  const load = async ({ quiet = false } = {}) => {
    if (reading) return void (again = true) // asked during a read that may predate the change: read once more after it
    reading = true
    try {
      const text = await loader()
      const body = viewBody
      // only the shared pane moves on to other files; a sheet covered by another one still gets its diff
      if (!body || (sheet.inPane && !body.isConnected)) return
      if (loaded && text === lastText) return // nothing changed: keep the scroll and the selection
      lastText = text
      const acts = typeof hunkActions === 'function' ? hunkActions() : hunkActions
      body.firstChild?._dispose?.()
      if (!text.trim() && (acts || whole?.live)) {
        const empty = emptyDiff(whole?.empty || t('No changes left in this file'), whole?.fileNav)
        loaded = true
        if (sheet.inPane && inChanges) clear(body).append(empty) // the refreshed list decides whether the selected entry is still present
        else if (sheet.inPane) clear(sheet.el).append(empty)
        else if (sheet.base) clear(body).append(empty) // a detached tab keeps its view: it says the file has no changes now
        else if (state.sheets.includes(sheet)) closeSheet()
        whole?.fileNav?._sync?.()
        return
      }
      clear(body).append(
        renderDiff(
          text,
          acts?.map((a) => ({
            ...a,
            run: repoAction(async (patch) => {
              if (a.danger && !(await confirmBox(t('Discard this hunk?'), t('The lines go back to how they were. This cannot be undone.'), t('Discard'), true))) return
              try {
                await call('applyPatch', { patch, ...a.args })
                toast(a.done)
              } catch (e) {
                toast(e.message, 'error')
              }
              await pollStatus(true)
              return load()
            })
          })),
          { images: typeof images === 'function' ? images() : images, keep, whole: wholeOpt, fileNav: whole?.fileNav }
        )
      )
      whole?.fileNav?._sync?.()
      loaded = true
    } catch (e) {
      if (!loaded && sheet.base) return (failed = true), notLoaded(whole?.what || 'diff')
      if (!quiet) toast(e.message, 'error')
    } finally {
      reading = false
      if (again && !failed) {
        again = false
        load({ quiet: true })
      }
    }
  }
  if (whole && typeof whole === 'object') whole.reload = () => load()
  await load()
  // a tab that could not load its view stays on that message: no timer reads behind it
  if (whole?.live && sheet.base && !failed) {
    onShown(() => load({ quiet: true }))
    setInterval(() => isShown() && load({ quiet: true }), 4000)
  }
}
/** A local diff's tab name: the file, then what it is compared to. */
const diffLabel = (s) =>
  s.kind === 'stash' ? `Stash ${String(s.hash).slice(0, 7)}` : `${basename(s.file)} ${{ worktree: 'working', index: 'staged', commitFile: String(s.rev).slice(0, 7), compareFile: `${String(s.a).slice(0, 7)}..${String(s.b).slice(0, 7)}` }[s.kind] || ''}`.slice(0, 40)
/** Every showDiff input of a detached local diff, from its description alone. */
function diffFromSpec(spec) {
  const file = spec.file
  if (spec.kind === 'commitFile')
    return { title: `${basename(file)} @ ${spec.rev.slice(0, 7)}`, loader: () => commitFileDiffAt(spec.rev, file), actions: [], images: { old: 'parent' in spec ? spec.parent : `${spec.rev}^`, new: spec.rev }, whole: { ref: spec.rev }, live: false }
  if (spec.kind === 'compareFile')
    return { title: basename(file), loader: () => call('compareFileDiff', { a: spec.a, b: spec.b, file }), actions: [], images: { old: spec.a, new: spec.b }, whole: { ref: spec.b }, live: false }
  // working tree or index: the file's state, asked at each read, says how to read its diff, or that there is none
  const staged = spec.kind === 'index'
  let untracked = false
  const { nav, refresh } = detachedChangesNav(spec)
  const whole = { ref: staged ? ':' : '', live: true, fileNav: nav, empty: staged ? t('No staged changes for {file}', { file }) : t('No changes in the working tree for {file}', { file }) }
  let listedAt = 0
  let lastSt = null
  const loader = async () => {
    // the list around this file: read when the tab is shown and before a move; the 4-second re-read asks for it at most every 15 seconds
    if (Date.now() - listedAt > 15000) (listedAt = Date.now()), refresh()
    const off = (v) => actions.forEach((b) => (b.disabled = v))
    const { state: st, untracked: u } = await call('fileStatus', { file }).catch((e) => {
      off(true)
      throw e
    })
    // the file actions are on only while a change is on screen (the name may even be a folder now), and act
    // on the file as the diff on screen read it
    if (!(staged ? ['staged', 'both'] : ['modified', 'both', 'untracked']).includes(st)) {
      if (lastSt !== st) (listedAt = Date.now()), refresh() // the file left this side: its arrows follow at once
      lastSt = st
      return off(true), ''
    }
    lastSt = st
    const d = await call('diff', { file, staged, untracked: !staged && !!u }).catch((e) => {
      off(true)
      throw e
    })
    untracked = !!u
    off(!d)
    return d
  }
  const reload = () => whole.reload?.()
  const actions = staged
    ? [iconBtn('minus', t('Unstage file'), () => run('unstage', { files: [file], single: true }).then(reload), { disabled: true })]
    : [
        iconBtn('discard', t('Discard file'), async () => {
          await discard([{ path: file, untracked }])
          reload()
        }, { disabled: true }), // off until the file's state is read
        iconBtn('plus', t('Stage file'), () => run('stage', { files: [file], single: true }).then(reload), { disabled: true })
      ]
  return {
    title: file,
    loader,
    actions,
    hunkActions: () => (staged ? HUNK_UNSTAGE : untracked ? undefined : HUNK_STAGE),
    images: () => (staged ? { old: 'HEAD', new: ':' } : { old: untracked ? null : ':', new: '' }),
    whole,
    live: true
  }
}
const diffValid = {
  worktree: (d) => typeof d.file === 'string' && !!d.file,
  index: (d) => typeof d.file === 'string' && !!d.file,
  commitFile: (d) => typeof d.file === 'string' && !!d.file && /^[0-9a-f]{40,64}$/i.test(d.rev || ''),
  compareFile: (d) => typeof d.file === 'string' && !!d.file && /^[0-9a-f]{40,64}$/i.test(d.a || '') && /^[0-9a-f]{40,64}$/i.test(d.b || '')
}
const HUNK_STAGE = [
  { label: t('Discard'), icon: 'undo', danger: true, args: { reverse: true }, done: t('Hunk discarded') },
  { label: t('Stage'), icon: 'plus', args: { cached: true }, done: t('Hunk staged') }
]
const HUNK_UNSTAGE = [{ label: t('Unstage'), icon: 'minus', args: { cached: true, reverse: true }, done: t('Hunk unstaged') }]

/* =========================================================================
   Changes
   ========================================================================= */
const treeIndent = (depth) => ({ paddingLeft: `${16 + depth * 16}px` })
let openingChangesDiff = null
const changesRepo = () => state.status?.toplevel || state.repo
const changesSource = IN_TAB ? 'commit' : 'sidebar'
const sameChange = (a, b) => !!a && !!b && a.file === b.file && a.kind === b.kind
const changeOfRow = (row) => ({ kind: row.dataset.changeKind, file: row.dataset.path })
const changeRows = (root = $('#main .changes-files')) => [...(root?.querySelectorAll('.item[data-path]') || [])]
const visibleRows = (rows) => rows.filter((row) => !row.closest('[hidden]'))
const diffRows = () => visibleRows(changeRows()).filter((row) => row.dataset.changeKind !== 'conflict')
const changeGroups = (files) => ({
  conflicts: files.filter((f) => f.conflict),
  staged: files.filter((f) => !f.conflict && !f.untracked && f.x !== '.'),
  changes: files.filter((f) => !f.conflict && (f.untracked || f.y !== '.'))
})

function neighborChange(entries, current, offset) {
  const index = entries.findIndex((entry) => sameChange(entry, current))
  return index < 0 ? undefined : entries[index + offset]
}

function changesFileNav(current, entries, open) {
  const button = (name, label, offset) => iconBtn(name, label, () => {
    const next = neighborChange(entries(), current, offset)
    if (next) open(next, offset)
  }, { class: 'btn sm cmp-nav-btn', disabled: true })
  const prev = button('left', t('Previous file'), -1)
  const next = button('right', t('Next file'), 1)
  return Object.assign(h('span', { class: 'cmp-nav changes-file-nav' }, prev, next), {
    _sync() {
      const rows = entries()
      prev.disabled = !neighborChange(rows, current, -1)
      next.disabled = !neighborChange(rows, current, 1)
    }
  })
}

const syncChangesNav = () => document.querySelectorAll('.changes-file-nav').forEach((nav) => nav._sync())

function detachedChangesNav(spec) {
  let entries = []
  let reading = null
  let moving = false
  const refresh = () => (reading ||= Promise.all([call('status'), request('changes.layout', { repo: state.repo }).catch(() => null)])
    .then(([st, layout]) => { entries = orderedChanges(st.files, layout || changesContext().layout) }, () => { entries = [] })
    .finally(() => { reading = null; nav._sync() }))
  const nav = changesFileNav(spec, () => moving ? [] : entries, async (_next, offset) => {
    moving = true
    nav._sync()
    try {
      await refresh()
      const next = neighborChange(entries, spec, offset)
      if (next) await openDetached({ sheet: next, label: diffLabel(next) }, { changesNavigation: true })
    } finally {
      moving = false
      nav._sync()
    }
  })
  const select = async () => {
    if (!isShown()) return
    await refresh()
    if (isShown() && entries.some((entry) => sameChange(entry, spec))) request('changes.select', { repo: state.repo, sheet: spec }).catch(() => {})
  }
  onShown(select)
  select()
  return { nav, refresh }
}

/*
 * The "Open Changes diffs in their own tabs" setting (openChangesDiffInTab), read when the page starts, when it
 * is shown again and as a file row is pressed: a click in the default (off) sends no request first, and a change
 * made in Orca's settings counts from the next click.
 */
let changesDiffInTab = false
let changesDiffRead = null
function readChangesDiffSetting() {
  if (!hasOrca || DETACHED) return Promise.resolve(changesDiffInTab)
  return (changesDiffRead ||= request('ui.changesDiffInTab', {}, 10000)
    .then((r) => (changesDiffInTab = r?.on === true), () => changesDiffInTab)
    .finally(() => (changesDiffRead = null)))
}
fullTab(() => {
  readChangesDiffSetting()
  onShown(readChangesDiffSetting)
  window.addEventListener('focus', readChangesDiffSetting)
  document.addEventListener('pointerdown', (e) => e.button === 0 && e.target.closest?.('.item[data-path]') && readChangesDiffSetting(), true)
})
const changesDiffsOpening = new Set() // repository, kind and file of each tab being opened: a double click opens one

// Round 9h item 1: a row button says which file it acts on ("Stage facets.ts")
function nameRowButtons(actions, name) {
  for (const b of actions || []) {
    if (!b || b.nodeType !== 1) continue
    const base = b.dataset.baseLabel || b.getAttribute('aria-label') || b.title || ''
    if (!base || base.includes(name)) continue
    b.dataset.baseLabel = base
    b.setAttribute('aria-label', `${base} ${name}`)
  }
}

// Round 9h item 1: every list row takes focus and opens with Enter or Space; ↑/↓ move inside its list; a control that a
// redraw replaces or removes hands focus to the same row's next control, else the next row, else the list, never <body>.
const KB_ROWS = '.item, .pipe-row, .rov-row, .mr-row, .reflog-row, .branch-row, .tag-row, .cmp-file'
const kbKey = (el) => {
  const row = el.closest(KB_ROWS)
  if (!row) return null
  const list = row.parentElement
  const rows = list ? [...list.children].filter((x) => x.matches(KB_ROWS)) : []
  const ctrls = [...row.querySelectorAll('button, [tabindex], a[href], input')]
  return {
    id: row.getAttribute('data-path') ? `${row.getAttribute('data-path')}|${row.getAttribute('data-staged')}` : row.title || row.textContent.slice(0, 80),
    path: row.getAttribute('data-path'),
    rowIdx: rows.indexOf(row),
    ctrlIdx: el === row ? -1 : ctrls.indexOf(el),
    list: list && (list.id ? '#' + list.id : list.className && typeof list.className === 'string' ? '.' + list.className.trim().split(/\s+/)[0] : null),
    pane: el.closest('.sheet, .overlay .dialog, #main, #sidebar, .side, body'),
    paneId: el.closest('[id]:is(#main, #sidebar, #side), .sheet[id], .overlay[id]')?.id || null
  }
}
let kbLast = null
function kbVisible(el) {
  if (!el || !el.isConnected || el.disabled) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
}
let kbOutside = null // the last control focused outside a dialog or sheet: where the focus goes back when one closes
const KB_LAYER = '.overlay, .sheet, .menu'
function kbTabbables(scope) {
  return [...scope.querySelectorAll('button, a[href], input, textarea, select, [tabindex]')].filter((x) => x.tabIndex >= 0 && !x.disabled && kbVisible(x) && !x.closest('[inert], [aria-hidden="true"]'))
}
// Round 9j, item 15: the regions the focus keeper stays inside, and how it finds the used control again
const KB_REGIONS = '.overlay, .sheet, .menu, header, #tabs, #side, #sidebar, #banner, #main, body'
let kbPointer = false // the last thing used was the mouse (or a finger), not a key
// Round 9j, item 15: any focus moved by code after a mouse click or a tap draws no ring, unless it is a text field
const kbFocusRaw = HTMLElement.prototype.focus
HTMLElement.prototype.focus = function (o) { return kbFocusRaw.call(this, kbPointer && !this.matches('input:not([type=checkbox]):not([type=radio]), textarea, select, [contenteditable]') && !(o && 'focusVisible' in o) ? { ...(o || {}), focusVisible: false } : o) }
const kbLabel = (x) => ((x.getAttribute?.('aria-label') || x.getAttribute?.('data-base-label') || x.title || x.textContent || '').replace(/\s+/g, ' ').trim()).slice(0, 60)
function kbRegionSel(el) {
  const r = el.closest(KB_REGIONS)
  if (!r) return null
  if (r.id) return '#' + r.id
  if (r.matches('.sheet')) return '.sheet:last-of-type'
  if (r.matches('header')) return 'header'
  return null
}
function kbNearest(list, rect) {
  if (!list.length) return null
  if (!rect) return list[0]
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2
  let best = null, bd = Infinity
  for (const x of list) { const r = x.getBoundingClientRect(); const d = Math.hypot(r.left + r.width / 2 - cx, (r.top + r.height / 2 - cy) * 1.5); if (d < bd) { bd = d; best = x } }
  return best
}
function kbRestore(late) {
  const k = kbLast
  const a = document.activeElement
  if (a && a !== document.body && !a.disabled && a.isConnected) return
  // an open menu or dialog owns the focus; a dialog that closed gives it back to its opener itself (focusOpener)
  if ([...document.querySelectorAll('.menu, .overlay')].some(kbVisible)) return
  // a plain blur (the control is still there and usable) leaves the focus where the person put it
  if (k?.el && k.el.isConnected && !k.el.disabled && !k.el.closest('[inert]') && kbVisible(k.el)) return
  // a dialog, sheet, palette or popover that closed gives the focus back itself (focusOpener, within 450 ms): only if it
  // has not after half a second, the focus goes to the view
  if (!late && ((k?.pane && !k.pane.isConnected && k.pane.matches?.('.overlay .dialog, .dialog, .sheet')) || (k?.layer && !k.layer.isConnected))) {
    if (!kbRestore.late) kbRestore.late = setTimeout(() => ((kbRestore.late = 0), kbRestore(true)), 500)
    return
  }
  if (!k) return
  const rowsOf = (scope) => [...scope.querySelectorAll(KB_ROWS)].filter(kbVisible)
  // a pane drawn anew (the view redrawn) is found again by its id: the focus stays in the view it was in
  const scope = k.pane && k.pane.isConnected ? k.pane : (k.paneId && document.getElementById(k.paneId)) || (late && document.getElementById('main')) || document
  let rows = rowsOf(scope)
  if (k.list) { try { const l = scope.querySelector(k.list); if (l) rows = [...l.querySelectorAll(KB_ROWS)].filter(kbVisible) } catch {} }
  const same = rows.find((r) => (r.getAttribute('data-path') ? `${r.getAttribute('data-path')}|${r.getAttribute('data-staged')}` : r.title || r.textContent.slice(0, 80)) === k.id)
  let target = null
  if (same) {
    const ctrls = [...same.querySelectorAll('button, [tabindex], a[href], input')].filter(kbVisible)
    target = k.ctrlIdx >= 0 ? ctrls[k.ctrlIdx] || ctrls[ctrls.length - 1] || same : same
  }
  // the file moved (staged, unstaged, discarded): its row in the other list, else the row now in its place
  if (!target && k.path) target = rows.find((r) => r.getAttribute('data-path') === k.path)
  if (!target && rows.length) target = rows[Math.min(Math.max(k.rowIdx, 0), rows.length - 1)]
  // round 9j, item 15: no row to go to: the redrawn twin of the used control (same kind and name) in the same region,
  // else the control nearest to where it was, in that region; a sheet that closed hands it to the control used before
  // it opened. Never the page's first control (☰) unless the person was there
  if (!target) {
    const region = (k.region && document.querySelector(k.region)) || (k.pane?.isConnected ? k.pane : null) || (late && kbOutside?.isConnected && kbVisible(kbOutside) ? kbOutside.closest(KB_REGIONS) : null) || document.getElementById('main')
    if (late && !k.pane?.isConnected && kbOutside?.isConnected && kbVisible(kbOutside)) target = kbOutside
    const cands = region ? kbTabbables(region) : []
    if (!target && k.label) target = kbNearest(cands.filter((x) => x.tagName === k.tag && kbLabel(x) === k.label), k.rect)
    if (!target) target = kbNearest(cands, k.rect)
  }
  // round 9k: nothing left near the used control (a banner that went away): try again once, then the open tab
  if (!target && !late) { if (!kbRestore.late) kbRestore.late = setTimeout(() => ((kbRestore.late = 0), kbRestore(true)), 500); return }
  if (!target) target = [...document.querySelectorAll('#tabs .tab[aria-selected="true"], #tabs .tab.active')].find(kbVisible) || null
  if (target) {
    if (!target.matches('button, a[href], input, textarea, select, [tabindex]')) target.tabIndex = 0
    // after a mouse click no ring is drawn elsewhere: the focus moves, the ring does not show
    target.focus({ preventScroll: false, focusVisible: !kbPointer || target.matches('input, textarea, select') })
  }
}
// Round 9h, item 2: a choice is bold; each option keeps the width of its bold self, so choosing moves nothing
const CHOICE = '.segmented > button, .rv-filter button, .mrd-tab, .folder-tab, .rov-chip, .rov-nav-btn, .tm-chip'
function holdChoiceWidths(root) {
  const els = root.querySelectorAll ? [...(root.matches?.(CHOICE) ? [root] : []), ...root.querySelectorAll(CHOICE)] : []
  for (const b of els) {
    const txt = b.textContent
    if (b.dataset.boldFor === txt || !b.isConnected) continue
    const w0 = b.style.fontWeight
    b.style.minWidth = ''
    b.style.fontWeight = '600'
    const w = b.getBoundingClientRect().width
    b.style.fontWeight = w0
    if (w > 0) { b.style.minWidth = Math.ceil(w) + 'px'; b.dataset.boldFor = txt }
  }
}
function kbInstall() {
  if (window.__kbInstalled) return
  // for the tests: what the focus keeper knows
  window.__kbState = () => ({ last: kbLast && { id: kbLast.id, pane: kbLast.pane?.className || kbLast.pane?.tagName, paneOn: !!kbLast.pane?.isConnected, paneId: kbLast.paneId, layer: kbLast.layer?.className || null, layerOn: !!kbLast.layer?.isConnected }, layers: [...document.querySelectorAll('.menu, .overlay')].filter(kbVisible).map((x) => x.className) })
  window.__kbInstalled = true
  const mark = (root) => {
    for (const r of root.querySelectorAll ? root.querySelectorAll(KB_ROWS) : []) {
      if (r.matches('button, a, input')) continue
      // one Tab stop per list (roving): the list's first row, or the one last focused; a list that already manages its stops is left alone
      if (!r.hasAttribute('tabindex')) {
        const sib = [...(r.parentElement?.children || [])].filter((x) => x !== r && x.matches(KB_ROWS) && !x.matches('button, a, input'))
        const managed = sib.some((x) => x.hasAttribute('tabindex') && !x.dataset.kbRove)
        if (!managed) { r.dataset.kbRove = '1'; r.tabIndex = sib.some((x) => x.dataset.kbRove && x.tabIndex === 0) ? -1 : 0 }
      }
      if (!r.hasAttribute('role')) r.setAttribute('role', 'button')
      if (!r.hasAttribute('aria-label')) {
        const nm = r.querySelector('.file-name, .pipe-title, .ellipsis, .name, b')?.textContent?.trim() || r.title || ''
        if (nm) r.setAttribute('aria-label', nm.slice(0, 120))
      }
    }
  }
  mark(document)
  holdChoiceWidths(document)
  // the rows and choices are marked once a frame, in one pass over what is new (a 20,000-line diff adds 20,000 nodes:
  // nothing per node here)
  let kbDirty = 0
  const kbPass = () => {
    kbDirty = 0
    syncOpenRows()
    const lists = new Set()
    for (const r of document.querySelectorAll(KB_ROWS.split(', ').map((s) => s + ':not([data-kb])').join(', '))) { r.dataset.kb = '1'; lists.add(r.parentElement || r) }
    for (const l of lists) mark(l)
    holdChoiceWidths(document)
    // round 9k, item 8: a row that holds its own buttons is a group, not a button (a button inside a button loses its keys)
    for (const r of document.querySelectorAll('[role="button"]:not(button)')) if (r.querySelector('button, a[href], [role="button"]')) r.setAttribute('role', 'group')
  }
  new MutationObserver((ms) => {
    if (!kbDirty) kbDirty = requestAnimationFrame(kbPass)
    const a = document.activeElement
    if (!a || a === document.body || a.disabled || !a.isConnected) { kbRestore(); setTimeout(kbRestore, 0); setTimeout(kbRestore, 60) }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'hidden', 'inert'] })
  // for two seconds after a key, every frame: a focus that fell to <body> (a control hidden by a class, which
  // no event reports) is put back before it is seen
  let kbWatchTo = 0
  const kbFrame = () => { if (document.activeElement === document.body || document.activeElement?.disabled) kbRestore(); if (performance.now() < kbWatchTo) requestAnimationFrame(kbFrame); else kbWatchTo = 0 }
  const kbWatch = () => { const go = !kbWatchTo; kbWatchTo = performance.now() + 2000; if (go) requestAnimationFrame(kbFrame) }
  document.addEventListener('keydown', kbWatch, true)
  // a right press opens the row's menu without moving the focus onto the row (as before rows took focus)
  document.addEventListener('mousedown', (e) => { if (e.button === 2 && e.target.closest?.(KB_ROWS)) e.preventDefault() }, true)
  document.addEventListener('pointerdown', () => { kbPointer = true }, true)
  document.addEventListener('keydown', (e) => { if (!['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) kbPointer = false }, true)
  // a control that turns disabled or goes away loses the focus without a key: put it back at once
  document.addEventListener('focusout', (e) => { const el = e.target; if (!e.relatedTarget) setTimeout(() => { if (!el.isConnected || el.disabled || !kbVisible(el)) kbRestore() }, 20) }) // a plain blur leaves focus where the person put it
  document.addEventListener('focusin', (e) => {
    const rv = e.target?.dataset?.kbRove ? e.target : null
    if (rv) for (const x of rv.parentElement.children) if (x.dataset.kbRove) x.tabIndex = x === rv ? 0 : -1
    if (e.target && e.target !== document.body && !e.target.closest(KB_LAYER)) kbOutside = e.target
    if (e.target && e.target !== document.body) kbLast = Object.assign(kbKey(e.target) || { id: null, rowIdx: -1, ctrlIdx: -1, pane: e.target.closest('.sheet, .overlay .dialog, #main, #sidebar, body'), paneId: e.target.closest('#main, #sidebar, #side')?.id || null }, { el: e.target, rect: e.target.getBoundingClientRect(), label: kbLabel(e.target), tag: e.target.tagName, region: kbRegionSel(e.target), layer: e.target.closest('[role=dialog], [role=listbox], [aria-modal], .overlay, .menu, .pal, .palette, .combo-list, .popover') })
  })
  document.addEventListener('keydown', (e) => {
    // Tab past the last control wraps to the first (in an open dialog, inside it), as VS Code does: never out to <body>
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const layers = [...document.querySelectorAll('.overlay')].filter(kbVisible)
      const scope = layers[layers.length - 1] || document.body
      const all = kbTabbables(scope)
      if (all.length) {
        const i = all.indexOf(document.activeElement)
        const out = i < 0 ? !scope.contains(document.activeElement) || document.activeElement === document.body : e.shiftKey ? i === 0 : i === all.length - 1
        if (out) { e.preventDefault(); (e.shiftKey ? all[all.length - 1] : all[0]).focus(); return }
      }
    }
    const row = e.target?.matches?.(KB_ROWS) ? e.target : null
    if (!row || e.altKey || e.ctrlKey || e.metaKey) return
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); row.click() }
  }, true)
  document.addEventListener('keydown', (e) => {
    const row = e.target?.matches?.(KB_ROWS) ? e.target : null
    if (!row || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = [...row.parentElement.querySelectorAll(':scope > ' + KB_ROWS.split(', ').join(', :scope > '))].filter(kbVisible)
      const all = rows.length > 1 ? rows : [...(row.closest('.sheet, .overlay .dialog, #main, #sidebar') || document).querySelectorAll(KB_ROWS)].filter(kbVisible)
      const i = all.indexOf(row)
      const next = all[i + (e.key === 'ArrowDown' ? 1 : -1)]
      if (next) { e.preventDefault(); next.focus() }
    }
  })
}

/**
 * Round 9k, item 11: a folder path that does not fit is cut in the middle, keeping the folder that tells two files of
 * the same name apart ("src/…/region-001/…"), in every list that shows a file's folder beside its name.
 */
const PATH_DIR = '.file-dir, .cmp-dir'
function fitPaths(root = document) {
  const els = [...root.querySelectorAll(PATH_DIR)].filter((e) => e.getClientRects().length)
  if (!els.length) return
  const nameOf = (e) => (e.parentElement?.querySelector('.file-name, .cmp-name')?.textContent || '').trim()
  const fullOf = (e) => (e.dataset.full ??= e.textContent)
  const groups = new Map()
  for (const e of els) {
    const key = (e.closest('.view, .sheet, .dialog, .rv-list, .if-scroll') || document.body)
    const k = nameOf(e)
    if (!groups.has(key)) groups.set(key, new Map())
    const g = groups.get(key)
    g.set(k, [...(g.get(k) || []), e])
  }
  for (const g of groups.values())
    for (const list of g.values()) {
      const segsOf = (e) => fullOf(e).replace(/\/+$/, '').split('/')
      const all = list.map(segsOf)
      for (const [i, e] of list.entries()) {
        const segs = all[i]
        // the first folder that differs from another file of the same name, else the folder nearest the file
        let k = segs.length - 1
        if (all.length > 1) for (let j = 0; j < segs.length; j++) if (all.some((o, oi) => oi !== i && o[j] !== segs[j])) { k = j; break }
        const slash = fullOf(e).endsWith('/') ? '/' : ''
        const cands = [
          fullOf(e),
          k > 0 ? `${segs[0]}/…/${segs.slice(k).join('/')}${slash}` : null,
          k > 0 && k < segs.length - 1 ? `${segs[0]}/…/${segs[k]}/…${slash}` : null,
          k > 0 && k < segs.length - 1 ? `…/${segs[k]}/…${slash}` : null,
          k > 0 ? `…/${segs[k]}${slash}` : null
        ].filter(Boolean)
        e.title ||= fullOf(e)
        e.classList.toggle('dir-key', all.length > 1)
        for (const c of cands) {
          e.textContent = c
          if (e.scrollWidth <= e.clientWidth + 0.5) break
        }
      }
    }
}
// round 9k, item 16: a toast that must make room for a menu or a dialog stands under the header, never over the
// repository and branch pickers people use next
{
  const setHdr = () => { const hd = document.querySelector('header'); if (hd) document.documentElement.style.setProperty('--hdr-b', `${Math.max(0, hd.getBoundingClientRect().bottom)}px`) }
  addEventListener('resize', setHdr)
  addEventListener('DOMContentLoaded', setHdr)
  const ro = new ResizeObserver(setHdr)
  ro.observe(document.documentElement)
  // round 9v, part 6 (focus-frame rule): the header itself grows (its rows wrap, a chip comes): the toasts stay under it
  const watchHdr = () => { const hd = document.querySelector('header'); if (hd) ro.observe(hd); else requestAnimationFrame(watchHdr) }
  watchHdr()
  addEventListener('scroll', setHdr, { passive: true, capture: true })
}
let fitPathsQueued = 0
const fitPathsSoon = () => fitPathsQueued || (fitPathsQueued = requestAnimationFrame(() => ((fitPathsQueued = 0), fitPaths())))
new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1 && (n.matches?.(PATH_DIR) || n.querySelector?.(PATH_DIR))) return fitPathsSoon() }).observe(document.documentElement, { childList: true, subtree: true })
addEventListener('resize', fitPathsSoon)
function fileRow(f, { staged, onClick, actions, depth }) {
  // Stage (+) and Unstage (−) stay on every row, muted; the rest wait for hover, focus or selection (always there with touch)
  for (const b of actions || []) if (b?.title === t('Stage') || b?.title === t('Unstage')) b.classList.add('fa-stage')
  const letter = f.conflict ? 'U' : f.untracked ? '?' : staged ? f.x : f.y === '.' ? f.x : f.y
  const name = basename(f.path)
  const inTree = depth != null
  const dir = inTree ? '' : dirname(f.path)
  return h(
    'div',
    { class: 'item', style: inTree ? treeIndent(depth) : null, title: f.orig ? `${f.orig} → ${f.path}` : f.path, 'data-path': f.path, 'data-staged': staged ? '1' : '0', 'data-change-kind': f.conflict ? 'conflict' : staged ? 'index' : 'worktree', onClick: (e) => (markSelected(e.currentTarget), onClick && onClick(e)) },
    inTree && h('span', { class: 'tree-twist' }),
    h('span', { class: `status-letter s-${letter}`, title: f.untracked ? t('Untracked') : '' }, f.untracked ? 'U' : letter),
    h('span', { class: 'file-name' }, name),
    dir && h('span', { class: 'file-dir grow' }, dir),
    !dir && h('span', { class: 'grow' }),
    (nameRowButtons(actions, name), h('div', { class: 'hover-actions', onClick: (e) => e.stopPropagation() }, actions))
  )
}

/**
 * A click on a file in Changes: its working-tree diff, or for a row under Staged its staged diff. With the
 * setting on, a plain mouse click (no Ctrl, Shift, Alt or Meta) opens it in its own tab through Detach, or brings
 * back the tab already open for it; modified clicks, the arrow keys and a redraw keep the inline preview, as does
 * a page that cannot open Orca tabs and a tab that could not be opened. The repository is the one shown at the click.
 */
async function openChangesDiff(f, event, staged = false) {
  const sheet = { kind: staged ? 'index' : 'worktree', file: f.path }
  const selection = state.changesSel
  // A redraw must not refill the preview while a click is opening this diff.
  if (refilling && openingChangesDiff === selection) return
  // Redraw and arrow navigation both use synthetic clicks and keep the preview behavior.
  const plain = event?.isTrusted && event.detail > 0 && event.button === 0 && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey
  if (plain && !refilling && canDetach()) {
    const generation = repoGeneration
    const repo = state.repo
    // the setting asked as the row was pressed: wait a moment for that answer (the inline preview is the safe side)
    if (changesDiffRead) await Promise.race([changesDiffRead, new Promise((r) => setTimeout(r, 500))])
    if (generation !== repoGeneration) return // another repository came meanwhile: its list is drawn anew
    if (changesDiffInTab) {
      const key = JSON.stringify([repo, sheet.kind, sheet.file])
      if (changesDiffsOpening.has(key)) return // the same file is already being opened: one tab
      const current = () => generation === repoGeneration && state.tab === 'changes' && state.changesSel === selection
      changesDiffsOpening.add(key)
      openingChangesDiff = selection
      try {
        if (await openDetached({ sheet, label: diffLabel(sheet), changes: changesContext() }, { fromChangesClick: true })) {
          if (current()) showChangesSelection(sheet) // in its own tab now: a redraw marks the row but does not show it in the pane again
          return
        }
      } finally {
        changesDiffsOpening.delete(key)
        if (openingChangesDiff === selection) openingChangesDiff = null
      }
      if (!current()) return
    }
  }
  if (!refilling && state.sheets.at(-1)?.changesDiff) closeSheet()
  const files = () => diffRows().map((row) => ({ ...changeOfRow(row), row }))
  const fileNav = changesFileNav(sheet, files, ({ row }) => {
    row.click()
    row.scrollIntoView({ block: 'nearest' })
  })
  return showDiff(
    f.path,
    () => call('diff', { file: f.path, staged, untracked: f.untracked }),
    staged
      ? [iconBtn('minus', t('Unstage file'), () => (closeSheet(), run('unstage', { files: [f.path], single: true })))]
      : [iconBtn('discard', t('Discard file'), () => discard([f], true)), iconBtn('plus', t('Stage file'), () => (closeSheet(), run('stage', { files: [f.path], single: true })))],
    staged ? HUNK_UNSTAGE : f.untracked ? undefined : HUNK_STAGE,
    staged ? { old: 'HEAD', new: ':' } : { old: f.untracked ? null : ':', new: '' },
    { ref: staged ? ':' : '', spec: sheet, fileNav }
  )
}

const collapsedDirs = new Set()

function changesContext() {
  const repo = changesRepo()
  const prefix = `${repo}\0`
  return {
    repo, source: changesSource,
    layout: {
      tree: store.get('changesView', 'list') === 'tree',
      folded: store.get('commitFolds', {}) || {},
      collapsed: [...collapsedDirs].filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length))
    }
  }
}

let publishedChangesLayout = ''
function publishChangesLayout() {
  if (!window.orca?.shell) return
  const context = changesContext()
  const signature = JSON.stringify(context)
  if (signature === publishedChangesLayout) return
  publishedChangesLayout = signature
  request('changes.layout', context).catch(() => {
    if (publishedChangesLayout === signature) publishedChangesLayout = ''
  })
}

let changesSelectionLookup = null
function restoreDetachedSelection() {
  if (!window.orca?.shell) return
  const repo = changesRepo()
  const generation = repoGeneration
  if (changesSelectionLookup?.generation === generation && changesSelectionLookup.repo === repo) return
  changesSelectionLookup = { repo, generation }
  // Orca can recreate the full editor when the user returns from a detached tab.
  request('changes.select', { repo, source: changesSource }).then((sheet) => {
    if (!sheet || generation !== repoGeneration || state.tab !== 'changes' || state.changesSel) return
    if (changeRows().some((row) => sameChange(changeOfRow(row), sheet))) showChangesSelection(sheet)
  }).catch(() => {})
}

// Both the visible file tree and detached navigation use directory-first ordering and the same collapsed paths.
function changesTree(files) {
  const newDir = () => ({ dirs: new Map(), files: [] })
  const top = newDir()
  for (const f of files) {
    let node = top
    for (const part of f.path.replace(/\/+$/, '').split('/').slice(0, -1)) {
      if (!node.dirs.has(part)) node.dirs.set(part, newDir())
      node = node.dirs.get(part)
    }
    node.files.push(f)
  }
  const byName = (a, b) => a.localeCompare(b, undefined, { numeric: true })
  const filesUnder = (node) => [...node.files, ...[...node.dirs.values()].flatMap(filesUnder)]
  const ordered = (node, prefix) => {
    const out = []
    for (const name of [...node.dirs.keys()].sort(byName)) {
      let label = name
      let dir = node.dirs.get(name)
      while (!dir.files.length && dir.dirs.size === 1) {
        const [next, only] = dir.dirs.entries().next().value
        label += '/' + next
        dir = only
      }
      const path = prefix + label
      out.push({ path, label, children: ordered(dir, path + '/'), inside: filesUnder(dir) })
    }
    for (const file of [...node.files].sort((a, b) => byName(basename(a.path), basename(b.path)))) out.push({ file })
    return out
  }
  return ordered(top, '')
}

function orderedChanges(files, { tree, folded, collapsed }) {
  const groups = changeGroups(files)
  const closed = new Set(collapsed)
  const flatten = (nodes, section) => nodes.flatMap((node) => node.file ? [node.file] : closed.has(`${section}\0${node.path}`) ? [] : flatten(node.children, section))
  return ['staged', 'changes'].flatMap((section) => {
    if (folded[section]) return []
    const rows = tree ? flatten(changesTree(groups[section]), section) : groups[section]
    return rows.map((f) => ({ file: f.path, kind: section === 'staged' ? 'index' : 'worktree' }))
  })
}

function fileTree(files, { key, row, dirActions }) {
  const draw = (nodes, depth) => {
    const out = []
    for (const { file, path, label, children, inside } of nodes) {
      if (file) {
        out.push(row(file, depth))
        continue
      }
      const id = `${changesRepo()}\0${key}\0${path}`
      const closed = collapsedDirs.has(id)
      const kids = h('div', { class: 'tree-kids', hidden: closed }, draw(children, depth + 1))
      const toggle = () => {
        const open = kids.hidden
        kids.hidden = !open
        if (open) collapsedDirs.delete(id)
        else collapsedDirs.add(id)
        head.classList.toggle('folded', !open)
        head.setAttribute('aria-expanded', String(open))
        syncChangesNav()
        publishChangesLayout()
      }
      const head = h(
        'div',
        {
          class: `item tree-dir ${closed ? 'folded' : ''}`,
          style: treeIndent(depth),
          title: path,
          role: 'button',
          tabindex: 0,
          'aria-expanded': String(!closed),
          onClick: toggle,
          onKeydown: (e) => e.target === head && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle())
        },
        h('span', { class: 'fold-chev' }, icon('down', 12)),
        h('span', { class: 'tree-icon' }, icon('folder', 13)),
        h('span', { class: 'file-name grow' }, label),
        h('span', { class: 'meta-right mono' }, inside.length),
        dirActions && h('div', { class: 'hover-actions', onClick: (e) => e.stopPropagation() }, dirActions(inside))
      )
      out.push(head, kids)
    }
    return out
  }
  return draw(changesTree(files), 0)
}

/**
 * Amend: the last commit's message goes in the box, unless something was typed, Amend was taken off or the
 * project changed while it was read (then the answer is false).
 */
async function lastMessageToDraft() {
  const generation = repoGeneration
  const last = await call('lastMessage').catch(() => '')
  if (generation !== repoGeneration) return false
  if (state.amend && !state.commitDraft.trim()) state.commitDraft = (last || '').trim()
  return true
}
// Changes > All repositories: a folder of repositories, or the checkouts of the focused Orca task.
// The choice is remembered for that folder or task only.
function changesGroup() {
  if (IN_TAB) return null
  return state.folder?.children.length > 1 ? state.folder : taskGroup()
}
const allChangesKey = (group) => 'allChanges:' + String(group.path).replace(/\\/g, '/').toLowerCase()
// The grouped list only reads status. Open the ordinary Changes view before
// offering a diff or any action, even for two checkouts with identical files.
function workspaceChanges(root, folder) {
  root.className = 'view workspace-changes'
  const generation = repoGeneration
  const current = () => root.isConnected && generation === repoGeneration && changesGroup() === folder && !state.followPreview
  const open = async (child, file, kind) => {
    if (!current() || focusBlocked()) return
    store.set(allChangesKey(folder), false)
    await pinRepo(child.path, 'changes')
    if (!file || state.repo !== child.path || !state.status || state.tab !== 'changes' || state.followPreview || state.loadingRepo) return
    const row = changeRows().find((r) => r.dataset.path === file && r.dataset.changeKind === kind)
    if (row) row.click()
    else if (kind !== 'conflict') {
      // A folded group or directory has no row. Only open a still-live file.
      const groups = changeGroups(state.status.files)
      const live = (kind === 'index' ? groups.staged : groups.changes).find((f) => f.path === file)
      if (live) openChangesDiff(live, null, kind === 'index')
    }
  }
  const rows = folder.children.map((child) => {
    const section = h('section', {}, h('div', { class: 'section-head' }, child.name, t('Loading…')))
    root.append(section)
    let previous
    return async () => {
      const st = child.path === state.repo ? state.status : await request('git', { op: 'status', repo: child.path }).catch((e) => ({ error: e.message }))
      if (!current() || !st) return
      const signature = JSON.stringify(st)
      if (signature === previous) return
      previous = signature
      const error = st.error || (st.toplevel && !sameRepoPath(st.toplevel, child.path) && t('Not a Git repository'))
      const header = h('button', { class: 'workspace-repo', title: child.path, disabled: !!error, onClick: () => open(child) },
        icon('folder', 14), h('strong', {}, child.name), st.branch ? nameChip(st.branch) : h('span', { class: 'mono dim' }, st.oid?.slice(0, 7)),
        !error && h('span', { class: 'badge' }, st.filesTotal ?? st.files.length))
      clear(section).append(header)
      if (error || !st.files.length) {
        section.append(h('div', { class: 'section-head' }, error || t('Working tree clean')))
        return
      }
      const { conflicts, staged, changes } = changeGroups(st.files)
      for (const [kind, label, files] of [['conflict', t('Conflicts'), conflicts], ['index', t('Staged'), staged], ['worktree', t('Changes'), changes]]) {
        if (!files.length) continue
        section.append(h('div', { class: 'section-head' }, label, h('span', { class: 'count' }, files.length)))
        for (const f of files) {
          const letter = f.conflict || f.untracked ? 'U' : kind === 'index' ? f.x : f.y
          section.append(h('button', { class: 'item', title: f.path, onClick: () => open(child, f.path, kind) },
            h('span', { class: `status-letter s-${letter}` }, letter), h('span', { class: 'file-name' }, basename(f.path)),
            h('span', { class: 'file-dir' }, dirname(f.path))))
        }
      }
      if (st.filesTotal > st.files.length) section.append(h('div', { class: 'section-head' }, t('Showing {shown} of {total} changed files', { shown: st.files.length, total: st.filesTotal })))
    }
  })
  // Bound fan-out. Large folders refresh on demand, never on every poll.
  let next = 0
  root.refreshMembers = async () => {
    if (!current() || Date.now() < next) return
    next = Infinity
    let i = 0
    await Promise.all(Array.from({ length: Math.min(3, rows.length) }, async () => {
      while (current() && i < rows.length) await rows[i++]()
    }))
    if (rows.length <= 8) next = Date.now() + 10000
  }
  return root
}

async function viewChanges() {
  const st = state.status
  const { conflicts, staged, changes: unstaged } = changeGroups(st.files)

  const root = h('div', { class: 'view changes-files', style: { paddingTop: 0 } })
  const group = changesGroup()
  if (group) {
    if (taskPick && group === state.task && sameRepoPath(taskPick.path, state.repo || '')) {
      const anchor = group.children.find((c) => sameRepoPath(c.path, group.anchor))
      root.append(h('div', { class: 'task-pick' },
        h('span', {}, t('Showing {repo} from this task. Follow returns to the focused worktree when Orca focus changes.', { repo: group.children.find((c) => sameRepoPath(c.path, state.repo)).name })),
        anchor && h('button', { class: 'link-btn', onClick: () => pinRepo(anchor.path, 'changes') }, t('Back to {repo}', { repo: anchor.name }))))
    }
    const all = store.get(allChangesKey(group), false)
    const scope = (value, label) => h('button', {
      class: all === value ? 'on' : '', 'aria-pressed': String(all === value),
      onClick: () => { store.set(allChangesKey(group), value); renderView({ force: true }) }
    }, label)
    root.append(h('div', { class: 'segmented changes-scope' }, scope(false, t('This repository')), scope(true, t('All repositories'))))
    if (all) return workspaceChanges(root, group)
  }
  const finish = (hint) => {
    const view = IN_TAB ? splitWrap(root, hint) : root
    view._restoreChanges = () => {
      publishChangesLayout()
      restoreDetachedSelection()
      const sel = state.changesSel
      if (!sel) return
      const files = sel.kind === 'index' ? staged : sel.kind === 'conflict' ? conflicts : unstaged
      if (!files.some((f) => f.path === sel.file)) {
        state.changesSel = null
        if (sameChange(state.sheets.at(-1)?.changesDiff, sel)) closeSheet()
        return
      }
      const row = changeRows(root).find((r) => sameChange(changeOfRow(r), sel))
      if (row && IN_TAB && !sel.detached && !row.closest('[hidden]')) {
        refilling = true // refill the pane under any sheet opened during the redraw
        try {
          row.click()
        } finally {
          refilling = false
        }
      } else if (row) markSelected(row, false)
      syncChangesNav()
    }
    return view
  }
  if (st.filesTotal > st.files.length)
    root.append(h('div', { class: 'banner' }, h('div', { class: 'row' }, icon('alert'), h('strong', null, t('Showing {shown} of {total} changed files', { shown: st.files.length.toLocaleString(LANG), total: st.filesTotal.toLocaleString(LANG) }))), h('div', { class: 'dim', style: { fontSize: 'var(--text-sm)' } }, t('So many usually means a build or dependency folder is not ignored. Add it to .gitignore and the list gets short again.'))))

  // commit box
  // round 9n, F6: a branch name too long for the box gives way to the short words, Ctrl+Enter kept
  const phShort = TOUCH_ONLY() ? t('Commit message') : t('Commit message · Ctrl+Enter')
  const ta = h('textarea', {
    'data-focus-key': 'commit-message',
    placeholder: st.branch ? (TOUCH_ONLY() ? t('Message for {branch}', { branch: st.branch }) : t('Message for {branch} · Ctrl+Enter', { branch: st.branch })) : t('Commit message'),
    value: state.commitDraft,
    'data-ph-short': phShort,
    onInput: (e) => {
      state.commitDraft = e.target.value
      updateCommitBtn()
    },
    onKeydown: (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) doCommit({})
    }
  })
  ta.value = state.commitDraft
  const amend = h('input', {
    type: 'checkbox',
    checked: state.amend,
    onChange: async (e) => {
      state.amend = e.target.checked
      if (state.amend && !state.commitDraft.trim()) {
        const here = await lastMessageToDraft()
        ta.value = state.commitDraft
        if (here && !ta.isConnected && state.tab === 'changes') renderView({ force: true }) // drawn again meanwhile: the new box shows it
      }
      updateCommitBtn()
    }
  })
  let pushMode = null // 'push' | 'publish' when there is nothing to commit but something to send
  const commitBtn = h('button', { class: 'btn primary', onClick: () => (pushMode ? run('push', {}, { success: pushMode === 'publish' ? t('Published {branch}', { branch: st.branch }) : t('Pushed') }) : doCommit({})) })
  const commitMore = h('button', { class: 'btn primary', title: t('More commit options'), onClick: (e) => commitMenu(e.currentTarget) }, icon('down', 12))
  function updateCommitBtn() {
    const n = staged.length
    const nothing = !n && !unstaged.length && !state.amend
    // round 9f, item 5: while a merge, rebase, cherry-pick or revert is under way the banner holds the next step, so this
    // button stays "Commit" and waits (Push in the toolbar still works)
    if (st.state) {
      pushMode = null
      commitBtn.classList.remove('push-mode'); commitMore.style.display = ''
      const left = st.files.some((f) => f.conflict)
      commitBtn.disabled = true; commitMore.disabled = true
      commitBtn.title = left ? t('Resolve the conflicts first') : t('Finish with {button} in the banner above', { button: st.state === 'merge' ? t('Commit merge') : t('Continue') })
      commitBtn.setAttribute('aria-label', t('Commit') + ': ' + commitBtn.title)
      commitBtn.setAttribute('aria-description', commitBtn.title)
      clear(commitBtn).append(icon('check', 13), t('Commit'))
      return
    }
    commitBtn.removeAttribute('aria-label')
    commitBtn.removeAttribute('aria-description')
    pushMode = nothing && st.branch && !st.detached ? (!st.upstream ? 'publish' : st.ahead > 0 ? 'push' : null) : null
    commitBtn.classList.toggle('push-mode', !!pushMode)
    commitMore.style.display = pushMode ? 'none' : ''
    if (pushMode) {
      commitBtn.disabled = false
      commitBtn.title = pushMode === 'publish' ? t('Push {branch} to the remote for the first time', { branch: st.branch }) : st.ahead > 1 ? t('Push {n} commits to {upstream}', { n: st.ahead, upstream: st.upstream }) : t('Push {n} commit to {upstream}', { n: st.ahead, upstream: st.upstream })
      clear(commitBtn).append(icon('push', 13), h('span', { class: 'ellipsis' }, pushMode === 'publish' ? t('Publish {branch}', { branch: st.branch }) : st.ahead > 1 ? t('Push {n} commits', { n: st.ahead }) : t('Push {n} commit', { n: st.ahead })))
      return
    }
    commitBtn.title = ''
    const can = !!state.commitDraft.trim() && (n > 0 || state.amend || (unstaged.length > 0))
    commitBtn.disabled = !can
    commitMore.disabled = !state.commitDraft.trim()
    const noMsg = t('Write a commit message first')
    commitBtn.dataset.tip0 = ''
    whyOff(commitBtn, !state.commitDraft.trim() ? noMsg : t('Nothing to commit'))
    commitMore.dataset.tip0 = t('More commit options')
    whyOff(commitMore, noMsg)
    clear(commitBtn).append(icon('check', 13), state.amend ? t('Amend') : n ? (n > 1 ? t('Commit {n} files', { n }) : t('Commit {n} file', { n })) : unstaged.length ? t('Commit all') : t('Commit'))
  }
  updateCommitBtn()

  const doCommit = repoAction(async (extra) => {
    if (!state.commitDraft.trim()) return
    const args = { message: state.commitDraft, amend: state.amend, ...extra }
    const generation = repoGeneration
    // read git's state again first: files may have been staged outside the panel since the list was drawn (round 6, item 28)
    const now = !state.amend && !extra.allowEmpty ? await call('status', { fresh: true }).catch(() => null) : null
    if (now && generation === repoGeneration && !staged.length && changeGroups(now.files || []).staged.length > 0) {
      // something is staged after all: commit exactly that, as the button would have said with a fresh list
      state.status = now
      if (!(await preCommitCheck())) return
      const out0 = await run('commit', args, { quiet: true })
      if (out0 !== undefined) renderView({ force: true })
      return
    }
    if (!staged.length && !state.amend && !extra.allowEmpty) {
      if (!unstaged.length) return
      // Nothing staged: stage everything first, the usual "commit all".
      // round 9k, item 15: the question says what the button said ("Commit all"), with the number of files
      if (!(await confirmBox(unstaged.length === 1 ? t('Commit all {n} file?', { n: 1 }) : t('Commit all {n} files?', { n: unstaged.length }), t('Nothing is staged, so every change is staged and committed.'), t('Commit all')))) return
      try {
        await call('stageAll')
      } catch (e) {
        return toast(e.message, 'error')
      }
    }
    if (!state.amend && !(await preCommitCheck())) return
    const out = await run('commit', args, { success: extra.push || !state.amend ? undefined : t('Amended'), quiet: true })
    // forgot a file or a typo? one click puts the last commit back in the box to amend
    if (out !== undefined && !extra.push && !state.amend) toast(t('Committed'), 'ok', 8000, { label: t('Amend'), run: async () => {
      if (generation !== repoGeneration) return // another project by now: nothing of it is amended
      state.amend = true
      if (await lastMessageToDraft()) (setTab('changes'), renderView({ force: true }))
    } })
    if (extra.push && out !== undefined) out?.pushError ? toast(t('Committed, but the push failed: {error}', { error: out.pushError }), 'error') : toast(t('Committed and pushed'))
    if (out !== undefined) {
      if (state.commitDraft === args.message) state.commitDraft = '' // the next message may be on its way already
      state.amend = false
      resetHistory()
      refreshAll()
    }
  })
  function commitMenu(anchor) {
    menu(anchor, [
      { label: t('Commit & push'), icon: 'push', onClick: () => doCommit({ push: true }) },
      { label: t('Commit with sign-off'), icon: 'user', onClick: () => doCommit({ signoff: true }) },
      { label: t('Empty commit'), icon: 'commit', onClick: () => doCommit({ allowEmpty: true }) }
    ])
  }

  root.append(
    h(
      'div',
      { class: 'commit-box' },
      (fitPlaceholder(ta), ta),
      h(
        'div',
        { class: 'row' },
        h('label', { class: 'check' }, amend, t('Amend last commit')),
        h('span', { class: 'grow' }),
        h('span', { class: 'cb-ai' }, h('button', { type: 'button', class: 'btn ai-review-btn', title: t('AI reviews what you are about to commit (the staged changes, or every change when nothing is staged)'), onClick: () => localReviewModal({ staged: true, onNext: () => ta.focus() }) }, icon('sparkle', 12), t('Review…')),
        h(
          'button',
          {
            class: 'btn', // round 9n: one size in the commit box
            title: t('Generate a commit message with AI'),
            disabled: !st.files.length,
            onClick: () =>
              aiCommitModal({
                staged: staged.length,
                total: st.files.length,
                onUse: (msg) => {
                  state.commitDraft = msg
                  ta.value = msg
                  updateCommitBtn()
                  ta.focus()
                },
                onCommit: (msg) => {
                  state.commitDraft = msg
                  ta.value = msg
                  doCommit({})
                }
              })
          },
          icon('wand', 12),
          t('AI message…')
        ))
      ),
      h('div', { class: 'split' }, commitBtn, commitMore)
    )
  )

  if (!st.files.length) {
    if (IN_TAB) {
      root.append(h('div', { class: 'empty clean-note' }, icon('check', 28), h('div', null, t('Working tree clean')), h('div', { class: 'dim', style: { fontSize: '12px', marginTop: '4px' } }, pushMode === 'push' ? (st.ahead > 1 ? t('Nothing to commit · {n} commits waiting to push', { n: st.ahead }) : t('Nothing to commit · {n} commit waiting to push', { n: st.ahead })) : pushMode === 'publish' ? t('Nothing to commit · {branch} is not on the remote yet', { branch: st.branch }) : t('Nothing to commit. Edits you make will show up here.'))))
      return finish(t('Nothing to show: the working tree is clean'))
    }
    root.append(h('div', { class: 'empty clean-note' }, icon('check', 28), h('div', null, t('Working tree clean'))))
    return finish()
  }

  const folded = store.get('commitFolds', {}) || {}
  const foldHead = (key, ...kids) => {
    // round 9k, item 8: a real button folds the section; the section's own buttons stand beside it, never inside it,
    // so Enter and Space reach each of them
    const acts = kids.filter((k) => k?.classList?.contains('actions'))
    const label = kids.filter((k) => !acts.includes(k))
    const head = h('div', { class: `section-head fold-head ${folded[key] ? 'folded' : ''}` }, h('button', { type: 'button', class: 'fold-btn', 'aria-expanded': String(!folded[key]), title: folded[key] ? t('Show the files') : t('Hide the files') }, h('span', { class: 'fold-chev' }, icon('down', 12)), ...label), ...acts)
    const toggle = (e) => {
      if (e.target.closest('.actions')) return
      store.set('commitFolds', { ...folded, [key]: !folded[key] })
      renderView({ force: true })
    }
    head.addEventListener('click', toggle)
    return head
  }
  const asTree = store.get('changesView', 'list') === 'tree'
  const viewToggleHome = unstaged.length ? 'changes' : staged.length ? 'staged' : 'conflicts'
  const viewToggle = (key) =>
    key === viewToggleHome &&
    iconBtn(asTree ? 'listFlat' : 'listTree', asTree ? t('View as list') : t('View as tree'), () => (store.set('changesView', asTree ? 'list' : 'tree'), renderView({ force: true })), { class: 'icon-btn view-toggle' })
  const fileList = (key, files, row, dirActions) => {
    if (folded[key]) return
    append(root, asTree ? fileTree(files, { key, row, dirActions }) : files.map((f) => row(f)))
  }
  const paths = (list) => list.map((f) => f.path)

  if (conflicts.length) {
    root.append(foldHead('conflicts', t('Conflicts'), h('span', { class: 'count' }, conflicts.length), h('div', { class: 'actions' }, viewToggle('conflicts'))))
    fileList('conflicts', conflicts, (f, depth) =>
      fileRow(f, {
        depth,
        onClick: () => refilling || resolveConflict(f.path), // a redraw never opens the resolver again
        actions: [
          iconBtn('more', t('Resolve'), (e) =>
            menu(e.currentTarget, [
              { label: t('Accept current ({side})', { side: conflictSides().current }), icon: 'left', onClick: () => run('useSide', { file: f.path, side: 'ours' }) },
              { label: t('Accept incoming ({side})', { side: conflictSides().incoming }), icon: 'right', onClick: () => run('useSide', { file: f.path, side: 'theirs' }) },
              { label: t('Mark as resolved'), icon: 'check', onClick: () => run('stage', { files: [f.path], single: true }) }
            ])
          )
        ]
      })
    )
  }

  if (staged.length) {
    root.append(
      foldHead('staged', t('Staged'), h('span', { class: 'count' }, staged.length), h('div', { class: 'actions' }, viewToggle('staged'), iconBtn('minus', t('Unstage all'), () => run('unstageAll', {}))))
    )
    fileList(
      'staged',
      staged,
      (f, depth) =>
        fileRow(f, {
          staged: true,
          depth,
          onClick: (e) => openChangesDiff(f, e, true),
          actions: [iconBtn('more', t('More'), (e) => fileMenu(e.currentTarget, f)), iconBtn('minus', t('Unstage'), () => run('unstage', { files: [f.path], single: true }))]
        }),
      (inside) => [iconBtn('minus', t('Unstage'), () => run('unstage', { files: paths(inside) }))]
    )
  }

  if (unstaged.length) {
    root.append(
      foldHead('changes', t('Changes'), h('span', { class: 'count' }, unstaged.length), h('div', { class: 'actions' }, viewToggle('changes'), iconBtn('discard', t('Discard all changes'), () => discard(unstaged), { 'data-asks': '1' }), iconBtn('plus', t('Stage all'), () => run('stage', { files: paths(unstaged) }))))
    )
    fileList(
      'changes',
      unstaged,
      (f, depth) =>
        fileRow(f, {
          depth,
          onClick: (e) => openChangesDiff(f, e),
          actions: [
            iconBtn('more', t('More'), (e) => fileMenu(e.currentTarget, f)),
            iconBtn('discard', t('Discard changes'), () => discard([f]), { 'data-asks': '1' }),
            iconBtn('plus', t('Stage'), () => run('stage', { files: [f.path], single: true }), { class: 'icon-btn stage-btn' })
          ]
        }),
      (inside) => [iconBtn('discard', t('Discard changes'), () => discard(inside), { 'data-asks': '1' }), iconBtn('plus', t('Stage'), () => run('stage', { files: paths(inside) }))]
    )
  }
  return finish(t('Select a file to see its changes'))
}

function markSelected(row, record = !refilling) {
  row.parentElement?.closest('.view, .changes-list')?.querySelectorAll('.item.sel').forEach((r) => r.classList.remove('sel'))
  row.classList.add('sel')
  if (record) {
    // only a selection that came from a tab is remembered by the worker: a plain click with nothing detached sends nothing more
    const wasDetached = state.changesSel?.detached
    state.changesSel = changeOfRow(row)
    if (wasDetached && window.orca?.shell) request('changes.select', { repo: changesRepo(), source: changesSource, clear: true }).catch(() => {})
  }
}

function showChangesSelection(sheet) {
  const row = changeRows().find((r) => sameChange(changeOfRow(r), sheet))
  const preview = state.sheets.at(-1)
  if (preview?.changesDiff) closeSheet()
  $('#main .diff-pane')?._empty?.(true)
  state.changesSel = { ...sheet, detached: true }
  if (row) {
    markSelected(row, false)
    if (isShown()) row.scrollIntoView({ block: 'nearest' })
  } else changeRows().forEach((r) => r.classList.remove('sel'))
}
document.addEventListener('keydown', (e) => {
  if (state.tab !== 'changes' || !IN_TAB || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
  if (e.target.closest?.('input, textarea, select, .overlay, .menu')) return
  const rows = visibleRows(changeRows())
  if (!rows.length) return
  e.preventDefault()
  const i = rows.findIndex((r) => r.classList.contains('sel'))
  const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))] || rows[0]
  next.click()
  next.scrollIntoView({ block: 'nearest' })
})

async function discard(list, fromSheet) {
  const what = list.length === 1 ? basename(list[0].path) : t('{n} files', { n: list.length })
  const anyUntracked = list.some((f) => f.untracked)
  if (!(await confirmBox(t('Discard changes to {what}?', { what }), anyUntracked ? t('Untracked files will be deleted. This cannot be undone.') : t('This cannot be undone.'), t('Discard'), true))) return
  if (fromSheet) closeSheet()
  return run('discard', { files: list.filter((f) => !f.untracked).map((f) => f.path), untracked: list.filter((f) => f.untracked).map((f) => f.path) }, { success: t('Discarded') })
}

/* =========================================================================
   History + graph
   ========================================================================= */
// 8 clearly different hues, so two lines never look alike
const LANE_COLORS = ['#6d9eeb', '#7cbf6a', '#d9a84e', '#b48be8', '#4fbfcf', '#e07a8b', '#e08f55', '#a8b85a']
/** The graph colour each commit was drawn with, so its labels elsewhere (the details card) match. */
const laneOfCommit = new Map()

/**
 * Lay out commits as lanes, the way Git Extensions draws its graph:
 * - a branch keeps one colour from top to bottom;
 * - when a commit's parent is already on screen, its line joins that lane instead of opening a new one;
 * - gaps close by sliding lanes left, so the graph stays narrow.
 * Each row lists the line segments to draw: [fromLane, fromY, toLane, toY, colour].
 */
function layoutGraph(commits) {
  let lanes = [] // [{ h: hash this lane is waiting for, c: colour index }]
  let nextColor = 0
  const rows = []
  for (const c of commits) {
    const top = lanes
    let col = top.findIndex((l) => l.h === c.hash)
    const hadTop = col !== -1
    const work = top.slice()
    if (!hadTop) {
      col = work.length
      work.push({ h: c.hash, c: nextColor++ })
    }
    const color = work[col].c
    const edges = []
    const merging = []
    top.forEach((l, i) => {
      if (i !== col && l.h === c.hash) merging.push(i)
    })
    if (hadTop) edges.push([col, 0, col, 'mid', color])
    for (const i of merging) edges.push([i, 0, col, 'mid', top[i].c])
    for (const i of merging) work[i] = null

    // parents
    const targets = [] // [laneIndexInWork, colour]
    if (c.parents.length) {
      const p0 = c.parents[0]
      const k = work.findIndex((l, i) => l && i !== col && l.h === p0)
      if (k !== -1) {
        work[col] = null
        targets.push([k, work[k].c])
      } else {
        work[col] = { h: p0, c: color }
        targets.push([col, color])
      }
      for (const p of c.parents.slice(1)) {
        let j = work.findIndex((l) => l && l.h === p)
        if (j === -1) {
          j = work.length
          work.push({ h: p, c: nextColor++ })
        }
        targets.push([j, work[j].c])
      }
    } else work[col] = null

    // compact: lanes slide left over the gaps
    const newIdx = []
    const next = []
    work.forEach((l, i) => {
      if (l) {
        newIdx[i] = next.length
        next.push(l)
      }
    })
    top.forEach((l, i) => {
      if (i === col || merging.includes(i) || !work[i] || work[i] !== l) return
      edges.push([i, 0, newIdx[i], 'bottom', l.c]) // a lane passing through (maybe shifting left)
    })
    for (const [t, tc] of targets) edges.push([col, 'mid', newIdx[t], 'bottom', t === col || tc === color ? color : tc])

    rows.push({ col, color, edges, before: top.map((l) => l.h), after: next.map((l) => l.h), lanes: Math.max(top.length, next.length, col + 1) })
    lanes = next
  }
  return rows
}

// Row height: compact (28) or comfortable (34) in the tab, chosen from the graph bar.
// round 9, item 3: a finger needs 40 px rows: on a touch screen or up to 820 px wide the graph rows are 40 px (the sidebar panel always)
// round 9n, P10-1: 40 px rows belong to touch (the pointer), not to a narrow panel: Orca's side bar with a mouse keeps 28 px
const TOUCH_MQ = matchMedia('(pointer: coarse)')
// round 9p, item 2: touch keeps its 40 px targets when compact; comfortable is higher, so the choice shows
const rowHeight = () => (store.get('density', 'compact') === 'comfortable' ? (TOUCH_MQ.matches ? 48 : 34) : TOUCH_MQ.matches ? 40 : 28)
let ROW_H = rowHeight()
document.documentElement.style.setProperty('--row-h', `${ROW_H}px`)
TOUCH_MQ.addEventListener?.('change', () => { ROW_H = rowHeight(); document.documentElement.style.setProperty('--row-h', `${ROW_H}px`); rowCache.clear(); renderView({ force: true }) })
// A narrow full tab works like the sidebar panel: shrinking icon buttons, Push/Pull in words when work waits, every tab visible.
const syncCompact = () => document.body.classList.toggle('compact', IN_TAB && innerWidth <= 820)
syncCompact()
addEventListener('resize', syncCompact)
addEventListener('resize', () => syncDock())
function setDensity(v) {
  store.set('density', v)
  ROW_H = rowHeight()
  document.documentElement.style.setProperty('--row-h', `${ROW_H}px`)
  rowCache.clear()
  renderView({ force: true })
}
const LANE_W = IN_TAB ? 14 : 11
const MAX_LANES = 40 // drawing width cap; lanes past it are clipped, never squashed together
const laneColor = (i) => LANE_COLORS[i % LANE_COLORS.length]
function graphSvg(row, width, merge, head) {
  const x = (i) => 9 + i * LANE_W
  const Y = { 0: 0, mid: ROW_H / 2, bottom: ROW_H }
  const curve = (x1, y1, x2, y2) =>
    x1 === x2 ? `M${x1} ${y1}V${y2}` : `M${x1} ${y1}C${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`
  let paths = ''
  for (const [a, ya, b, yb, ci] of row.edges)
    paths += `<path d="${curve(x(a), Y[ya], x(b), Y[yb])}" stroke="${laneColor(ci)}" stroke-width="2" stroke-opacity="1" fill="none" stroke-linecap="round"/>`
  const c = laneColor(row.color)
  const cx = x(row.col)
  const cy = ROW_H / 2
  const dot = merge
    ? `<circle cx="${cx}" cy="${cy}" r="4" fill="var(--surface)" stroke="${c}" stroke-width="2"/>`
    : `<circle cx="${cx}" cy="${cy}" r="4.2" fill="${c}" stroke="var(--surface)" stroke-width="1.5"/>`
  // the checked-out commit: a ring around its node, like Git Extensions' HEAD marker
  const ring = head ? `<circle cx="${cx}" cy="${cy}" r="7.5" fill="none" stroke="${c}" stroke-width="1.5" opacity=".9"/>` : ''
  const wrap = document.createElement('span')
  wrap.style.display = 'flex'
  wrap.innerHTML = `<svg class="graph" width="${width}" height="${ROW_H}" style="overflow:hidden">${paths}${ring}${dot}</svg>`
  return wrap.firstChild
}
/** Graph column width for a set of rows. */
const graphWidth = (rows) => 9 + Math.min(MAX_LANES, Math.max(1, ...rows.map((r) => r.lanes))) * LANE_W

/* ---------- graph columns: the header's edges drag to resize (remembered), a double-click resets ---------- */
// The smallest each column may get. The message takes what is left, and always keeps some room.
const GRAPH_COL_MIN = { graph: 24, author: 48, date: 64, hash: 44 }
const MESSAGE_MIN = 120
/** Widths the user chose live in CSS variables on the page, so a drag never rebuilds the rows. */
function applyGraphCols() {
  const w = store.get('graphCols', {})
  for (const k of Object.keys(GRAPH_COL_MIN)) {
    if (w[k] > 0) document.documentElement.style.setProperty(`--col-${k}`, `${w[k]}px`)
    else document.documentElement.style.removeProperty(`--col-${k}`)
  }
}
if (IN_TAB) applyGraphCols()
/**
 * Drag one edge with the pointer that went down in `e` (captured by `el`): `size(start + moved)` sets the
 * new size, `done()` keeps it. Pointer moves are screen pixels, sizes CSS pixels: divided by the zoom.
 */
function dragEdge(e, el, { start, size, done, sign = 1 }) {
  e.preventDefault()
  e.stopPropagation()
  const x0 = e.clientX
  el.setPointerCapture(e.pointerId)
  document.body.classList.add('col-resizing')
  const move = (ev) => size(start + ((ev.clientX - x0) / ZOOM) * sign)
  el.addEventListener('pointermove', move)
  el.addEventListener(
    'lostpointercapture',
    () => {
      el.removeEventListener('pointermove', move)
      document.body.classList.remove('col-resizing')
      done()
    },
    { once: true }
  )
}
/** Resize a graph column from its edge's grip `grip` (in the header): the header's own grip, or the rows under its line. */
function dragColumn(e, el, grip) {
  const key = grip.dataset.col
  const cell = grip.parentElement
  const msg = cell.parentElement.querySelector('.commit-text')
  const start = cell.offsetWidth
  const most = start + Math.max(0, (msg ? msg.offsetWidth : 0) - MESSAGE_MIN)
  dragEdge(e, el, {
    start,
    sign: grip.classList.contains('l') ? -1 : 1,
    size: (w) => document.documentElement.style.setProperty(`--col-${key}`, `${Math.round(Math.max(GRAPH_COL_MIN[key], Math.min(w, most)))}px`),
    done: () => cell.offsetWidth !== start && store.set('graphCols', { ...store.get('graphCols', {}), [key]: cell.offsetWidth })
  })
}
function resetColumn(key) {
  const w = store.get('graphCols', {})
  delete w[key]
  store.set('graphCols', w)
  applyGraphCols() // the graph goes back to fitting its lanes, the others to their usual width
}
/** A resize handle on a header cell's edge: right of the graph, left of the columns after the message. */
function colGrip(key, leftEdge) {
  const grip = h('div', { class: `col-grip ${leftEdge ? 'l' : 'r'}`, 'data-col': key, title: t('Drag to resize, double-click to reset') })
  grip.addEventListener('pointerdown', (e) => e.button === 0 && dragColumn(e, grip, grip))
  grip.addEventListener('dblclick', (e) => (e.stopPropagation(), resetColumn(key)))
  return grip
}
/**
 * The same edges all the way down the list: over a column line in the rows the pointer resizes that
 * column, as on its title (the line is the gap between two cells, never a cell's text or a button).
 */
function colEdgesInRows(list, head) {
  let hot = null
  // the title's grip whose strip is under x (a hidden column's grip has no width)
  const gripAt = (x) => {
    for (const g of head.querySelectorAll('.col-grip')) {
      const r = g.getBoundingClientRect()
      if (r.width && x >= r.left && x <= r.right) return g
    }
    return null
  }
  // a row's own controls keep the pointer; the hover buttons are the exception: they sit over the date
  // and hash, and give way (hidden) on the line between them
  const busy = (e) => e.target.closest?.('button, a, input, [draggable="true"]') && !e.target.closest('.row-actions')
  const edgeAt = (e) => (busy(e) || !e.target.closest?.('.commit-row') ? null : gripAt(e.clientX))
  const light = (grip) => {
    if (grip === hot) return
    hot?.classList.remove('hot')
    hot = grip
    hot?.classList.add('hot') // its title's line lights up as on hover there
    list.classList.toggle('on-col-edge', !!hot)
  }
  list.addEventListener('pointermove', (e) => !document.body.classList.contains('col-resizing') && light(edgeAt(e)))
  list.addEventListener('pointerleave', () => !document.body.classList.contains('col-resizing') && light(null))
  list.addEventListener('pointerdown', (e) => {
    const grip = e.button === 0 && edgeAt(e)
    if (!grip) return
    light(grip)
    dragColumn(e, list, grip) // captured by the list: the row under the line is not clicked
  })
  // the two clicks went to the list (it held the pointer), so the double-click names the list
  list.addEventListener('dblclick', (e) => {
    const grip = (e.target === list || e.target.closest?.('.commit-row')) && !busy(e) && gripAt(e.clientX)
    if (grip) (e.stopPropagation(), resetColumn(grip.dataset.col))
  })
}

/* ---------- the sidebar: its edge drags to resize (remembered), a double-click resets ---------- */
const SIDE_MIN = 160
function applySideWidth() {
  const w = store.get('sideWidth', 0)
  if (w > 0) document.documentElement.style.setProperty('--side-w', `${w}px`)
  else document.documentElement.style.removeProperty('--side-w')
}
function sideGrip() {
  const body = document.querySelector('.wide-body')
  const side = document.getElementById('side')
  if (!body || !side) return
  applySideWidth()
  const grip = h('div', { class: 'side-grip', title: t('Drag to resize, double-click to reset') })
  grip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const start = side.offsetWidth
    const most = Math.max(SIDE_MIN, Math.min(640, body.offsetWidth - 360)) // the graph keeps room
    dragEdge(e, grip, {
      start,
      size: (w) => document.documentElement.style.setProperty('--side-w', `${Math.round(Math.max(SIDE_MIN, Math.min(w, most)))}px`),
      done: () => side.offsetWidth !== start && store.set('sideWidth', side.offsetWidth)
    })
  })
  grip.addEventListener('dblclick', () => (store.set('sideWidth', 0), applySideWidth()))
  body.append(grip)
}
if (IN_TAB) sideGrip()
/** GitLab's reason a merge is blocked, as the worker words it, in the chosen language. */
function mergeReason(reason) {
  const more = /^Needs approval \((\d+) more\)$/.exec(reason || '')
  if (more) return t('Needs approval ({n} more)', { n: more[1] })
  const words = {
    'Mark it as ready first: it is a draft': t('Mark it as ready first: it is a draft'),
    'Needs approval': t('Needs approval'),
    'Merge conflicts must be resolved first': t('Merge conflicts must be resolved first'),
    'The source branch must be rebased onto the target first': t('The source branch must be rebased onto the target first'),
    'All threads must be resolved first': t('All threads must be resolved first'),
    'The pipeline must pass first': t('The pipeline must pass first'),
    'The pipeline is still running': t('The pipeline is still running'),
    'Blocked by another merge request': t('Blocked by another merge request'),
    'It is not open': t('It is not open'),
    'A reviewer requested changes': t('A reviewer requested changes'),
    'A Jira issue must be linked first': t('A Jira issue must be linked first'),
    'GitLab is still checking whether it can be merged': t('GitLab is still checking whether it can be merged')
  }
  return words[reason] || wt(reason)
}
/** Round 7, item 6: the reason in a few words, for the bottom bar (the whole reason is its tooltip and accessible name). */
const mergeLongOf = new Map()
function mergeShort(m) {
  if (m.autoSet) return t('Merges when the pipeline passes')
  if (m.ready) return t('Ready to merge')
  const more = /^Needs approval \((\d+) more\)$/.exec(m.reason || '')
  // round 9d, item 5: few words, one line beside Approve (the whole reason is the tooltip)
  if (more) {
    const short = +more[1] === 1 ? t('1 more approval') : t('{n} more approvals', { n: more[1] })
    // round 9e: the phone has room for the fuller words (the bar shows them there)
    mergeLongOf.set(short, +more[1] === 1 ? t('Needs 1 more approval') : t('Needs {n} more approvals', { n: more[1] }))
    return short
  }
  const words = {
    'Mark it as ready first: it is a draft': t('Still a draft'),
    'Needs approval': t('Needs approval'),
    'Merge conflicts must be resolved first': t('Has conflicts'),
    'The source branch must be rebased onto the target first': t('Needs a rebase'),
    'All threads must be resolved first': t('Open threads'),
    'The pipeline must pass first': t('Pipeline must pass'),
    'The pipeline is still running': t('Pipeline running'),
    'Blocked by another merge request': t('Blocked by another MR'),
    'It is not open': t('Not open'),
    'A reviewer requested changes': t('Changes requested'),
    'A Jira issue must be linked first': t('Needs a Jira issue'),
    'GitLab is still checking whether it can be merged': t('Still checking')
  }
  return words[m.reason] || t('Merge blocked')
}
/** A merge request's pipeline ref as people know it: refs/merge-requests/142/head is !142, refs/pull/7/head is #7. */
const refLabel = (ref) => String(ref || '').replace(/^refs\/merge-requests\/(\d+)\/(head|merge)$/, '!$1').replace(/^refs\/pull\/(\d+)\/(head|merge)$/, '#$1') || ref
/**
 * Round 9k, item 12: the merge request bar's actions keep each label on one line at the width of its text: all on one
 * line when they fit, else two rows of two, else one per row. Nothing goes into a menu.
 */
const mrBarRO = new ResizeObserver((es) => es.forEach((e) => fitMrBar(e.target, true)))
function fitMrBar(bar, measured) {
  if (!measured) { mrBarRO.observe(bar); setTimeout(() => fitMrBar(bar, true), 60); return requestAnimationFrame(() => fitMrBar(bar, true)) }
  if (!bar.isConnected) return mrBarRO.unobserve(bar)
  // round 9n: a fit changes the bar's height, which calls this again: the same width and state need no new fit (it would flip for ever)
  const stK = bar.querySelector(':scope > .mrd-bar-state')
  const key = `${bar.clientWidth}|${stK ? stK.hidden + '|' + stK.dataset.k : ''}|${bar.childElementCount}`
  if (bar._fitKey === key) return
  bar._fitKey = key
  const btns0 = () => [...bar.querySelectorAll(':scope > .btn:not(.mrd-more)')].filter((b) => b.getClientRects().length)
  bar.classList.remove('acts-2x2', 'acts-1col', 'acts-own', 'acts-menu', 'acts-notext', 'acts-min', 'acts-hdr', 'acts-cicon', 'acts-ricon')
  bar.querySelector(':scope > .mrd-more')?.remove()
  const btns = btns0()
  if (!btns.length) return
  const cs = getComputedStyle(bar)
  const avail = bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
  const gap = parseFloat(cs.columnGap) || 8
  const w = btns.map((b) => b.scrollWidth + 1)
  const note = bar.querySelector(':scope > .grow')
  const noteW = note && note.textContent.trim() && note.getClientRects().length ? Math.min(note.scrollWidth, 160) + gap : 0
  const one = w.reduce((a, b) => a + b, 0) + gap * (btns.length - 1) + noteW
  // the merge state (Approve, Merge and its words) shares the line when everything fits, else it takes its own row
  const st = bar.querySelector(':scope > .mrd-bar-state')
  const stW = st && !st.hidden && st.getClientRects().length ? st.scrollWidth + gap : 0
  // round 9n: measured, not only summed: the bar's items on one line (by their tops) and none cut
  const kids = () => [...bar.children].filter((c) => c.getClientRects().length)
  const leaves = () => [...bar.querySelectorAll(':scope > .btn, :scope > .mrd-bar-state > .btn')].filter((c) => c.getClientRects().length).map((c) => c.getBoundingClientRect()).sort((a, b) => a.left - b.left)
  const apart = () => leaves().every((r, i, a) => !i || a[i - 1].right <= r.left + 1) && leaves().every((r) => r.right <= bar.getBoundingClientRect().right + 1)
  // round 9p, item 9: one row means every item overlaps the others vertically; the note's text sits lower than the
  // buttons, and comparing tops took it for a second row, so a wide bar fell back to icons
  const sameRow = () => { const rs = kids().map((c) => c.getBoundingClientRect()).filter((r) => r.height > 1); return rs.every((r) => rs.every((q) => r.top < q.bottom - 1 && r.bottom > q.top + 1)) }
  const oneRow = () => sameRow() && bar.scrollWidth <= bar.clientWidth + 1 && apart()
  if (one + stW <= avail + 0.5 && oneRow()) return
  // round 9o, item 18: one row, nothing behind "…": the state's words go, then Explain and AI review become the page
  // header's icons, then Comment… is its icon
  for (const k of ['acts-notext', 'acts-hdr', 'acts-cicon', 'acts-ricon']) { bar.classList.add(k); if (oneRow()) return } // the narrowest: Request changes… is its icon too (named)
}
/** Round 9l, item 4: the commit's actions on one row: More becomes "…" (named for screen readers) when the words do
 *  not fit; where even that wraps (320), two rows of two. */
const cdActsRO = typeof ResizeObserver === 'function' ? new ResizeObserver((es) => es.forEach((e) => fitCdActs(e.target, true))) : null
function fitCdActs(wrap, measured) {
  if (!wrap) return
  if (!measured) { cdActsRO?.observe(wrap); return requestAnimationFrame(() => fitCdActs(wrap, true)) }
  if (!wrap.isConnected) return cdActsRO?.unobserve(wrap)
  wrap.classList.remove('cd-more-icon', 'cd-2x2', 'cd-no-revert', 'cd-no-merge', 'cd-no-branch')
  const btns = () => [...wrap.children].filter((b) => b.getClientRects().length)
  const rows = () => new Set(btns().map((b) => Math.round(b.getBoundingClientRect().top))).size
  // round 9o, item 17: no button narrower than its words; what does not fit goes into More (Revert, then Merge)
  const fits = () => wrap.scrollWidth <= wrap.clientWidth + 1 && btns().every((b) => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().right <= wrap.getBoundingClientRect().right + 1)
  const one = () => rows() <= 1 && fits()
  if (one()) return
  if (wrap.querySelector('.cd-revert')) { wrap.classList.add('cd-no-revert'); if (one()) return }
  if (wrap.querySelector('.cd-merge')) { wrap.classList.add('cd-no-merge'); if (one()) return }
  wrap.classList.add('cd-more-icon')
  if (one()) return
  // then Branch (More has "Create branch here…")
  wrap.classList.add('cd-no-branch')
  if (one()) return
  wrap.classList.remove('cd-more-icon', 'cd-no-branch')
  if (btns().length === 4) wrap.classList.add('cd-2x2')
}
/** Round 9k, item 4: drop Date, then Author, then Commit only while Message would be under 320 px (by room). */
function fitGraphCols() {
  const main = document.getElementById('main')
  const head = main?.querySelector('.graph-head')
  if (!head) return
  const KINDS = ['date', 'author', 'hash']
  KINDS.forEach((k) => main.classList.remove('gfit-' + k))
  const msg = head.querySelector('.commit-text')
  for (const k of KINDS) {
    if (!msg || msg.getBoundingClientRect().width / ZOOM >= 320) break
    main.classList.add('gfit-' + k)
  }
}
let fitGraphRO = null
function watchGraphCols() {
  const main = document.getElementById('main')
  if (!main) return
  if (!fitGraphRO) (fitGraphRO = new ResizeObserver(() => fitGraphCols())).observe(main)
  requestAnimationFrame(fitGraphCols)
}
/** The graph's column titles, pinned while the list scrolls; their edges resize the columns. */
function graphHead(hasGraph) {
  watchGraphCols()
  const label = (text) => h('span', { class: 'ellipsis' }, text)
  return h(
    'div',
    { class: 'graph-head' },
    h('div', { class: 'col-graph' }, hasGraph && [label(t('Graph')), colGrip('graph', false)]),
    h('div', { class: 'commit-text' }, label(t('Message'))),
    h('div', { class: 'col-author' }, colGrip('author', true), label(t('Author'))),
    h('div', { class: 'col-date' }, colGrip('date', true), label(t('Date'))),
    h('div', { class: 'col-hash' }, colGrip('hash', true), label(t('Commit')))
  )
}

/** Ref labels. With a lane, branch labels take that lane's colour, as in VS Code's Git Graph. */
function refPills(refs, lane, { collapse = false } = {}) {
  const out = []
  const style = lane == null ? null : { '--lane': laneColor(lane) }
  const lanePill = (el) => {
    if (style && !el.classList.contains('tag')) {
      el.classList.add('laned')
      el.style.setProperty('--lane', style['--lane'])
    }
    return el
  }
  const pill = (cls, iconName, text, title) => {
    const kind = cls.includes('tag') ? 'tag' : cls.includes('remote') ? 'remote' : 'branch'
    const ok = iconName !== 'stash'
    const ref = ok ? listedName(text, kind) : null
    return lanePill(h('span', { class: `ref ${cls}`, title, 'data-ref': ref, 'data-kind': kind, draggable: ok ? 'true' : null, 'data-drag-ref': ref, 'data-drag-kind': ok ? kind : null, 'data-drop-ref': kind !== 'tag' ? ref : null, 'data-drop-kind': ok ? kind : null }, icon(iconName, 10), h('span', { class: 'ref-t' }, text)))
  }
  const isRemote = (r) => r.includes('/') && !r.startsWith('tag: ') && !state.localNames?.has(r)
  const remoteName = (r) => plainName(r).split('/')[0]
  const branchOf = remoteBranch

  // What is checked out at this commit: a branch ("HEAD -> x") or the commit itself (detached "HEAD").
  const headBranch = refs.find((r) => r.startsWith('HEAD -> '))?.slice(8) || null
  const detached = refs.includes('HEAD')
  const names = refs.filter((r) => r !== 'HEAD' && !r.startsWith('HEAD -> '))
  const locals = [headBranch, ...names.filter((r) => !r.startsWith('tag: ') && !isRemote(r) && r !== 'stash' && !r.startsWith('refs/stash'))].filter(Boolean)

  // A local branch and the same branch on a remote, at the same commit, are one label (they are in
  // sync): "main │ ☁ origin". Out of sync they stay two labels on two commits. Worked out first,
  // because git may list the remote before the local branch.
  const syncedOf = new Map()
  const merged = new Set()
  for (const l of locals) {
    const rs = names.filter((r) => isRemote(r) && branchOf(r) === l)
    if (rs.length) {
      syncedOf.set(l, rs)
      rs.forEach((r) => merged.add(r))
    }
  }
  const withRemotes = (el, local) => {
    const rs = syncedOf.get(local)
    if (!rs) return el
    el.classList.add('synced')
    el.title += '\n' + t('In sync with {remotes}', { remotes: rs.join(', ') })
    el.append(h('span', { class: 'ref-remote fit-part', title: rs.join(', ') }, icon('cloud', 10), h('span', { class: 'fit-t' }, rs.map(remoteName).join(', '))))
    return el
  }

  if (headBranch) out.push(withRemotes(pill('head current', 'current', headBranch, t('{branch} (checked out)', { branch: headBranch })), headBranch))
  let marked = false
  for (const r of names) {
    if (merged.has(r)) continue
    if (r.startsWith('tag: ')) out.push(pill('tag', 'tag', r.slice(5), t('Tag {name}', { name: r.slice(5) })))
    else if (r.startsWith('refs/stash') || r === 'stash') out.push(pill('', 'stash', 'stash', t('Stash')))
    else if (isRemote(r)) {
      if (detached && !marked) {
        // detached on a remote branch: that label is what is checked out
        marked = true
        out.push(pill('remote head current', 'current', r, t('{branch} (checked out, detached HEAD)', { branch: r })))
      } else out.push(pill('remote', 'globe', r, t('Remote branch {branch}, not on this computer', { branch: r })))
    } else if (detached && !marked) {
      marked = true
      out.push(withRemotes(pill('head current', 'current', r, t('{branch} (checked out, detached HEAD)', { branch: r })), r))
    } else out.push(withRemotes(pill('', 'branch', r, t('Branch {branch}', { branch: r })), r))
  }
  if (detached && !marked) out.push(pill('head current', 'current', 'HEAD', t('Detached HEAD (checked out)')))
  // In a list row, three or more labels are the first one and "+N"; the button opens the rest, each still a working label.
  if (collapse && out.length > 2) {
    const rest = out.splice(1)
    const pop = h('span', { class: 'ref-more-pop', hidden: true, role: 'group', 'aria-label': (rest.length === 1 ? t('1 more branch or tag on this commit') : t('{n} more branches and tags on this commit', { n: rest.length })) }, rest)
    const b = h('button', { type: 'button', class: 'ref ref-more', title: [(rest.length === 1 ? t('1 more branch or tag on this commit') : t('{n} more branches and tags on this commit', { n: rest.length })), ...rest.map((x) => x.textContent)].join('\n'), 'aria-label': (rest.length === 1 ? t('1 more branch or tag on this commit') : t('{n} more branches and tags on this commit', { n: rest.length })), 'aria-expanded': 'false', onClick: (e) => {
      e.stopPropagation()
      const open = pop.hidden
      document.querySelectorAll('.ref-more-pop:not([hidden])').forEach((p) => { p.hidden = true; p.previousSibling?.setAttribute('aria-expanded', 'false') })
      pop.hidden = !open
      b.setAttribute('aria-expanded', String(open))
      // the row drops its paint containment first (content-visibility clips fixed children), then the list is placed
      if (open) { const row = b.closest('.commit-row'); if (row) (row.style.contentVisibility = 'visible'), (row.style.contain = 'none'); const rc = b.getBoundingClientRect(); const x = Math.max(4, Math.min(rc.left, innerWidth - pop.offsetWidth - 4)), y = rc.bottom + 4 + pop.offsetHeight > innerHeight ? Math.max(4, rc.top - 4 - pop.offsetHeight) : rc.bottom + 4; pop.style.left = x + 'px'; pop.style.top = y + 'px'; const pr = pop.getBoundingClientRect(); if (Math.abs(pr.left - x) > 0.5 || Math.abs(pr.top - y) > 0.5) (pop.style.left = 2 * x - pr.left + 'px'), (pop.style.top = 2 * y - pr.top + 'px') /* an ancestor with a transform holds fixed children: correct by what it moved */ }
      // round 9n: a list taller than the box fades out at the bottom while more labels are below
      if (open) scrollFade(pop)
    } }, `+${rest.length}`)
    out.push(h('span', { class: 'ref-more-wrap' }, b, pop))
  }
  return out
}
document.addEventListener('click', (e) => { if (!e.target.closest?.('.ref-more-wrap')) document.querySelectorAll('.ref-more-pop:not([hidden])').forEach((p) => { p.hidden = true; p.previousSibling?.setAttribute('aria-expanded', 'false') }) })
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.ref-more-pop:not([hidden])').forEach((p) => { p.hidden = true; p.previousSibling?.setAttribute('aria-expanded', 'false') }) })

/**
 * Every reset of the list (repo, Branch/All, search, mode, an operation that rewrote history) bumps
 * the generation, so a page or quiet reload that was in flight for the old list is dropped.
 */
let historyGen = 0
function invalidateHistory() {
  historyGen++
  firstPage = loadingMorePromise = null
  state.history.stale = true
}
function resetHistory() {
  invalidateHistory()
  state.history.commits = []
  state.history.done = false
  state.history.stale = false
}
let loadingMorePromise = null
let searchBox = null
/** Text with every case-insensitive occurrence of `q` wrapped in <mark>, as DOM nodes. */
// The same rule as the worker's search: under 3 characters, whole words only.
const searchRe = (q) => {
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return q.length < 3 ? new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, 'giu') : new RegExp(esc, 'giu')
}
const hasHit = (text, q) => !!q && searchRe(q).test(String(text ?? ''))
function marked(text, q) {
  text = String(text ?? '')
  if (!q) return text
  const out = []
  let i = 0
  for (const m of text.matchAll(searchRe(q))) {
    if (m.index > i) out.push(text.slice(i, m.index))
    out.push(h('mark', { class: 'hit' }, m[0]))
    i = m.index + m[0].length
  }
  if (i < text.length) out.push(text.slice(i))
  return out
}

let firstPage = null // the first page being read: { want, p }
async function loadHistory(more = false) {
  const H = state.history
  // One "load more" at a time: the scroll sentinel, the button and goToHead share it.
  if (more && loadingMorePromise) return loadingMorePromise
  const repo = state.repo
  const gen = historyGen
  const page = 300
  // the first page asked twice (a refresh starts it beside the status, the view asks when it draws) is read once
  const want = JSON.stringify([repo, gen, H.all, H.search, H.mode])
  if (!more && firstPage?.want === want) return firstPage.p
  const p = (async () => {
    const commits = await call('log', { all: H.all, limit: page, skip: more ? H.commits.length : 0, search: H.search, mode: H.mode || 'message' })
    if (repo !== state.repo || gen !== historyGen) return
    if (more) {
      const seen = new Set(H.commits.map((c) => c.hash)) // safety net against an overlapping page
      H.commits = H.commits.concat(commits.filter((c) => !seen.has(c.hash)))
    } else {
      H.commits = commits
      H.stale = false
      if (historyHeadChanged(commits, page)) reloadHistoryQuietly(true)
    }
    H.done = commits.length < page
  })()
  if (!more) {
    const mine = (firstPage = { want, p })
    p.catch(() => {}).then(() => firstPage === mine && (firstPage = null))
    return p
  }
  loadingMorePromise = p
  try {
    return await p
  } finally {
    if (loadingMorePromise === p) loadingMorePromise = null
  }
}

// Warm History's first page while another tab is in front.
const historyAheadAt = new Map() // repository -> when it was last asked ahead
function readHistoryAhead() {
  const repo = state.repo
  const H = state.history
  const gen = historyGen
  const idle = () => gen === historyGen && state.repo === repo && state.tab !== 'history' && !H.commits.length && !H.done && !H.search && isShown()
  if (DETACHED || !repo || !idle() || Date.now() - (historyAheadAt.get(repo) || 0) < 10_000) return
  historyAheadAt.set(repo, Date.now())
  setTimeout(() => idle() && loadHistory().catch(() => {}), 400)
}

/** Built graph rows by commit, reused across renders while their look is unchanged. */
const rowCache = new Map()
// The "3m ago" text and the set of local branch names (which pills show as local) are part of the look.
const rowSignature = (c, row, width, open, names) =>
  [labelsOf(c).join(','), open ? 1 : 0, width, names, ago(c.time), row ? row.color + ':' + row.col + ':' + JSON.stringify(row.edges) : '-'].join('|')

// Status and the graph can straddle a checkout. Keep the rows visible while checking both again.
function historyHeadChanged(commits, limit) {
  const st = state.status
  if (!st || state.history.search) return false
  const head = commits.find((c) => c.refs.some((r) => r === 'HEAD' || r.startsWith('HEAD -> ')))
  if (head) return head.hash !== st.oid || !head.refs.some((r) => st.branch ? r.startsWith('HEAD -> ') && matchesBranch(r.slice(8), st.branch) : r === 'HEAD')
  // On All branches the checked-out commit may be beyond this page.
  return !!st.oid && (!state.history.all || commits.length < limit || commits.some((c) => c.hash === st.oid))
}

/** Reload the first page in the background; redraw only when something changed. */
let reloadingHistory = false
let reloadAgain = false
async function reloadHistoryQuietly(fresh = false) {
  const H = state.history
  // A reload already running may have read the repository before the latest change: run once more after it.
  if (reloadingHistory) return void (reloadAgain = true)
  reloadingHistory = true
  const repo = state.repo
  const gen = historyGen
  try {
    if (firstPage) await firstPage.p.catch(() => {}) // a first page still on its way lands first, never over this answer
    if (repo !== state.repo || gen !== historyGen) return // left meanwhile: nothing is asked for the repository now open
    // as many commits as are on screen (at least a page), so a reload never shortens the list
    const limit = Math.min(1000, Math.max(300, H.commits.length))
    const commits = await call('log', { all: H.all, limit, skip: 0, search: H.search, mode: H.mode || 'message', fresh })
    if (repo !== state.repo || gen !== historyGen) return
    if (loadingMorePromise) await loadingMorePromise.catch(() => {}) // let a page in flight land first
    if (repo !== state.repo || gen !== historyGen) return
    if (historyHeadChanged(commits, limit)) {
      if (!fresh) reloadAgain = true
      pollStatus()
    }
    const sig = (list) => list.map((c) => c.hash + c.refs.join() + '|' + (c.remotes || '')).join()
    if (sig(commits) !== sig(H.commits.slice(0, commits.length)) || commits.length !== Math.min(H.commits.length, limit)) {
      H.commits = commits
      H.done = commits.length < limit
      if (state.tab === 'history') renderView()
    }
    snap.save()
  } catch {
  } finally {
    reloadingHistory = false
    if (reloadAgain) {
      reloadAgain = false
      reloadHistoryQuietly(true)
    }
  }
}

/** Scroll the graph to the checked-out commit, loading older pages until it is found. */
async function goToHead() {
  const H = state.history
  const oid = state.status?.oid
  if (!oid) return
  if (state.tab !== 'history') setTab('history')
  const gen = historyGen
  let row = document.querySelector(`.commit-row[data-hash="${oid}"]`)
  for (let i = 0; !row && !H.done && i < 15; i++) {
    await loadHistory(true)
    if (gen !== historyGen || state.tab !== 'history') return // the list was reset or left meanwhile
    await renderView()
    row = document.querySelector(`.commit-row[data-hash="${oid}"]`)
  }
  if (!row) return toast(t('The checked-out commit is not in the loaded history (try All branches).'), 'error')
  row.scrollIntoView({ block: 'center', behavior: 'smooth' })
  row.classList.add('flash')
  setTimeout(() => row.classList.remove('flash'), 1400)
}

/** Loads the next page when it scrolls into view (a button too, for keyboards). */
let loadingMore = false
let moreObserver = null
function loadMoreSentinel() {
  const more = async () => {
    if (loadingMore) return
    loadingMore = true
    clear(btn).append(h('span', { class: 'spinner' }), t('Loading…'))
    try {
      await loadHistory(true)
      await renderView()
    } finally {
      loadingMore = false
    }
  }
  const btn = h('button', { class: 'btn sm load-more', onClick: more }, icon('down', 12), t('Load more'))
  moreObserver?.disconnect()
  const io = (moreObserver = new IntersectionObserver((ents) => ents.some((e) => e.isIntersecting) && (io.disconnect(), more()), { root: $('#main'), rootMargin: '1500px' }))
  requestAnimationFrame(() => btn.isConnected && io.observe(btn))
  return btn
}

async function viewHistory() {
  const H = state.history
  const seq = renderSeq
  const refs = refsForView()
  if (!H.commits.length && !H.done) await loadHistory()
  else if (H.stale) {
    H.stale = false
    reloadHistoryQuietly()
  }
  if (!refsReady) await refs
  // overtaken while waiting (another project, a newer draw): building on would take the rows now on screen
  if (seq !== renderSeq) return h('div', { class: 'view' })
  if (!refsReady) throw new Error(t('Could not read this repository'))
  const root = h('div', { class: 'view', style: { paddingTop: '8px' } })
  H.mode = 'all'
  let typing = null
  const runSearch = (v) => {
    clearTimeout(typing)
    if (v === H.search) return
    H.search = v
    resetHistory()
    $('#main').scrollTop = 0 // a new search starts at the top, the box in view
    // a search through a big history can take a while: say so, and let it be stopped
    const bar = document.querySelector('#main .history-bar')
    if (v && bar && !bar.querySelector('.search-busy')) {
      const busy = h('span', { class: 'search-busy' }, h('span', { class: 'spinner' }), t('Searching…'), h('button', { class: 'btn sm', onClick: () => ((search.value = ''), runSearch('')) }, icon('x', 11), t('Stop')))
      setTimeout(() => bar.isConnected && !busy.isConnected && bar.append(busy), 400)
    }
    renderView()
  }
  // One search box for the life of the panel: results redraw the view around it, never the box
  // itself, so nothing typed meanwhile is lost and the caret stays put.
  const search = (searchBox ||= h('input', {
    type: 'text',
    class: 'graph-search rv-search',
    placeholder: t('Search commits'),
    title: t('Messages, authors, changed files, hashes, branches and tags'),
    value: H.search,
    onInput: (e) => {
      clearTimeout(typing)
      const v = e.target.value.trim()
      typing = setTimeout(() => runSearch(v), v ? 300 : 0)
    },
    onKeydown: (e) => {
      if (e.key === 'Enter') runSearch(e.target.value.trim())
      else if (e.key === 'Escape' && e.target.value) {
        e.preventDefault()
        e.stopPropagation()
        e.target.value = ''
        runSearch('')
      }
    }
  }))
  if (document.activeElement !== search) search.value = H.search
  const seg = h(
    'div',
    { class: 'segmented' },
    // round 9r, item 21: in a narrow bar "All branches" says its short word (the full one in the title), so the
    // density button keeps its place beside it
    h('button', { class: H.all ? '' : 'on', title: `${t('This branch')}: ${t('Only the history of the branch you are on')}`, onClick: () => setAll(false) }, t('This branch')),
    h('button', { class: H.all ? 'on' : '', title: `${t('All branches')}: ${t('Every branch, tag and remote')}`, onClick: () => setAll(true) }, h('span', { class: 'seg-full' }, t('All branches')), h('span', { class: 'seg-short' }, t('All|branches')))
  )
  function setAll(v) {
    H.all = v
    store.set('historyAllV2', v)
    resetHistory()
    renderView()
  }
  const headBtn = h('button', { class: 'btn sm head-btn', title: `${t('HEAD')}: ${t('Scroll to the checked-out commit')}`, 'aria-label': t('Scroll to the checked-out commit'), onClick: () => goToHead() }, icon('current', 12), h('span', { class: 'btn-words' }, t('HEAD')))
  const dense = iconBtn('rows', ROW_H > (TOUCH_MQ.matches ? 40 : 28) ? t('Compact rows') : t('Comfortable rows'), () => setDensity(ROW_H > (TOUCH_MQ.matches ? 40 : 28) ? 'compact' : 'comfortable'), { class: `icon-btn density-btn ${ROW_H > (TOUCH_MQ.matches ? 40 : 28) ? 'on' : ''}` })
  // an × inside the box clears the search (Esc does too)
  const searchWrap = h('div', { class: 'graph-search-wrap rv-search-wrap' }, icon('search', 12), liveSlot(search), H.search && iconBtn('x', t('Clear search'), () => ((search.value = ''), runSearch('')), { class: 'icon-btn search-clear' }))
  // phone: search is an icon in the filter row; one tap opens the field over that row, focused (a typed search stays open)
  const bar = h('div', { class: `history-bar ${H.search ? 'search-open' : ''}` })
  const searchBtn = iconBtn('search', t('Search commits'), () => { bar.classList.add('search-open'); search.focus() }, { class: 'icon-btn graph-search-btn' })
  search.onblur = () => { if (!search.value.trim()) bar.classList.remove('search-open') }
  root.append(append(bar, [searchBtn, searchWrap, seg, headBtn, dense])) // round 9v, part 6, A2: the magnifier first, in the DOM
  // at 820 px and under the open search field takes a row of its own below the bar (order: 3): the DOM follows it there
  { const mq = matchMedia('(max-width: 820px)'); const place = () => { if (!bar.isConnected && place.n++ > 0) return mq.removeEventListener('change', place); if (mq.matches) bar.append(searchWrap); else searchBtn.after(searchWrap) }; place.n = 0; place(); mq.addEventListener('change', place) }
  if (IN_TAB) root.append(h('div', { class: 'date-float-wrap' }, h('div', { class: 'date-float', id: 'dateFloat' })))

  if (!H.commits.length) {
    root.append(
      h(
        'div',
        { class: 'empty' },
        icon('history', 28),
        h('div', null, H.search ? t('Nothing matches “{query}”', { query: H.search }) : t('No commits yet')),
        H.search && h('div', { class: 'dim' }, H.all ? t('Searched messages, authors, changed files, hashes, branches and tags.') : t('Searched messages, authors, changed files, hashes, branches and tags on this branch.')),
        H.search &&
          h(
            'div',
            { class: 'empty-actions' },
            !H.all && h('button', { class: 'btn sm primary', onClick: () => setAll(true) }, icon('search', 12), t('Search all branches')),
            h('button', { class: 'btn sm', onClick: () => ((search.value = ''), runSearch('')) }, icon('x', 12), t('Clear search'))
          ),
        !H.search && h('div', { class: 'empty-actions' }, h('button', { class: 'btn sm primary', onClick: () => setTab('changes') }, icon('commit', 12), t('Make the first commit')))
      )
    )
    return root
  }
  // The graph is only meaningful for an unfiltered log.
  const rows = H.search ? null : layoutGraph(H.commits)
  if (rows) rows.forEach((r, i) => laneOfCommit.set(H.commits[i].hash, r.color))
  const width = rows ? graphWidth(rows) + 4 : 8
  // the graph column fits its lanes unless a width was chosen; a search has no graph, only a margin
  root.style.setProperty('--graph-auto', `${width}px`)
  if (!rows) root.style.setProperty('--col-graph', '8px')
  const head = IN_TAB ? graphHead(!!rows) : null
  if (head) root.querySelector('.date-float-wrap')?.before(head)
  const list = h('div')
  if (head && root.contains(head)) colEdgesInRows(list, head)
  const frag = document.createDocumentFragment()
  const names = state.refs ? [...state.refs.local, ...state.refs.tags.filter((x) => x.name.startsWith('tags/'))].map((b) => b.name).sort().join(' ') : '' // branch names cannot hold spaces
  H.commits.forEach((c, i) => {
    // Rows are rebuilt only when what they show changed (lines, labels, selection): switching tabs,
    // refreshing or loading more reuses the rest instead of rebuilding hundreds of SVG rows.
    const sig = rowSignature(c, rows && rows[i], width, H.open === c.hash, names) + '|' + (H.search || '')
    const cached = rowCache.get(c.hash)
    let row = cached && cached.sig === sig ? cached.el : null
    if (!row) {
      row = buildRow(c, i)
      rowCache.set(c.hash, { sig, el: row })
    }
    row.classList.toggle('selected', H.open === c.hash) // toggleInline changes it in place
    frag.append(row)
    if (H.open === c.hash && !dockMode()) frag.append(inlineDetail(c))
  })
  if (rowCache.size > 4000) rowCache.clear()
  list.append(frag)
  // a hit only in its files, hash or a branch name: say where, since nothing in the row is marked
  function matchNote(c) {
    if (!H.search || !c.match?.length) return null
    if (hasHit(c.subject, H.search) || hasHit(c.author, H.search)) return null // already marked in the row
    const why = c.match.includes('body')
      ? t('in description')
      : c.match.includes('file')
        ? t('file: {file}', { file: c.matchFile })
        : c.match.includes('ref')
          ? (/^tag: |^v?\d/.test(c.matchRef || '') ? t('tag: {ref}', { ref: c.matchRef }) : t('branch: {ref}', { ref: c.matchRef }))
          : c.match.includes('hash')
            ? t('commit hash')
            : c.match.includes('author')
              ? t('author email')
              : ''
    return why ? h('span', { class: 'match-note', title: why }, why) : null
  }
  function buildRow(c, i) {
    const row = h(
        'div',
        { class: `commit-row ${H.open === c.hash ? 'selected' : ''}`, 'data-hash': c.hash, 'data-time': c.time, _aim: (pressed) => allowAhead(pressed) && commitDetails(c.hash).catch(() => {}), onClick: () => { if (!row.hasAttribute('tabindex')) row.tabIndex = -1; if (!row.contains(document.activeElement)) row.focus({ preventScroll: true }); return dockMode() ? openDock(c) : toggleInline(c, row) }, onContextmenu: (e) => commitContextMenu(e, c) },
        h('div', { class: 'col-graph' }, rows && graphSvg(rows[i], width, c.parents.length > 1, c.refs.some((r) => r === 'HEAD' || r.startsWith('HEAD -> ')))),
        IN_TAB
          ? [
              h('div', { class: 'commit-text' }, h('div', { class: 'commit-subject' }, refPills(labelsOf(c), rows && rows[i] ? rows[i].color : null, { collapse: true }), h('span', { class: 's', title: c.subject }, marked(c.subject, H.search)), matchNote(c))),
              h('div', { class: 'col-author ellipsis', title: c.email }, marked(c.author, H.search)),
              h('div', { class: 'col-date', title: fullDate(c.time) }, fmtDate(c.time * 1000)),
              h('div', { class: 'col-hash mono' }, H.search && c.hash.toLowerCase().startsWith(H.search.toLowerCase()) ? marked(c.hash.slice(0, Math.max(7, H.search.length)), H.search) : c.hash.slice(0, 7)),
              rowActions(c)
            ]
          : h(
              'div',
              { class: 'commit-text' },
              h('div', { class: 'commit-subject' }, refPills(labelsOf(c), rows && rows[i] ? rows[i].color : null, { collapse: true }), h('span', { class: 's', title: c.subject }, marked(c.subject, H.search)), matchNote(c)),
              h('div', { class: 'commit-meta', title: fullDate(c.time) }, marked(c.author, H.search), ` · ${ago(c.time)} · `, h('span', { class: 'mono' }, c.hash.slice(0, 7)))
            )
      )
    return row
  }
  root.append(list)
  if (!H.done)
    root.append(
      h(
        'div',
        { style: { padding: '8px', textAlign: 'center' } },
        loadMoreSentinel()
      )
    )
  return root
}

/* ---------- commit details, shown in a row under the commit (or in a sheet elsewhere) ---------- */
const detailCache = new Map()
async function commitDetails(hash) {
  const key = state.repo + '|' + hash
  if (!detailCache.has(key)) {
    const p = call('commitShow', { hash })
    detailCache.set(key, p)
    p.catch(() => detailCache.delete(key))
    if (detailCache.size > 200) detailCache.delete(detailCache.keys().next().value)
  }
  return detailCache.get(key)
}

let inlineBackTop = null, inlineScroller = null
// the element that scrolls the commit list (#main, or the graph's own list)
function scrollerOf(el) {
  for (let e = el?.parentElement; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e
  return $('#main')
}
function inlineBack() {
  if (inlineBackTop != null && inlineScroller) inlineScroller.scrollTop = inlineBackTop
  inlineBackTop = null
  inlineScroller = null
}
function toggleInline(c, row) {
  const H = state.history
  const list = row.parentElement
  list.querySelector('.commit-inline')?.remove()
  list.querySelector('.commit-row.selected')?.classList.remove('selected')
  if (H.open === c.hash) {
    H.open = null
    viewMem.set({ open: null })
    inlineBack()
    return
  }
  H.open = c.hash
  viewMem.set({ open: c.hash })
  row.classList.add('selected')
  const el = inlineDetail(c)
  row.after(el)
  // round 9b, item 2: on a phone the chosen row goes to the top of the list, so the actions and the first files show;
  // closing puts the list back where it was
  const main0 = innerWidth <= 820 && scrollerOf(row)
  if (main0) {
    if (inlineBackTop == null) (inlineBackTop = main0.scrollTop), (inlineScroller = main0)
    const m = main0.getBoundingClientRect()
    const stick = Math.max(m.top, ...[...main0.querySelectorAll('.history-bar, .graph-head')].filter((x) => getComputedStyle(x).position === 'sticky').map((x) => x.getBoundingClientRect().bottom))
    main0.scrollTop += (row.getBoundingClientRect().top - stick) / ZOOM
    // round 9k: a short view (200 % zoom, a phone on its side) has no room for the row too: the details go to the top
    const short = () => Math.min(innerHeight, m.bottom) - stick < 360
    const toTop = () => el.isConnected && (main0.scrollTop += (el.getBoundingClientRect().top - stick) / ZOOM)
    if (short()) toTop()
    // round 9l: once the body is in, details that reach past the bottom go to the top (the row passes under the bar)
    el.addEventListener('inline-loaded', () => requestAnimationFrame(() => { if (el.isConnected && el.getBoundingClientRect().bottom > Math.min(innerHeight, m.bottom) + 1) toTop() }), { once: true })
    return
  }
  inlineBackTop = null
  // keep the opened details in view without jumping; round 9k, item 17: their start always comes into sight
  const bring = () => {
    const main = $('#main')
    if (!el.isConnected || !main) return
    const r = el.getBoundingClientRect()
    const m = main.getBoundingClientRect()
    const visBottom = Math.min(m.bottom, innerHeight)
    // the clicked row stays in sight above them, unless the view is too short to show the row and the details' actions
    if (r.bottom > visBottom) main.scrollBy({ top: Math.min(r.bottom - visBottom + 8, r.top - m.top - (visBottom - m.top < 420 ? 0 : 40)) / ZOOM, behavior: 'smooth' })
    if (r.top > innerHeight - 60) el.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }
  requestAnimationFrame(bring)
  // the body comes a moment later and makes them taller: once more then (round 9k)
  el.addEventListener('inline-loaded', () => requestAnimationFrame(bring), { once: true })
}

function inlineDetail(c) {
  const close = () => {
    state.history.open = null
    el.previousElementSibling?.classList.remove('selected')
    el.remove()
    inlineBack()
  }
  const body = h('div', { class: 'inline-body' }, h('div', { class: 'inline-skeleton' }, h('span'), h('span'), h('span')))
  const el = h(
    'div',
    { class: 'commit-inline', onClick: (e) => e.stopPropagation() },
    h(
      'div',
      { class: 'inline-head' },
      // round 9k, items 1 and 10: the head holds the whole subject, wrapped (the hash stands once, in the Commit row)
      h('strong', { class: 'grow inline-subject' }, c.subject),
      iconBtn('open', t('Open in a side sheet'), () => openCommit(c.hash)),
      detachBtn(() => commitDesc(c.hash), () => el.isConnected && state.history.open === c.hash && close()),
      iconBtn('x', t('Close'), close)
    ),
    body
  )
  commitDetails(c.hash).then(
    (full) => el.isConnected && (clear(body).append(commitBody(full, { inline: true })), el.dispatchEvent(new Event('inline-loaded'))),
    (e) => el.isConnected && clear(body).append(h('div', { class: 'dim', style: { padding: '8px' } }, e.message))
  )
  return el
}

/** The commit's message, metadata, actions and changed files. */
function commitBody(c, { inline = false } = {}) {
  const short = c.hash.slice(0, 7)
  const body = h('div', { class: inline ? 'inline-grid' : '' })
  const [subject, ...rest] = c.message.split('\n')
  body.append(
    h(
      'div',
      { class: 'detail commit-detail', inert: !DETACHED && !refsReady },
      !inline && h('div', { class: 'cd-subject' }, subject),
      rest.join('\n').trim() && h('div', { class: 'msg dim' }, rest.join('\n').trim()),
      c.refs.length ? h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '4px' } }, refPills(labelsOf(c), laneOfCommit.get(c.hash))) : null,
      h(
        'dl',
        { class: 'kv' },
        h('dt', null, t('Author')),
        h('dd', { title: c.email }, `${c.author}`),
        h('dt', null, t('Date')),
        h('dd', null, fullDate(c.time)),
        c.committer !== c.author && [h('dt', null, t('Committer')), h('dd', null, c.committer)],
        h('dt', null, t('Commit|hash')), // round 9n: not the sheet's title word again (ja: コミット ID)
        h('dd', { class: 'mono' }, c.hash),
        c.parents.length ? [h('dt', null, c.parents.length > 1 ? t('Parents') : t('Parent')), h('dd', { class: 'mono' }, c.parents.map((p) => p.slice(0, 7)).join(' '))] : null
      ),
      h(
        'div',
        { class: 'actions-wrap cd-acts' },
        h('button', { class: 'btn cd-checkout', onClick: () => checkoutCommit(c.hash) }, icon('commit', 12), t('Checkout')),
        h('button', { class: 'btn cd-branch', onClick: () => newBranch(c.hash) }, icon('branch', 12), t('Branch')),
        h('button', { class: 'btn ai-gen', title: t('AI explains what this commit changes and why'), onClick: () => explainSheet({ hash: c.hash, subject: (c.message || '').split('\n')[0] }) }, icon('wand', 12), t('Explain')),
        // a branch of this commit that is not the one you are on: merge it in one click
        (() => {
          const cur = state.status?.branch
          const other = labelsOf(c).map((r) => r.replace(/^HEAD -> /, '')).find((r) => r !== 'HEAD' && !r.startsWith('tag: ') && state.localNames?.has(r) && !matchesBranch(r, cur))
          return cur && other && c.hash !== state.status?.oid ? h('button', { class: 'btn cd-merge', title: t('Merge {branch} into {current}, the branch you are on', { branch: other, current: cur }), onClick: () => mergeRef(listedName(other, 'branch')) }, icon('merge', 12), t('Merge {branch} → {current}', { branch: nm(other, 18), current: nm(cur, 18) })) : null
        })(),
        h('button', { class: 'btn cd-revert', title: t('A new commit that undoes it will be created.'), onClick: () => revertCommit(c) }, icon('undo', 12), t('Revert…')),
        h('button', { class: 'btn', onClick: async (e) => {
              const at = e.currentTarget
              let now = c
              if (DETACHED) {
                // the menu's branches: which are local, and which are at this commit now (the tab may be old)
                const [st, refs, fresh] = await Promise.all([call('status').catch(() => null), call('refs').catch(() => null), call('commitShow', { hash: c.hash }).catch(() => null)])
                // the menu acts on the branch checked out now: an old status could name the wrong one
                if (!st) return toast(t('The repository could not be read just now, so its actions are not offered. Try again.'), 'error')
                state.status = st
                setRefs(refs)
                now = { ...c, refs: fresh && refs ? fresh.refs || [] : undefined, remotes: fresh?.remotes } // unread now: no branches, and HEAD from the status
              }
              // round 9d: Revert stands in the row where it fits, and is then not in More as well
              // round 9q, item 18: what has a button beside More is not in it again, and the details name the commit already (no header line)
              const beside = (sel) => !!at.parentElement.querySelector(sel)?.getClientRects().length
              commitMenu(at, now, undefined, { noRevert: beside('.cd-revert'), noCheckout: beside('.cd-checkout'), noBranch: beside('.cd-branch'), noMerge: beside('.cd-merge'), noHeader: true })
            }, 'aria-label': t('More'), title: t('More') }, icon('more', 12), h('span', { class: 'btn-words' }, t('More')))
      )
    )
  )
  fitCdActs(body.querySelector('.cd-acts'))
  // inline: the outer box takes the row's height, the inner one scrolls inside it
  const outer = h('div', { class: inline ? 'inline-files' : '' })
  const filesBox = inline ? h('div', { class: 'if-scroll' }) : outer
  if (inline) outer.append(filesBox)
  body.append(outer)
  filesBox.append(h('div', { class: 'section-head' }, t('Files'), h('span', { class: 'count' }, c.files.length), c.parents.length > 1 && h('span', { class: 'dim', style: { textTransform: 'none', fontWeight: 400 } }, t('vs first parent {hash}', { hash: c.parents[0].slice(0, 7) }))))
  for (const f of c.files) {
    filesBox.append(
      h(
        'div',
        { class: 'item', role: 'button', tabindex: 0, 'aria-label': t('Show the changes in {file}', { file: f.path }), onKeydown: (e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && !e.repeat && (e.preventDefault(), e.currentTarget.click()), title: f.orig ? `${f.orig} → ${f.path}` : f.path, _aim: (pressed) => allowAhead(pressed) && commitFileDiffAt(c.hash, f.path).catch(() => {}), onClick: () => showDiff(`${basename(f.path)} @ ${short}`, () => commitFileDiffAt(c.hash, f.path), [], undefined, { old: c.parents?.length ? c.parents[0] : null, new: c.hash }, { ref: c.hash, spec: { kind: 'commitFile', rev: c.hash, parent: c.parents?.[0] || null, file: f.path } }) },
        h('span', { class: `status-letter s-${f.status}` }, f.status),
        h('span', { class: 'file-name' }, basename(f.path)),
        h('span', { class: 'file-dir grow' }, dirname(f.path)),
        f.add != null && h('span', { class: 'stat' }, f.add === '-' ? t('bin') : [h('span', { class: 'a' }, `+${f.add}`), ' ', h('span', { class: 'd' }, `-${f.del}`)])
      )
    )
  }
  if (!c.files.length) filesBox.append(h('div', { class: 'dim', style: { padding: '4px 8px' } }, t('No file changes')))
  return body
}

const commitDesc = (hash) => ({ sheet: { kind: 'commit', hash }, label: t('Commit {hash}', { hash: hash.slice(0, 7) }) })
async function openCommit(hash) {
  let sheet
  const detach = detachBtn(() => commitDesc(hash), () => state.sheets[state.sheets.length - 1] === sheet && closeSheet())
  openSheet(t('Commit'), h('div', { class: 'inline-skeleton', style: { margin: '12px' } }, h('span'), h('span'), h('span')), detach ? [detach] : [])
  sheet = state.sheets[state.sheets.length - 1]
  let c
  try {
    const [detail] = await Promise.all([commitDetails(hash), !DETACHED && refsForView()])
    if (!DETACHED && !refsReady) throw new Error(t('Could not read this repository'))
    c = detail
  } catch (e) {
    if (sheet.base) return notLoaded('commit')
    if (state.sheets.includes(sheet)) closeSheet()
    return toast(e.message, 'error')
  }
  if (!sheet.el.isConnected) return
  sheet.el.querySelector('.sheet-title').textContent = sheet.el.querySelector('.sheet-title').title = t('Commit')
  clear(sheet.el.querySelector('.sheet-body')).append(commitBody(c))
}

/** Right-click on a commit row: the commit's menu at the pointer (the full message is loaded first). */
const commitContextMenu = repoAction(async (e, c) => {
  e.preventDefault()
  const point = { x: e.clientX, y: e.clientY }
  const lab = e.target.closest?.('.ref[data-ref]')
  const clicked = lab ? { name: listedName(lab.dataset.ref, lab.dataset.kind), kind: lab.dataset.kind } : null
  let full = c
  if (c.message == null) full = { ...c, ...(await call('commitShow', { hash: c.hash }).catch(() => ({ message: c.subject || '' }))), refs: c.refs, remotes: c.remotes, parents: c.parents }
  commitMenu(point, full, clicked)
})

/**
 * Everything Git Extensions offers on a revision, grouped the same way: checkout and new refs, the
 * actions on the current branch, the branches and tags at this commit, inspecting, and copying.
 */
/** Revert a commit after asking: from the commit menu, or the details' own Revert button where it fits. */
async function revertCommit(c) {
  const isMerge = (c.parents?.length ?? 0) > 1
  if (await confirmBox(t('Revert {hash}?', { hash: c.hash.slice(0, 7) }), t('A new commit that undoes it will be created.'), t('Revert'))) run('revert', { hash: c.hash, mainline: isMerge }, { success: t('Reverted') })
}
function commitMenu(anchor, c, clicked, { noRevert = false, noCheckout = false, noBranch = false, noMerge = false, noHeader = false } = {}) {
  if (!DETACHED && !refsReady) return
  const cur = state.status?.branch || 'HEAD'
  const short = c.hash.slice(0, 7)
  // the graph's own labels say which commit is checked out; the status can lag a commit made outside the app
  const isHead = c.refs ? c.refs.some((r) => r === 'HEAD' || r.startsWith('HEAD -> ')) : c.hash === state.status?.oid
  const isMerge = (c.parents?.length ?? 0) > 1
  const bis = state.status?.bisect
  const refs = labelsOf(c).filter((r) => r !== 'HEAD')
  const branches = refs.map((r) => r.replace(/^HEAD -> /, '')).filter((r) => !r.startsWith('tag: '))
  const local = branches.filter((b) => state.localNames?.has(b)).map((b) => listedName(b, 'branch'))
  const isCur = (b) => matchesBranch(b, cur)
  const remote = branches.filter((b) => !state.localNames?.has(b) && b.includes('/')).map((b) => listedName(b, 'remote'))
  const tags = refs.filter((r) => r.startsWith('tag: ')).map((r) => listedName(r.slice(5), 'tag'))
  const staged = state.status?.files?.some((f) => f.staged)
  const date = c.time ? new Date(c.time * 1000).toISOString() : ''
  // Everyday actions on top; everything else in one "More" submenu, so the menu reads at a glance.
  const branchItems = [
    ...local.map((b) => ({
      label: t('Branch {branch}', { branch: b }),
      icon: 'branch',
      items: [
        !isCur(b) && { label: t('Checkout'), icon: 'right', onClick: () => checkout(b) },
        { label: t('Push'), icon: 'push', onClick: () => run('push', isCur(b) ? {} : { branch: b }, { success: t('Pushed {ref}', { ref: b }) }) },
        { label: t('Rename…'), icon: 'edit', onClick: () => renameBranch(b) },
        { label: t('Show only this branch'), icon: 'history', onClick: () => showBranchLog(b) },
        !isCur(b) && cur && { label: mergeLabel(b, cur), full: t('Merge {branch} → {current}', { branch: b, current: cur }), icon: 'merge', onClick: () => mergeRef(b) },
        ...(!isCur(b) ? withAiReview(mrBoth(b, cur)) : []),
        !isCur(b) && { label: t('Delete…'), icon: 'trash', danger: true, onClick: () => deleteBranch(b) }
      ]
    })),
    ...tags.map((tg) => ({
      label: t('Tag {name}', { name: tg }),
      icon: 'tag',
      items: [
        cur && { label: mergeLabel(tg, cur), full: t('Merge tag {tag} → {current}', { tag: tg, current: cur }), icon: 'merge', onClick: () => mergeRef(tg) },
        { label: t('Push tag'), icon: 'push', onClick: () => run('tagPush', { name: tg }, { success: t('Pushed {ref}', { ref: tg }) }) },
        { label: t('Delete (local)…'), icon: 'trash', danger: true, onClick: async () => (await confirmBox(t('Delete tag {tag}?', { tag: tg }), t('Only the local tag is deleted.'), t('Delete'), true)) && run('tagDelete', { name: tg }) }
      ]
    }))
  ]
  // What can be merged from here: the label right-clicked, else every branch and tag at this commit.
  const pickRef = clicked?.name && !(isCur(clicked.name) && clicked.kind !== 'tag') ? clicked.name : null
  const mergeables = [...local.filter((b) => !isCur(b)), ...remote.filter((r) => !r.endsWith('/HEAD')), ...tags]
  const mergeOne = (ref) => ({ label: mergeLabel(ref, cur), full: t('Merge {branch} → {current}', { branch: ref, current: cur }), icon: 'merge', onClick: () => mergeRef(ref) })
  const mergeItem =
    mergeables.length > 1
      ? { label: t('Merge into {current}', { current: nm(cur) }), icon: 'merge', items: [...mergeables.map(mergeOne), { label: t('This commit ({hash}) → {current}', { hash: short, current: nm(cur) }), icon: 'commit', onClick: () => mergeRef(c.hash) }] }
      : mergeOne(mergeables[0] || c.hash)
  menu(anchor, [
    !(noHeader && !pickRef) && { header: pickRef ? (clicked.kind === 'tag' ? t('Tag {name}', { name: pickRef }) : clicked.kind === 'remote' ? t('Remote branch {name}', { name: pickRef }) : t('Branch {name}', { name: pickRef })) : `${short} · ${(c.subject || c.message || '').split('\n')[0].slice(0, 48)}` },
    pickRef && cur && mergeOne(pickRef),
    pickRef && '-',
    !noCheckout && {
      label: t('Checkout'),
      icon: 'commit', // round 9q, item 18: its own icon (an arrow beside the submenu's arrow read as two)
      items: [
        ...local.filter((b) => !isCur(b)).map((b) => ({ label: t('Branch {branch}', { branch: b }) + (state.status?.files?.length && !store.get('checkoutChanges', null) ? '…' : ''), icon: 'branch', onClick: () => checkout(b) })), // round 9v: with changes, checkout asks first
        ...remote.map((b) => ({ label: state.localNames?.has(remoteBranch(b)) ? t('Remote {branch}…', { branch: b }) : t('Remote {branch}', { branch: b }), icon: 'globe', onClick: () => checkout(b, { track: true }) })),
        { label: t('This commit (detached HEAD)…'), icon: 'commit', onClick: () => checkoutCommit(c.hash) }
      ]
    },
    ...local.map((b) => ({ label: isCur(b) && state.status?.ahead ? t('Push {branch} ({n})', { branch: b, n: state.status.ahead }) : t('Push {branch}', { branch: b }), icon: 'push', onClick: () => run('push', isCur(b) ? {} : { branch: b }, { success: t('Pushed {ref}', { ref: b }) }) })),
    c.refs && !local.length && cur && cur !== 'HEAD' && state.status?.ahead > 0 && { label: t('Push {branch} up to here', { branch: cur }), icon: 'push', hint: short, onClick: () => run('push', { branch: cur, hash: c.hash }, { success: t('Pushed {branch} up to {hash}', { branch: cur, hash: short }) }) },
    !noBranch && { label: t('Create branch here…'), icon: 'plus', onClick: () => newBranch(c.hash) },
    { label: t('Create tag here…'), icon: 'tag', onClick: () => newTag(c.hash) },
    { label: t('New worktree here…'), icon: 'worktree', onClick: () => addWorktree({ base: c.hash }) },
    '-',
    !pickRef && !isHead && cur && !(noMerge && mergeables.length === 1) && mergeItem,
    ...withAiReview(mrItem(local, remote, cur)),
    !isHead && { label: pickRef ? t('Rebase {branch} onto {onto}…', { branch: nm(cur), onto: nm(pickRef) }) : t('Rebase {branch} onto this…', { branch: cur }), icon: 'merge', onClick: () => rebaseOnto(pickRef || local[0] || c.hash) },
    !isHead && { label: t('Cherry-pick'), icon: 'commit', onClick: () => run('cherryPick', { hash: c.hash, mainline: isMerge }, { success: t('Cherry-picked') }) },
    !noRevert && { label: t('Revert…'), icon: 'undo', onClick: () => revertCommit(c) },
    !isHead && { label: t('Reset {branch} to here…', { branch: cur }), icon: 'undo', onClick: () => resetTo(c.hash) },
    branchItems.length && '-',
    branchItems.length === 1 ? branchItems[0] : branchItems.length && { label: t('Branches and tags here'), icon: 'branch', items: branchItems },
    '-',
    { label: t('Pipeline'), icon: 'refresh', onClick: () => openPipelines({ sha: c.hash }) },
    { label: t('Compare with HEAD'), icon: 'compare', onClick: () => compareSheet(c.hash, 'HEAD') },
    isMerge && { label: t('Compare with first parent'), icon: 'compare', onClick: () => compareSheet(c.parents[0], c.hash) },
    {
      label: t('Copy'),
      icon: 'copy',
      items: [
        { label: t('Full hash'), icon: 'copy', hint: short, onClick: () => copy(c.hash) },
        { label: t('Short hash'), icon: 'copy', onClick: () => copy(short) },
        { label: t('Message'), icon: 'copy', onClick: () => copy(c.message || c.subject || '') },
        { label: t('Subject'), icon: 'copy', onClick: () => copy((c.subject || c.message || '').split('\n')[0]) },
        c.author && { label: t('Author'), icon: 'copy', onClick: () => copy(c.email ? `${c.author} <${c.email}>` : c.author) },
        date && { label: t('Date'), icon: 'copy', onClick: () => copy(date) },
        ...branches.map((b) => ({ label: t('Branch name {branch}', { branch: b }), icon: 'copy', onClick: () => copy(plainName(b)) })),
        ...refs.filter((r) => r.startsWith('tag: ')).map((r) => r.slice(5)).map((tg) => ({ label: t('Tag name {tag}', { tag: tg }), icon: 'copy', onClick: () => copy(tg) }))
      ]
    },
    {
      label: t('More'),
      icon: 'more',
      items: [
        !isHead && { label: t('Interactive rebase from here…'), icon: 'layers', onClick: () => interactiveRebase(c.hash) },
        isHead && { label: t('Reword message…'), icon: 'edit', onClick: () => rewordLast(c) },
        !isHead && { label: t('Squash later commits into one…'), icon: 'layers', onClick: () => squashSince(c.hash) },
        { label: t('Create fixup! commit of staged changes'), icon: 'commit', disabled: !staged, onClick: () => run('fixupCommit', { hash: c.hash, kind: 'fixup' }, { success: t('fixup! commit for {hash}', { hash: short }) }) },
        !isHead && { label: t('Cherry-pick without committing'), icon: 'commit', onClick: () => run('cherryPick', { hash: c.hash, mainline: isMerge, noCommit: true }, { success: t('Changes applied; review and commit') }) },
        { label: t('Revert without committing'), icon: 'undo', onClick: () => run('revert', { hash: c.hash, mainline: isMerge, noCommit: true }, { success: t('Revert applied; review and commit') }) },
        '-',
        { label: t('Browse files at this commit'), icon: 'folder', onClick: () => treeSheet(c.hash) },
        { label: t('Save as patch…'), icon: 'download', onClick: () => savePatch(c) },
        bis
          ? { label: t('Bisect'), icon: 'search', items: [
              { label: t('Mark good'), icon: 'check', onClick: () => run('bisect', { action: 'good', rev: c.hash }, { success: t('Marked good') }) },
              { label: t('Mark bad'), icon: 'x', onClick: () => run('bisect', { action: 'bad', rev: c.hash }, { success: t('Marked bad') }) },
              { label: t('Skip'), icon: 'right', onClick: () => run('bisect', { action: 'skip', rev: c.hash }, { success: t('Skipped') }) },
              { label: t('Stop bisect'), icon: 'x', onClick: () => run('bisect', { action: 'reset' }, { success: t('Bisect stopped') }) }
            ] }
          : { label: t('Start bisect… (this is good, HEAD is bad)'), icon: 'search', onClick: () => startBisect(c.hash) }
      ]
    }
  ])
}
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast(t('Copied'))
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }, text)
    document.body.append(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
    toast(t('Copied'))
  }
}

/* =========================================================================
   Branches
   ========================================================================= */
/**
 * Check out origin/x when a local x already exists. Same commit: just switch. Only behind: switch
 * and fast-forward, so you land on the remote's commit. Diverged or ahead: let the person choose.
 */
async function checkoutRemoteOverLocal(remote, local) {
  let ab
  try {
    ab = await call('aheadBehind', { a: local, b: remote }) // ahead = only in local, behind = only in remote
  } catch (e) {
    return toast(e.message, 'error')
  }
  const afterSwitch = async (fn) => {
    const ok = await checkout(local, { resolved: true, quietJump: true })
    if (ok !== true) return // the switch failed or was cancelled: change nothing else
    const done = !fn || (await fn()) !== undefined
    invalidateHistory()
    await refreshAll()
    showCheckout()
    return done
  }
  if (!ab.behind) return afterSwitch() // local already has everything the remote has
  if (!ab.ahead) return afterSwitch(() => run('merge', { ref: remote, ffOnly: true }, { success: t('{local} is now at {remote}', { local, remote }), refresh: false }))
  const r = await dialog({
    title: t('Checkout {remote}', { remote }),
    message: ab.ahead > 1 ? t('Your local {local} already exists and has gone its own way: {ahead} commits only on {local}, {behind} only on {remote}.', { local, ahead: ab.ahead, behind: ab.behind, remote }) : t('Your local {local} already exists and has gone its own way: {ahead} commit only on {local}, {behind} only on {remote}.', { local, ahead: ab.ahead, behind: ab.behind, remote }),
    fields: [
      {
        key: 'how',
        label: t('What should happen to your local branch?'),
        type: 'select',
        value: 'merge',
        options: [
          ['merge', t('Merge {remote} into {local} (keeps both)', { remote, local })],
          ['rebase', t('Rebase {local} onto {remote} (your {n} commits on top)', { local, remote, n: ab.ahead })],
          ['reset', t('Reset {local} to {remote} (drops your {n} local commits)', { local, remote, n: ab.ahead })],
          ['detach', t('Just look at {remote} (detached, {local} unchanged)', { remote, local })],
          ['local', t('Checkout {local} as it is', { local })]
        ]
      }
    ],
    ok: t('Checkout|action')
  })
  if (!r) return
  if (r.how === 'detach') return checkout(remote, { detach: true, resolved: true })
  if (r.how === 'local') return checkout(local, { resolved: true })
  if (r.how === 'reset' && !(await confirmBox(ab.ahead > 1 ? t('Drop {n} local commits?', { n: ab.ahead }) : t('Drop {n} local commit?', { n: ab.ahead }), t('{local} will point at {remote}. The dropped commits stay in the Reflog tab for a while if you need them back.', { local, remote }), t('Reset'), true))) return
  const after = {
    merge: () => run('merge', { ref: remote }, { success: t('Merged {remote} into {local}', { remote, local }), refresh: false }),
    rebase: () => run('rebase', { onto: remote }, { success: t('Rebased {local} onto {remote}', { local, remote }), refresh: false }),
    reset: () => run('reset', { hash: remote, mode: 'keep' }, { success: t('{local} now matches {remote}', { local, remote }), refresh: false })
  }[r.how]
  return afterSwitch(after)
}

/**
 * Switch branch. The two usual failures get a choice instead of an error: changes in the way
 * (stash & switch, or discard & switch) and a branch already checked out in another worktree.
 */
/**
 * Git Extensions' "local changes" choice before a checkout: keep, stash, merge or reset.
 * Resolves { mode, clean } or null (cancelled). "Remember" stores the choice (never for reset).
 */
function checkoutChangesDialog(label, count, { collided = false } = {}) {
  closeOverlays()
  return new Promise((resolve) => {
    const options = [
      ['keep', t('Bring changes along'), t('Take the changes along. If they collide with the other branch you are asked again.')],
      ['stash', t('Stash'), t('Put them aside, switch, then bring them back.')],
      ['merge', t('Merge'), t('Merge them into the other branch (may leave conflicts to resolve).')],
      ['reset', t('Discard changes'), t('Discard them. This cannot be undone.')]
    ]
    if (collided) options.shift() // "Don't change" is what just failed
    let mode = collided ? 'stash' : 'keep'
    const clean = h('input', { type: 'checkbox' })
    const remember = h('input', { type: 'checkbox' })
    const cleanRow = h('label', { class: 'check co-clean hidden' }, clean, t('Also delete untracked files'))
    const rows = options.map(([v, title, desc]) => {
      const radio = h('input', { type: 'radio', name: 'co-mode', value: v, checked: v === mode, onChange: () => pick(v) })
      return h('label', { class: `co-option ${v === 'reset' ? 'danger' : ''}`, 'data-mode': v }, radio, h('div', null, h('div', { class: 'co-title' }, title), h('div', { class: 'dim' }, desc)))
    })
    const ok = h('button', { type: 'submit', class: 'btn primary' }, t('Checkout {label}', { label }))
    function pick(v) {
      mode = v
      rows.forEach((r) => r.classList.toggle('on', r.dataset.mode === v))
      cleanRow.classList.toggle('hidden', v !== 'reset')
      remember.disabled = v === 'reset'
      if (v === 'reset') remember.checked = false
      ok.className = `btn ${v === 'reset' ? 'danger solid' : 'primary'}`
      ok.textContent = v === 'reset' ? t('Reset & checkout {label}', { label }) : t('Checkout {label}', { label })
    }
    let closed = false
    const done = (val) => {
      if (closed) return
      closed = true
      overlay.remove()
      document.removeEventListener('keydown', onKey)
      resolve(val)
    }
    const onKey = (e) => e.key === 'Escape' && isTopOverlay(overlay) && done(null)
    const form = h(
      'form',
      {
        class: 'dialog co-dialog',
        onSubmit: (e) => {
          e.preventDefault()
          const val = { mode, clean: clean.checked }
          if (remember.checked && mode !== 'reset') store.set('checkoutChanges', val)
          done(val)
        }
      },
      h('h3', null, t('Checkout {label}', { label })),
      h('p', null, collided ? t('Your uncommitted changes would be overwritten by {label}. What should happen to them?', { label }) : count > 1 ? t('You have {count} uncommitted changes. What should happen to them?', { count }) : t('You have {count} uncommitted change. What should happen to it?', { count })),
      h('div', { class: 'co-options' }, rows),
      cleanRow,
      h('label', { class: 'check' }, remember, t('Remember my choice (change it in Settings)')),
      h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'btn', onClick: () => done(null) }, t('Cancel')), ok)
    )
    pick(mode)
    const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && done(null) }, form)
    mountOverlay(overlay, () => done(null))
    document.addEventListener('keydown', onKey)
    ok.focus()
  })
}

// The delayed scroll belongs to this checkout, even if a queued pick runs first.
function showCheckout() {
  if (state.tab !== 'history') return
  const generation = repoGeneration
  setTimeout(() => {
    if (generation === repoGeneration && state.tab === 'history') goToHead()
  }, 120)
}
const checkout = repoAction(async (name, opts = {}) => {
  closeOverlays()
  // origin/x while a local x exists at another commit: ask what to do, as Git Extensions does.
  if (opts.track && !opts.resolved) {
    const local = remoteBranch(name)
    const refs = refsReady ? state.refs : await call('refs').catch(() => null)
    const mine = refs?.local.find((b) => (b.branch || b.name) === local)
    if (mine) return checkoutRemoteOverLocal(name, mine.name)
  }
  const label = opts.track ? remoteBranch(name) : name
  // Uncommitted changes: ask first what to do with them, as Git Extensions does.
  if (DETACHED) await refreshAll() // a detached tab keeps no status of its own: read it now
  if (unmergedWhy(state.status)) return toast(unmergedWhy(state.status), 'error') // round 9t, part 4, item 2
  const dirty = state.status?.files?.length || 0
  if (dirty && !opts.stash && !opts.merge && !opts.discard && !opts.keep) {
    const how = store.get('checkoutChanges', null) || (await checkoutChangesDialog(label, dirty))
    if (!how) return
    const flags = { keep: how.mode === 'keep', stash: how.mode === 'stash', merge: how.mode === 'merge', discard: how.mode === 'reset', clean: how.mode === 'reset' && how.clean }
    return checkout(name, { ...opts, ...flags })
  }
  setBusy(1)
  let out
  try {
    const { keep, ...rest } = opts
    out = await call('checkout', { ref: name, ...rest })
  } catch (e) {
    setBusy(-1)
    const inUse = (e.english || e.message).match(/checked out in another worktree:\s*(.+)$/)
    if (inUse) {
      const where = inUse[1].trim()
      const r = await dialog({
        title: t('{label} is open in another worktree', { label }),
        message: `${where}

${t('A branch can be checked out in only one worktree at a time.')}`,
        ok: t('Open that worktree'),
        cancel: t('Cancel')
      })
      if (r) openWorktree(where, { fallback: true })
      return
    }
    if (/changes that this checkout would overwrite/.test(e.english || e.message)) {
      // "Don't change" collided with the other branch: ask again, without that option
      const r = await checkoutChangesDialog(label, state.status?.files?.length || 1, { collided: true })
      if (!r) return
      return checkout(name, { ...opts, keep: false, stash: r.mode === 'stash', merge: r.mode === 'merge', discard: r.mode === 'reset', clean: r.mode === 'reset' && r.clean })
    }
    toast(e.message, 'error')
    await refreshAll()
    return false
  }
  setBusy(-1)
  const loc = out?.local
  const shown = loc?.name || label
  if (out?.stashKept) toast(out.stashMessage || t('Switched to {branch}. Your changes did not apply cleanly, so they are kept in the stash.', { branch: shown }), 'error', 9000)
  else toast(out?.stashed ? t('Switched to {branch} with your changes', { branch: shown }) : t('Switched to {branch}', { branch: shown }))
  // origin/x checked out while a local x exists: we switched to the local one; offer to catch it up.
  if (loc && loc.behind > 0 && loc.ahead === 0) {
    if (await confirmBox(t('Update {branch}?', { branch: loc.name }), loc.behind > 1 ? t('Your local {branch} is {n} commits behind {remote}. Fast-forward it?', { branch: loc.name, n: loc.behind, remote: loc.remote }) : t('Your local {branch} is {n} commit behind {remote}. Fast-forward it?', { branch: loc.name, n: loc.behind, remote: loc.remote }), t('Fast-forward')))
      await run('merge', { ref: loc.remote, ffOnly: true }, { success: t('{branch} is up to date with {remote}', { branch: loc.name, remote: loc.remote }) })
  } else if (loc && loc.behind > 0)
    toast(t('Local {branch} and {remote} have diverged ({ahead} ahead, {behind} behind). Merge or rebase when you are ready.', { branch: loc.name, remote: loc.remote, ahead: loc.ahead, behind: loc.behind }), 'ok', 8000)
  if (opts.quietJump) return true
  invalidateHistory()
  await refreshAll()
  showCheckout()
  return true
})
async function checkoutCommit(hash) {
  if (!(await confirmBox(t('Checkout commit?'), t('HEAD will be detached at {hash}. Create a branch if you want to keep new commits.', { hash: hash.slice(0, 7) }), t('Checkout')))) return
  closeSheet()
  checkout(hash, { detach: true })
}
// round 9c, B5: keyboard hints are left out where there is only a finger (a coarse pointer and no fine one);
// a phone-wide window with a mouse keeps them
const TOUCH_ONLY = () => matchMedia('(pointer: coarse) and (not (any-pointer: fine))').matches
async function newBranch(start) {
  // Start from a branch, remote branch, tag or commit: pick one from the list or type any ref.
  // The dialog opens at once; the list fills in when the refs are read (and stays HEAD only if that fails).
  // Names are Git's short names: heads/x and tags/x when a branch and a tag share x, so each reads its own commit.
  const starts = [{ value: 'HEAD', detail: t('Current commit') }]
  // round 9c, B1: a commit shows as its short hash with its title beside it; the branch is still made from the full hash
  const full = /^[0-9a-f]{40}$/i.test(start || '') ? start : null
  const short = full && full.slice(0, 7)
  if (full) {
    const c = state.history?.commits?.find((x) => x.hash === full)
    starts.unshift({ value: short, detail: c?.subject || (full === state.status?.oid ? t('Current commit') : t('Commit')) })
    start = short
  }
  const fill = (refs) => {
    if (!refs || starts.filled) return
    starts.filled = true
    const cur = state.status?.branch
    for (const b of refs.local || []) starts.push({ value: b.name, detail: b.current || b.branch === cur ? t('Current branch') : t('Branch') })
    for (const b of refs.remote || []) starts.push({ value: b.name, detail: t('Remote branch') })
    for (const x of refs.tags || []) starts.push({ value: x.name, detail: t('Tag') })
    starts.refresh?.()
  }
  if (refsReady) fill(state.refs)
  else {
    // the refresh under way, or a read of its own when that one takes long: the first answer fills the list
    Promise.resolve(refsForView()).then(fill, () => {})
    call('refs').then(fill, () => {})
  }
  const r = await dialog({
    title: t('New branch'),
    fields: [
      { key: 'name', label: t('Branch name'), placeholder: 'feature/my-change' },
      { key: 'start', label: t('Start from'), value: start || '', placeholder: 'HEAD', suggestions: starts, combo: { allOnFocus: true, empty: t('Nothing matches'), limit: 200 } },
      { key: 'checkout', label: t('Checkout the new branch'), type: 'check', value: true }
    ],
    ok: t('Create')
  })
  if (!r?.name.trim()) return
  if (state.sheets.length) closeSheet()
  resetHistory()
  run('branchCreate', { name: r.name.trim(), start: (full && r.start.trim() === short ? full : r.start.trim()) || undefined, checkout: r.checkout }, { success: t('Created {branch}', { branch: r.name.trim() }) })
}
// The conflict check and the AI after the merge stay in the repository the merge ran in.
const mergeRef = repoAction(async (ref) => {
  const repo = state.repo
  const cur = state.status?.branch || 'HEAD'
  const name = /^[0-9a-f]{40}$/.test(ref) ? ref.slice(0, 7) : ref
  const r = await dialog({
    title: t('Merge {name} → {branch}', { name, branch: cur }),
    message: t('Brings the changes of {name} into {branch}, the branch you are on. If both changed the same lines, you pick what to keep, side by side.', { name, branch: cur }),
    fields: [
      {
        key: 'mode',
        label: t('How'),
        type: 'select',
        value: 'default',
        options: [
          ['default', t('Merge (fast-forward when possible)')],
          ['noFf', t('Always create a merge commit')],
          ['ffOnly', t('Fast-forward only')],
          ['squash', t('Squash into one change (you commit it)')]
        ]
      },
      { key: 'ai', label: t('Let AI resolve conflicts instead'), type: 'check', value: false }
    ],
    ok: t('Merge')
  })
  if (!r) return
  if (state.sheets.length) closeSheet()
  resetHistory()
  const out = await run('merge', { ref, [r.mode]: r.mode !== 'default' }, { success: r.mode === 'squash' ? t('Squashed; review and commit') : t('Merged {name} into {branch}', { name, branch: cur }) })
  if (out === undefined && state.status?.files.some((f) => f.conflict)) r.ai ? resolveWithAi(repo) : openConflicts()
})
const rebaseOnto = repoAction(async (ref) => {
  const cur = state.status?.branch || 'HEAD'
  if (!(await confirmBox(t('Rebase {branch} onto {ref}?', { branch: cur, ref }), t('Your commits will be replayed on top of it. Avoid this on branches others already pulled.'), t('Rebase')))) return
  resetHistory()
  const out = await run('rebase', { onto: ref }, { success: t('Rebased') })
  if (out === undefined && state.status?.files.some((f) => f.conflict) && true) openConflicts()
})
async function newTag(hash) {
  const r = await dialog({
    title: t('Create tag'),
    fields: [
      { key: 'name', label: t('Tag name'), placeholder: 'v1.0.0' },
      { key: 'message', label: t('Message (optional, makes an annotated tag)'), type: 'textarea' },
      { key: 'push', label: t('Push the tag to the remote'), type: 'check', value: store.get('tagPush', false) }
    ],
    ok: t('Create')
  })
  if (!r?.name.trim()) return
  const name = r.name.trim()
  store.set('tagPush', !!r.push)
  resetHistory()
  const made = await run('tagCreate', { name, message: r.message.trim() || undefined, hash }, { success: r.push ? undefined : t('Tagged {name}', { name }), refresh: !r.push })
  if (made !== undefined && r.push) run('tagPush', { name }, { success: t('Tagged and pushed {name}', { name }) })
}

async function viewBranches() {
  const r = await refsForView()
  if (!r) throw new Error(t('Could not read this repository'))
  const root = h('div', { class: 'view', style: { paddingTop: '8px' } })
  const filter = h('input', { type: 'text', placeholder: t('Filter branches and tags…'), value: state.branchFilter || '' })
  filter.value = state.branchFilter || ''
  const listWrap = h('div')
  root.append(h('div', { class: 'history-bar' }, filter, iconBtn('plus', t('New branch'), () => newBranch())))
  root.append(listWrap)
  const draw = () => {
    const q = (state.branchFilter || '').toLowerCase()
    const m = (x) => !q || x.name.toLowerCase().includes(q)
    clear(listWrap)
    const local = r.local.filter(m)
    listWrap.append(h('div', { class: 'section-head' }, t('Local'), h('span', { class: 'count' }, local.length)))
    for (const b of local) listWrap.append(localBranchRow(b))
    const remote = r.remote.filter(m)
    if (remote.length) {
      listWrap.append(h('div', { class: 'section-head' }, t('Remote'), h('span', { class: 'count' }, remote.length)))
      for (const b of remote) listWrap.append(remoteBranchRow(b, r.local))
    }
    const tags = r.tags.filter(m)
    if (tags.length) {
      listWrap.append(h('div', { class: 'section-head' }, t('Tags'), h('span', { class: 'count' }, tags.length)))
      for (const t of tags) listWrap.append(tagRow(t))
    }
  }
  filter.addEventListener('input', () => {
    state.branchFilter = filter.value
    draw()
  })
  draw()
  return root
}

function trackInfo(b) {
  if (b.gone) return h('span', { class: 'pill', title: t('Upstream was deleted') }, t('gone'))
  if (!b.upstream) return null
  if (!b.ahead && !b.behind) return null
  const div = b.ahead && b.behind
  const why = div
    ? t('{ahead} to push and {behind} to pull: {branch} and {upstream} have gone separate ways. Pull (merge or rebase) before pushing', { ahead: b.ahead, behind: b.behind, branch: b.name, upstream: b.upstream })
    : b.ahead
      ? b.ahead > 1 ? t('{n} commits to push to {upstream}', { n: b.ahead, upstream: b.upstream }) : t('{n} commit to push to {upstream}', { n: b.ahead, upstream: b.upstream })
      : b.behind > 1 ? t('{n} commits to pull from {upstream}', { n: b.behind, upstream: b.upstream }) : t('{n} commit to pull from {upstream}', { n: b.behind, upstream: b.upstream })
  return h(
    'span',
    { class: `sync-ab mono ${div ? 'diverged' : ''}`, title: why },
    b.ahead > 0 && h('span', { class: 'ab-up' }, `↑${b.ahead}`),
    b.behind > 0 && h('span', { class: 'ab-down' }, `↓${b.behind}`)
  )
}

function localBranchRow(b) {
  const b0 = b
  return h(
    'div',
    { class: `item ${b.current ? 'current' : ''}`, draggable: 'true', 'data-drag-ref': b.name, 'data-drag-kind': 'branch', 'data-drop-ref': b.name, 'data-drop-kind': 'branch', title: `${b.name}${b.upstream ? ` → ${b.upstream}` : ''}\n${b.subject}\n${t('Drag onto another branch to merge or rebase')}`, onDblclick: () => !b.current && checkout(b.name) },
    b.current ? icon('check', 13) : icon('branch', 13),
    h('span', { class: 'grow ellipsis' }, b.name),
    h('span', { class: 'meta-right row' }, trackInfo(b), agoTag(b.date)),
    h(
      'div',
      { class: 'hover-actions', onClick: (e) => e.stopPropagation() },
      !b.current && iconBtn('right', t('Checkout'), () => checkout(b.name)),
      iconBtn('more', t('More'), (e) => branchMenu(e.currentTarget))
    )
  )
  // Built when it opens: the checked-out branch may have changed since this row was drawn.
  function branchMenu(anchor) {
    const cur = state.status?.branch
    const b = { ...b0, current: matchesBranch(b0.name, cur) }
    return menu(anchor, [
          !b.current && { label: t('Checkout'), icon: 'right', onClick: () => checkout(b.name) },
          !b.current && cur && { label: mergeLabel(b.name, cur), full: t('Merge {name} → {branch}', { name: b.name, branch: cur }), icon: 'merge', onClick: () => mergeRef(b.name) },
          ...(!b.current ? withAiReview(mrBoth(b.name, cur)) : []),
          !b.current && cur && { label: t('Rebase {branch} onto this…', { branch: cur }), icon: 'merge', onClick: () => rebaseOnto(b.name) },
          { label: t('New branch from here…'), icon: 'plus', onClick: () => newBranch(b.name) },
          { label: t('New worktree…'), icon: 'worktree', onClick: () => addWorktree({ branch: b.name }) },
          { label: t('Show history'), icon: 'history', onClick: () => showBranchLog(b.name) },
          !b.current && { label: t('Compare with {ref}', { ref: cur || 'HEAD' }), icon: 'compare', onClick: () => compareSheet(currentRef(), b.name) },
          '-',
          b.current && { label: t('Push'), icon: 'push', onClick: () => run('push', {}, { success: t('Pushed') }) },
          !b.current && { label: t('Push'), icon: 'push', onClick: () => run('push', { branch: b.name }, { success: t('Pushed {name}', { name: b.name }) }) },
          { label: t('Set upstream…'), icon: 'globe', onClick: () => setUpstream(b) },
          { label: t('Rename…'), icon: 'edit', onClick: () => renameBranch(b.name) },
          { label: t('Copy name'), icon: 'copy', onClick: () => copy(b.branch || b.name) },
          !b.current && '-',
          !b.current && { label: t('Delete…'), icon: 'trash', danger: true, onClick: () => deleteBranch(b.name) }
        ])
  }
}
function remoteBranchRow(b, local) {
  const short = remoteBranch(b.name)
  const remote = plainName(b.name).split('/')[0]
  const hasLocal = local.some((l) => (l.branch || l.name) === short)
  const curNow = () => state.status?.branch // read when the menu opens, not when the row was drawn
  return h(
    'div',
    { class: 'item', draggable: 'true', 'data-drag-ref': b.name, 'data-drag-kind': 'remote', 'data-drop-ref': b.name, 'data-drop-kind': 'remote', title: `${b.name}\n${b.subject}` },
    icon('globe', 13),
    h('span', { class: 'grow ellipsis' }, b.name),
    h('span', { class: 'meta-right dim' }, agoTag(b.date)),
    h(
      'div',
      { class: 'hover-actions', onClick: (e) => e.stopPropagation() },
      iconBtn('more', t('More'), (e) => {
        const cur = curNow()
        return menu(e.currentTarget, [
          // Always go through the remote: when a local branch exists, checkout() asks how to bring it up to date.
          { label: hasLocal ? t('Checkout {name}…', { name: b.name }) : t('Checkout as {name}', { name: short }), icon: 'right', onClick: () => checkout(b.name, { track: true }) },
          cur && { label: mergeLabel(b.name, cur), full: t('Merge {name} → {branch}', { name: b.name, branch: cur }), icon: 'merge', onClick: () => mergeRef(b.name) },
          ...withAiReview(mrBoth(short, cur)),
          cur && { label: t('Rebase {branch} onto this…', { branch: cur }), icon: 'merge', onClick: () => rebaseOnto(b.name) },
          { label: t('New branch from here…'), icon: 'plus', onClick: () => newBranch(b.name) },
          { label: t('New worktree…'), icon: 'worktree', onClick: () => addWorktree({ newBranch: short, base: b.name }) },
          { label: t('Show history'), icon: 'history', onClick: () => showBranchLog(b.name) },
          { label: t('Compare with {ref}', { ref: cur || 'HEAD' }), icon: 'compare', onClick: () => compareSheet(currentRef(), b.name) },
          '-',
          {
            label: t('Delete from {remote}…', { remote }),
            icon: 'trash',
            danger: true,
            onClick: async () =>
              (await confirmBox(t('Delete {name}?', { name: b.name }), t('The branch is removed from the remote "{remote}" for everyone.', { remote }), t('Delete'), true)) &&
              run('remoteBranchDelete', { remote, name: short }, { success: t('Deleted {name}', { name: b.name }) })
          }
        ])
      })
    )
  )
}
function tagRow(tag) {
  return h(
    'div',
    { class: 'item', draggable: 'true', 'data-drag-ref': tag.name, 'data-drag-kind': 'tag', title: `${tag.name}\n${tag.subject}` },
    icon('tag', 13),
    h('span', { class: 'grow ellipsis' }, tag.name),
    h('span', { class: 'meta-right dim mono' }, tag.hash),
    h(
      'div',
      { class: 'hover-actions', onClick: (e) => e.stopPropagation() },
      iconBtn('more', t('More'), (e) =>
        menu(e.currentTarget, [
          { label: t('Checkout (detached)…'), icon: 'right', onClick: () => checkout(tag.name, { detach: true }) },
          { label: t('New branch from tag…'), icon: 'plus', onClick: () => newBranch(tag.name) },
          state.status?.branch && { label: mergeLabel(tag.name, state.status.branch), full: t('Merge tag {name} → {branch}', { name: tag.name, branch: state.status.branch }), icon: 'merge', onClick: () => mergeRef(tag.name) },
          { label: t('Push tag'), icon: 'push', onClick: () => run('tagPush', { name: tag.name }, { success: t('Pushed {name}', { name: tag.name }) }) },
          '-',
          { label: t('Delete (local)…'), icon: 'trash', danger: true, onClick: async () => (await confirmBox(t('Delete tag {name}?', { name: tag.name }), t('Only the local tag is deleted.'), t('Delete'), true)) && run('tagDelete', { name: tag.name }) }
        ])
      )
    )
  )
}
async function showBranchLog(ref) {
  openSheet(t('History · {ref}', { ref }), h('div', { class: 'empty' }, t('Loading…')))
  // its own sheet: closed (or covered and closed) before the log comes, it is left alone
  const sheet = state.sheets[state.sheets.length - 1]
  const alive = () => state.sheets.includes(sheet)
  let commits
  try {
    commits = await call('log', { ref, limit: 200 })
  } catch (e) {
    if (alive() && state.sheets.at(-1) === sheet) closeSheet()
    return toast(e.message, 'error')
  }
  if (!alive()) return
  const rows = layoutGraph(commits)
  const width = graphWidth(rows) + 4
  const list = h('div')
  commits.forEach((c, i) =>
    list.append(
      h(
        'div',
        { class: 'commit-row', onClick: () => openCommit(c.hash), onContextmenu: (e) => commitContextMenu(e, c) },
        graphSvg(rows[i], width, c.parents.length > 1, c.refs.some((r) => r === 'HEAD' || r.startsWith('HEAD -> '))),
        h(
          'div',
          { class: 'commit-text' },
          h('div', { class: 'commit-subject' }, refPills(labelsOf(c), rows && rows[i] ? rows[i].color : null, { collapse: true }), h('span', { class: 's' }, c.subject)),
          h('div', { class: 'commit-meta' }, `${c.author} · ${ago(c.time)} · ${c.hash.slice(0, 7)}`)
        )
      )
    )
  )
  clear(sheet.el.querySelector('.sheet-body')).append(list)
}
async function renameBranch(name) {
  const from = plainName(name)
  const r = await dialog({ title: t('Rename branch'), fields: [{ key: 'to', label: t('New name'), value: from }], ok: t('Rename') })
  if (!r?.to.trim() || r.to.trim() === from) return
  run('branchRename', { from, to: r.to.trim() }, { success: t('Renamed') })
}
async function deleteBranch(name) {
  const r = await dialog({
    title: t('Delete {name}?', { name }),
    fields: [{ key: 'force', label: t('Force delete even if not merged'), type: 'check', value: false }],
    ok: t('Delete'),
    danger: true
  })
  if (!r) return
  run('branchDelete', { name: plainName(name), force: r.force }, { success: t('Deleted {name}', { name }) })
}
async function setUpstream(b) {
  const r = await dialog({ title: t('Upstream for {branch}', { branch: b.name }), fields: [{ key: 'up', label: t('Remote branch'), value: b.upstream || `origin/${b.branch || b.name}` }], ok: t('Set') })
  if (!r?.up.trim()) return
  run('setUpstream', { branch: b.name, upstream: r.up.trim() }, { success: t('Upstream set') })
}

/* =========================================================================
   Worktrees
   ========================================================================= */
const addWorktree = repoAction(async (pre = {}) => {
  let refsList = { local: [], remote: [] }
  try {
    refsList = await call('refs')
  } catch {}
  const top = state.status?.toplevel || state.repo
  const parent = top.replace(/[\\/][^\\/]+[\\/]?$/, '')
  const repoName = basename(top)
  const sep = top.includes('\\') ? '\\' : '/'
  const existing = !!pre.branch
  const r = await dialog({
    title: t('New worktree'),
    message: t('A worktree is a second checkout of this repository in its own folder, on its own branch.'),
    fields: [
      {
        key: 'mode',
        label: t('Branch'),
        type: 'select',
        value: existing ? 'existing' : 'new',
        options: [
          ['new', t('Create a new branch')],
          ['existing', t('Use an existing branch')],
          ['detach', t('Detached at a commit')]
        ]
      },
      { key: 'name', label: t('Branch name (new) or existing branch / commit'), value: pre.branch || pre.newBranch || '', placeholder: 'feature/x' },
      {
        key: 'base',
        label: t('Base for a new branch'),
        type: 'select',
        value: pre.base || state.status?.branch || 'HEAD',
        options: [['HEAD', t('HEAD (current)')], ...refsList.local.map((b) => [b.name, b.name]), ...refsList.remote.map((b) => [b.name, b.name])]
      },
      { key: 'path', label: t('Folder'), value: '', placeholder: `${parent}${sep}${repoName}-<branch>`, hint: t('Leave empty to use the placeholder path.') }
    ],
    ok: t('Create worktree')
  })
  if (!r?.name.trim()) return
  const name = r.name.trim()
  const p = r.path.trim() || `${parent}${sep}${repoName}-${name.replace(/[\\/:*?"<>|\s]+/g, '-')}`
  const args = { path: p }
  if (r.mode === 'new') Object.assign(args, { newBranch: name, base: r.base === 'HEAD' ? undefined : r.base })
  else if (r.mode === 'existing') args.branch = name
  else Object.assign(args, { detach: true, branch: name })
  const out = await run('worktreeAdd', args, { success: t('Worktree created at {path}', { path: p }) })
  if (out !== undefined && state.tab !== 'worktrees') setTab('worktrees')
})

function openWorktree(path, { fallback = false } = {}) {
  return prepareRepo(async (current) => {
    try {
      const { workspaceId, error } = await request('worktree.resolve', { path })
      if (!current()) return
      if (error) throw new Error(error)
      if (workspaceId && (await request('worktree.open', { path, workspaceId })).opened) return
    } catch (e) {
      if (!fallback) throw e
    }
    if (fallback) return path
    if (current()) toast(t('Orca does not list this worktree as a workspace. Use "View here" instead.'), 'error')
  })
}

async function viewWorktrees() {
  const list = await call('worktrees')
  const root = h('div', { class: 'view' })
  root.append(
    h('p', { class: 'dim tab-intro' }, t('A worktree is another folder with another branch checked out, from the same repository: work on two branches at once without stashing.')),
    h(
      'div',
      { class: 'section-head' },
      t('Worktrees'),
      h('span', { class: 'count' }, list.length),
      h('div', { class: 'actions' }, iconBtn('trash', t('Prune stale worktrees'), async () => (await confirmBox(t('Prune stale worktrees?'), t('Removes the records of worktrees whose folders no longer exist. Worktrees on disk are not touched.'), t('Prune'))) && run('worktreePrune', {}, { success: t('Pruned') })), iconBtn('plus', t('New worktree'), () => addWorktree()))
    )
  )
  for (const w of list) {
    const name = w.bare ? t('(bare)') : w.branch || t('detached @ {hash}', { hash: (w.head || '').slice(0, 7) })
    root.append(
      h(
        'div',
        { class: 'card', 'data-wt': w.path },
        h(
          'div',
          { class: 'row' },
          icon(w.branch ? 'branch' : 'commit', 13),
          h('strong', { class: 'grow ellipsis', title: name }, name),
          w.current && h('span', { class: 'pill on' }, t('here')),
          w.main && h('span', { class: 'pill' }, t('main')),
          w.locked && h('span', { class: 'pill', title: typeof w.locked === 'string' ? w.locked : '' }, t('locked')),
          w.prunable && h('span', { class: 'pill', title: typeof w.prunable === 'string' ? w.prunable : '' }, t('missing'))
        ),
        h('div', { class: 'wt-path' }, w.path),
        h(
          'div',
          { class: 'row' },
          !w.current &&
            h(
              'button',
              {
                class: 'btn sm',
                title: t('Switch Orca to this worktree'),
                onClick: () => openWorktree(w.path)
              },
              icon('open', 12),
              t('Open in Orca')
            ),
          !w.current && h('button', { class: 'btn sm', title: t('Show this worktree in the panel without switching Orca'), onClick: () => pinRepo(w.path) }, icon('open', 12), t('View here')),
          h('span', { class: 'grow' }),
          !w.main &&
            iconBtn('more', t('More'), (e) =>
              menu(e.currentTarget, [
                { label: w.locked ? t('Unlock') : t('Lock'), icon: 'lock', onClick: () => run('worktreeLock', { path: w.path, unlock: !!w.locked }) },
                { label: t('Copy path'), icon: 'copy', onClick: () => copy(w.path) },
                '-',
                {
                  label: t('Remove…'),
                  icon: 'trash',
                  danger: true,
                  onClick: repoAction(async () => {
                    const r = await dialog({
                      title: w.prunable ? t('Remove missing worktree?') : t('Remove worktree?'),
                      message: w.prunable ? `${w.path}

${t('Git no longer finds this worktree. Its record is removed; any files left in the folder stay on disk.')}` : w.path,
                      fields: w.prunable
                        ? []
                        : [
                            { key: 'force', label: w.locked ? t('Force: unlock it and discard its uncommitted changes') : t('Force (discard its uncommitted changes)'), type: 'check', value: !!w.locked },
                            w.branch && { key: 'deleteBranch', label: t('Also delete branch {branch} (only if it is merged)', { branch: w.branch }), type: 'check', value: false },
                            w.branch && { key: 'forceBranch', label: t('Delete {branch} even if it has unmerged commits', { branch: w.branch }), type: 'check', value: false }
                          ].filter(Boolean),
                      ok: t('Remove'),
                      danger: true
                    })
                    if (!r) return
                    const card = document.querySelector(`[data-wt="${CSS.escape(w.path)}"]`)
                    card?.classList.add('leaving')
                    let out
                    setBusy(1)
                    try {
                      out = await call('worktreeRemove', { path: w.path, force: r.force, deleteBranch: r.deleteBranch || r.forceBranch, forceBranch: r.forceBranch })
                    } catch (err) {
                      // Uncommitted or untracked files: say so plainly and offer to remove it anyway.
                      if (!r.force && !/still lists/.test(err.english || err.message) && /modified|untracked|use --force/i.test(err.english || err.message)) {
                        setBusy(-1)
                        const yes = await confirmBox(t('This worktree has uncommitted changes'), `${w.path}

${t('Removing it deletes those changes. This cannot be undone.')}`, t('Remove anyway'), true)
                        setBusy(1) // balanced by finally
                        if (yes) out = await call('worktreeRemove', { path: w.path, force: true, deleteBranch: r.deleteBranch || r.forceBranch, forceBranch: r.forceBranch }).catch((e2) => (toast(e2.message, 'error'), undefined))
                      } else toast(err.message, 'error')
                    } finally {
                      setBusy(-1)
                    }
                    if (out === undefined) card?.classList.remove('leaving')
                    else if (out.alreadyGone) toast(t('That worktree was already removed. The list is up to date now.'))
                    else if (out.leftover) toast(`${t('Worktree removed from Git. Some files are left in the folder:')}
${w.path}`, 'ok', 7000)
                    else toast(t('Worktree removed'))
                    if (out?.branchKept) toast(t('Branch {branch} was kept: {reason}', { branch: w.branch, reason: out.branchKept }), 'error', 8000)
                    if (out !== undefined) await new Promise((res) => setTimeout(res, 180)) // let the card fold away
                    // always reload the list: on failure too, so an entry removed elsewhere disappears
                    await refreshAll()
                    if (state.tab === 'worktrees') renderView({ force: true })
                  })
                }
              ])
            )
        )
      )
    )
  }
  return root
}

/* =========================================================================
   Stash
   ========================================================================= */
async function viewStash() {
  const list = await call('stashList')
  const root = h('div', { class: 'view stash-view' })
  const msg = h('input', { type: 'text', placeholder: t('Stash message (optional)') })
  const untracked = h('input', { type: 'checkbox', checked: true })
  const keepIndex = h('input', { type: 'checkbox' })
  const dirty = state.status.files.length > 0
  root.append(
    h(
      'div',
      { class: 'form stash-form' },
      msg,
      h('div', { class: 'row', style: { gap: '12px' } }, h('label', { class: 'check' }, untracked, t('Include untracked')), h('label', { class: 'check' }, keepIndex, t('Keep staged'))),
      h(
        'button',
        {
          class: 'btn primary',
          disabled: !dirty || !!unmergedWhy(state.status),
          title: unmergedWhy(state.status) || null,
          'aria-description': unmergedWhy(state.status) || null,
          onClick: () => run('stashSave', { message: msg.value.trim(), untracked: untracked.checked, keepIndex: keepIndex.checked }, { success: t('Stashed') })
        },
        icon('stash', 13),
        dirty ? t('Stash changes') : t('Nothing to stash')
      )
    )
  )
  root.append(h('div', { class: 'section-head' }, t('Stashes'), h('span', { class: 'count' }, list.length)))
  // round 9, item 1: what the two row buttons do, in one line
  if (list.length) root.append(h('div', { class: 'dim stash-hint' }, t('Apply puts the changes back and keeps the stash; Pop puts them back and removes it.')))
  if (!list.length) root.append(h('div', { class: 'empty' }, icon('stash', 26), h('div', null, t('No stashes')), h('div', { class: 'dim' }, t('Stash your changes to set them aside and come back later'))))
  for (const s of list) {
    root.append(
      h(
        'div',
        { class: 'item', title: s.subject, onClick: (e) => (root.querySelectorAll('.item.sel').forEach((x) => x.classList.remove('sel')), e.currentTarget.classList.add('sel'), showDiff(s.subject, () => call('stashShow', { hash: s.hash }), [iconBtn('check', t('Apply'), () => (closeSheet(), run('stashApply', { hash: s.hash }, { success: t('Applied') })))], undefined, { old: s.hash + '^1', new: s.hash }, { ref: s.hash, spec: { kind: 'stash', hash: s.hash }, what: 'stash' })) },
        icon('stash', 13),
        h(
          'div',
          { class: 'grow', style: { minWidth: 0 } },
          h('div', { class: 'ellipsis', style: { color: 'var(--text)' } }, s.subject.replace(/^(WIP on|On) [^:]+: /, '') || s.ref)
        ),
        // round 9v: the branch and time line is the row's own last line, under the buttons too (a long branch has the row's width)
        h('div', { class: 'stash-meta' }, nameChip((s.subject.match(/^(?:WIP on|On) ([^:]+):/) || [])[1] || '?', 'branch', 'stash-branch'), h('span', { class: 'stash-when' }, `· ${ago(s.time)} · `, h('span', { class: 'mono' }, s.ref))),
        h(
          'div',
          { class: 'stash-actions', onClick: (e) => e.stopPropagation() },
          h('button', { class: 'btn sm', title: t('Apply and keep the stash'), onClick: () => run('stashApply', { ref: s.ref }, { success: t('Applied') }) }, icon('check', 12), t('Apply')),
          h('button', { class: 'btn sm', title: t('Apply and remove the stash'), onClick: () => run('stashPop', { ref: s.ref }, { success: t('Popped') }) }, icon('pull', 12), t('Pop')),
          iconBtn('trash', t('Drop'), async () => (await confirmBox(t('Drop stash?'), s.subject, t('Drop'), true)) && run('stashDrop', { ref: s.ref }, { success: t('Dropped') }))
        )
      )
    )
  }
  return IN_TAB ? splitWrap(root, t('Select a stash to see its changes')) : root
}

/* =========================================================================
   Settings: git config (global / repository) + remotes
   ========================================================================= */
const COMMON = [
  { group: t('Identity') },
  { key: 'user.name', label: t('Name|person'), placeholder: 'Jane Doe' },
  { key: 'user.email', label: t('Email'), placeholder: 'jane@example.com' },
  { group: t('Behavior') },
  {
    key: 'pull.rebase',
    label: t('Pull strategy'),
    options: [
      ['', t('Not set (merge)')],
      ['false', t('Merge')],
      ['true', t('Rebase')],
      ['merges', t('Rebase, keep merges')]
    ]
  },
  {
    key: 'core.autocrlf',
    label: t('Line endings'),
    options: [
      ['', t('Not set')],
      ['true', t('true (Windows: CRLF ↔ LF)')],
      ['input', t('input (convert to LF on commit)')],
      ['false', t('false (no conversion)')]
    ]
  },
  { key: 'init.defaultBranch', label: t('Default branch for new repositories'), placeholder: 'main', globalOnly: true },
  {
    key: 'push.autoSetupRemote',
    label: t('Auto set upstream on first push'),
    options: [
      ['', t('Not set')],
      ['true', t('Yes')],
      ['false', t('No')]
    ]
  },
  {
    key: 'fetch.prune',
    label: t('Prune deleted remote branches on fetch'),
    options: [
      ['', t('Not set')],
      ['true', t('Yes')],
      ['false', t('No')]
    ]
  },
  {
    key: 'commit.gpgsign',
    label: t('Sign commits'),
    options: [
      ['', t('Not set')],
      ['true', t('Yes')],
      ['false', t('No')]
    ]
  },
  { key: 'core.editor', label: t('Editor'), placeholder: 'code --wait' },
  { group: t('HTTPS & credentials') },
  {
    key: 'credential.helper',
    label: t('Credential helper (remembers your HTTPS login)'),
    options: [
      ['', t('Not set')],
      ['manager', t('manager (Git Credential Manager, recommended)')],
      ['store', t('store (plain-text file)')],
      ['cache', t('cache (in memory for a while)')]
    ]
  },
  {
    key: 'http.sslVerify',
    label: t('Verify HTTPS certificates'),
    options: [
      ['', t('Not set (yes)')],
      ['true', t('Yes')],
      ['false', t('No (only for self-signed servers you trust)')]
    ]
  },
  {
    key: 'http.sslBackend',
    label: t('TLS backend'),
    options: [
      ['', t('Not set')],
      ['schannel', t('schannel (Windows certificate store)')],
      ['openssl', 'openssl']
    ]
  },
  { key: 'http.proxy', label: t('HTTP proxy'), placeholder: 'http://proxy.example.com:8080' },
  { key: 'https.proxy', label: t('HTTPS proxy'), placeholder: 'http://proxy.example.com:8080' },
  { key: 'http.sslCAInfo', label: t('Custom CA certificate file'), placeholder: 'C:\\certs\\company-ca.pem' },
  { key: 'http.postBuffer', label: t('Upload buffer (bytes, for large pushes)'), placeholder: '524288000' }
]

/**
 * Saved identities (name + email, optionally a signing key): pick one for this repository or make
 * it the global one, instead of typing them again. Kept in the plugin's own storage.
 */
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
async function identityProfiles(globalP, localP, scope = 'global') {
  const [g, l] = await Promise.all([globalP, localP].map((p) => p.catch(() => [])))
  const get = (list, k) => list.find((e) => e.key.toLowerCase() === k)?.value || ''
  const cur = {
    global: { name: get(g, 'user.name'), email: get(g, 'user.email') },
    local: { name: get(l, 'user.name'), email: get(l, 'user.email') }
  }
  let list = store.get('identityProfiles', [])
  // first run: offer what is set already as profiles
  if (!list.length) {
    for (const c of [cur.global, cur.local]) if (c.name && c.email && !list.some((p) => p.email === c.email && p.name === c.name)) list.push({ id: newId(), label: '', ...c })
    if (list.length) store.set('identityProfiles', list)
  }
  const save = (next) => (store.set('identityProfiles', next), renderView({ force: true }))
  const same = (p, c) => p.name === c.name && p.email === c.email
  const effective = cur.local.name || cur.local.email ? cur.local : cur.global

  async function apply(p, scope) {
    setBusy(1)
    try {
      await call('configSet', { scope, key: 'user.name', value: p.name })
      await call('configSet', { scope, key: 'user.email', value: p.email })
      if (p.signingKey) await call('configSet', { scope, key: 'user.signingkey', value: p.signingKey })
      toast(scope === 'global' ? t('{name} is now your global identity', { name: p.label || p.name }) : t('This repository now commits as {name}', { name: p.label || p.name }))
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(-1)
      renderView({ force: true })
    }
  }
  async function useGlobalHere() {
    setBusy(1)
    try {
      await call('configUnset', { scope: 'local', key: 'user.name' }).catch(() => {})
      await call('configUnset', { scope: 'local', key: 'user.email' }).catch(() => {})
      toast(t('This repository uses the global identity again'))
    } finally {
      setBusy(-1)
      renderView({ force: true })
    }
  }
  async function edit(p) {
    const r = await dialog({
      title: p ? t('Edit profile') : t('New profile'),
      fields: [
        { key: 'label', label: t('Profile name (optional)'), value: p?.label || '', placeholder: t('Work, Personal, Client…') },
        { key: 'name', label: `${t('Name|person')} (user.name)`, value: p?.name || '' }, // round 9v, part 4, W-2: a person's name, one key
        { key: 'email', label: t('Email (user.email)'), value: p?.email || '' },
        { key: 'signingKey', label: t('Signing key (optional, user.signingkey)'), value: p?.signingKey || '' }
      ],
      ok: t('Save')
    })
    if (!r) return
    if (!r.name.trim() || !/^[^\s@]+@[^\s@]+$/.test(r.email.trim())) return toast(t('A name and a valid email are needed'), 'error')
    const item = { id: p?.id || newId(), label: r.label.trim(), name: r.name.trim(), email: r.email.trim(), signingKey: r.signingKey.trim() || undefined }
    save(p ? list.map((x) => (x.id === p.id ? item : x)) : [...list, item])
  }

  // round 9k, item 3: the profile whose name and email the Identity fields below hold is no card of its own: its
  // badges and actions stand with those fields (held), so each value shows once and no action is lost
  const shown = scope === 'global' ? cur.global : cur.local
  const heldP = shown.name || shown.email ? list.find((p) => same(p, shown)) : null
  const badgesOf = (p) => {
    const isGlobal = same(p, cur.global)
    const isLocal = same(p, cur.local)
    const inUse = same(p, effective)
    return [isGlobal && scope !== 'global' && h('span', { class: 'pill idp-global' }, t('Global')), isLocal && scope !== 'local' && h('span', { class: 'pill idp-local' }, t('This repository')), inUse && state.repo && h('span', { class: 'pill idp-use' }, icon('check', 11), t('Commits use this'))]
  }
  const actionsOf = (p) => {
    const isGlobal = same(p, cur.global)
    const isLocal = same(p, cur.local)
    return [
      state.repo && !isLocal && h('button', { class: 'btn sm', title: t('Commit as this identity in this repository only'), onClick: () => apply(p, 'local') }, icon('check', 12), t('Use for this repository')),
      !isGlobal && h('button', { class: 'btn sm', title: t('Make this the identity for every repository'), onClick: () => apply(p, 'global') }, icon('globe', 12), t('Set global')),
      iconBtn('edit', t('Edit profile'), () => edit(p)),
      iconBtn('trash', t('Delete profile (Git settings stay as they are)'), async () => (await confirmBox(t('Delete profile {name}?', { name: p.label || p.name }), t('Only the saved profile is removed; your Git settings stay as they are.'), t('Delete'), true)) && save(list.filter((x) => x.id !== p.id)), { 'data-asks': '1' })
    ]
  }
  // round 9l, item 2: one section: the Identity head holds the held identity's badges, its actions and New profile
  const held = h('span', { class: 'idp-held' }, heldP && heldP.label && h('span', { class: 'dim idp-held-label' }, heldP.label), ...(heldP ? badgesOf(heldP) : []), h('span', { class: 'idp-held-acts' }, ...(heldP ? actionsOf(heldP) : []), iconBtn('plus', t('New profile'), () => edit(null))))
  const card = (p) => {
    const isGlobal = same(p, cur.global)
    const isLocal = same(p, cur.local)
    const inUse = same(p, effective)
    return h(
      'div',
      { class: `idp ${inUse ? 'on' : ''}` },
      h('span', { class: 'idp-av' }, (p.label || p.name || '?')[0].toUpperCase()),
      h(
        'div',
        { class: 'idp-main' },
        h('div', { class: 'idp-title' }, h('b', null, p.label || p.name), p.label && h('span', { class: 'dim' }, p.name), isGlobal && h('span', { class: 'pill idp-global' }, t('Global')), isLocal && h('span', { class: 'pill idp-local' }, t('This repository')), inUse && state.repo && h('span', { class: 'pill idp-use' }, icon('check', 10), t('Commits use this'))),
        h('div', { class: 'dim mono idp-mail' }, p.email)
      ),
      h(
        'div',
        { class: 'idp-actions' },
        state.repo && !isLocal && h('button', { class: 'btn sm', title: t('Commit as this identity in this repository only'), onClick: () => apply(p, 'local') }, icon('check', 12), t('Use for this repository')),
        !isGlobal && h('button', { class: 'btn sm', title: t('Make this the identity for every repository'), onClick: () => apply(p, 'global') }, icon('globe', 12), t('Set global')),
        iconBtn('edit', t('Edit profile'), () => edit(p)),
        iconBtn('trash', t('Delete profile (Git settings stay as they are)'), async () => (await confirmBox(t('Delete profile {name}?', { name: p.label || p.name }), t('Only the saved profile is removed; your Git settings stay as they are.'), t('Delete'), true)) && save(list.filter((x) => x.id !== p.id)), { 'data-asks': '1' })
      )
    )
  }
  const sec = h(
    'div',
    { class: 'idp-section' },
    h(
      'div',
      { class: 'idp-now dim' },
      state.repo
        ? cur.local.name || cur.local.email
          ? [t('This repository commits as '), h('b', null, `${cur.local.name} <${cur.local.email}>`), t(' (its own setting). '), h('button', { class: 'link-btn', onClick: useGlobalHere }, t('Use the global identity instead'))] // i18n: sentence split around the identity
          : null // the global identity: the card below already says Global and that commits use it
        : [t('Global identity: '), h('b', null, cur.global.name ? `${cur.global.name} <${cur.global.email}>` : t('(not set)'))]
    ),
    (() => {
      const rest = list.filter((p) => p !== heldP)
      // "Other profiles" only when there are others
      return rest.length ? [h('div', { class: 'section-head idp-others' }, t('Other profiles'), h('span', { class: 'count' }, rest.length)), h('div', { class: 'idp-list' }, rest.map(card))] : null
    })()
  )
  if (!sec.querySelector('.idp-now > *, .idp-now:not(:empty), .idp-list')) sec.hidden = true
  return Object.assign(sec, { held })
}

async function viewSettings() {
  const scope = state.configScope
  // everything the page needs, asked at the same time (one after another was 4 round trips)
  const globalP = call('configList', { scope: 'global' })
  const localP = call('configList', { scope: 'local' })
  const profilesP = identityProfiles(globalP, localP, scope)
  const remotesP = scope === 'global' ? null : call('remotes').catch((e) => Object.assign([], { error: e }))
  const maintenanceP = scope === 'local' ? maintenanceSection() : null
  const [entries, globals] = await Promise.all([
    scope === 'global' ? globalP : localP,
    scope === 'local' ? globalP.catch(() => []) : []
  ])
  const map = {}
  for (const e of entries) map[e.key.toLowerCase()] = e.value
  const gmap = {}
  for (const e of globals) gmap[e.key.toLowerCase()] = e.value
  const root = h('div', { class: 'view' })

  const seg = h(
    'div',
    { class: 'segmented set-scope-seg' },
    h('button', { class: scope === 'global' ? 'on' : '', onClick: () => setScope('global') }, t('Global')),
    h('button', { class: scope === 'local' ? 'on' : '', onClick: () => setScope('local') }, t('This repository'))
  )
  function selectScope(s) {
    state.configScope = s
    store.set('configScope', s)
    seg.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', (i === 0) === (s === 'global')))
  }
  function setScope(s) {
    if (s === state.configScope) return
    // Show the choice at once and lock the old form until the new scope's values arrive, so
    // nothing typed meanwhile is saved to the wrong scope.
    selectScope(s)
    root.classList.add('pending')
    root.cancelScope = () => {
      selectScope(scope) // the preserved form still saves to its original scope
      root.classList.remove('pending')
      root.cancelScope = null
    }
    renderView({ force: true })
  }
  root.append(
    h('div', { class: 'cfg-scope', style: { padding: '4px 8px 2px' } }, seg),
    h(
      'div',
      { class: 'dim cfg-scope-hint', style: { padding: '4px 8px 0', fontSize: 'var(--text-sm)' } },
      scope === 'global' ? t('Applies to every repository for your user (~/.gitconfig).') : t('Applies only to this repository (.git/config) and overrides global values.')
    )
  )

  const profiles = await profilesP

  // identity + common options
  if (scope !== 'global') root.append(h('div', { class: 'dim', style: { padding: '4px 16px 0', fontSize: 'var(--text-sm)' } }, t('Empty fields use the global value shown in grey.')))
  const inputs = {}
  const form = h('div', { class: 'form' })
  for (const f of COMMON) {
    if (f.group) {
      // round 9l, item 2: the other profiles follow the Identity fields, before the next group
      if (f.group !== t('Identity') && form.querySelector('.cfg-group.idp-group') && !profiles.isConnected) form.append(profiles)
      form.append(h('div', { class: `cfg-group ${f.group === t('Identity') ? 'idp-group' : ''}` }, f.group, f.group === t('Identity') && profiles.held))
      continue
    }
    if (f.globalOnly && scope !== 'global') continue
    const cur = map[f.key.toLowerCase()] ?? ''
    const inherited = gmap[f.key.toLowerCase()]
    let el
    if (f.options) {
      const opts = (f.options.some(([v]) => v === cur) ? f.options : [...f.options, [cur, cur]]).map(([v, l]) =>
        v === '' && inherited != null ? ['', t('Use global ({value})', { value: inherited })] : [v, l]
      )
      el = h('select', null, opts.map(([v, l]) => h('option', { value: v, selected: v === cur }, l)))
    } else
      el = h('input', {
        type: 'text',
        value: cur,
        placeholder: inherited != null ? t('{value}  (global)', { value: inherited }) : f.placeholder || '',
        spellcheck: 'false'
      })
    el.value = cur
    inputs[f.key] = { el, cur }
    // one-line label (full text in its tooltip), the field, and the Git key as a small hint under it
    el.id ||= 'cfg-' + f.key.replace(/\W+/g, '-')
    form.append(h('div', { class: 'field cfg-field' }, h('label', { class: 'cfg-label', for: el.id, title: f.label }, f.label), el, h('div', { class: 'hint mono cfg-key' }, f.key)))
  }
  if (!profiles.isConnected) form.append(profiles)
  form.append(
    h(
      'div',
      { class: 'row cfg-save' },
      // round 9k, item 2: where it saves is said once, under the scope switch; the bar only tells that something is unsaved
      h('span', { class: 'dim cfg-save-note', 'aria-live': 'polite' }),
      h('span', { class: 'grow' }),
      h(
        'button',
        {
          class: 'btn primary',
          onClick: async () => {
            setBusy(1)
            try {
              for (const [key, { el, cur }] of Object.entries(inputs)) {
                const v = el.value.trim()
                if (v === cur) continue
                if (v === '') await call('configUnset', { scope, key })
                else await call('configSet', { scope, key, value: v })
              }
              toast(scope === 'global' ? t('Global config saved') : t('Repository config saved'))
            } catch (e) {
              toast(e.message, 'error')
            } finally {
              setBusy(-1)
              renderView({ force: true })
            }
          }
        },
        t('Save')
      )
    )
  )
  // round 9t, item 4: on the phone the Save bar reaches both edges of the view, as the other bars do (no sideways scroll)
  { const bar = form.querySelector('.cfg-save'), view = () => bar.closest('.view') || document.getElementById('main')
    const edge = () => { if (!bar.isConnected) return; bar.style.removeProperty('--cfg-l'); bar.style.removeProperty('--cfg-r'); const v = view()?.getBoundingClientRect(), b = bar.getBoundingClientRect(); if (!v) return; bar.style.setProperty('--cfg-l', Math.max(0, b.left - v.left) + 'px'); bar.style.setProperty('--cfg-r', Math.max(0, v.left + (view().clientWidth || v.width) - b.right) + 'px') }
    requestAnimationFrame(edge); new ResizeObserver(edge).observe(form) }
  root.append(form)
  {
    const fields = [...form.querySelectorAll('input:not([type=checkbox]):not([type=radio]), select, textarea')]
    const was = new Map(fields.map((x) => [x, x.value]))
    const note = form.querySelector('.cfg-save-note')
    const mark = () => (note.textContent = fields.some((x) => x.isConnected && x.value !== was.get(x)) ? t('Unsaved changes') : '')
    form.addEventListener('input', mark)
    form.addEventListener('change', mark)
  }

  // remotes
  if (scope === 'local') {
    const remotes = await (remotesP || call('remotes').catch((e) => Object.assign([], { error: e })))
    root.append(h('div', { class: 'section-head' }, t('Remotes'), !remotes.error && h('span', { class: 'count' }, remotes.length), h('div', { class: 'actions' }, iconBtn('plus', t('Add remote'), addRemote))))
    // round 9k, item 9: a list that could not be read is not an empty one
    if (remotes.error) root.append(errorBox(remotes.error, () => renderView({ force: true })))
    else if (!remotes.length) root.append(h('div', { class: 'dim', style: { padding: '2px 8px 8px', fontSize: 'var(--text-sm)' } }, t('No remotes yet. Add one with + to fetch, pull and push.')))
    for (const r of remotes)
      root.append(
        h(
          'div',
          { class: 'cfg-row cfg-remote' },
          h('div', { style: { minWidth: 0 } }, h('div', { style: { fontWeight: 600 } }, r.name), h('div', { class: 'cfg-key', style: { wordBreak: 'break-all' }, title: r.push && r.push !== r.fetch ? `push: ${maskLogin(r.push)}` : null }, maskLogin(r.fetch))),
          h(
            'div',
            { class: 'row', style: { gap: 0 } },
            /^https?:\/\//.test(r.fetch) || /^git@|^ssh:\/\//.test(r.fetch)
              ? iconBtn('globe', /^https?:/.test(r.fetch) ? t('Switch to SSH') : t('Switch to HTTPS'), async () => {
                  const url = swapProtocol(r.fetch)
                  if (url && (await confirmBox(t('Use {protocol} for {remote}?', { protocol: /^https?:/.test(url) ? 'HTTPS' : 'SSH', remote: r.name }), maskLogin(url), t('Switch'))))
                    run('remoteSetUrl', { name: r.name, url }, { success: t('Remote updated') })
                })
              : null,
            iconBtn('edit', t('Change URL'), async () => {
              const v = await dialog({ title: t('URL for {remote}', { remote: r.name }), fields: [{ key: 'url', label: t('URL'), value: r.fetch }], ok: t('Save') })
              if (v?.url.trim()) run('remoteSetUrl', { name: r.name, url: v.url.trim() }, { success: t('Remote updated') })
            }),
            iconBtn('trash', t('Remove remote'), async () => (await confirmBox(t('Remove remote {remote}?', { remote: r.name }), t('Its remote-tracking branches are removed too.'), t('Remove'), true)) && run('remoteRemove', { name: r.name }, { success: t('Remote removed') }))
          )
        )
      )
  }

  const remembered = store.get('checkoutChanges', null)
  if (remembered)
    root.append(
      h('div', { class: 'section-head' }, t('Checkout')),
      h(
        'div',
        { class: 'cfg-row' },
        h('div', null, h('div', null, t('With uncommitted changes, checkout always does: '), h('strong', null, { keep: t('Bring changes along'), reset: t('Discard changes'), stash: t('Stash'), merge: t('Merge') }[remembered.mode] || remembered.mode)), h('div', { class: 'cfg-key' }, t('Saved from the checkout dialog'))),
        h('button', { class: 'btn sm', onClick: () => (store.set('checkoutChanges', null), toast(t('Checkout will ask again')), renderView({ force: true })) }, t('Ask every time'))
      )
    )
  if (scope === 'local') root.append(await maintenanceP)

  // every entry
  // round 9k: a key that has its field above is not listed again here (each value once in the pane)
  const inForm = new Set(Object.keys(inputs).map((k) => k.toLowerCase()))
  const others = entries.filter((e) => !inForm.has(e.key.toLowerCase()))
  // round 9l: no empty heading: with nothing else set, a line says so (the + to add one stays)
  root.append(h('div', { class: 'section-head' }, t('Other entries'), others.length > 0 && h('span', { class: 'count' }, others.length), h('div', { class: 'actions' }, iconBtn('plus', t('Add entry'), () => editEntry(scope)))))
  if (!others.length) root.append(h('div', { class: 'dim cfg-none' }, t('No other settings in this file.')))
  for (const e of others)
    root.append(
      h(
        'div',
        { class: 'cfg-row' },
        h('div', { style: { minWidth: 0 } }, h('div', { class: 'cfg-key' }, e.key), h('div', { class: 'cfg-val' }, e.value)),
        h(
          'div',
          { class: 'row', style: { gap: 0 } },
          iconBtn('edit', t('Edit'), () => editEntry(scope, e)),
          iconBtn('trash', t('Unset'), async () => (await confirmBox(t('Unset {key}?', { key: e.key }), scope === 'global' ? t('Removes it from the global config.') : t('Removes it from the repository config.'), t('Unset'), true))
 && run('configUnset', { scope, key: e.key }))
        )
      )
    )
  // round 9v, part 7: the What's new card again, at the end of Settings
  if (IN_TAB) root.append(h('div', { class: 'section-head' }, t("What's new")), h('div', { class: 'cfg-row wn-row' }, wnAbout(), h('button', { class: 'btn sm', onClick: () => whatsNew(true) }, t("Show what's new"))))
  return root
}
/** https://host/owner/repo.git ⇄ git@host:owner/repo.git */
function swapProtocol(url) {
  let m = url.match(/^https?:\/\/(?:[^@/]+@)?([^/]+)\/(.+?)(\.git)?\/?$/)
  if (m) return `git@${m[1]}:${m[2]}.git`
  m = url.match(/^git@([^:]+):(.+?)(\.git)?$/) || url.match(/^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(\.git)?$/)
  if (m) return `https://${m[1]}/${m[2]}.git`
  return null
}

async function editEntry(scope, e) {
  const r = await dialog({
    title: e ? t('Edit {key}', { key: e.key }) : t('Add config entry'),
    fields: [
      { key: 'key', label: t('Key'), value: e?.key || '', placeholder: 'section.name' },
      { key: 'value', label: t('Value'), value: e?.value || '' }
    ],
    ok: t('Save')
  })
  if (!r?.key.trim()) return
  run('configSet', { scope, key: r.key.trim(), value: r.value }, { success: t('Saved') })
}
async function addRemote() {
  const r = await dialog({
    title: t('Add remote'),
    fields: [
      { key: 'name', label: t('Name'), value: 'origin' },
      { key: 'url', label: t('URL'), placeholder: 'https://github.com/owner/repo.git' }
    ],
    ok: t('Add')
  })
  if (!r?.name.trim() || !r.url.trim()) return
  run('remoteAdd', { name: r.name.trim(), url: r.url.trim() }, { success: t('Remote added') })
}


/* =========================================================================
   Git Extensions extras: file menu, blame, file history, compare, tree,
   reflog, bisect, interactive rebase, squash, patches, clone, maintenance
   ========================================================================= */
function fileMenu(anchor, f) {
  const ext = f.path.includes('.') ? '*' + f.path.slice(f.path.lastIndexOf('.')) : null
  menu(anchor, [
    !f.untracked && { label: t('Blame'), icon: 'user', onClick: () => blameSheet(f.path) },
    !f.untracked && { label: t('File history'), icon: 'history', onClick: () => fileHistory(f.path) },
    '-',
    { header: t('Add to .gitignore') },
    { label: f.path, icon: 'x', onClick: () => run('ignore', { path: f.path }, { success: t('Added to .gitignore') }) },
    ext && { label: ext, icon: 'x', onClick: () => run('ignore', { pattern: ext }, { success: t('Added to .gitignore') }) },
    dirname(f.path) && { label: dirname(f.path) + '/', icon: 'folder', onClick: () => run('ignore', { path: dirname(f.path), folder: true }, { success: t('Added to .gitignore') }) },
    '-',
    { label: t('Copy path'), icon: 'copy', onClick: () => copy(f.path) }
  ])
}

function commitList(commits, { graph = true } = {}) {
  const rows = graph ? layoutGraph(commits) : null
  const width = rows ? graphWidth(rows) + 4 : 8
  const list = h('div')
  commits.forEach((c, i) =>
    list.append(
      h(
        'div',
        { class: 'commit-row', onClick: () => openCommit(c.hash), onContextmenu: (e) => commitContextMenu(e, c) },
        rows ? graphSvg(rows[i], width, c.parents.length > 1, c.refs.some((r) => r === 'HEAD' || r.startsWith('HEAD -> '))) : h('span', { style: { width: '8px' } }),
        h(
          'div',
          { class: 'commit-text' },
          h('div', { class: 'commit-subject' }, refPills(labelsOf(c), rows && rows[i] ? rows[i].color : null, { collapse: true }), h('span', { class: 's', title: c.subject }, c.subject)),
          h('div', { class: 'commit-meta' }, `${c.author} · ${ago(c.time)} · `, h('span', { class: 'mono' }, c.hash.slice(0, 7)))
        )
      )
    )
  )
  if (!commits.length) list.append(h('div', { class: 'empty' }, t('No commits')))
  return list
}

async function sheetWith(title, loader) {
  openSheet(title, h('div', { class: 'empty' }, t('Loading…')))
  const sheet = state.sheets[state.sheets.length - 1]
  try {
    const el = await loader()
    clear(sheet.el.querySelector('.sheet-body')).append(el)
  } catch (e) {
    if (state.sheets.includes(sheet)) closeSheet()
    toast(e.message, 'error')
  }
}

/* ---------- 1. a second look before committing ---------- */
/** true to go on with the commit; asks first when something staged looks risky. */
/** Round 9m: a pre-commit warning in the panel's language (the worker sends a code and its values; its English text is the fallback). */
function pcText(w) {
  const WHAT = { 'an AWS access key': t('an AWS access key'), 'a private key': t('a private key'), 'a GitHub token': t('a GitHub token'), 'a GitLab token': t('a GitLab token'), 'a Slack token': t('a Slack token'), 'an API secret key': t('an API secret key'), 'a Google API key': t('a Google API key') }
  if (w.code === 'secretFile') return t('{file} looks like a secrets file', { file: w.file })
  if (w.code === 'secretLine') return t('{file} adds what looks like {what}', { file: w.file, what: WHAT[w.what] || w.what })
  if (w.code === 'big') return t('{file} is {mb} MB (big files make the repository slow for everyone)', { file: w.file, mb: w.mb })
  if (w.code === 'branch') return t('You are committing straight to {branch}, which others pull from', { branch: w.branch })
  return w.text
}
async function preCommitCheck() {
  let r
  try {
    r = await call('commitCheck')
  } catch {
    return true
  }
  const skipMain = store.get('noMainWarn', {})[state.repo]
  const ws = r.warnings.filter((w) => !(w.kind === 'branch' && skipMain))
  if (!ws.length) return true
  return new Promise((resolve) => {
    const quiet = h('input', { type: 'checkbox' })
    const done = (ok) => {
      overlay.remove()
      document.removeEventListener('keydown', onKey)
      if (ok && quiet.checked) store.set('noMainWarn', { ...store.get('noMainWarn', {}), [state.repo]: true })
      resolve(ok)
    }
    const onKey = (e) => isTopOverlay(overlay) && e.key === 'Escape' && done(false)
    const ic = { secret: 'alert', big: 'file', branch: 'branch' }
    const box = h(
      'div',
      { class: 'dialog choice-dialog precommit', role: 'dialog' },
      h('h3', null, t('Before you commit')),
      h('p', { class: 'dim' }, t('A few things are worth a second look. Nothing is committed until you choose.')),
      h('div', { class: 'pc-list' }, ws.map((w) => h('div', { class: `pc-item k-${w.kind}` }, icon(ic[w.kind] || 'alert', 13), h('span', null, pcText(w))))),
      ws.some((w) => w.kind === 'secret') && h('p', { class: 'pc-hint' }, t('Secrets in history are hard to remove and stay readable by everyone with the repository. Unstage the file, or move the value to an ignored .env file.')),
      ws.some((w) => w.kind === 'branch') && h('label', { class: 'check' }, quiet, t("Don't ask about {branch} again in this repository", { branch: r.branch })),
      h('div', { class: 'buttons' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onClick: () => done(false) }, t('Go back')), h('button', { class: `btn ${ws.some((w) => w.kind === 'secret') ? 'danger' : 'primary'}`, onClick: () => done(true) }, t('Commit anyway')))
    )
    const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && done(false) }, box)
    mountOverlay(overlay, () => done(false))
    document.addEventListener('keydown', onKey)
  })
}

/* ---------- 2. AI explains a commit or a merge request ---------- */
async function explainSheet(target) {
  const what = target.item ? `${mrRef(target.item)} · ${target.item.title}` : `${target.hash.slice(0, 7)}${target.subject ? ` · ${target.subject}` : ''}`
  const body = h('div', { class: 'explain' })
  openSheet(t('Explain · {what}', { what }), body)
  const sheet = state.sheets[state.sheets.length - 1]
  sheet.el.classList.add('wide-sheet')
  placeSheet(sheet.el)
  const status = h('div', { class: 'ai-status' })
  const run1 = async () => {
    clear(body).append(h('div', { class: 'explain-wait' }, h('span', { class: 'ai-dots' }, h('i'), h('i'), h('i')), status))
    const stop = aiTicker(status, 'AI', target.item ? t('the merge request') : t('the commit'))
    try {
      const r = await request('ai.explain', target.item ? { item: { ...target.item, ci: undefined }, locator: target.item.locator } : { repo: state.repo, hash: target.hash }, 118000)
      stop()
      if (!sheet.el.isConnected) return
      clear(body).append(
        h('div', { class: 'explain-head' }, icon('wand', 13), h('span', null, t('Explained by {agent}. It reads the diff; check anything important.', { agent: r.agent })), h('span', { class: 'grow' }), h('button', { class: 'btn sm', onClick: run1 }, icon('refresh', 12), t('Explain again')), h('button', { class: 'btn sm', onClick: () => copy(r.text) }, icon('copy', 12), t('Copy'))),
        mdRender(r.text)
      )
    } catch (e) {
      stop()
      if (sheet.el.isConnected) clear(body).append(h('div', { class: 'empty' }, icon('alert', 28), h('div', null, e.message), h('button', { class: 'btn sm', style: { marginTop: '10px' }, onClick: run1 }, icon('refresh', 12), t('Try again'))))
    }
  }
  run1()
}

/* ---------- 3. drag a branch onto another: merge, rebase or push ---------- */
let dragRef = null
document.addEventListener('dragstart', (e) => {
  const el = e.target.closest?.('[data-drag-ref]')
  if (!el) return
  dragRef = { name: listedName(el.dataset.dragRef, el.dataset.dragKind), kind: el.dataset.dragKind }
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', dragRef.name)
  document.body.classList.add('dragging-ref')
})
document.addEventListener('dragend', () => {
  dragRef = null
  document.body.classList.remove('dragging-ref')
  document.querySelectorAll('.drop-on').forEach((x) => x.classList.remove('drop-on'))
})
const dropName = (el) => listedName(el.dataset.dropRef, el.dataset.dropKind)
const dropTarget = (e) => {
  const el = e.target.closest?.('[data-drop-ref]')
  return el && dragRef && dropName(el) !== dragRef.name ? el : null
}
document.addEventListener('dragover', (e) => {
  const el = dropTarget(e)
  if (!el) return
  e.preventDefault()
  document.querySelectorAll('.drop-on').forEach((x) => x !== el && x.classList.remove('drop-on'))
  el.classList.add('drop-on')
})
document.addEventListener('drop', (e) => {
  const el = dropTarget(e)
  if (!el) return
  e.preventDefault()
  el.classList.remove('drop-on')
  const src = dragRef
  const dst = { name: dropName(el), kind: el.dataset.dropKind }
  const cur = state.status?.branch
  const items = []
  if (dst.kind === 'remote-group') {
    if (src.kind === 'branch') items.push({ label: t('Push {branch} to {remote}', { branch: nm(src.name), remote: dst.name }), icon: 'push', onClick: () => run('push', matchesBranch(src.name, cur) ? { remote: dst.name } : { branch: src.name, remote: dst.name }, { success: t('Pushed {branch} to {remote}', { branch: src.name, remote: dst.name }) }) })
  } else if (dst.kind !== 'tag' && matchesBranch(dst.name, cur)) {
    items.push({ label: mergeLabel(src.name, cur), full: t('Merge {src} → {dst}', { src: src.name, dst: cur }), icon: 'merge', onClick: () => mergeRef(src.name) })
  } else if (src.kind !== 'tag' && matchesBranch(src.name, cur)) {
    items.push({ label: t('Rebase {branch} onto {onto}…', { branch: nm(cur), onto: nm(dst.name) }), icon: 'merge', onClick: () => rebaseOnto(dst.name) })
    if (dst.kind !== 'tag') items.push(...withAiReview(mrBoth(dst.kind === 'remote' ? remoteBranch(dst.name) : dst.name, cur)))
  } else {
    items.push({ label: t('Checkout {dst}, then merge {src} in', { dst: nm(dst.name), src: nm(src.name) }), icon: 'merge', onClick: async () => (await checkout(dst.name, dst.kind === 'remote' ? { track: true } : {})) === true && matchesBranch(dst.kind === 'remote' ? remoteBranch(dst.name) : dst.name, state.status?.branch) && mergeRef(src.name) })
  }
  if (!items.filter(Boolean).length) return toast(t('Nothing to do with {src} on {dst}', { src: src.name, dst: dst.name }))
  menuPoint = { x: e.clientX, y: e.clientY }
  menu(menuPoint, [{ header: `${src.name} → ${dst.name}` }, ...items])
  menuPoint = null
})

/* ---------- 5. one page per file: its history with diffs, and who wrote each line ---------- */
async function fileExplorer(file, tab = 'history', rev) {
  const body = h('div', { class: 'fx' })
  openSheet(`${basename(file)}`, body)
  const sheet = state.sheets[state.sheets.length - 1]
  sheet.el.classList.add('wide-sheet')
  placeSheet(sheet.el)
  const tabs = h('div', { class: 'mrd-tabs fx-tabs' })
  const pane = h('div', { class: 'fx-pane' })
  body.append(h('div', { class: 'fx-path mono dim' }, file), tabs, pane)
  // tabId: the tab; r: a commit for "who wrote each line" as of that commit ("Lines at this point")
  const go = (tabId, r) => {
    tab = tabId
    rev = tabId === 'blame' ? r : rev
    clear(tabs).append(...[['history', t('History')], ['blame', t('Who wrote each line')]].map(([k, l]) => h('button', { class: `mrd-tab ${tab === k ? 'on' : ''}`, onClick: () => go(k) }, l)))
    clear(pane).append(h('div', { class: 'inline-skeleton', style: { margin: '12px' } }, h('span'), h('span'), h('span')))
    ;(tab === 'history' ? historyPane() : blamePane()).then((el) => sheet.el.isConnected && tab === tabId && clear(pane).append(el), (e) => clear(pane).append(h('div', { class: 'empty' }, e.message)))
  }
  async function historyPane() {
    const commits = await call('log', { file, limit: 300 })
    if (!commits.length) return h('div', { class: 'empty' }, t('No history for this file'))
    const list = h('div', { class: 'fx-list' })
    const diff = h('div', { class: 'fx-diff' })
    const pick = async (c, row) => {
      list.querySelectorAll('.sel').forEach((x) => x.classList.remove('sel'))
      row.classList.add('sel')
      clear(diff).append(h('div', { class: 'inline-skeleton', style: { margin: '12px' } }, h('span'), h('span')))
      try {
        const text = await call('commitFileDiff', { hash: c.hash, file })
        clear(diff).append(
          h('div', { class: 'fx-diff-head' }, h('b', null, c.subject), h('span', { class: 'dim' }, ` · ${c.author} · ${ago(c.time)}`), h('span', { class: 'grow' }), h('button', { class: 'btn sm', onClick: () => openCommit(c.hash) }, icon('commit', 12), t('Open commit')), h('button', { class: 'btn sm', onClick: () => go('blame', c.hash) }, icon('user', 12), t('Lines at this point'))),
          renderDiff(text, null, { images: { old: c.parents?.[0] || null, new: c.hash }, whole: { get: (f) => call('fileText', { ref: c.hash, file: f.path }) } })
        )
      } catch (e) {
        clear(diff).append(h('div', { class: 'empty' }, e.message))
      }
    }
    commits.forEach((c, i) => {
      const row = h('button', { class: 'fx-row', onClick: () => pick(c, row) }, h('span', { class: 'mono dim' }, c.hash.slice(0, 7)), h('span', { class: 'grow ellipsis', title: c.subject }, c.subject), h('span', { class: 'dim fx-meta' }, `${c.author} · ${ago(c.time)}`))
      list.append(row)
      if (i === 0) setTimeout(() => pick(c, row), 0)
    })
    return h('div', { class: 'fx-split' }, list, diff)
  }
  async function blamePane() {
    const { commits, lines } = await call('blame', { file, rev })
    const times = Object.values(commits).map((c) => c.time || 0).filter(Boolean)
    const min = Math.min(...times)
    const max = Math.max(...times)
    const wrap = h('div', { class: 'blame fx-blame' })
    if (rev) wrap.append(h('div', { class: 'fx-note dim' }, t('As of {rev}', { rev: rev.slice(0, 7) })))
    let prev = null
    lines.forEach((l, i) => {
      const c = commits[l.h] || {}
      const first = l.h !== prev
      prev = l.h
      // newer lines are warmer: the age shows at a glance
      const heat = max > min && c.time ? (c.time - min) / (max - min) : 1
      wrap.append(
        h(
          'div',
          { class: `bl ${first ? 'first' : ''}`, style: { '--heat': heat.toFixed(2) } },
          h('span', { class: 'bl-age' }),
          h(
            'span',
            { class: 'bl-meta', title: first ? `${c.summary || ''}\n${c.author || ''} · ${c.time ? fullDate(c.time) : ''}` : '', onClick: () => !/^0+$/.test(l.h) && openCommit(l.h) },
            first ? [h('span', { class: 'mono' }, /^0+$/.test(l.h) ? t('not committed') : l.h.slice(0, 7)), ' ', h('span', { class: 'dim' }, `${c.author || ''} · ${c.time ? ago(c.time) : ''}`)] : ''
          ),
          h('span', { class: 'n' }, i + 1),
          h('span', { class: 'c' }, l.t)
        )
      )
    })
    return wrap
  }
  return go(tab)
}

function fileHistory(file) {
  return fileExplorer(file, 'history')
}
function blameSheet(file, rev) {
  return fileExplorer(file, 'blame', rev)
}

function compareSheet(a, b) {
  const short = (x) => (/^[0-9a-f]{40}$/.test(x) ? x.slice(0, 7) : x)
  return sheetWith(`${short(a)} ↔ ${short(b)}`, async () => {
    const r = await call('compare', { a, b })
    const [A, B] = [r.a || a, r.b || b]
    const wrap = h('div')
    wrap.append(
      h(
        'div',
        { class: 'detail' },
        h('div', null, h('strong', null, short(b)), r.ahead === 1 ? t(' is {ahead} commit ahead and {behind} behind ', { ahead: r.ahead, behind: r.behind }) : t(' is {ahead} commits ahead and {behind} behind ', { ahead: r.ahead, behind: r.behind }), h('strong', null, short(a))),
        h('div', { class: 'actions-wrap' }, h('button', { class: 'btn cmp-swap', onClick: () => compareSheet(b, a) }, icon('compare', 12), t('Swap')))
      ),
      h('div', { class: 'section-head' }, t('Files'), h('span', { class: 'count' }, r.files.length))
    )
    for (const f of r.files)
      wrap.append(
        h(
          'div',
          // both sides by the commit they were when the comparison was built: a detached file keeps showing it
          { class: 'item', title: f.orig ? `${f.orig} → ${f.path}` : f.path, onClick: () => showDiff(basename(f.path), () => call('compareFileDiff', { a: A, b: B, file: f.path }), [], undefined, { old: A, new: B }, { ref: B, spec: r.a && r.b ? { kind: 'compareFile', a: r.a, b: r.b, file: f.path } : undefined }) },
          h('span', { class: `status-letter s-${f.status}` }, f.status),
          h('span', { class: 'file-name' }, basename(f.path)),
          h('span', { class: 'file-dir grow' }, dirname(f.path))
        )
      )
    if (!r.files.length) wrap.append(h('div', { class: 'empty' }, t('No differences')))
    return wrap
  })
}

function treeSheet(rev) {
  return sheetWith(t('Files @ {rev}', { rev: rev.slice(0, 7) }), async () => {
    const files = await call('treeFiles', { rev })
    const wrap = h('div')
    const filter = h('input', { type: 'text', placeholder: t('Filter {n} files…', { n: files.length }) })
    const list = h('div')
    const draw = () => {
      const q = filter.value.toLowerCase()
      clear(list)
      files
        .filter((f) => !q || f.toLowerCase().includes(q))
        .slice(0, 500)
        .forEach((f) =>
          list.append(
            h(
              'div',
              { class: 'item', title: f, onClick: () => fileAt(rev, f) },
              icon('file', 13),
              h('span', { class: 'file-name' }, basename(f)),
              h('span', { class: 'file-dir grow' }, dirname(f)),
              h(
                'div',
                { class: 'hover-actions', onClick: (e) => e.stopPropagation() },
                iconBtn('user', t('Blame'), () => blameSheet(f, rev)),
                iconBtn('history', t('File history'), () => fileHistory(f))
              )
            )
          )
        )
    }
    filter.addEventListener('input', draw)
    draw()
    wrap.append(h('div', { class: 'history-bar', style: { paddingTop: '8px' } }, filter), list)
    return wrap
  })
}
function fileAt(rev, file) {
  return sheetWith(`${basename(file)} @ ${rev.slice(0, 7)}`, async () => {
    const text = await call('showFile', { rev, file })
    const wrap = h('div', { class: 'diff' })
    text.split('\n').forEach((t, i) => wrap.append(h('div', { class: 'l ctx' }, h('span', { class: 'n' }, i + 1), h('span', { class: 'c' }, t))))
    return wrap
  })
}

/** "commit: msg" → a coloured label for the kind of step. */
function reflogKind(subject) {
  const k = (subject.match(/^([\w-]+)/)?.[1] || '').toLowerCase()
  const kind = ['commit', 'checkout', 'reset', 'merge', 'rebase', 'pull', 'cherry-pick', 'revert', 'branch', 'clone'].includes(k) ? k : 'other'
  return h('span', { class: `rk rk-${kind}` }, kind === 'other' ? k || 'step' : kind)
}
async function viewReflog() {
  const list = await call('reflog')
  const root = h('div', { class: 'view' })
  root.append(
    h('div', { class: 'section-head' }, t('Reflog'), h('span', { class: 'count' }, list.length)),
    h('div', { class: 'dim', style: { padding: '0 16px 8px', fontSize: 'var(--text-sm)' } }, t('Everywhere HEAD has been. Use it to recover commits after a reset, rebase or deleted branch.'))
  )
  for (const e of list)
    root.append(
      h(
        'div',
        { class: 'item reflog-row', title: e.subject, onClick: () => openCommit(e.hash) },
        h('span', { class: 'mono dim rf-hash', style: { width: '56px', flex: 'none' } }, e.hash.slice(0, 7)),
        reflogKind(e.subject),
        h('span', { class: 'grow ellipsis rf-msg' }, e.subject.replace(/^[\w -]+?(\(.*?\))?: /, '')),
        h('span', { class: 'meta-right dim rf-time', style: { fontSize: 'var(--text-xs)' } }, ago(e.time)),
        h(
          'div',
          { class: 'hover-actions reflog-acts', onClick: (ev) => ev.stopPropagation() },
          h('button', { class: 'btn sm', title: t('Create a branch at this point (recovers lost commits)'), 'aria-label': t('Branch here…'), onClick: () => newBranch(e.hash) }, icon('plus', 12), h('span', { class: 'btn-words' }, t('Branch here…'))),
          h('button', { class: 'btn sm', title: t('Move the current branch back to this point'), 'aria-label': t('Reset here…'), onClick: () => resetTo(e.hash) }, icon('undo', 12), h('span', { class: 'btn-words' }, t('Reset here…')))
        )
      )
    )
  return root
}

function bisectBanner(st) {
  return h(
    'div',
    { class: 'banner info' },
    h('div', { class: 'row' }, icon('search'), h('strong', null, t('Bisecting')), h('span', { class: 'dim mono' }, (st.oid || '').slice(0, 7))),
    h('div', { class: 'dim', style: { fontSize: 'var(--text-sm)' } }, t('Test this commit, then mark it. Git checks out the next one to test.')),
    h(
      'div',
      { class: 'row' },
      h('button', { class: 'btn sm', onClick: () => run('bisect', { action: 'good' }, { success: t('Marked good') }).then(() => resetHistory()) }, icon('check', 12), t('Good')),
      h('button', { class: 'btn sm', onClick: () => run('bisect', { action: 'bad' }, { success: t('Marked bad') }).then(() => resetHistory()) }, icon('x', 12), t('Bad')),
      h('button', { class: 'btn sm', onClick: () => run('bisect', { action: 'skip' }, { success: t('Skipped') }) }, t('Skip')),
      h('button', { class: 'btn sm danger', onClick: () => run('bisect', { action: 'reset' }, { success: t('Bisect finished') }).then(() => resetHistory()) }, t('Stop'))
    )
  )
}
const startBisect = repoAction(async (goodHash) => {
  if (!(await confirmBox(t('Start bisect?'), t('Git will search between {hash} (good) and HEAD (bad) for the commit that introduced a bug.', { hash: goodHash.slice(0, 7) }), t('Start')))) return
  closeSheet()
  try {
    await call('bisect', { action: 'start' })
    await call('bisect', { action: 'bad', rev: 'HEAD' })
    await call('bisect', { action: 'good', rev: goodHash })
  } catch (e) {
    toast(e.message, 'error')
  }
  resetHistory()
  refreshAll()
})

async function rewordLast(c) {
  const r = await dialog({ title: t('Reword last commit'), fields: [{ key: 'msg', label: t('Message'), type: 'textarea', value: c.message }], ok: t('Save') })
  if (!r?.msg.trim()) return
  closeSheet()
  resetHistory()
  run('rewordLast', { message: r.msg, expect: c.hash }, { success: t('Message updated') })
}

const squashSince = repoAction(async (base) => {
  let todo
  try {
    todo = await call('rebaseTodo', { base })
  } catch (e) {
    return toast(e.message, 'error')
  }
  if (todo.length < 2) return toast(t('There is only one commit after this one'), 'error')
  const r = await dialog({
    title: t('Squash {n} commits', { n: todo.length }),
    message: t('Every commit after {base} on {branch} becomes one commit.', { base: base.slice(0, 7), branch: state.status?.branch || 'HEAD' }),
    fields: [{ key: 'msg', label: t('Message for the new commit'), type: 'textarea', value: todo.map((t) => t.subject).reverse().join('\n') }],
    ok: t('Squash')
  })
  if (!r?.msg.trim()) return
  closeSheet()
  resetHistory()
  run('squashSince', { base, message: r.msg }, { success: t('Squashed') })
})

/**
 * Edit the commits after `base`, oldest first: drag (or ↑ ↓) to reorder, and per commit pick, reword
 * (the new message is typed right there), squash / fixup into the one above, or drop. Keys on a row:
 * p r s f d. A line at the bottom says what the branch will look like.
 */
const interactiveRebase = repoAction(async (base) => {
  let todo
  try {
    todo = (await call('rebaseTodo', { base })).map((t) => ({ ...t, action: 'pick', message: t.subject }))
  } catch (e) {
    return toast(e.message, 'error')
  }
  if (!todo.length) return toast(t('No commits after this one'), 'error')
  closeOverlays()
  const cur = state.status?.branch || 'HEAD'
  const ACTS = [
    ['pick', t('Keep'), 'p'],
    ['reword', t('Reword'), 'r'],
    ['squash', t('Squash ↑'), 's'],
    ['fixup', t('Fixup ↑'), 'f'],
    ['drop', t('Drop'), 'd']
  ]
  const HELP = { pick: t('kept as it is'), reword: t('kept, with the new message'), squash: t('joined into the commit above; both messages kept'), fixup: t('joined into the commit above; its message dropped'), drop: t('removed') }
  const list = h('div', { class: 'rb-list' })
  const summary = h('div', { class: 'rb-summary' })
  let dragFrom = null
  const fix = () => {
    const first = todo.findIndex((t) => t.action !== 'drop')
    if (first >= 0 && (todo[first].action === 'squash' || todo[first].action === 'fixup')) todo[first].action = 'pick'
  }
  const move = (i, j) => {
    if (j < 0 || j >= todo.length || i === j) return
    const [t] = todo.splice(i, 1)
    todo.splice(j, 0, t)
    fix()
    draw(j)
  }
  function draw(focus) {
    clear(list)
    todo.forEach((step, i) => {
      const firstKept = todo.findIndex((x) => x.action !== 'drop') === i
      const acts = h(
        'div',
        { class: 'rb-acts', role: 'radiogroup' },
        ACTS.map(([k, label, key]) =>
          h('button', { type: 'button', class: `rb-act a-${k} ${step.action === k ? 'on' : ''}`, title: `${label}: ${HELP[k]} (${key})`, disabled: firstKept && (k === 'squash' || k === 'fixup'), onClick: () => ((step.action = k), fix(), draw(i)) }, label)
        )
      )
      const msg =
        step.action === 'reword' &&
        h('input', {
          type: 'text',
          class: 'rb-msg',
          value: step.message,
          placeholder: t('New message'),
          onInput: (e) => ((step.message = e.target.value), drawSummary()),
          onKeydown: (e) => e.stopPropagation()
        })
      const row = h(
        'div',
        {
          class: `rb-row a-${step.action}`,
          tabindex: 0,
          draggable: 'true',
          onDragstart: (e) => ((dragFrom = i), row.classList.add('dragging'), e.dataTransfer.setData('text/plain', String(i))),
          onDragend: () => row.classList.remove('dragging'),
          onDragover: (e) => (e.preventDefault(), row.classList.add('drop-here')),
          onDragleave: () => row.classList.remove('drop-here'),
          onDrop: (e) => (e.preventDefault(), row.classList.remove('drop-here'), dragFrom != null && move(dragFrom, i), (dragFrom = null)),
          onKeydown: (e) => {
            const k = ACTS.find(([, , key]) => key === e.key.toLowerCase())
            if (k && !(firstKept && (k[0] === 'squash' || k[0] === 'fixup'))) (e.preventDefault(), (step.action = k[0]), fix(), draw(i))
            else if (e.key === 'ArrowUp' && e.altKey) (e.preventDefault(), move(i, i - 1))
            else if (e.key === 'ArrowDown' && e.altKey) (e.preventDefault(), move(i, i + 1))
            else if (e.key === 'ArrowUp') (e.preventDefault(), list.children[i - 1]?.focus())
            else if (e.key === 'ArrowDown') (e.preventDefault(), list.children[i + 1]?.focus())
          }
        },
        h('span', { class: 'rb-grip', title: t('Drag to reorder (or Alt+↑ ↓)') }, '⠿'),
        h('span', { class: 'mono dim rb-hash' }, step.hash.slice(0, 7)),
        h('div', { class: 'grow rb-main' }, h('span', { class: 'ellipsis rb-subject', title: step.subject }, step.subject), msg, (step.action === 'squash' || step.action === 'fixup') && h('span', { class: 'rb-hint' }, t('↳ joins the commit above'))),
        acts,
        h('div', { class: 'rb-move' }, iconBtn('up', t('Move up'), () => move(i, i - 1), { disabled: i === 0 }), iconBtn('down', t('Move down'), () => move(i, i + 1), { disabled: i === todo.length - 1 }))
      )
      list.append(row)
    })
    drawSummary()
    if (focus != null) list.children[focus]?.focus()
  }
  function drawSummary() {
    const kept = todo.filter((t) => t.action === 'pick' || t.action === 'reword').length
    const joined = todo.filter((t) => t.action === 'squash' || t.action === 'fixup').length
    const dropped = todo.filter((t) => t.action === 'drop').length
    const reworded = todo.filter((t) => t.action === 'reword' && t.message.trim() && t.message.trim() !== t.subject).length
    const moved = todo.some((t, i) => t.hash !== orig[i])
    const changes = [joined && t('{n} joined', { n: joined }), dropped && t('{n} dropped', { n: dropped }), reworded && t('{n} reworded', { n: reworded }), moved && t('reordered')].filter(Boolean)
    clear(summary).append(icon('history', 13), h('span', null, h('b', null, kept === 1 ? t('{from} → {n} commit on {branch}', { from: todo.length, n: kept, branch: cur }) : t('{from} → {n} commits on {branch}', { from: todo.length, n: kept, branch: cur })), changes.length ? ` · ${changes.join(', ')}` : t(' · nothing changed yet'), h('span', { class: 'dim' }, t(' · Undo takes it all back'))))
    start.disabled = !changes.length || kept === 0
  }
  const orig = todo.map((t) => t.hash)
  const start = h('button', { class: 'btn primary', onClick: () => go() }, icon('check', 12), t('Start'))
  const go = repoAction(async () => {
    if (todo.some((t) => t.action === 'reword' && !t.message.trim())) return toast(t('Write the new message for each Reword'), 'error')
    close()
    if (state.sheets.length) closeSheet()
    resetHistory()
    const out = await run('rebaseInteractive', { base, todo: todo.map(({ hash, action, message }) => ({ hash, action, message: action === 'reword' ? message : undefined })) }, { success: t('Rewrote {branch}', { branch: cur }) })
    if (out === undefined && state.status?.files.some((f) => f.conflict)) openConflicts()
  })
  // the action (and any queued workspace switch behind it) lasts until this window closes
  let closed
  const shut = new Promise((r) => (closed = r))
  const close = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKey)
    closed()
  }
  const onKey = (e) => e.key === 'Escape' && isTopOverlay(overlay) && close()
  const box = h(
    'div',
    { class: 'dialog wide-dialog rb-dialog', role: 'dialog' },
    h('h3', null, todo.length > 1 ? t('Edit {n} commits on {branch}', { n: todo.length, branch: cur }) : t('Edit {n} commit on {branch}', { n: todo.length, branch: cur })),
    h('p', { class: 'dim' }, t('After {base}, oldest first. Drag to reorder; choose what happens to each.', { base: base.slice(0, 7) }), ' ', !matchMedia('(pointer: coarse)').matches && h('span', { class: 'kbd-hint' }, [...ACTS.map(([, l, k]) => `${k} ${l.replace(/\s*↑$/, '')}`), t('Alt+↑↓ move')].join(', '))), // round 9v, part 4, W-13: the buttons' own words
    list,
    summary,
    h('div', { class: 'buttons' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onClick: close }, t('Cancel')), start)
  )
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && close() }, box)
  mountOverlay(overlay, close)
  document.addEventListener('keydown', onKey)
  draw(0)
  await shut
})

async function savePatch(c) {
  try {
    const text = await call('formatPatch', { hash: c.hash })
    const name = `${c.hash.slice(0, 7)}-${(c.message.split('\n')[0] || 'patch').replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}.patch`
    if (window.orca?.files?.saveAs) {
      const r = await window.orca.files.saveAs({ suggestedName: name, mimeType: 'text/x-diff', data: text })
      if (r.status === 'saved') toast(t('Patch saved'))
    } else {
      await copy(text)
      toast(t('Patch copied to the clipboard'))
    }
  } catch (e) {
    toast(e.message, 'error')
  }
}

// Report the operation even if a newer choice has taken over. Only opening
// the resulting repository is conditional on the choice still being current.
function createRepo(op, args) {
  return prepareRepo(async () => {
    const out = await request('git', { op, args }, op === 'clone' ? 120000 : 30000)
    const path = op === 'clone' ? out : args.path
    toast(op === 'clone' ? t('Cloned into {path}', { path }) : `git init · ${path}`)
    return path
  })
}

async function cloneRepo() {
  const base = state.status?.toplevel ? state.status.toplevel.replace(/[\\/][^\\/]+[\\/]?$/, '') : ''
  const r = await dialog({
    title: t('Clone repository'),
    fields: [
      { key: 'url', label: t('Repository URL'), placeholder: 'https://github.com/owner/repo.git' },
      { key: 'path', label: t('Folder'), value: base, placeholder: 'C:\\code', hint: t('The repository folder is created inside it.') },
      { key: 'recursive', label: t('Include submodules'), type: 'check', value: true }
    ],
    ok: t('Clone')
  })
  if (!r?.url.trim()) return
  const name = r.url.trim().replace(/[\\/]+$/, '').split(/[\\/:]/).pop().replace(/\.git$/, '')
  const dir = r.path.trim() ? r.path.trim().replace(/[\\/]+$/, '') + (r.path.includes('\\') ? '\\' : '/') + name : name
  return createRepo('clone', { url: r.url.trim(), path: dir, recursive: r.recursive })
}

async function maintenanceSection() {
  const wrap = h('div')
  const subs = await call('submodules').catch(() => [])
  wrap.append(h('div', { class: 'section-head' }, t('Maintenance')))
  wrap.append(
    h(
      'div',
      { class: 'form' },
      h(
        'div',
        { class: 'actions-wrap' },
        h(
          'button',
          {
            class: 'btn',
            onClick: async () => {
              const generation = repoGeneration
              const list = await call('cleanPreview', {}).catch((e) => (toast(e.message, 'error'), null))
              if (!list || generation !== repoGeneration) return
              if (!list.length) return toast(t('No untracked files to clean'))
              const r = await dialog({
                title: list.length > 1 ? t('Delete {n} untracked items?', { n: list.length }) : t('Delete {n} untracked item?', { n: list.length }),
                message: list.slice(0, 15).join('\n') + (list.length > 15 ? '\n' + t('… and {n} more', { n: list.length - 15 }) : ''),
                fields: [{ key: 'ignored', label: t('Also delete ignored files (build output, node_modules…)'), type: 'check', value: false }],
                ok: t('Delete'),
                danger: true
              })
              if (r) run('clean', { ignored: r.ignored }, { success: t('Cleaned') })
            }
          },
          icon('trash', 13),
          t('Clean untracked files…')
        ),
        h('button', { class: 'btn', onClick: () => run('gc', {}, { success: t('Repository compressed') }) }, icon('layers', 13), t('Garbage collect')),
        h('button', { class: 'btn', onClick: () => run('fetch', { prune: true }, { success: t('Fetched and pruned') }) }, icon('fetch', 13), t('Fetch & prune'))
      )
    )
  )
  if (subs.length) {
    wrap.append(
      h('div', { class: 'section-head' }, t('Submodules'), h('span', { class: 'count' }, subs.length), h('div', { class: 'actions' }, iconBtn('refresh', t('Update all (init, recursive)'), () => run('submoduleUpdate', {}, { success: t('Submodules updated') }))))
    )
    for (const m of subs)
      wrap.append(
        h(
          'div',
          { class: 'item', title: m.describe },
          icon('layers', 13),
          h('span', { class: 'grow ellipsis' }, m.path),
          h('span', { class: `pill ${m.state === 'ok' ? 'on' : ''}` }, m.state),
          h('div', { class: 'hover-actions', onClick: (e) => e.stopPropagation() }, iconBtn('right', t('View in panel'), () => pinRepo((state.status.toplevel + '/' + m.path).replace(/\\/g, '/'))))
        )
      )
  }
  return wrap
}

/* ---------- full-tab sidebar (branches, remotes, tags); the repository is chosen from the header ---------- */
const sideOpen = store.get('sideOpen', { local: true, remote: false, tags: false })
function renderSide() {
  const side = $('#side')
  if (!side) return
  const refs = state.refs
  side.inert = !refsReady
  if (!refs) return clear(side)
  if (!refsReady) return
  const scroll = side.scrollTop
  clear(side)
  const section = (key, title, count, items, extra) => {
    const open = sideOpen[key]
    side.append(
      // round 9k, item 8: a plain head with a real fold button beside its actions (no button inside a button)
      h(
        'div',
        { class: 'side-head', onClick: () => ((sideOpen[key] = !open), store.set('sideOpen', sideOpen), renderSide()) },
        h('button', { type: 'button', class: 'side-fold', 'aria-expanded': String(!!open) }, icon(open ? 'down' : 'right', 12), h('span', { class: 'grow' }, title), count != null && h('span', { class: 'count' }, count)),
        extra
      )
    )
    if (open) side.append(items())
  }
  section('local', t('Branches'), refs.local.length, () => h('div', null, refs.local.map((b) => localBranchRow(b))), [
    iconBtn('trash', t('Clean up merged and gone branches'), (e) => (e.stopPropagation(), cleanupBranches())),
    iconBtn('plus', t('New branch'), (e) => (e.stopPropagation(), newBranch()))
  ])
  section('remote', t('Remotes'), refs.remote.length, () => h('div', null, refs.remote.map((b) => remoteBranchRow(b, refs.local))))
  // one remote: drop a branch on its heading to push it there
  const remoteNames = [...new Set(refs.remote.map((b) => plainName(b.name).split('/')[0]))]
  const rh = [...side.querySelectorAll('.side-head')].find((x) => x.textContent.startsWith(t('Remotes')))
  if (rh && remoteNames.length === 1) Object.assign(rh.dataset, { dropRef: remoteNames[0], dropKind: 'remote-group' }), (rh.title = t('Drop a branch here to push it to {remote}', { remote: remoteNames[0] }))
  section('tags', t('Tags'), refs.tags.length, () => h('div', null, refs.tags.map((t) => tagRow(t))))
  side.scrollTop = scroll
}


/* =========================================================================
   AI commit message modal (modeled on Orca's Source Control "Generate" dialog)
   ========================================================================= */
/**
 * While an AI agent works: a shimmering skeleton over the text box it will fill (via the
 * `generating` class), and a status line that names the agent, says what it is doing and counts
 * the seconds. Returns stop().
 */
function aiWrap(textarea) {
  return h('div', { class: 'ai-wrap' }, textarea, h('div', { class: 'ai-skel', 'aria-hidden': 'true' }, h('span'), h('span'), h('span'), h('span'), h('span')))
}
function aiTicker(statusEl, name, what = t('your changes')) {
  const started = Date.now()
  const phase = (sec) => (sec < 6 ? t('{name} is reading {what}', { name, what }) : sec < 20 ? t('{name} is thinking', { name }) : sec < 60 ? t('{name} is writing', { name }) : t('{name} is still working (large changes take longer)', { name }))
  const text = h('span', { class: 'ai-phase' })
  const secs = h('span', { class: 'ai-secs mono' })
  const draw = () => {
    const sec = Math.floor((Date.now() - started) / 1000)
    text.textContent = phase(sec) + '…'
    secs.textContent = t('{n}s', { n: sec })
  }
  draw()
  append(clear(statusEl), [h('span', { class: 'ai-dots' }, h('i'), h('i'), h('i')), text, secs])
  statusEl.classList.add('working')
  const id = setInterval(draw, 1000)
  return () => {
    clearInterval(id)
    statusEl.classList.remove('working')
  }
}

// The agents before the worker says which are installed (the AI table in worker/main.mjs)
const AI_AGENTS = [
  { id: 'claude', name: 'Claude Code', available: true },
  { id: 'codex', name: 'Codex', available: true },
  { id: 'opencode', name: 'OpenCode', available: true },
  { id: 'copilot', name: 'Copilot', available: true }
]
/** An agent in a picker: its name, or that it was not found */
const agentLabel = (a) => (a.available ? a.name : t('{name} (not found on PATH)', { name: a.name }))
/** Under an agent picker, when an agent was not found: what to do, and Refresh, which looks again. */
function agentNote(load) {
  const el = h('div', { class: 'dim ai-agent-note' })
  el.style.display = 'none'
  return {
    el,
    load: () => load(false),
    show(agents) {
      clear(el)
      const missing = agents.some((a) => !a.available)
      el.style.display = missing ? '' : 'none'
      if (missing)
        el.append(
          h('span', null, t('Not found on PATH: install it, or restart Orca if you installed it after Orca started.')),
          ' ',
          h('button', { type: 'button', class: 'btn sm', onClick: () => (modelOffers.clear(), load(true)) }, icon('refresh', 12), t('Refresh'))
        )
    }
  }
}
/** The worker's agent list, and the agent to start with: the chosen one, or when it is not installed the first that is. */
const agentChoice = (r, chosen = r.agent) => ({ agents: r.agents, agent: r.agents.some((a) => a.id === chosen && a.available) ? chosen : r.agents.find((a) => a.available)?.id || chosen })

// The worker checks a model ID again (worker/main.mjs MODEL_ID): plain characters only, never read as an option
const MODEL_ID = /^(?!-)[A-Za-z0-9._\-/:@]{1,100}$/
const modelOffers = new Map() // agent -> the worker's answer to ai.models, asked once while this page lives
/**
 * Model, beside an agent picker: the agent's own default first (no option on its command line), what the worker
 * offers for that agent, and Other…, where any model ID can be typed. Kept per agent, apart for reviews. A kept
 * model that the agent's list no longer has stays chosen, marked as not in the list.
 */
function modelPicker(review) {
  const OTHER = '\u0000other'
  let agent = ''
  let kept = {}
  let chosen = ''
  let offer = null // { models, listed } for this agent, once known
  const id = 'ai-model-' + (review ? 'r' : 'c') + Math.random().toString(36).slice(2, 8)
  const sel = h('select', { id, onChange: () => (sel.value === OTHER ? showOther() : choose(sel.value)) })
  const other = h('input', { type: 'text', class: 'ai-model-other', maxlength: 100, spellcheck: 'false', autocomplete: 'off', 'aria-label': t('Model ID'), placeholder: t('Model ID, e.g. {example}', { example: 'provider/model' }) })
  const err = h('div', { class: 'ai-error ai-model-error', role: 'alert' })
  other.style.display = 'none'
  const fill = () => {
    clear(sel)
    const list = offer?.models || []
    sel.append(h('option', { value: '' }, t('Agent default')))
    for (const m of list) sel.append(h('option', { value: m.id }, m.name && m.name !== m.id ? `${m.name} (${m.id})` : m.id))
    if (chosen && !list.some((m) => m.id === chosen)) sel.append(h('option', { value: chosen }, offer?.listed ? t('{model} (not in the list)', { model: chosen }) : chosen))
    sel.append(h('option', { value: OTHER }, t('Other…')))
    sel.value = chosen
  }
  const save = () => request('ai.settings', { agent, model: chosen, ...(review ? { review: true } : {}) }).catch(() => {})
  const choose = (m) => {
    chosen = m
    kept[agent] = m
    other.style.display = 'none'
    err.textContent = ''
    fill()
    save()
  }
  const showOther = () => {
    other.style.display = ''
    other.value = chosen
    other.focus()
  }
  const typed = () => {
    const v = other.value.trim()
    if (!v) return choose('')
    if (!MODEL_ID.test(v)) return (err.textContent = t('A model ID may hold only letters, digits and . _ - / : @, may not start with -, and has at most 100 characters'))
    choose(v)
  }
  other.addEventListener('change', typed)
  other.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') e.preventDefault(), typed(), sel.focus()
    if (e.key === 'Escape' && other.value.trim() === chosen) e.stopPropagation(), (other.style.display = 'none'), (err.textContent = ''), fill(), sel.focus()
  })
  return {
    el: h('div', { class: 'field grow ai-model' }, h('label', { for: id }, t('Model')), sel, other, err),
    /** The model to send: '' for the agent's default */
    value: () => chosen,
    /** Show the model kept for this agent, and ask once what it offers (it does not hold up the dialog). */
    setAgent(a, models) {
      if (models) kept = { ...(review ? models.review : models.commit) }
      agent = a
      chosen = kept[a] || ''
      offer = null
      other.style.display = 'none'
      err.textContent = ''
      fill()
      if (!modelOffers.has(a)) modelOffers.set(a, request('ai.models', { agent: a }, 20000).catch(() => (modelOffers.delete(a), null)))
      modelOffers.get(a).then((o) => o && agent === a && ((offer = o), fill()))
    },
    useDefault: () => choose('')
  }
}
/** A failed run in an AI dialog: the message, and for a model the agent refused, a button back to the default. */
const aiError = (e, model) =>
  e.modelRefused && model.value()
    ? h('div', { class: 'ai-error-wrap' }, h('span', { class: 'ai-error' }, icon('alert', 12), e.message), h('button', { type: 'button', class: 'btn sm', onClick: () => model.useDefault() }, t('Use the agent default')))
    : h('span', { class: 'ai-error' }, icon('alert', 12), e.message)

async function aiCommitModal({ staged, total, onUse, onCommit }) {
  closeOverlays()
  const prefs = store.get('aiPrefs', { instructions: '' })
  let agents = AI_AGENTS
  let agent = 'claude'
  let gen = 0 // bumps on each run so a cancelled run's answer is ignored
  let busy = false

  const model = modelPicker(false)
  const agentSel = h('select', { onChange: () => (request('ai.settings', { agent: agentSel.value }).catch(() => {}), model.setAgent(agentSel.value)) })
  const fillAgents = () => {
    clear(agentSel)
    for (const a of agents) agentSel.append(h('option', { value: a.id, selected: a.id === agent, disabled: !a.available }, agentLabel(a)))
    note.show(agents)
  }
  const note = agentNote((fresh) =>
    request('ai.settings', fresh ? { fresh: true } : {}, 20000)
      .then((r) => {
        ;({ agents, agent } = agentChoice(r))
        fillAgents()
        model.setAgent(agentSel.value, r.models)
      })
      .catch(() => {})
  )
  fillAgents()
  note.load()

  const scopeSel = h(
    'select',
    null,
    h('option', { value: 'auto', selected: true }, staged ? (staged > 1 ? t('Staged changes ({n} files)', { n: staged }) : t('Staged changes ({n} file)', { n: staged })) : total > 1 ? t('All changes ({n} files)', { n: total }) : t('All changes ({n} file)', { n: total })),
    staged && staged < total ? h('option', { value: 'all' }, t('All changes ({n} files)', { n: total })) : null
  )
  const instructions = h('textarea', { rows: 2, placeholder: t('Optional, e.g. "Use Conventional Commits", "Write in Thai", "Mention the ticket ID"') }, prefs.instructions || '')
  instructions.value = prefs.instructions || ''
  const result = h('textarea', { class: 'ai-result', rows: 6, placeholder: t('The generated message appears here. You can edit it before using it.') })
  const status = h('div', { class: 'ai-status' })
  const genBtn = h('button', { type: 'button', class: 'btn sm ai-gen', onClick: () => generate() }, icon('wand', 13), t('Generate'))
  const commitBtn = h('button', { type: 'button', class: 'btn primary', disabled: true, onClick: () => finish(onCommit) }, icon('check', 13), t('Commit'))

  let stopTick = () => {}
  const setBusy2 = (on, text) => {
    busy = on
    result.classList.toggle('generating', on)
    result.readOnly = on
    stopTick()
    if (on) stopTick = aiTicker(status, agents.find((a) => a.id === agentSel.value)?.name || 'AI', 'your changes')
    else append(clear(status), [text || ''])
    append(clear(genBtn), [on ? [icon('x', 13), t('Stop')] : [icon(result.value.trim() ? 'refresh' : 'wand', 13), result.value.trim() ? t('Regenerate') : t('Generate')]])
    genBtn.className = `btn sm ai-gen ${on ? 'stop' : ''}`
    const has = !on && !!result.value.trim()
    commitBtn.disabled = !has
  }
  result.addEventListener('input', () => setBusy2(false))

  async function generate() {
    if (busy) {
      gen++
      return setBusy2(false, t('Stopped.'))
    }
    const my = ++gen
    store.set('aiPrefs', { instructions: instructions.value })
    const name = agents.find((a) => a.id === agentSel.value)?.name || 'AI'
    setBusy2(true, t('{name} is reading your changes…', { name }))
    const started = Date.now()
    try {
      const msg = await request('ai.commitMessage', { repo: state.repo, agent: agentSel.value, model: model.value(), instructions: instructions.value, scope: scopeSel.value }, 115000)
      if (my !== gen) return
      result.value = msg
      setBusy2(false, t('Generated by {name} in {secs}s. Review and edit before committing.', { name, secs: ((Date.now() - started) / 1000).toFixed(1) }))
      result.focus()
    } catch (e) {
      if (my !== gen) return
      setBusy2(false, '')
      clear(status).append(aiError(e, model))
    }
  }
  function finish(cb) {
    const msg = result.value.trim()
    if (!msg) return
    close(false)
    cb(msg)
  }
  const close = (keep = true) => {
    gen++
    // a generated (or edited) message goes into the commit box instead of being thrown away
    const msg = keep && !busy ? result.value.trim() : ''
    if (msg && onUse) onUse(msg)
    overlay.remove()
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e) => {
    if (!isTopOverlay(overlay)) return
    if (e.key === 'Escape' && !busy) close()
    // Ctrl+Enter commits a ready message, or starts a run; it never stops one in flight.
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !busy) result.value.trim() ? finish(onCommit) : generate()
  }

  const box = h(
    'div',
    { class: 'dialog ai-dialog', role: 'dialog', 'aria-label': t('Generate commit message') },
    h('div', { class: 'ai-title' }, h('div', null, h('h3', null, t('Generate commit message')), h('p', null, t('An AI agent reads your diff and drafts a message. Nothing is committed until you choose.')))),
    h('div', { class: 'ai-row' }, h('div', { class: 'field grow' }, h('label', null, t('Agent')), agentSel, note.el), model.el, h('div', { class: 'field grow' }, h('label', null, t('Changes')), scopeSel)),
    h('div', { class: 'field' }, h('label', null, t('Instructions')), instructions),
    h('div', { class: 'field' }, h('div', { class: 'ai-msg-head' }, h('label', null, t('Message')), genBtn), aiWrap(result)),
    status,
    h('div', { class: 'buttons' }, h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn', title: t('A generated message stays in the commit box'), onClick: () => close() }, t('Close')), commitBtn)
  )
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && !busy && close() }, box)
  mountOverlay(overlay, () => close())
  document.addEventListener('keydown', onKey)
  status.textContent = t('Choose the agent, add instructions if you like, then press Generate.')
  genBtn.focus() // pick the agent and instructions first; Generate (or Ctrl+Enter) starts it
}


/**
 * "Review with AI" beside every "Merge request" in a menu: the same directions, each reviewing that
 * branch against the one it would merge into, before anyone else sees it.
 */
function withAiReview(mr) {
  if (!mr) return [null]
  const ai = {
    label: t('Review with AI'),
    icon: 'sparkle',
    cls: 'ai-item',
    items: mr.items.map((x) => ({ label: x.label, full: t('Review with AI: {source} → {target}', { source: x.dir[0], target: x.dir[1] }), icon: 'sparkle', cls: 'ai-item', onClick: () => localReviewModal({ source: x.dir[0], target: x.dir[1] }) }))
  }
  return [mr, ai]
}

/** Markdown of a review whose `path:line` references open that file (in Orca's editor). */
function reviewBody(md) {
  const el = mdRender(md)
  for (const code of el.querySelectorAll('code')) {
    const m = code.textContent.trim().match(/^([\w@./\\-]+\.[\w]+):(\d+)(?:-\d+)?$/)
    if (!m) continue
    const a = h('button', { class: 'linkish mono review-ref', title: t('Open {file} (line {line})', { file: m[1], line: m[2] }), onClick: () => request('file.open', { repo: state.repo, file: m[1], line: +m[2] }).catch((e) => toast(e.message, 'error')) }, code.textContent)
    code.replaceWith(a)
  }
  return el
}

/**
 * AI review on this machine: a branch before its merge request ({ source, target }), or the staged
 * changes before a commit ({ staged: true }). Ends with the next step: create the merge request, or
 * back to committing.
 */
async function localReviewModal({ source, target, staged = false, onNext } = {}) {
  closeOverlays('.menu')
  const prefs = store.get('aiReviewPrefs', { instructions: '' })
  let agents = AI_AGENTS
  let agent = 'claude'
  let gen = 0
  let busy = false
  const what = staged ? t('staged changes') : `${source || state.status?.branch || t('this branch')} → ${target}`
  const model = modelPicker(true)
  const agentSel = h('select', { onChange: () => (request('ai.settings', { agent: agentSel.value, review: true }).catch(() => {}), model.setAgent(agentSel.value)) })
  const fillAgents = () => {
    clear(agentSel)
    for (const a of agents) agentSel.append(h('option', { value: a.id, selected: a.id === agent, disabled: !a.available }, agentLabel(a)))
    note.show(agents)
  }
  const note = agentNote((fresh) =>
    request('ai.settings', fresh ? { fresh: true } : {}, 20000)
      .then((r) => (({ agents, agent } = agentChoice(r, r.reviewAgent)), fillAgents(), model.setAgent(agentSel.value, r.models)))
      .catch(() => {})
  )
  fillAgents()
  note.load()
  const instructions = h('textarea', { rows: 2, placeholder: t('Optional, e.g. "Write in Thai", "Focus on security", "We use React Query"') })
  instructions.value = prefs.instructions || ''
  const out = h('div', { class: 'local-review-out' }, h('div', { class: 'dim local-review-empty' }, icon('sparkle', 14), t('The review of {what} appears here. Nothing is posted anywhere.', { what })))
  const status = h('div', { class: 'ai-status' })
  const verdictEl = h('span', { class: 'pill' })
  const genBtn = h('button', { type: 'button', class: 'btn sm ai-gen ai-review-btn', onClick: () => generate() })
  // the next step: from a menu, create the merge request; from the merge request (or Commit) window, back to it
  const nextBtn = h('button', { type: 'button', class: 'btn', disabled: true, onClick: () => (close(), onNext ? onNext() : mergeRequestDialog(target, source)) }, icon(staged ? 'commit' : 'pr', 13), staged ? t('Back to commit') : onNext ? t('Back to the merge request') : t('Create merge request'))
  let has = false
  let stopTick = () => {}
  const sync = (on, text, verdict) => {
    busy = on
    stopTick()
    if (on) stopTick = aiTicker(status, agents.find((a) => a.id === agentSel.value)?.name || 'AI', what)
    else append(clear(status), [text || ''])
    append(clear(genBtn), [on ? [icon('x', 13), t('Stop')] : [icon(has ? 'refresh' : 'sparkle', 13), has ? t('Review again') : t('Start review')]])
    genBtn.className = `btn sm ai-gen ${on ? 'stop' : 'ai-review-btn'}`
    nextBtn.disabled = on || !has
    nextBtn.classList.toggle('primary', !on && has && verdict !== 'fix')
    if (verdict) {
      verdictEl.className = `pill local-verdict v-${verdict}`
      verdictEl.textContent = { ready: t('Ready for review'), fix: t('Fix first'), notes: t('OK, with notes') }[verdict]
    }
  }
  async function generate() {
    if (busy) {
      gen++
      return sync(false, t('Stopped.'))
    }
    const my = ++gen
    store.set('aiReviewPrefs', { instructions: instructions.value })
    const name = agents.find((a) => a.id === agentSel.value)?.name || 'AI'
    sync(true, t('{name} is reading {what}…', { name, what }))
    out.classList.add('generating')
    const started = Date.now()
    try {
      const r = await request('ai.reviewLocal', { repo: state.repo, source, target, staged, agent: agentSel.value, model: model.value(), instructions: instructions.value }, 178000)
      if (my !== gen) return
      has = true
      clear(out).append(reviewBody(r.review))
      const leftFiles = r.left?.length ? r.left.slice(0, 5).join(', ') + (r.left.length > 5 ? '…' : '') : ''
      const note = r.left?.length ? ' ' + (r.left.length > 1 ? t('{n} big files were left out: {files}.', { n: r.left.length, files: leftFiles }) : t('{n} big file was left out: {files}.', { n: r.left.length, files: leftFiles })) : ''
      const secs = ((Date.now() - started) / 1000).toFixed(1)
      sync(false, (r.files === 1 ? t('Reviewed {n} file with {name} in {secs}s.', { n: r.files, name, secs }) : t('Reviewed {n} files with {name} in {secs}s.', { n: r.files, name, secs })) + note + ' ' + t('Click a file:line to open it.'), r.verdict)
    } catch (e) {
      if (my !== gen) return
      sync(false, '')
      clear(status).append(aiError(e, model))
    } finally {
      out.classList.remove('generating')
    }
  }
  const close = () => {
    gen++
    stopTick()
    overlay.remove()
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e) => e.key === 'Escape' && isTopOverlay(overlay) && close() // round 9: also while it runs (its answer is then dropped)
  const box = h(
    'div',
    { class: 'dialog ai-dialog local-review-dialog', role: 'dialog' },
    h('div', { class: 'ai-title' }, h('div', null, h('h3', null, staged ? t('Review your changes with AI') : t('Review with AI before the merge request')), h('p', null, staged ? t('Before you commit: the staged changes, or every change when nothing is staged') : t('{source} → {target}: the changes the merge request will show', { source: source || state.status?.branch, target })))),
    h('div', { class: 'ai-row' }, h('div', { class: 'field grow' }, h('label', null, t('Agent')), agentSel, note.el), model.el),
    h('div', { class: 'field' }, h('label', null, t('Instructions')), instructions),
    h('div', { class: 'field' }, h('div', { class: 'ai-msg-head' }, h('label', { class: 'row' }, t('Review'), verdictEl), genBtn), out),
    status,
    h('div', { class: 'buttons' }, h('span', { class: 'grow dim local-review-note', title: t('Runs on this machine with your AI CLI. Nothing is posted to GitHub or GitLab.') }, t('Nothing is posted')), h('button', { type: 'button', class: 'btn', onClick: () => close() }, t('Close')), nextBtn)
  )
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && close() }, box)
  mountOverlay(overlay, close)
  document.addEventListener('keydown', onKey)
  sync(false, '')
  generate() // start at once: opening it is asking for it
}

/* =========================================================================
   Merge requests: one button pushes the branch and opens the MR/PR
   ========================================================================= */
/** A branch name short enough for a menu line: the middle gives way, both ends stay readable. */
const nm = (b, max = 30) => ((b = /^[0-9a-f]{40}$/i.test(b) ? b.slice(0, 7) : b), b.length > max ? b.slice(0, Math.ceil(max / 2) - 1) + '…' + b.slice(-Math.floor(max / 2) + 1) : b)
/** Merge in menus, always written source → target, the way git and GitLab say it. */
const mergeLabel = (src, dst) => t('Merge {source} → {target}…', { source: nm(src), target: nm(dst) })
/** Merge request with another branch, in either direction, each written source → target. */
function mrBoth(ref, cur) {
  const other = ref && plainName(ref)
  if (!cur || !other || other === cur) return null
  return {
    label: t('Merge request'),
    icon: 'pr',
    cls: 'mr-item',
    items: [
      { label: `${nm(cur)} → ${nm(other)}…`, full: t('Merge request: {source} → {target}', { source: cur, target: other }), icon: 'pr', cls: 'mr-item', dir: [cur, other], onClick: () => mergeRequestDialog(other) },
      { label: `${nm(other)} → ${nm(cur)}…`, full: t('Merge request: {source} → {target}', { source: other, target: cur }), icon: 'pr', cls: 'mr-item', dir: [other, cur], onClick: () => mergeRequestDialog(cur, other) }
    ]
  }
}
/** Top-level "Merge request" for a commit: between the current branch and the branches at it. */
function mrItem(local, remote, cur) {
  if (!cur) return null
  const targets = [...new Set([...local.map(plainName), ...remote.filter((r) => !r.endsWith('/HEAD')).map(remoteBranch)])].filter((b) => b !== cur)
  if (!targets.length) return null
  if (targets.length === 1) return mrBoth(targets[0], cur)
  return { label: t('Merge request'), icon: 'pr', cls: 'mr-item', items: targets.flatMap((b) => [{ label: `${nm(cur)} → ${nm(b)}…`, full: t('Merge request: {source} → {target}', { source: cur, target: b }), icon: 'pr', cls: 'mr-item', dir: [cur, b], onClick: () => mergeRequestDialog(b) }, { label: `${nm(b)} → ${nm(cur)}…`, full: t('Merge request: {source} → {target}', { source: b, target: cur }), icon: 'pr', cls: 'mr-item', dir: [b, cur], onClick: () => mergeRequestDialog(cur, b) }]) }
}
/**
 * Pick people (assignees, reviewers): chips plus a search box with a list of the project's members.
 * `value()` gives [{ id, username }].
 */
function peoplePicker(placeholder, { me, meLabel = t('Assign to me'), inline = false } = {}) {
  let people = []
  let chosen = []
  let single = false
  let open = false
  let active = 0
  const chips = h('div', { class: 'pp-chips' })
  const input = h('input', { type: 'text', class: 'pp-input', placeholder, autocomplete: 'off', spellcheck: 'false' })
  const list = h('div', { class: 'pp-list hidden', role: 'listbox' })
  const meBtn = h('button', { type: 'button', class: 'link-btn pp-me hidden', onClick: () => me && add(me) }, meLabel)
  const el = h('div', { class: 'pp' }, h('div', { class: 'pp-box', onMousedown: (e) => e.target !== input && (e.preventDefault(), input.focus()) }, chips, input), list)
  const matches = () => {
    const q = input.value.trim().toLowerCase()
    return people.filter((p) => !chosen.some((c) => c.id === p.id) && (!q || p.username.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))).slice(0, 30)
  }
  // plugin pages have no network, so avatar images cannot load: initials instead
  const avatar = (p) => h('span', { class: 'pp-av pp-initial' }, (p.name || p.username || '?')[0].toUpperCase())
  function drawChips() {
    clear(chips)
    for (const c of chosen) chips.append(h('span', { class: 'pp-chip', title: `@${c.username}` }, avatar(c), h('span', null, c.name || c.username), h('button', { type: 'button', class: 'pp-x', title: t('Remove {name}', { name: c.username }), onClick: () => remove(c) }, '×')))
    meBtn.classList.toggle('hidden', !me || chosen.some((c) => c.id === me.id))
  }
  function drawList() {
    const m = matches()
    active = Math.min(active, Math.max(0, m.length - 1))
    clear(list)
    if (!people.length) list.append(h('div', { class: 'pp-empty dim' }, t('No members found')))
    else if (!m.length) list.append(h('div', { class: 'pp-empty dim' }, t('Nothing matches')))
    m.forEach((p, i) =>
      list.append(
        h('div', { class: `pp-item ${i === active ? 'on' : ''}`, role: 'option', onMousedown: (e) => (e.preventDefault(), add(p)) }, avatar(p), h('span', { class: 'pp-name' }, p.name), h('span', { class: 'dim mono' }, `@${p.username}`))
      )
    )
    list.classList.toggle('hidden', !open)
  }
  function add(p) {
    if (single) chosen = [p]
    else if (!chosen.some((c) => c.id === p.id)) chosen.push(p)
    const searched = input.value !== ''
    input.value = ''
    drawChips()
    drawList()
    // a caller that searches on the server reloads the whole list for the now empty box
    if (searched) input.dispatchEvent(new Event('input'))
  }
  function remove(p) {
    chosen = chosen.filter((c) => c.id !== p.id)
    drawChips()
    drawList()
  }
  input.addEventListener('focus', () => ((open = true), drawList()))
  if (!inline) input.addEventListener('blur', () => ((open = false), drawList()))
  input.addEventListener('input', () => ((active = 0), (open = true), drawList()))
  input.addEventListener('keydown', (e) => {
    const m = matches()
    if (e.key === 'ArrowDown') (e.preventDefault(), (active = Math.min(active + 1, m.length - 1)), drawList())
    else if (e.key === 'ArrowUp') (e.preventDefault(), (active = Math.max(active - 1, 0)), drawList())
    else if (e.key === 'Enter' && open && m[active]) (e.preventDefault(), add(m[active]))
    else if (e.key === 'Backspace' && !input.value && chosen.length) remove(chosen[chosen.length - 1])
    else if (e.key === 'Escape' && open && !inline) (e.stopPropagation(), (open = false), drawList())
  })
  drawChips()
  return {
    el,
    meBtn,
    setPeople(list2, me2, onlyOne = false) {
      single = onlyOne
      people = list2 || []
      me = me2 || me
      chosen = chosen.map((c) => people.find((p) => p.id === c.id) || c)
      drawChips()
      drawList()
    },
    set(list2) {
      chosen = (list2 || []).slice()
      drawChips()
    },
    value: () => chosen.map((c) => ({ id: c.id, username: c.username, name: c.name, avatar: c.avatar })),
    focusInput: () => input.focus()
  }
}

/**
 * The create dialog. From the branch row's button (`fromButton`) it starts on the default branch and
 * always opens: an empty pair or an unknown default is shown in the dialog, never flipped or refused.
 * Every other entry point flips once or says there is nothing to merge, as it always did.
 */
async function mergeRequestDialog(target, source, swapped, { fromButton = false } = {}) {
  closeOverlays()
  const repo = state.repo
  const choice = lastChoice
  const generation = repoGeneration
  let info
  setProgress(1)
  try {
    info = await request('mr.info', { repo, target, source, ...(fromButton && !target ? { defaultTarget: true } : {}) }, 30000)
  } catch (e) {
    return toast(e.message, 'error')
  } finally {
    setProgress(-1)
  }
  // A newer choice may still be resolving, or focus may have left and returned.
  if (choice !== lastChoice || generation !== repoGeneration) return
  if ((info.remoteSource || info.source) === info.target) return toast(t('You are on {branch}. Check out the branch you want to merge, then try again.', { branch: info.target }), 'error')
  if (!fromButton) {
    // Nothing to merge this way but commits the other way: the person meant the reverse (e.g. on main,
    // right-clicking a feature branch). Flip once, and say so.
    if (!info.commits.length && info.reverse > 0 && !swapped) {
      toast(t('{source} has nothing new for {target}, so this is {target} → {source} instead.', { source: info.source, target: info.target }), 'ok', 5000)
      return mergeRequestDialog(info.source, info.target, true)
    }
    // round 9k: from Commands (no branch named) the checked-out branch against HEAD has nothing either way: ask for
    // the repository's default target instead, as the Create MR button does
    if (!info.commits.length && !info.reverse && target === undefined && source === undefined && !swapped) return mergeRequestDialog(undefined, undefined, true, { fromButton: true })
    if (!info.commits.length) return toast(t('{source} and {target} have the same commits: there is nothing to merge.', { source: info.source, target: info.target }), 'error')
  }
  const isGh = info.kind === 'github'
  const isBb = info.kind === 'bitbucket' // pull requests; reviewers only (no assignees), no squash when it is opened
  const noun = isGh || isBb ? t('pull request') : t('merge request')
  const service = isGh ? 'GitHub' : isBb ? 'Bitbucket' : info.host
  const humanize = (b) => b.replace(/^[\w-]+\//, '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase())

  const defaultsOf = (i) => ({ title: i.defaults?.title ?? (i.commits.length === 1 ? i.commits[0] : humanize(i.source)), body: i.defaults?.body ?? i.commits.map((c) => `- ${c}`).join('\n') })
  const title = h('input', { type: 'text', class: 'mr-title' })
  const body = h('textarea', { rows: 8, placeholder: t('What changed and why') })
  ;({ title: title.value, body: body.value } = defaultsOf(info))
  const filled = { title: title.value, body: body.value } // the defaults last put in the fields: a field that differs was edited
  const draft = h('input', { type: 'checkbox' })
  draft.checked = !!info.defaults?.draft
  // People and merge options, as on the service's own form. Members load in the background.
  const peopleKey = `mrPeople:${info.host}/${info.path || ''}`
  const remembered = store.get(peopleKey, null)
  const assignees = peoplePicker(t('Search…'))
  const reviewers = peoplePicker(t('Search…'), { meLabel: t('Add me') })
  if (remembered?.reviewers) reviewers.set(remembered.reviewers)
  const removeSource = h('input', { type: 'checkbox' })
  removeSource.checked = !isBb // GitLab's default for a new merge request (Bitbucket's is off)
  const squash = h('input', { type: 'checkbox' })
  const peopleNote = h('div', { class: 'dim pp-note' }, h('span', { class: 'spinner' }), t('Loading members…'))
  const gitlabOpts = isBb
    ? h('div', { class: 'mr-opts' }, h('label', { class: 'check' }, removeSource, t('Close source branch after the pull request is merged')))
    : !isGh && h('div', { class: 'mr-opts' }, h('label', { class: 'check' }, removeSource, t('Delete source branch when merge request is accepted')), h('label', { class: 'check' }, squash, t('Squash commits when merge request is accepted')))
  request('mr.people', { repo, query: '' }, 30000).then(
    (r) => {
      peopleNote.remove()
      if (!r.via) {
        const msg = h('div', { class: 'dim pp-note' }, t('Sign in to {cli} or Git to pick people here, or choose them on the web page with Open link', { cli: info.tools.cli }))
        // round 9v: the hint is for both fields, so it stands above the two of them (under Assignees it pushed that
        // field below Reviewers)
        const box = reviewers.el.closest('.mr-people')
        if (box) box.prepend(msg)
        else assignees.el.before(msg)
        return
      }
      assignees.setPeople(r.people, r.me)
      reviewers.setPeople(r.people, r.me)
      // Bitbucket adds the repository's default reviewers only on its own form: here they come picked
      if (isBb && r.defaults?.reviewers?.length && !remembered?.reviewers?.length) reviewers.set(r.defaults.reviewers)
      // nobody is picked for you: "Assign to me" stays one click away
      if (!isGh && r.defaults) {
        if (typeof r.defaults.removeSource === 'boolean') removeSource.checked = r.defaults.removeSource // the project's setting
        squash.checked = !!r.defaults.squash
        squash.disabled = !!r.defaults.squashLocked
      }
    },
    (e) => ((peopleNote.textContent = t('Could not load members: {error}', { error: e.message })), null)
  )
  const note = h('div', { class: 'mr-status' })
  const linkBtn = h('button', { type: 'button', class: 'btn' })
  const createBtn = h('button', { type: 'button', class: 'btn primary' })

  // a pair with a target and something to merge can be created (not while another pair loads)
  const hasPair = () => !busy && !loadingPair && !!info.target && info.commits.length > 0
  const drawButtons = () => {
    clear(linkBtn).append(icon('open', 13), t('Open link'))
    linkBtn.title = t('Push, then open {service} with this filled in; press Create there. Nothing to install.', { service })
    const can = !!info.tools.via
    clear(createBtn).append(icon('merge', 13), can ? t('Create now') : t('Set up & create'))
    createBtn.title = can ? t('Push and create the {noun} on {service} right here', { noun, service }) : t('Needs {cli}, set up once', { cli: info.tools.cli })
    linkBtn.disabled = createBtn.disabled = !hasPair()
    clear(note)
    if (!can && info.tools.http) note.append(httpNotice(info.tools.http, () => ((info.tools.via = 'git'), delete info.tools.http, drawButtons())))
    if (can)
      note.append(
        icon('check', 13),
        h('span', null, h('b', { class: 'btn-name' }, t('Create now')), ' ', info.tools.via === 'git' ? t('makes the {noun} on {service} directly, with the login Git already uses.', { noun, service }) : t('makes the {noun} on {service} directly with {cli}.', { noun, service, cli: info.tools.cli }), ' ', h('b', { class: 'btn-name' }, t('Open link')), ' ', t('opens it in your browser instead.'))
      )
    else
      note.append(
        icon('open', 13),
        h(
          'div',
          { class: 'grow' },
          h('div', null, h('b', { class: 'btn-name' }, t('Open link')), ' ', t('works right away: {service} opens with this filled in, press Create there.', { service })),
          h('div', { class: 'dim' }, h('b', { class: 'btn-name' }, t('Create now')), ' ', isBb ? t('needs your Bitbucket user name and an API token saved in Git. Set it up once:') : info.tools.installed ? t('needs {cli} signed in. Set it up once:', { cli: info.tools.cli }) : t('needs {cli}. Set it up once:', { cli: info.tools.cli })),
          h(
            'div',
            { class: 'mr-steps' },
            isBb && h('button', { type: 'button', class: 'btn sm', onClick: () => openLink('https://id.atlassian.com/manage-profile/security/api-tokens') }, icon('open', 12), t('Create an API token')),
            !info.tools.installed && info.tools.canInstall && h('button', { type: 'button', class: 'btn sm', onClick: () => setup(isGh ? 'gh-install' : 'glab-install') }, icon('download', 12), t('1. Install {cli}', { cli: info.tools.cli })),
            (() => { const w = isBb ? t('Save it in Git') : info.tools.installed ? t('Sign in to {service}', { service }) : t('2. Sign in to {service}', { service }); return h('button', { type: 'button', class: 'btn sm mr-step-login', title: w, disabled: !info.tools.installed, onClick: () => setup(isGh ? 'gh-login' : isBb ? 'bb-login' : 'glab-login') }, icon('user', 12), h('span', { class: 'ellipsis' }, w)) })(),
            h('button', { type: 'button', class: 'btn sm', disabled: busy, onClick: recheck }, icon('refresh', 12), t('Check again'))
          )
        )
      )
  }
  async function setup(step) {
    try {
      const r = await request('mr.setup', { repo, step }, 30000)
      toast(r.ran ? t('Running in a new terminal: {command}\nFollow it there, then press "Check again".', { command: r.command }) : t('Run this in a terminal, then press "Check again":\n{command}', { command: r.command }), 'ok', 10000)
    } catch (e) {
      toast(e.message, 'error')
    }
  }
  async function recheck() {
    if ((await loadPair(info.target ? { target: info.target } : { defaultTarget: true })) && info.tools.via) toast(info.tools.via === 'git' ? t('Your Git login is ready: Create now makes it in one click.') : t('{cli} is ready: Create now makes it in one click.', { cli: info.tools.cli }))
  }

  let closed = false
  let busy = false // creating: Escape and the backdrop do nothing
  let sent = false // finished: nothing left to lose
  const original = { title: title.value, body: body.value }
  const close = () => {
    closed = true
    if (overlay.contains(document.activeElement)) document.activeElement.blur() // removing a focused field fires no blur: its open list would stay
    overlay.remove()
    document.removeEventListener('keydown', onKey)
  }
  // Escape / backdrop: ignored while creating; asks first when the title or description were edited.
  const softClose = async () => {
    if (busy) return
    if (!sent && (title.value !== original.title || body.value !== original.body)) {
      if (!(await confirmBox(t('Discard this {noun}?', { noun }), t('The title and description you edited are lost.'), t('Discard'), true))) return
    }
    close()
  }
  const onKey = (e) => e.key === 'Escape' && isTopOverlay(overlay) && (e.preventDefault(), softClose())
  // a created (or existing) one opens here, in its detail sheet, when the branch row's lookup lists it;
  // else, and for the web page that still waits for Create, the link opens in the browser
  const openCreated = async (url) => {
    close()
    const same = (u) => String(u || '').replace(/\/+$/, '') === url.replace(/\/+$/, '')
    // only while the panel still shows this repository: the sheet works on the open one
    const listed = () => state.repo === repo && state.branchMr.key === branchMrKey() && (state.branchMr.answer?.items || []).find((i) => same(i.url))
    let it = listed() // the lookup after the create usually has it
    if (!it && state.repo === repo) (await loadBranchMr({ force: true }), (it = listed()))
    return it ? openBranchMr(it) : openLink(url)
  }
  const finished = (headline, url, sub, openLabel, inPanel = false) => {
    sent = true
    clear(form).append(
      h('div', { class: 'mr-done' }, icon('check', 22), h('div', null, h('div', { class: 'mr-done-title' }, headline), sub && h('div', { class: 'dim' }, sub))),
      h(
        'div',
        { class: 'buttons' },
        h('button', { type: 'button', class: 'btn', onClick: () => copy(url) }, icon('copy', 13), t('Copy link')),
        h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn', onClick: close }, t('Close')),
        h('button', { type: 'button', class: 'btn primary', onClick: () => (inPanel ? openCreated(url) : openLink(url)) }, icon(inPanel ? 'merge' : 'open', 13), openLabel)
      )
    )
    form.querySelector('.btn.primary')?.focus() // the button that had the focus is gone: keep it in the dialog
  }
  async function submit(web) {
    if (busy) return // one create at a time
    if (!web && !info.tools.via) {
      // first time: set the CLI up (or just sign in) in a terminal; "Check again" enables one click
      return setup(isBb ? 'bb-login' : info.tools.installed ? (isGh ? 'gh-login' : 'glab-login') : isGh ? 'gh-install' : 'glab-install')
    }
    if (!web && !title.value.trim()) return title.focus()
    const btn = web ? linkBtn : createBtn
    const sent_ = { source: info.source, target: info.target, remote: info.remote } // what is created, whatever the dialog shows after
    busy = true
    targetInput.disabled = true
    setPair(info)
    clear(btn).append(h('span', { class: 'spinner' }), info.needsPush ? t('Pushing…') : web ? t('Opening…') : t('Creating…'))
    let fallback = false
    try {
      const who = isBb ? { reviewers: reviewers.value(), removeSource: removeSource.checked } : { assignees: assignees.value(), reviewers: reviewers.value(), ...(!isGh ? { removeSource: removeSource.checked, squash: squash.checked } : {}) }
      store.set(peopleKey, { reviewers: who.reviewers, assignMe: (who.assignees || []).length > 0 })
      const r = await request('mr.create', { repo, target: sent_.target, source: sent_.source, title: title.value, body: body.value, draft: draft.checked, web, ...who }, 120000)
      if (r.warning) toast(r.warning, 'error', 8000)
      const pushed = r.pushed ? t('{branch} pushed to {remote}.', { branch: sent_.source, remote: sent_.remote }) + ' ' : ''
      if (web && r.opened) {
        close()
        toast(pushed + t('{service} is open in your browser: check the {noun} and press Create.', { service, noun }), 'ok', 6000)
      } else if (web) finished(t('Ready on {service}', { service }), r.url, pushed + t('Open the page and press Create.'), t('Open {service}', { service }))
      else if (r.created) finished(isGh ? t('Pull request created') : t('Merge request created'), r.url, `${pushed}${sent_.source} → ${sent_.target}`, t('Open {noun}', { noun }), true)
      else finished(t('A {noun} for {branch} already exists', { noun, branch: sent_.source }), r.url, pushed, t('Open {noun}', { noun }), true)
      invalidateHistory()
      refreshAll()
      loadBranchMr({ force: true })
    } catch (e) {
      busy = false
      targetInput.disabled = aiWriting
      setPair(info)
      if (!web && (e?.data?.kind === 'git-login-denied' || /git login/i.test(e.english || e.message))) {
        // the saved Git login may push but not create merge requests: fall back to the web page
        toast(e.message + ' ' + t('Opening {service} in your browser instead.', { service }), 'error', 7000)
        fallback = true // started after the finally below, so it is not unlocked under the web create
      } else toast(e.message, 'error')
    } finally {
      busy = false
      targetInput.disabled = aiWriting
    }
    if (fallback) return submit(true)
  }
  linkBtn.addEventListener('click', () => submit(true))
  createBtn.addEventListener('click', () => submit(false))

  // the target: a field with the remote's branches to choose from (the source is never one of them)
  const targetItems = []
  const targetInput = h('input', { type: 'text', class: 'mr-target', 'aria-label': t('Merge into'), placeholder: t('Choose a branch'), autocomplete: 'off', spellcheck: false })
  const targetBox = combo(targetInput, targetItems, { empty: t('No branch by that name on the remote'), allOnFocus: true, showEmpty: true })
  let requested = null // the target being loaded
  /** A target was chosen (or typed in full): load it; the loaded one cancels a pending request. */
  function pickTarget(name) {
    if (busy || closed || aiWriting) return void (targetInput.value = info.target || '')
    if (name === info.target) {
      if (loadingPair) (pairSeq++, (loadingPair = false), setPair(info))
      return
    }
    if (loadingPair && name === requested) return
    choose(name)
  }
  targetInput.addEventListener('input', (e) => !e.isTrusted && pickTarget(targetInput.value))
  // a branch typed in full is chosen on Enter or when the field is left; other text goes back to the target
  const typedChoice = () => targetItems.some((i) => i.value === targetInput.value.trim()) && targetInput.value.trim()
  targetInput.addEventListener('keydown', (e) => e.key === 'Enter' && typedChoice() && (e.preventDefault(), pickTarget(typedChoice())))
  targetInput.addEventListener('blur', () => {
    if (closed) return
    const typed = typedChoice()
    if (typed) pickTarget(typed)
    else targetInput.value = (loadingPair ? requested : info.target) || ''
  })
  const swapTitle = () => (info.reverse > 0 ? (info.reverse > 1 ? t('Swap: {target} → {source} ({n} commits)', { target: info.target, source: info.source, n: info.reverse }) : t('Swap: {target} → {source} ({n} commit)', { target: info.target, source: info.source, n: info.reverse })) : t("Can't swap: {target} has nothing that {source} lacks", { target: info.target, source: info.source }))
  const swapBtn = !fromButton && h('button', { type: 'button', class: 'icon-btn', onClick: () => info.reverse > 0 && !busy && (close(), mergeRequestDialog(info.source, info.target, true)) }, icon('swap', 14))
  const pairNote = h('div', { class: 'mr-note mr-pair-note', role: 'status' })
  /** Draws what depends on the pair: the target, the notice, and what may be pressed. */
  function setPair(next) {
    info = next
    targetInput.value = info.target || ''
    targetItems.splice(0, targetItems.length, ...(info.targets || []).map((value) => ({ value })))
    clear(pairNote)
    const msg = !info.target ? t('Choose the branch to merge into.') : info.commits.length ? '' : t('{source} has nothing to merge into {target}.', { source: info.source, target: info.target })
    if (msg) pairNote.append(icon('alert', 12), msg)
    pairNote.hidden = !msg
    drawButtons()
    for (const b of form.querySelectorAll('.ai-write-btn, .ai-review-btn')) b.disabled = !info.target || loadingPair || (aiWriting && b.classList.contains('ai-write-btn'))
    swapBtn && Object.assign(swapBtn, { disabled: loadingPair || busy || !(info.reverse > 0), title: swapTitle() })
  }
  let aiWriting = false
  /**
   * Ask for another pair (a target chosen, or "Check again"). Only the newest request counts: an older
   * answer, or one that fails after a newer one was asked, changes nothing. Returns the pair, or null.
   */
  let pairSeq = 0
  let loadingPair = false
  async function loadPair(query) {
    if (busy) return null
    const mine = ++pairSeq
    loadingPair = true
    requested = query.target || null
    setPair(info) // buttons off until the answer is in
    if (query.target) targetInput.value = query.target
    let next = null
    try {
      next = await request('mr.info', { repo, source: info.source, ...query }, 30000)
    } catch (e) {
      if (mine === pairSeq) toast(e.message, 'error')
    }
    if (mine !== pairSeq) return null
    loadingPair = false
    if (!next) return setPair(info), null
    // what the person has not changed follows the pair; their own text stays
    const was = { title: title.value !== filled.title, body: body.value !== filled.body }
    setPair(next)
    const d = defaultsOf(next)
    if (!was.title) title.value = original.title = filled.title = d.title
    if (!was.body) body.value = original.body = filled.body = d.body
    return next
  }
  const choose = (name) => loadPair({ target: name })
  const form = h(
    'div',
    { class: 'mr-form' },
    h('div', { class: 'mr-route' }, h('span', { class: 'ref' }, icon('branch', 10), h('span', { class: 'ref-t' }, info.source)), icon('right', 14), h('span', { class: 'mr-target-ref' }, icon('branch', 10), targetBox), swapBtn),
    pairNote,
    info.needsPush && h('div', { class: 'dim mr-note' }, icon('push', 12), info.upstream ? t('{branch} has commits not on {remote} yet; it is pushed first.', { branch: info.source, remote: info.remote }) : t('{branch} is not on {remote} yet; it is pushed first.', { branch: info.source, remote: info.remote })),
    h(
      'div',
      { class: 'field' },
      h(
        'label',
        { class: 'row' },
        t('Title'),
        h('span', { class: 'grow' }),
        h(
          'button',
          {
            type: 'button',
            class: 'btn sm ai-write-btn',
            title: t('Write the title and description from the whole branch with AI'),
            onClick: async (e) => {
              const b = e.currentTarget
              const pair = `${info.source}\n${info.target}`
              aiWriting = true
              targetInput.disabled = true // the pair stays what the AI is asked about
              b.disabled = true
              const t0 = Date.now()
              const tick = () => append(clear(b), [h('span', { class: 'ai-dots' }, h('i'), h('i'), h('i')), t('AI is writing… {n}s', { n: Math.floor((Date.now() - t0) / 1000) })])
              tick()
              const timer = setInterval(tick, 1000)
              title.classList.add('generating')
              body.classList.add('generating')
              title.readOnly = body.readOnly = true
              try {
                const r = await request('ai.mrDescription', { repo, target: info.target, source: info.source, instructions: store.get('aiPrefs', {}).instructions || '' }, 118000)
                if (pair === `${info.source}\n${info.target}`) {
                  // an answer for another pair is dropped: it would overwrite what that pair's fields show
                  if (r.title) title.value = r.title
                  if (r.body) body.value = r.body
                }
              } catch (err) {
                toast(err.message, 'error')
              } finally {
                clearInterval(timer)
                title.classList.remove('generating')
                body.classList.remove('generating')
                title.readOnly = body.readOnly = false
                aiWriting = false
                targetInput.disabled = busy
                b.disabled = !info.target || loadingPair
                append(clear(b), [icon('wand', 12), t('Write with AI')])
              }
            }
          },
          icon('wand', 12),
          t('Write with AI')
        )
      ),
      aiWrap(title)
    ),
    h('div', { class: 'field' }, h('label', null, t('Description')), aiWrap(body)),
    h('div', { class: `mr-people${isBb ? ' mr-people-one' : ''}` }, peopleNote, !isBb && h('div', { class: 'field' }, h('label', { class: 'row' }, t('Assignees'), h('span', { class: 'grow' }), assignees.meBtn), assignees.el), h('div', { class: 'field' }, h('label', { class: 'row' }, isGh || isBb ? t('Reviewers (Create now only)') : t('Reviewers'), h('span', { class: 'grow' }), !isBb && reviewers.meBtn), reviewers.el)),
    gitlabOpts,
    h('label', { class: 'check' }, draft, t('Draft (Create now only)')),
    note,
    // R9c footer rule: extra actions at the left, Cancel directly left of the main button at the right
    h('div', { class: 'buttons' }, h('button', { type: 'button', class: 'btn ai-review-btn', title: t('Let AI review these changes before anyone else sees them'), onClick: () => localReviewModal({ source: info.source, target: info.target, onNext: () => {} }) }, icon('sparkle', 13), t('Review with AI first')), linkBtn, h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn', onClick: () => !busy && close() }, t('Cancel')), createBtn)
  )
  setPair(info)
  const box = h('div', { class: 'dialog mr-dialog', role: 'dialog' }, h('h3', null, isGh || isBb ? t('New pull request') : t('New merge request')), form)
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && softClose() }, box)
  mountOverlay(overlay, close)
  document.addEventListener('keydown', onKey)
  title.focus()
  title.select()
}


/* =========================================================================
   Reviews: every open pull/merge request you are asked to review or assigned
   ========================================================================= */
let reviewsLoading = null
let rvSearchBox = null
/** Comment counts seen per merge request (this device): more than that is "new". */
const rvSeen = () => store.get('rvSeen', {})
function rvNewComments(it) {
  if (it.comments == null) return 0
  const seen = rvSeen()
  if (seen[it.url] == null) {
    store.set('rvSeen', { ...seen, [it.url]: it.comments })
    return 0
  }
  return Math.max(0, it.comments - seen[it.url])
}
const rvMarkSeen = (it) => it.comments != null && store.set('rvSeen', { ...rvSeen(), [it.url]: it.comments })
/** Does a review item belong to the open repository (same host and project path as its remote)? */
const inThisRepo = (it, data) => !!data.repoPath && it.repo?.toLowerCase() === data.repoPath.toLowerCase() && (!data.repoHost || !it.host || it.host.toLowerCase() === data.repoHost.toLowerCase())
/** The tab's badge: waiting for me, in this repository unless "All repos" is chosen. */
function reviewCount() {
  // every open one, as the Open tab and the status bar count them (MR / PR shows every repository)
  const d = state.reviews
  if (!d) return 0
  return d.items.filter((it) => isOpenMr(it)).length
}
/** How many of the open ones wait for my approval (the tab's badge stands out when some do). */
function reviewForMe() {
  return (state.reviews?.items || []).filter((it) => needsMe(it)).length
}
/** Waiting for me: I am asked to review it or it is assigned to me, it is not mine, and I have not approved it yet. */
const isMine = (it) => it.roles.includes('mine') || (!!it.me && it.author === it.me)
/** Still open (merged and closed ones are listed only under All). */
const isOpenMr = (it) => !it.state || it.state === 'open'
const needsMe = (it) => isOpenMr(it) && (it.roles.includes('review') || it.roles.includes('assigned')) && !isMine(it) && !it.myApproved
/** Mine to look at: asked to review or assigned, not my own (approved ones stay, marked Waiting merge). */
const forMe = (it) => isOpenMr(it) && (it.roles.includes('review') || it.roles.includes('assigned')) && !isMine(it)
/**
 * Two tabs. Review: everything still open that is mine to act on, asked to review, assigned or opened by
 * me (a tag says which), and it stays there until it is really merged (approved and waiting, pipeline
 * running, queued). All: every merge request of this repository, open and merged.
 */
const RV_TABS = [
  ['todo', t('Open|state'), (it) => (isOpenMr(it) && (forMe(it) || isMine(it) || it.roles.includes('repo'))) || mergedStillRunning(it)],
  ['all', t('All|mr'), () => true] // round 9o: es says Todas for merge requests
]
const ciBusy = (it) => it.ci === 'running' || it.ci === 'pending'
/** Merged in the last hours but its pipeline still runs: it stays in Review until that is done. */
function mergedStillRunning(it) {
  return it.state === 'merged' && !!it.recent && ciBusy(it) && (it.watched || isMine(it) || it.roles.includes('review') || it.roles.includes('assigned') || it.roles.includes('repo'))
}
const freshReviews = (ttl = 120000) =>
  state.reviews && state.reviews.repo === state.repo && Date.now() - state.reviews.at < (state.reviews.scanFailed ? 60_000 : ttl)
const cachedReviews = () => store.get('reviewsCache', null)
/**
 * The Review & MR count without opening the tab: the last list at once (from this device), then a
 * fresh one in the background, at most every two minutes per repository.
 */
const reviewsAhead = new Set() // repositories whose list the side panel asked ahead
function prefetchReviews() {
  if (!state.repo) return
  if (!IN_TAB) {
    // the side panel with no list at all, not even one of an earlier visit: read a moment after the repository has
    // loaded, so the MR / PR tab's first visit has its rows (a list of an earlier visit shows at once there anyway)
    const repo = state.repo
    if (DETACHED || reviewsAhead.has(repo) || !isShown() || state.reviews || cachedReviews()) return
    reviewsAhead.add(repo)
    setTimeout(() => state.repo === repo && isShown() && !freshReviews() && !reviewsLoading && loadReviews(true).catch(() => {}), 600)
    return
  }
  if (!state.reviews || state.reviews.repo !== state.repo) {
    const cached = cachedReviews()
    if (cached?.repo === state.repo) (state.reviews = cached), renderTabs()
  }
  if (!freshReviews() && !reviewsLoading) loadReviews(true).catch(() => {})
}
async function loadReviews(force, fresh = false) {
  if (!force && freshReviews()) return state.reviews
  if (reviewsLoading && !fresh) return reviewsLoading
  // the Refresh button reads every merged page again; a background reload (poll, reviews.changed, after an action)
  // reads the newest merged page into the pages loaded with Show more, which stay until the project changes
  if (force && state.rvMore?.repo === state.repo && !mergedLoading) {
    // page 1 too: setting it aside made All read it again as a new list, with its spinner, on every poll
    if (fresh || !(state.rvMore.page >= 1)) state.rvMore = null
    else refreshNewestMerged()
  }
  const repo = state.repo
  const ask = (quick) => request('reviews.list', { repo, fresh, quick }, 90000) // fresh: the Refresh button, past the shared answer
  // nothing to show yet: the rows as the hosts list them come first, to read only; checks, approvals and merge rights follow
  const pending = ask(!fresh && !state.reviews && !cachedReviews())
    .then((r) => {
      if (reviewsLoading !== pending || !r.partial) return r
      if (!state.reviews) {
        state.rvPartial = { ...r, repo, at: Date.now() }
        if (state.tab === 'reviews' && state.repo === repo && !document.querySelector('.overlay, .sheet')) renderView({ force: true })
      }
      return ask(false)
    })
    .then((r) => {
      if (reviewsLoading !== pending) return
      // a host that did not answer this time keeps its last list (and its error shows above it)
      const failed = new Set((r.errors || []).map((e) => String(e).split(': ')[0]))
      const prev = state.reviews?.items || []
      const kept = prev.filter((it) => failed.has(it.host) && !r.items.some((x) => x.url === it.url))
      if (kept.length) r = { ...r, items: [...r.items, ...kept].sort((a, b) => b.updated - a.updated) }
      // Partial discovery is shared briefly in memory only.
      state.reviews = { ...r, repo, at: Date.now() }
      if (!r.scanFailed) store.set('reviewsCache', state.reviews)
      renderTabs()
      return state.reviews
    })
    .finally(() => {
      if (reviewsLoading === pending) {
        state.rvPartial = null
        reviewsLoading = null
      }
    })
  reviewsLoading = pending
  return pending
}

let queueChecked = false
async function viewReviews() {
  // merges queued earlier keep running in the worker: show them after a reload too
  if (!queueChecked) (queueChecked = true), watchQueue()
  state.rvSel ||= new Set()
  const root = h('div', { class: 'view reviews' })
  if (noRemoteWhy(state.status)) return (root.append(noRemoteNotice()), root)
  // Show at once: the last list (even from an earlier session) while a fresh one loads behind it.
  if (!state.reviews) state.reviews = cachedReviews()
  const data = state.reviews || (state.rvPartial?.repo === state.repo && state.rvPartial)
  if (!freshReviews()) {
    const p = loadReviews(true).then((result) => result && state.tab === 'reviews' && renderView({ force: true }))
    // The partial rows replace the skeleton, so the new view must handle a failed follow-up too.
    p.catch((e) => {
      if (state.tab !== 'reviews' || state.reviews || reviewsLoading) return
      root.classList.remove('rv-partial')
      clear(root).append(h('div', { class: 'empty' }, icon('alert', 28), h('div', null, e.message)))
    })
    if (!data) {
      root.append(h('div', { class: 'skeleton-list' }, h('div', { class: 'skeleton-row' }, h('span', { class: 'bar' })), h('div', { class: 'skeleton-row' }, h('span', { class: 'bar' })), h('div', { class: 'skeleton-row' }, h('span', { class: 'bar' }))))
      return root
    }
  }
  const partial = !state.reviews
  const filter = RV_TABS.some(([k]) => k === state.reviewFilter) ? state.reviewFilter : 'todo'
  // Open: everyone's by default; For me = asked of me or assigned, Mine = opened by me
  const who = filter === 'todo' ? store.get('rvWho', 'all') : 'all'
  // All is always this repository's; Review can show this repository or every one
  const allRepos = true // MR / PR always shows every repository; the project list narrows to one
  const q = (state.rvQ ||= { text: '', repo: '', label: '' })
  // older merged ones loaded with Show more stay through refreshes (until the project changes)
  const extra = state.rvMore?.repo === state.repo ? state.rvMore : null
  const seen = new Set(data.items.map((it) => it.url))
  const allItems = extra ? data.items.concat(extra.items.filter((it) => !seen.has(it.url))) : data.items
  const inScope = allItems.filter((it) => allRepos || inThisRepo(it, data))
  const words = q.text.toLowerCase().split(/\s+/).filter(Boolean)
  const scoped = inScope.filter(
    (it) =>
      (!q.repo || it.repo === q.repo) &&
      (!q.label || (it.labels || []).includes(q.label)) &&
      words.every((w) => `${it.title} ${it.repo} ${it.author} ${it.source || ''} ${it.number} ${(it.labels || []).join(' ')}`.toLowerCase().includes(w))
  )
  const where = null
  // GitLab-style tabs with counts: To review (waiting for me), Opened by me, All open
  // round 9h, item 3: no list (every server failed, or none signed in and nothing came): no counts and no filters that have nothing to filter
  const noList = !allItems.length && ((data.errors || []).length > 0 || (data.providers || []).some((p) => !p.signedIn))
  const seg = h(
    'div',
    { class: 'segmented rv-filter rv-tabs' },
    RV_TABS.map(([k, l, fn]) => {
      // each tab counts in its own scope (All: this repository only)
      const pool = allItems // round 9n, F1: a tab's count is its total; the search narrows the list, not the count
      // round 9v, part 5, item 3: the number pressed equals the rows shown: Review counts with the chosen who
      const whoNow = { me: (it) => forMe(it) || mergedStillRunning(it), can: (it) => it.canMerge === true && isOpenMr(it), mine: (it) => isMine(it) }[store.get('rvWho', 'all')] || (() => true)
      let n = pool.filter((it) => fn(it) && (k !== 'todo' || (whoNow(it) && (!state.rvOnly || state.rvOnly.fn(it))))).length
      // All: every one this repository has, when GitLab told how many were merged (fetched when opened)

      const hot = k === 'todo' && pool.some(needsMe)
      return h('button', { class: filter === k ? 'on' : '', title: k === 'todo' ? t('Every open merge request of the repositories you work in, and the ones asked of you anywhere, until merged') : t('Every merge request of this repository, open and merged'), onClick: () => ((state.reviewFilter = k), state.rvSel.clear(), renderView({ force: true })) }, l, !noList && h('span', { class: `rv-n ${hot ? 'hot' : ''}` }, String(n)))
    })
  )
  root.append(
    h(
      'div',
      { class: 'history-bar' },
      where,
      !noList && seg, // round 9n, F6: no Open | All over a list that could not be loaded
      // whose: For me · Mine · Everyone (the Open tab)
      filter === 'todo' && !noList &&
        h(
          'div',
          { class: `segmented rv-who${noList ? ' off' : ''}`, inert: noList ? '' : null, 'aria-disabled': noList ? 'true' : null },
          [['all', t('Everyone'), t('Every open one')], ['me', t('For me'), t('Asked to review or assigned to me')], ['can', t('Can merge'), t('The ones you may merge, assigned to you or not')], ['mine', t('By me'), t('Opened by me, until merged'), t('Opened by me')]].map(([k, l, tip, full]) => h('button', { class: who === k ? 'on' : '', title: tip, 'aria-label': full || null, onClick: () => (store.set('rvWho', k), (state.rvOnly = null), state.rvSel.clear(), renderView({ force: true })) }, l, k === 'me' && allItems.some(needsMe) ? h('span', { class: 'rv-n hot' }, String(allItems.filter(needsMe).length)) : null))
        ),
      h('span', { class: 'grow' }),
      // round 9k, item 9: nothing loaded: no time of an update that did not happen, no filters over a list that is not there
      !noList && h('span', { class: 'dim rv-updated', style: { fontSize: 'var(--text-sm)' } }, t('Updated {when}', { when: ago(data.at / 1000) })),
      viewReloadSet('reviews', root, async () => { await loadReviews(true, true).catch((err) => toast(err.message, 'error')); renderView({ force: true }) })
    )
  )

  // search, project and label
  const repos = [...new Set(inScope.map((it) => it.repo).filter(Boolean))].sort()
  const labels = [...new Set(inScope.flatMap((it) => it.labels || []))].sort()
  let rvSelSlot = null
  const rvSearch = (rvSearchBox ||= h('input', {
    type: 'text',
    class: 'rv-search',
    placeholder: t('Filter merge requests…'),
    title: t('Filter by title, author, branch, number…'),
    'aria-label': t('Filter by title, author, branch, number…'),
    onInput: (e) => {
      // kept at once (a redraw in between must not drop what was typed); only the redraw waits
      state.rvQ.text = e.target.value
      clearTimeout(rvSearchBox._t)
      rvSearchBox._t = setTimeout(() => renderView({ force: true }), 200)
    },
    onKeydown: (e) => e.key === 'Escape' && e.target.value && (e.preventDefault(), (e.target.value = ''), (state.rvQ.text = ''), renderView({ force: true }))
  }))
  if (document.activeElement !== rvSearch) rvSearch.value = q.text
  const pickSel = (key, all, values) =>
    values.length > 1 &&
    h('select', { class: `rv-sel ${q[key] ? 'on' : ''}`, onChange: (e) => ((state.rvQ[key] = e.target.value), renderView({ force: true })) }, h('option', { value: '' }, all), values.map((v) => h('option', { value: v, selected: q[key] === v }, v)))
  const active = q.text || q.repo || q.label
  root.append(
    h(
      'div',
      { class: `rv-filters${noList ? ' off' : ''}`, hidden: noList ? '' : null, inert: noList ? '' : null, 'aria-disabled': noList ? 'true' : null },
      (rvSelSlot = h('span', { class: 'rv-sel-slot' })),
      h('div', { class: 'rv-search-wrap' }, icon('search', 12), liveSlot(rvSearch)),
      pickSel('repo', t('All projects'), allRepos ? repos : []),
      pickSel('label', t('All labels'), labels),
      active && h('button', { class: 'btn sm', onClick: () => ((state.rvQ = { text: '', repo: '', label: '' }), (rvSearch.value = ''), renderView({ force: true })) }, icon('x', 12), t('Clear filters'))
    )
  )

  // hosts that are not connected yet
  const httpHosts = noList ? data.providers.filter((x) => !x.signedIn && x.http) : []
  for (const p of data.providers.filter((x) => !x.signedIn && !httpHosts.includes(x))) root.append(signInCard(p, { onCheck: async () => (await loadReviews(true).catch((e) => toast(e.message, 'error')), renderView({ force: true })), onHttp: () => loadReviews(true).then(() => renderView({ force: true }), (e) => toast(e.message, 'error')) }))
  // a server the saved login goes to over http because the person allowed it: said, with the way to stop it
  for (const p of data.providers.filter((x) => x.httpAllowed))
    root.append(
      h(
        'div',
        { class: 'banner http-allowed' },
        h(
          'div',
          { class: 'row' },
          icon('lock', 14),
          h('span', { class: 'grow' }, t('{host} uses http: your saved Git login goes there unencrypted, as you allowed.', { host: p.host })),
          h('button', { class: 'btn sm', onClick: async (e) => ((e.currentTarget.disabled = true), await request('forge.httpAllow', { host: p.host, allow: false }).catch((err) => toast(err.message, 'error')), await loadReviews(true).catch(() => {}), renderView({ force: true })) }, t('Stop sending it'))
        )
      )
    )
  const retryReviews = async (ev) => { ev.currentTarget.disabled = true; await loadReviews(true, true).catch((err) => toast(err.message, 'error')); renderView({ force: true }) }
  // round 9, item 1: every host failed: one message and one Try again (the card below); only some: one banner per host that failed
  const signedHosts = (data.providers || []).filter((p) => p.signedIn).map((p) => p.host)
  const allFailed = (data.errors || []).length > 0 && signedHosts.length > 0 && signedHosts.every((host) => data.errors.some((e) => e.includes(host)))
  if (!allFailed) for (const e of data.errors || []) root.append(noticeBar(runtimeWords(wt(e)), retryReviews, e))

  const whoFn = { me: (it) => forMe(it) || mergedStillRunning(it), can: (it) => it.canMerge === true && isOpenMr(it), mine: (it) => isMine(it), all: () => true }[who] || (() => true)
  const fn0 = RV_TABS.find(([k]) => k === filter)[2]
  const only = filter === 'todo' ? state.rvOnly : null
  const fn = (it) => fn0(it) && whoFn(it) && (!only || only.fn(it))
  if (only) root.append(h('div', { class: 'row rv-only' }, h('span', { class: 'pill on' }, only.label), h('button', { class: 'btn sm', onClick: () => ((state.rvOnly = null), renderView({ force: true })) }, icon('x', 12), t('Show all'))))
  // waiting for my approval first, then others asked of me (approved, waiting merge), then my own
  const rank = (it) => (!isOpenMr(it) ? 0 : needsMe(it) ? 3 : forMe(it) ? 2 : 1)
  const items = scoped.filter(fn).sort((a, b) => rank(b) - rank(a))
  const openItems = items.filter(isOpenMr)
  for (const u of [...state.rvSel]) if (!openItems.some((it) => it.url === u)) state.rvSel.delete(u)
  const selAll = h('input', { type: 'checkbox', class: 'rv-check', title: t('Select all'), 'aria-label': t('Select all') })
  selAll.checked = openItems.length > 0 && openItems.every((it) => state.rvSel.has(it.url))
  selAll.indeterminate = !selAll.checked && openItems.some((it) => state.rvSel.has(it.url))
  selAll.addEventListener('change', () => {
    for (const it of openItems) selAll.checked ? state.rvSel.add(it.url) : state.rvSel.delete(it.url)
    root.querySelectorAll('.review-row').forEach((r) => r.classList.toggle('sel', state.rvSel.has(r.dataset.url)))
    root.querySelectorAll('.review-row .rv-check').forEach((c) => (c.checked = state.rvSel.has(c.closest('.review-row').dataset.url)))
    drawBulk()
  })
  // round 7: the select-all box sits in the row of the search field
  if (openItems.length > 0) rvSelSlot?.append(h('label', { class: 'rov-pick-hit' }, selAll))
  // every host failed: no time of an update that did not happen, no heading over a list that is not there
  if (allFailed) root.querySelectorAll('.rv-updated').forEach((x) => x.remove())
  if (!allFailed && !(filter === 'todo' && who === 'all') && filter !== 'all') root.append(
    h(
      'div',
      { class: 'section-head rv-head' },
      { todo: { me: t('Asked of you, until merged'), can: t('You may merge these'), mine: t('Opened by me, until merged'), all: t('All open') }[who], all: t('Every merge request, open and merged') }[filter],
      h('span', { class: 'count' }, items.length)
    )
  )
  // nothing came back because every server failed: say so, not "nothing open"
  if (allFailed)
    // round 9s, item 15: the notice or the sign-in box says what is wrong and what to do; no heading over it
    root.append(h('div', { role: 'alert' }, serverProblems(data.errors, data.repoHost, retryReviews)))
  else if (httpHosts.length)
    // round 9q, item 7: the reason first, then what could not be loaded, in the order offline and Pipelines use
    root.append(
      // round 9s, item 15: the notice says it; no second message below it
      ...httpHosts.map((p) => httpBar(p.http, () => loadReviews(true).then(() => renderView({ force: true }), (e) => toast(e.message, 'error'))))
    )
  else if (!items.length && ((data.errors || []).length || noList))
    // round 9s, item 15: where a notice stands above (an error was read), it says it all; with none, what could not be loaded
    { if (!(data.errors || []).length && !root.querySelector('.banner, .setup-card, .pipes-problem, .srv-problems, .http-notice') && !document.querySelector('#main .banner, #main .setup-card')) root.append(h('div', { class: 'empty', role: 'status' }, icon('alert', 28), h('div', null, (prOnly(data) ? t('Could not load pull requests') : t('Could not load merge requests'))))) }
  else if (!items.length)
    root.append(
      h(
        'div',
        { class: 'empty' },
        // round 9n, F1: a filter that hides every one says so, with the Pipelines tab's words and no check mark
        ...(scoped.length < inScope.length && inScope.some(fn) ? [h('div', null, t('Nothing matches')), h('div', { class: 'dim' }, t('Clear the filter to see every merge request.'))] : [icon('check', 28),
        h('div', null, filter === 'todo' ? (who === 'me' ? t('Nothing waits for you') : who === 'can' ? t('Nothing open that you may merge') : who === 'mine' ? t('Nothing of yours is open') : (prOnly(data) ? t('No open pull requests') : t('No open merge requests'))) : (prOnly(data) ? t('No pull requests') : t('No merge requests'))),
        h('div', { class: 'dim' }, t('Push a branch, then create one with the button beside the branch name.'))])
      )
    )
  const list = h('div', { class: 'rv-list' })
  const onSelect = () => ((selAll.checked = openItems.every((x) => state.rvSel.has(x.url))), (selAll.indeterminate = !selAll.checked && openItems.some((x) => state.rvSel.has(x.url))), drawBulk())
  const mergedItems = items.filter((it) => !isOpenMr(it)).sort((a, b) => (b.mergedAt || b.updated) - (a.mergedAt || a.updated))
  if (filter === 'all' && mergedItems.length) {
    // two groups: still open, then merged by day
    list.append(h('div', { class: 'rv-group' }, icon('merge', 12), t('Open|state'), h('span', { class: 'rv-group-n' }, String(openItems.length))))
    if (!openItems.length) list.append(h('div', { class: 'rv-group-empty dim' }, t('Nothing open')))
    for (const it of openItems) list.append(reviewRow(it, { onSelect, filter }))
    list.append(h('div', { class: 'rv-group rv-group-merged' }, icon('check', 12), t('Merged'), h('span', { class: 'rv-group-n' }, String(mergedItems.length)), h('span', { class: 'rv-group-hint' }, t('latest first'))))
    let day = ''
    for (const it of mergedItems) {
      const d = mergedDay(it.mergedAt || it.updated)
      if (d !== day) list.append(h('div', { class: 'rv-day' }, (day = d)))
      list.append(reviewRow(it, { onSelect, filter }))
    }
  } else if (filter === 'todo' && !words.length && items.length) {
    const groups = new Map()
    for (const it of items) {
      const k = `${it.host}|${it.repo}`
      if (!groups.has(k)) groups.set(k, { key: k, repo: it.repo, group: it.group, items: [] })
      groups.get(k).items.push(it)
    }
    const collapsed = new Set(store.get('rvCollapsed', []))
    const order = (g) => [g.group ? g.group.order : 1e6, g.group ? g.group.repoOrder ?? 1e6 : 0, g.repo.split('/').pop()]
    const sorted = [...groups.values()].sort((a, b) => {
      const [x, y] = [order(a), order(b)]
      return x[0] - y[0] || x[1] - y[1] || String(x[2]).localeCompare(String(y[2]))
    })
    for (const g of sorted) {
      const shut = collapsed.has(g.key)
      const forYou = g.items.filter(needsMe).length
      list.append(
        h(
          'button',
          { class: `rv-repo-head ${shut ? 'shut' : ''}`, title: shut ? t('{repo}: show its merge requests', { repo: g.repo }) : t('{repo}: hide its merge requests', { repo: g.repo }), onClick: () => (shut ? collapsed.delete(g.key) : collapsed.add(g.key), store.set('rvCollapsed', [...collapsed].slice(-200)), renderView({ force: true })) },
          icon(shut ? 'right' : 'down', 11),
          g.group?.name ? h('span', { class: 'rv-repo-grp' }, g.group.name, ' ›') : null,
          h('span', { class: 'rv-repo-name' }, g.repo.split('/').pop()),
          // round 9h, item 8: one group only: its count is the segment's count again, so it goes
          sorted.length > 1 && h('span', { class: 'rv-group-n' }, t('{n} open', { n: g.items.length })),
          forYou && sorted.length > 1 ? h('span', { class: 'rv-repo-you' }, t('{n} for you', { n: forYou })) : null
        )
      )
      if (!shut) for (const it of g.items) list.append(reviewRow(it, { onSelect, filter }))
    }
  } else for (const it of items) list.append(reviewRow(it, { onSelect, filter, showRepo: true }))
  root.append(list)
  if (filter === 'all') {
    // merged ones are fetched only here, when All is open (GitHub limits how often it is searched)
    if (!extra && !mergedLoading) loadMerged(1)
    root.append(moreMergedFooter(data, extra, words.length > 0 || !!q.repo || !!q.label))
  }

  // the bulk bar: shows when one or more are selected
  const bulk = h('div', { class: 'rv-bulk' })
  function drawBulk() {
    const sel = items.filter((it) => state.rvSel.has(it.url))
    clear(bulk)
    bulk.classList.toggle('on', sel.length > 0)
    if (!sel.length) return
    const approvable = sel.filter((it) => !isMine(it) && !it.myApproved)
    bulk.append(
      h('span', { class: 'rv-bulk-n' }, t('{n} selected', { n: sel.length })),
      h('button', { class: 'btn sm', onClick: () => (state.rvSel.clear(), renderView({ force: true })) }, t('Clear')),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn sm', disabled: !approvable.length, title: approvable.length ? '' : t('Nothing selected that you can approve'), onClick: () => bulkAct('approve', approvable) }, icon('check', 12), approvable.length ? t('Approve {n}', { n: approvable.length }) : t('Approve')),
      h('button', { class: 'btn sm primary', onClick: () => bulkAct('merge', sel) }, icon('merge', 12), approvable.length ? t('Approve & merge {n}', { n: sel.length }) : t('Merge {n}', { n: sel.length }))
    )
  }
  async function bulkAct(action, list) {
    const one = list.length === 1
    if (action === 'merge') {
      const toApprove = list.filter((it) => !isMine(it) && !it.myApproved).length
      const projects = new Set(list.map((it) => it.repo)).size
      const o = await mergeOptionsDialog(list, {
        title: toApprove ? (one ? t('Approve and merge {n} merge request?', { n: list.length }) : t('Approve and merge {n} merge requests?', { n: list.length })) : one ? t('Merge {n} merge request?', { n: list.length }) : t('Merge {n} merge requests?', { n: list.length }),
        message: list.map((it) => `${it.repo} ${mrRef(it)} ${it.title}`).join('\n') + '\n\n' + (toApprove ? t('In the background, {n} approved first.', { n: toApprove }) : t('In the background.')) + ' ' + (projects > 1 ? t('In one project one at a time, rebasing when needed; different projects at the same time.') : t('In one project one at a time, rebasing when needed.')),
        ok: toApprove ? t('Approve & merge') : t('Merge')
      })
      if (!o) return
      state.rvSel.clear()
      return queueMerge(list, true, o)
    }
    if (action === 'approve' && !(await confirmBox(one ? t('Approve {n} merge request?', { n: list.length }) : t('Approve {n} merge requests?', { n: list.length }), list.map((it) => `${it.repo} ${mrRef(it)} ${it.title}`).join('\n'), t('Approve')))) return
    bulk.querySelectorAll('button').forEach((b) => (b.disabled = true))
    await runReviewActions(list, action, root)
  }
  root.append(bulk)
  drawBulk()
  // the rows before their checks, approvals and merge rights are known: they open, and nothing else can be used yet
  if (partial) {
    root.classList.add('rv-partial')
    for (const el of root.querySelectorAll('.review-actions, .rv-check, .rv-bulk')) el.inert = true
  }
  return root
}

/** Approve or merge several, one after another, animating each row; then the list is read again. */
async function runReviewActions(list, action, root) {
  let done = 0
  const failed = []
  for (const it of list) {
    const row = root?.querySelector(`.review-row[data-url="${CSS.escape(it.url)}"]`)
    row?.classList.add('rv-busy')
    try {
      await doReviewAction(it, action)
      done++
      state.rvSel.delete(it.url)
      if (row) await rowDone(row, action, it)
    } catch (e) {
      failed.push(`${mrRef(it)}: ${e.message}`)
      row?.classList.remove('rv-busy')
      row?.classList.add('rv-shake')
      setTimeout(() => row?.classList.remove('rv-shake'), 600)
    }
  }
  if (done) toast(done === 1 ? { approve: t('Approved {n} {noun}', { n: done, noun: mrNounShort(list[0]) }), unapprove: t('Approval revoked for {n} {noun}', { n: done, noun: mrNounShort(list[0]) }), merge: t('Merged {n} {noun}', { n: done, noun: mrNounShort(list[0]) }) }[action] : { approve: t('Approved {n} merge requests', { n: done }), unapprove: t('Approval revoked for {n} merge requests', { n: done }), merge: t('Merged {n} merge requests', { n: done }) }[action])
  if (failed.length) toast(failed.join('\n'), 'error', 9000)
  await refreshReviewsAfterAction()
}
const mrNounShort = (it) => (it.provider === 'gitlab' ? t('merge request') : t('pull request'))

/* ---- the merge queue: merges run in the worker, one at a time per project; rows show where each is ---- */
state.mergeQueue = new Map() // url -> { state, note, position, error }
const Q_DONE = new Set(['merged', 'failed', 'auto'])
let queueTimer = null
/**
 * Ask how to merge, the way the merge request page does: delete the source branch, squash. One
 * merge request: its own settings ticked. Several: keep each one's own, or the same for all.
 * Resolves the options (undefined = each one's own), or null when cancelled.
 */
async function mergeOptionsDialog(list, { title, message, ok }) {
  const gl = list.some((it) => it.provider !== 'github')
  let def = null
  if (list.length === 1) {
    setBusy(1)
    def = await request('reviews.detail', { ...list[0], ci: undefined }, 60000).then((d) => d.merge, () => null)
    setBusy(-1)
  }
  const fields =
    list.length === 1
      ? [
          { key: 'removeSource', label: t('Delete source branch'), type: 'check', value: def ? !!def.removeSource : true },
          ...(gl ? [{ key: 'squash', label: t('Squash commits'), type: 'check', value: def ? !!def.squash : false }] : [])
        ]
      : [
          { key: 'removeSource', label: t('Delete source branches'), type: 'select', value: 'own', options: [['own', t("Each one's own setting")], ['yes', t('Delete them')], ['no', t('Keep them')]] },
          ...(gl ? [{ key: 'squash', label: t('Squash commits'), type: 'select', value: 'own', options: [['own', t("Each one's own setting")], ['yes', t('Squash')], ['no', t("Don't squash")]] }] : [])
        ]
  const r = await dialog({ title, message, fields, ok })
  if (!r) return null
  const pick = (v) => (v === true || v === 'yes' ? true : v === false || v === 'no' ? false : undefined)
  return { removeSource: pick(r.removeSource), squash: gl ? pick(r.squash) : undefined }
}

// round 9n: GitLab's merge state in the list (detailed_merge_status): blocked there is blocked on the page too
const MR_OK_STATES = new Set(['mergeable', 'ci_still_running', 'ci_must_pass', 'checking', 'unchecked', 'approvals_syncing'])
const mrBlocked = (it) => it.provider === 'gitlab' && !!it.mergeStatus && !MR_OK_STATES.has(it.mergeStatus)
const mrBlockWord = (st) => ({ draft_status: t('Still a draft'), not_approved: t('Needs approval'), conflict: t('Has conflicts'), broken_status: t('Has conflicts'), need_rebase: t('Needs a rebase'), discussions_not_resolved: t('Open threads'), blocked_status: t('Blocked by another MR'), not_open: t('Not open'), requested_changes: t('Changes requested'), jira_association_missing: t('Needs a Jira issue') })[st] || t('Merge blocked')
async function queueMerge(list, approve, options) {
  let r
  try {
    r = await request('reviews.queue', { approve, locator: list[0]?.locator, items: list.map((it) => ({ ...it, ci: undefined, options, wantApprove: approve && !isMine(it) && !it.myApproved })) }, 30000)
  } catch (e) {
    return toast(e.message, 'error')
  }
  applyQueue(r)
  if (list.length > 1) toast(t('{n} merge requests queued: they merge in the background, one at a time in each project', { n: list.length }))
  if (state.tab === 'reviews') renderView({ force: true })
  watchQueue()
}
function applyQueue(r) {
  const prev = state.mergeQueue
  state.mergeQueue = new Map((r?.jobs || []).map((j) => [j.url, j]))
  for (const [url, j] of state.mergeQueue) {
    const p = prev.get(url)
    if (!p || p.state === j.state) continue
    const ref = `${j.repo} !${j.number}`
    if (j.state === 'merged') {
      toast(t('Merged {ref}', { ref }))
      // it stays where it is, now marked merged (a pipeline usually runs after the merge); the next
      // list says whether it still runs (it stays) or is done (it leaves then, once), never gone and back
      const items = state.reviews?.items
      const it = items?.find((x) => x.url === url)
      if (it) Object.assign(it, { state: 'merged', recent: true, watched: true, mergedAt: Date.now() / 1000, ci: ciBusy(it) ? it.ci : 'pending' })
      if (state.tab === 'reviews') renderView({ force: true })
    } else if (j.state === 'failed') toast(t('{ref} was not merged: {error}', { ref, error: j.error }), 'error', 9000)
    else if (j.state === 'auto') toast(t('{ref} merges by itself when its pipeline passes', { ref }))
  }
  paintQueueRows()
}
function paintQueueRow(row) {
  const j = state.mergeQueue.get(row.dataset.url)
  const badge = row.querySelector('.rv-result')
  if (!badge || row.classList.contains('rv-done') || (j && j.state === 'merged')) return
  const busy = !!j && !Q_DONE.has(j.state)
  row.classList.toggle('rv-queued', busy)
  row.querySelectorAll('.rv-merge, .rv-approve').forEach((b) => (b.disabled = busy))
  if (!j) {
    if (badge.dataset.q) delete badge.dataset.q, clear(badge)
    return
  }
  badge.dataset.q = '1'
  badge.title = wt(j.error || j.note || '')
  const pill = (cls, ...kids) => h('span', { class: `rv-q ${cls}` }, ...kids)
  clear(badge).append(
    j.state === 'queued'
      ? pill('wait', icon('history', 11), j.position > 1 ? t('In line · {n}', { n: j.position }) : t('Next in line'))
      : j.state === 'failed'
        ? pill('bad', icon('alert', 11), t('Not merged'))
        : j.state === 'auto'
          ? pill('wait', icon('pipeline', 11), t('Merges when CI passes'))
          : pill('run', h('span', { class: 'spinner' }), wt(j.note))
  )
}
const paintQueueRows = () => document.querySelectorAll('.review-row[data-url]').forEach(paintQueueRow)
/** While anything is queued or running, ask the worker how it goes; at the end, read the list again. */
function watchQueue() {
  if (queueTimer) return
  const tick = async () => {
    let r = null
    try {
      r = await request('reviews.queueState', {}, 15000)
    } catch {}
    if (r) applyQueue(r)
    const active = [...state.mergeQueue.values()].some((j) => !Q_DONE.has(j.state))
    queueTimer = active ? setTimeout(tick, 2500) : null
    if (!active && r?.jobs?.length) refreshReviewsAfterAction()
  }
  queueTimer = setTimeout(tick, 1200)
}

/** One action on one item. Merge reads the item first, so it is merged only when it can be, with its defaults. */
async function doReviewAction(it, action, options) {
  if (action === 'merge' && !options) {
    const d = await request('reviews.detail', { ...it, ci: undefined }, 90000)
    // round 9r, item 7: one sentence per state, so es says "ya está fusionada" (an MR is feminine, one of it)
    if (d.state !== 'open') throw new Error({ merged: t('it is already merged'), closed: t('it is already closed'), locked: t('it is already locked') }[d.state] || t('it is already {state}', { state: mrStateWord(d.state) }))
    if (!d.merge?.ready && !d.merge?.canAuto) throw new Error(d.merge?.reason ? mergeReason(d.merge.reason) : t('it cannot be merged yet'))
    options = { squash: d.merge.squash, removeSource: d.merge.removeSource, auto: !d.merge.ready }
  }
  const r = await request('reviews.act', { ...it, ci: undefined, action, options }, 90000)
  // the list changes at once; the real data follows
  const items = state.reviews?.items
  if (items) {
    const i = items.findIndex((x) => x.url === it.url)
    if (i >= 0) {
      if (action === 'merge' && r?.state === 'merged') items.splice(i, 1)
      else if (action === 'approve') items[i] = { ...items[i], myApproved: true, approvedCount: (items[i].approvedCount || 0) + 1 }
      else if (action === 'unapprove') items[i] = { ...items[i], myApproved: false, approvedCount: Math.max(0, (items[i].approvedCount || 1) - 1) }
    }
  }
  return r
}

/** The row says what happened (a check, a colour), then leaves the list when it no longer belongs there. */
async function rowDone(row, action, it) {
  row.classList.remove('rv-busy')
  row.classList.add('rv-done', `rv-done-${action}`)
  const badge = row.querySelector('.rv-result')
  if (badge) append(clear(badge), [icon(action === 'merge' ? 'merge' : 'check', 12), { approve: t('Approved · waiting merge'), unapprove: t('Approval revoked'), merge: t('Merged') }[action]])
  await new Promise((r) => setTimeout(r, 650))
  const stays = action !== 'merge'
  if (stays) return
  row.style.height = row.offsetHeight + 'px'
  row.offsetHeight // start the collapse from the current height
  row.classList.add('rv-leave')
  await new Promise((r) => setTimeout(r, 320))
  row.remove()
}

/** After any action: read the list again from GitHub/GitLab (with a retry, as they take a moment). */
async function refreshReviewsAfterAction() {
  if (DETACHED) return
  if (state.tab === 'reviews') renderView({ force: true })
  renderTabs()
  await new Promise((r) => setTimeout(r, 700))
  loadBranchMr({ force: true }) // a merge, close or approval may have changed the branch's open merge requests; not behind the slow list
  await loadReviews(true).catch(() => {})
  if (state.tab === 'reviews') renderView({ force: true })
}

/** Merged ones grouped by day: Today, Yesterday, This week, then the month. */
function mergedDay(ts) {
  const d = new Date(ts * 1000)
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const days = Math.floor((start - d) / 86400000) + 1
  if (d >= start) return t('Today')
  if (days <= 1) return t('Yesterday')
  if (days < 7) return t('Last 7 days')
  if (d.getMonth() === start.getMonth() && d.getFullYear() === start.getFullYear()) return t('Earlier this month')
  return fmtDate(d, { month: 'long', year: d.getFullYear() === start.getFullYear() ? undefined : 'numeric' })
}

/** The foot of All: Show more merged (the next 20 of each list), or that there are no more. */
let mergedLoading = null
/** One page of merged ones into state.rvMore; the list redraws when it lands. */
function loadMerged(page) {
  const repo = state.repo
  const pending = request('reviews.moreMerged', { repo, page }, 60000)
    .then((r) => {
      if (mergedLoading !== pending) return
      // One missing forge makes the whole page incomplete. Retry at the same offset.
      if (r.scanFailed) throw new Error(r.errors?.[0] || t('Try again'))
      const prev = page > 1 && state.rvMore?.repo === repo ? state.rvMore.items : []
      const got = r.items || []
      state.rvMore = { repo, page, more: !!r.moreMerged && got.length > 0, items: prev.concat(got) }
      if (page > 1 && !got.length) toast(t('No older merged merge requests'))
    })
    .catch((e) => {
      if (mergedLoading !== pending) return
      if (page === 1) state.rvMore = { repo, page: 0, more: false, items: [], error: e.message }
      else toast(e.message, 'error')
    })
    .finally(() => {
      if (mergedLoading !== pending) return
      mergedLoading = null
      if (state.tab === 'reviews' && state.repo === repo) renderView({ force: true })
    })
  mergedLoading = pending
  return pending
}
/** The newest merged page read again into the older pages already loaded: none skipped, none twice. */
let mergedRefresh = null
function refreshNewestMerged() {
  const repo = state.repo
  const pending = request('reviews.moreMerged', { repo, page: 1, refresh: true }, 60000)
    .then((r) => {
      const now = state.rvMore
      // a newer refresh, a page load still on its way, or another project: leave the pages to them
      if (mergedRefresh !== pending || mergedLoading || r.scanFailed || now?.repo !== repo || !(now.page >= 1)) return
      const got = r.items || []
      const urls = new Set(got.map((it) => it.url))
      state.rvMore = { ...now, items: got.concat(now.items.filter((it) => !urls.has(it.url))) }
      if (state.tab === 'reviews' && state.repo === repo) renderView({ force: true })
    })
    .catch(() => {}) // the pages already loaded stay as they are
    .finally(() => mergedRefresh === pending && (mergedRefresh = null))
  mergedRefresh = pending
}
function moreMergedFooter(data, extra, filtering) {
  const foot = h('div', { class: 'rv-more' })
  if (!extra || (mergedLoading && extra.page === 1 && !extra.items.length)) {
    foot.append(h('span', { class: 'dim' }, h('span', { class: 'spinner sm' }), t('Loading merged merge requests…')))
    return foot
  }
  if (extra.error) {
    foot.append(h('span', { class: 'dim' }, icon('alert', 12), wt(extra.error)), h('button', { class: 'btn sm', onClick: () => ((state.rvMore = null), loadMerged(1), renderView({ force: true })) }, t('Try again')))
    return foot
  }
  const more = extra.more
  if (!more) {
    if (extra || data.items.some((it) => !isOpenMr(it))) foot.append(h('span', { class: 'dim' }, icon('check', 12), t('No older merged merge requests')))
    return foot
  }
  const btn = h('button', { class: 'btn rv-more-btn', title: t('Load the next older merged merge requests') }, icon('down', 12), t('Show more merged'))
  btn.addEventListener('click', async () => {
    btn.disabled = true
    clear(btn).append(h('span', { class: 'spinner sm' }), t('Loading older merged…'))
    await loadMerged(extra.page + 1)
  })
  foot.append(btn)
  if (filtering) foot.append(h('span', { class: 'dim rv-more-hint' }, t('Search and filters look only at what is loaded: show more to search older ones')))
  return foot
}

function reviewRow(it, { onSelect, filter, showRepo = filter === 'all' } = {}) {
  const open = () => openLink(it.url)
  const noun = it.provider === 'gitlab' ? t('merge request') : t('pull request')
  const show = () => reviewDetailSheet(it)
  const check = h('input', { type: 'checkbox', class: 'rv-check', 'aria-label': t('Select {ref}', { ref: mrRef(it) }), onClick: (e) => e.stopPropagation() })
  check.checked = state.rvSel.has(it.url)
  check.addEventListener('change', () => {
    check.checked ? state.rvSel.add(it.url) : state.rvSel.delete(it.url)
    row.classList.toggle('sel', check.checked)
    onSelect?.()
  })
  const act = (action) => async (e) => {
    e.stopPropagation()
    const b = e.currentTarget
    if (action === 'merge') {
      // the same choices as the merge request page: delete the source branch, squash
      const o = await mergeOptionsDialog([it], { title: t('Merge {ref}?', { ref: mrRef(it) }), message: `${it.repo} ${mrRef(it)}\n${it.title}\n\n` + (ciBusy(it) ? t('It merges in the background, as soon as the pipeline passes; another merge in this project goes first.') : t('It merges in the background; another merge in this project goes first.')), ok: ciBusy(it) ? t('Merge when CI passes') : t('Merge') })
      if (!o) return
      return queueMerge([it], false, o)
    }
    b.disabled = true
    clear(b).append(h('span', { class: 'spinner' }))
    await runReviewActions([it], action, row.closest('.view'))
  }
  const approvals = it.approvedCount != null && h('span', { class: `rv-appr ${it.approvalsRequired && it.approvedCount >= it.approvalsRequired ? 'ok' : ''}`, title: t('Approvals') }, icon('check', 10), it.approvalsRequired ? `${it.approvedCount}/${it.approvalsRequired}` : String(it.approvedCount))
  const done = !isOpenMr(it)
  const row = h(
    'div',
    { class: `review-row ${state.rvSel.has(it.url) ? 'sel' : ''} ${done ? 'rv-done' : ''}`, 'data-url': it.url, 'data-open-key': 'mr:' + it.url, role: 'button', tabindex: 0, title: t('Open {ref}', { ref: mrRef(it) }), onClick: show, _aim: (pressed) => readAhead(mrDetailKey(it), () => mrDetailRead(it), pressed), onKeydown: (e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), show()) },
    // round 9, item 3: the box sits in a label so a finger has 40 x 40 (the label stops the row opening)
    done ? h('span', { class: 'rv-check-gap' }) : h('label', { class: 'rov-pick-hit', onClick: (e) => e.stopPropagation() }, check),
    h('span', { class: 'review-icon', title: it.state === 'merged' ? t('Merged') : it.state === 'closed' ? t('Closed') : t('Open|one') }, icon('merge', done ? 13 : 15)),
    h(
      'div',
      { class: 'grow rv-main', style: { minWidth: 0 } },
      h(
        'div',
        { class: 'review-title' },
        showRepo ? h('span', { class: 'pill rv-repo-chip', title: it.repo }, it.repo.split('/').pop()) : null,
        h('span', { class: 'ellipsis rv-t', title: it.title }, it.title)
      ),
      h(
        'div',
        { class: 'review-badges' },
        it.state === 'closed' && h('span', { class: 'pill rv-closed' }, t('Closed')),
        mergedStillRunning(it) && h('span', { class: 'pill rv-merged-run', title: t('Merged; its pipeline is still running') }, icon('merge', 10), t('Merged · pipeline running')),
        !done && it.draft && h('span', { class: 'pill' }, t('Draft')),
        it.roles.includes('review') && h('span', { class: 'pill role' }, t('Review requested')),
        it.roles.includes('assigned') && h('span', { class: 'pill role' }, t('Assigned')),
        isMine(it) && isOpenMr(it) && h('span', { class: 'pill role rv-mine', title: t('You opened it') }, t('Opened by me')),
        isOpenMr(it) && it.noAssignee && (it.noReviewer || it.provider === 'github') && !isMine(it) && !it.roles.includes('review') && h('span', { class: 'pill rv-noreviewer', title: it.provider === 'github' ? t('Nobody is assigned') : t('Nobody is assigned and nobody was asked to review it') }, t('Unassigned')),
        isOpenMr(it) && it.noReviewer && !it.noAssignee && !isMine(it) && !it.roles.includes('review') && h('span', { class: 'pill rv-noreviewer', title: t('Nobody was asked to review it') }, t('No reviewer')),
        isOpenMr(it) && it.canMerge === true && !forMe(it) && !isMine(it) && h('span', { class: 'pill rv-canmerge', title: t('You may merge it (your role in the project allows it)') }, icon('merge', 10), t('You can merge')),
        it.ci && !ciBusy(it) && h('span', { class: `ci ci-${it.ci}`, title: t('CI {state}', { state: ciWord(it.ci) }) }, ciIcon(it.ci), ciLabel(it.ci)), // a running one: the pill below says it
        approvals,
        it.myApproved && h('span', { class: 'pill rv-waiting', title: t('You approved it; it is not merged yet') }, icon('check', 10), t('Approved · waiting merge')),
        it.conflicts && h('span', { class: 'pill rv-conflict', title: t('Merge conflicts: resolve them before merging') }, icon('alert', 10), t('Conflicts')),
        isOpenMr(it) && ciBusy(it) && h('span', { class: 'pill rv-running', title: t('The pipeline is still running') }, h('span', { class: 'spinner sm' }), t('Pipeline running')),
        (() => {
          const n = rvNewComments(it)
          return n > 0 && h('span', { class: 'pill rv-new', title: t('New since you last opened it') }, n > 1 ? t('{n} new comments', { n }) : t('{n} new comment', { n }))
        })(),
        ...(it.labels || []).slice(0, 3).map((l) => h('span', { class: 'pill rv-label' }, l))
      ),
      h(
        'div',
        { class: 'review-meta' },
        h('span', { class: 'mono' }, `${it.repo} ${it.provider === 'gitlab' ? '!' : '#'}${it.number}`),
        ` · ${it.author} · ${it.state === 'merged' && it.mergedAt ? t('merged {ago}', { ago: ago(it.mergedAt) }) : ago(it.updated)}`
      ),
      // round 9p, item 16: the branches have their own line; a long name is cut at its end, never dropped whole
      it.source && h('div', { class: 'review-meta rv-route-line' }, h('span', { class: 'rv-route' }, nameChip(it.source, 'branch', String(it.source).length < String(it.target).length ? 'rv-keep' : ''), h('span', { class: 'rv-arrow', 'aria-hidden': 'true' }, '→'), nameChip(it.target, 'branch', String(it.target).length <= String(it.source).length ? 'rv-keep' : '')))
    ),
    h(
      'div',
      { class: 'review-actions' },
      h('span', { class: 'rv-result' }),
      !done && !isMine(it) && !it.myApproved && h('button', { class: 'btn sm rv-approve', title: t('Approve {ref}', { ref: mrRef(it) }), onClick: act('approve') }, icon('check', 12), t('Approve')),
      !done && mrBlocked(it) && h('span', { class: 'pill rv-blocked', role: 'img', title: mrBlockWord(it.mergeStatus), 'aria-label': `${t('Merge blocked')}: ${mrBlockWord(it.mergeStatus)}` }, icon('lock', 11), t('Merge blocked|short')), // round 9o: the list's short label (ja マージ不可); the page keeps the sentence
      !done && !mrBlocked(it) && h('button', { class: 'btn sm rv-merge', title: ciBusy(it) ? (it.provider === 'gitlab' ? t('GitLab merges {ref} as soon as its pipeline passes', { ref: mrRef(it) }) : t('Merges in the background as soon as the pipeline passes (and whatever else it waits for)')) : t('Merge {ref} now (if it can be merged)', { ref: mrRef(it) }), onClick: act('merge') }, icon('merge', 12), ciBusy(it) ? t('Merge when CI passes') : t('Merge now…')),
      h('button', { class: 'icon-btn', title: t('Open the {noun} in the browser', { noun }), onClick: (e) => (e.stopPropagation(), open()) }, icon('open', 14)),
      h('span', { class: 'review-chev', 'aria-hidden': 'true' }, icon('right', 14))
    )
  )
  if (state.mergeQueue.size) paintQueueRow(row)
  return row
}

async function actOnReview(it, action, body, btn) {
  const label = btn ? [...btn.childNodes] : null
  if (btn) {
    btn.disabled = true
    clear(btn).append(h('span', { class: 'spinner' }), t('Sending…'))
  }
  try {
    const result = await request('reviews.act', { ...it, ci: undefined, action, body }, 90000)
    state.sheets.find((s) => s.reviewItem === it)?.posted(result?.comment)
    toast({ approve: t('Approved: {title}', { title: it.title }), changes: t('Changes requested: {title}', { title: it.title }), comment: t('Comment posted: {title}', { title: it.title }) }[action])
    if (action === 'approve' || action === 'changes') {
      const its = state.reviews?.items
      const i = its ? its.findIndex((x) => x.url === it.url) : -1
      if (i >= 0 && action === 'approve') its[i] = { ...its[i], myApproved: true, approvedCount: (its[i].approvedCount || 0) + 1 }
      refreshReviewsAfterAction()
    }
    return true
  } catch (e) {
    toast(e.message, 'error')
    if (btn) {
      btn.disabled = false
      clear(btn).append(...label)
    }
    return false
  }
}


/** AI review of a pull/merge request: generate, edit, then post as comment, request changes or approve. */
async function aiReviewModal(it) {
  closeOverlays()
  const noun = it.provider === 'gitlab' ? t('merge request') : t('pull request')
  const prefs = store.get('aiReviewPrefs', { instructions: '' })
  let agents = AI_AGENTS
  let agent = 'claude'
  let gen = 0
  let busy = false
  let verdict = 'comment'

  const model = modelPicker(true)
  const agentSel = h('select', { onChange: () => (request('ai.settings', { agent: agentSel.value, review: true }).catch(() => {}), model.setAgent(agentSel.value)) })
  const fillAgents = () => {
    clear(agentSel)
    for (const a of agents) agentSel.append(h('option', { value: a.id, selected: a.id === agent, disabled: !a.available }, agentLabel(a)))
    note.show(agents)
  }
  const note = agentNote((fresh) =>
    request('ai.settings', fresh ? { fresh: true } : {}, 20000)
      .then((r) => (({ agents, agent } = agentChoice(r, r.reviewAgent)), fillAgents(), model.setAgent(agentSel.value, r.models)))
      .catch(() => {})
  )
  fillAgents()
  note.load()
  const instructions = h('textarea', { rows: 2, placeholder: t('Optional, e.g. "Write in Thai", "Focus on security", "We use React Query"') })
  instructions.value = prefs.instructions || ''
  const result = h('textarea', { class: 'ai-result', rows: 12, placeholder: t('The review appears here. Edit it before posting.') })
  const status = h('div', { class: 'ai-status' })
  const verdictEl = h('span', { class: 'pill' })
  const genBtn = h('button', { type: 'button', class: 'btn sm ai-gen', onClick: () => generate() })
  const postBtns = {
    comment: h('button', { type: 'button', class: 'btn', onClick: () => post('comment') }, icon('edit', 13), t('Comment')),
    changes: h('button', { type: 'button', class: 'btn danger', onClick: () => post('changes') }, icon('x', 13), t('Request changes')),
    approve: h('button', { type: 'button', class: 'btn', onClick: () => post('approve') }, icon('check', 13), t('Approve'))
  }
  let stopTick = () => {}
  const sync = (on, text) => {
    busy = on
    result.classList.toggle('generating', on)
    result.readOnly = on
    stopTick()
    if (on) stopTick = aiTicker(status, agents.find((a) => a.id === agentSel.value)?.name || 'AI', t('the {noun}', { noun }))
    else append(clear(status), [text || ''])
    append(clear(genBtn), [on ? [icon('x', 13), t('Stop')] : [icon(result.value.trim() ? 'refresh' : 'wand', 13), result.value.trim() ? t('Review again') : t('Start review')]])
    genBtn.className = `btn sm ai-gen ${on ? 'stop' : ''}`
    const has = !on && !!result.value.trim()
    for (const [k, b] of Object.entries(postBtns)) {
      b.disabled = !has
      // round 9d: the AI's suggestion is outlined, not made the main button: the footer keeps its one order
      // (Comment, Request changes | Close, Approve), so nothing jumps and Close stays beside the last button
      b.classList.toggle('suggested', has && k === verdict)
      b.title = has && k === verdict ? t('The AI suggests this') : ''
    }
    verdictEl.className = `pill verdict-${verdict}`
    verdictEl.textContent = has ? { approve: t('AI suggests: Approve'), changes: t('AI suggests: Request changes'), comment: t('AI suggests: Comment') }[verdict] : ''
  }
  result.addEventListener('input', () => sync(false, status.textContent))

  async function generate() {
    if (busy) {
      gen++
      return sync(false, t('Stopped.'))
    }
    const my = ++gen
    store.set('aiReviewPrefs', { instructions: instructions.value })
    const name = agents.find((a) => a.id === agentSel.value)?.name || 'AI'
    sync(true, t('{name} is reading the {noun}…', { name, noun }))
    const started = Date.now()
    try {
      const r = await request('ai.review', { ...it, ci: undefined, agent: agentSel.value, model: model.value(), instructions: instructions.value }, 118000)
      if (my !== gen) return
      result.value = r.review
      verdict = r.verdict
      sync(false, t('Reviewed by {name} in {secs}s. Check it before posting: it is posted under your name.', { name, secs: ((Date.now() - started) / 1000).toFixed(1) }))
    } catch (e) {
      if (my !== gen) return
      sync(false, '')
      clear(status).append(aiError(e, model))
    }
  }
  async function post(action) {
    const text = result.value.trim()
    if (!text) return
    const label = { approve: t('Approve'), changes: t('Request changes'), comment: t('Comment') }[action]
    if (!(await confirmBox({ approve: t('Approve with this review?'), changes: t('Request changes with this review?'), comment: t('Comment with this review?') }[action], `${it.repo} ${it.provider === 'gitlab' ? '!' : '#'}${it.number}\n` + t('The review is posted on {host} under your name.', { host: it.host }), label, action === 'changes'))) return
    const b = postBtns[action]
    b.disabled = true
    if (await actOnReview(it, action, text)) close()
    else b.disabled = false
  }
  const close = () => {
    gen++
    overlay.remove()
    document.removeEventListener('keydown', onKey)
  }
  const onKey = (e) => e.key === 'Escape' && !busy && isTopOverlay(overlay) && close()

  const box = h(
    'div',
    { class: 'dialog ai-dialog ai-review-dialog', role: 'dialog' },
    h('div', { class: 'ai-title' }, h('div', null, h('h3', null, t('AI review')), h('p', null, `${it.repo} ${it.provider === 'gitlab' ? '!' : '#'}${it.number} · ${it.title}`))),
    h('div', { class: 'ai-row' }, h('div', { class: 'field grow' }, h('label', null, t('Agent')), agentSel, note.el), model.el),
    h('div', { class: 'field' }, h('label', null, t('Instructions')), instructions),
    h('div', { class: 'field' }, h('div', { class: 'ai-msg-head' }, h('label', { class: 'row' }, t('Review'), verdictEl), genBtn), aiWrap(result)),
    status,
    h('div', { class: 'buttons' }, postBtns.comment, postBtns.changes, h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn', onClick: close }, t('Close')), postBtns.approve)
  )
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && !busy && close() }, box)
  mountOverlay(overlay, close)
  document.addEventListener('keydown', onKey)
  sync(false, t('Choose the agent, add instructions if you like, then press Start review.'))
  genBtn.focus() // choose the agent and add instructions first, then Start review
}

async function reviewDialog(it, preset = 'approve') {
  const noun = it.provider === 'gitlab' ? t('merge request') : t('pull request')
  const r = await dialog({
    title: t('Review: {title}', { title: it.title }),
    message: it.author ? t('{ref} by {author}', { ref: `${it.repo} ${it.provider === 'gitlab' ? '!' : '#'}${it.number}`, author: it.author }) : `${it.repo} ${it.provider === 'gitlab' ? '!' : '#'}${it.number}`, // a detached tab knows the author only once the detail is read
    fields: [
      {
        key: 'action',
        label: t('Your review'),
        type: 'select',
        value: preset,
        options: [
          ['approve', t('Approve')],
          ['changes', t('Request changes')],
          ['comment', t('Comment only')]
        ]
      },
      { key: 'body', label: t('Comment (needed for Request changes and Comment)'), type: 'textarea', placeholder: t('Feedback on this {noun}', { noun }) }
    ],
    ok: t('Submit review')
  })
  if (!r) return
  if (r.action !== 'approve' && !r.body.trim()) return toast(t('Write a comment for this kind of review'), 'error')
  await actOnReview(it, r.action, r.body)
}


/* =========================================================================
   Merge request detail: read it first, decide inside (like GitHub / GitLab)
   ========================================================================= */
/*@md*/
const MD_EMOJI = {
  hourglass_flowing_sand: '⏳', hourglass: '⌛', white_check_mark: '✅', heavy_check_mark: '✔️', ballot_box_with_check: '☑️',
  x: '❌', negative_squared_cross_mark: '❎', warning: '⚠️', no_entry: '⛔', no_entry_sign: '🚫', stop_sign: '🛑',
  red_circle: '🔴', orange_circle: '🟠', yellow_circle: '🟡', green_circle: '🟢', large_blue_circle: '🔵', blue_circle: '🔵',
  white_circle: '⚪', black_circle: '⚫', rocket: '🚀', tada: '🎉', sparkles: '✨', bug: '🐛', fire: '🔥', zap: '⚡', boom: '💥',
  construction: '🚧', memo: '📝', pencil: '📝', pencil2: '✏️', mag: '🔍', bulb: '💡', lock: '🔒', unlock: '🔓', key: '🔑',
  robot: '🤖', eyes: '👀', thumbsup: '👍', '+1': '👍', thumbsdown: '👎', '-1': '👎', information_source: 'ℹ️',
  question: '❓', grey_question: '❔', exclamation: '❗', heavy_exclamation_mark: '❗', checkered_flag: '🏁',
  wrench: '🔧', hammer: '🔨', hammer_and_wrench: '🛠️', gear: '⚙️', package: '📦', link: '🔗', clipboard: '📋',
  chart_with_upwards_trend: '📈', chart_with_downwards_trend: '📉', bar_chart: '📊', star: '⭐', recycle: '♻️',
  arrow_right: '➡️', arrow_left: '⬅️', arrow_up: '⬆️', arrow_down: '⬇️', clock3: '🕒', stopwatch: '⏱️', timer_clock: '⏲️',
  hourglass_done: '⌛', skull: '💀', shield: '🛡️', test_tube: '🧪', broom: '🧹', speech_balloon: '💬', point_right: '👉'
}
const MD_INLINE_TAGS = 'sub|sup|b|i|em|strong|kbd|u|s|del|ins|small|mark'
// Innermost pair only (no allowed tag inside), so nested tags open up one level per pass.
const MD_TAG_PAIR = new RegExp(`&lt;(${MD_INLINE_TAGS})&gt;((?:(?!&lt;\\/?(?:${MD_INLINE_TAGS})&gt;)[\\s\\S])*?)&lt;\\/\\1&gt;`, 'gi')
const MD_SEP = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/
// A line that starts another block ends a table, as on GitHub and GitLab.
const MD_BLOCK = /^\s*(>|#{1,6}\s|```|<!--|<\/?details|<\/?summary|[-*+]\s|\d+[.)]\s)/i
const MD_HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/
// More columns than this is not drawn as a table: short rows are padded, so cells would grow as columns × rows.
const MD_MAX_COLS = 64
// Where a bare URL ends: trailing punctuation and closing marks belong to the sentence (as on GitHub). A loop, not a
// trailing regex, so a long run of dots stays linear.
// Where a bare URL ends: trailing punctuation and quotes are text. A trailing *, _ or ~ is only cut when the
// same character appears earlier on the line (seen), so it can close emphasis; otherwise it is part of the URL.
const mdUrlEnd = (u, seen = () => false) => {
  let end = u.length
  for (;;) {
    if (u.endsWith('&quot;', end)) end -= 6
    else if (u.endsWith('&#39;', end)) end -= 5
    else if (/[.,:;!?]/.test(u[end - 1] || '') || (/[*_~]/.test(u[end - 1] || '') && seen(u[end - 1]))) end--
    else return end
  }
}
// One attribute of an escaped tag. Attributes are read in order, so a quoted value never counts as an attribute
// of its own; values may be double-, single- or unquoted.
// Code spans of a line, in one pass: a backtick run opens a span that the next run of the same length closes;
// a run with no partner is plain text. Returns [start, end, content] for each span.
const mdCodeSpans = (str) => {
  const runs = [...str.matchAll(/`+/g)]
  const next = new Map() // run length -> indices of runs of that length, and how far they were used
  runs.forEach((r, k) => {
    const q = next.get(r[0].length) || { at: 0, list: [] }
    q.list.push(k)
    next.set(r[0].length, q)
  })
  const spans = []
  for (let k = 0; k < runs.length; k++) {
    const q = next.get(runs[k][0].length)
    while (q.at < q.list.length && q.list[q.at] <= k) q.at++
    if (q.at >= q.list.length) continue
    const close = runs[q.list[q.at]]
    const start = runs[k].index
    spans.push([start, close.index + close[0].length, str.slice(start + runs[k][0].length, close.index)])
    while (k + 1 < runs.length && runs[k + 1].index < close.index + close[0].length) k++
  }
  return spans
}
// The line with each code span replaced by fn(span text, content).
const mdCode = (str, fn) => {
  let out = ''
  let pos = 0
  for (const [a, b, c] of mdCodeSpans(str)) (out += str.slice(pos, a) + fn(str.slice(a, b), c)), (pos = b)
  return out + str.slice(pos)
}
const mdAttr = (attrs, name) => {
  for (const m of attrs.matchAll(/([^ \t\n\f\r=]+)(?:[ \t\n\f\r]*=[ \t\n\f\r]*(?:&quot;((?:(?!&quot;)[^<>])*)&quot;|&#39;((?:(?!&#39;)[^<>])*)&#39;|((?:(?!&quot;|&#39;)[^ \t\n\f\r<>])+)))?/g))
    if (m[1].toLowerCase() === name) return m[2] ?? m[3] ?? m[4] ?? ''
  return ''
}
/** Small, safe Markdown: everything is escaped first, then a few marks and plain tags (no attributes) become tags. */
// HTML comments, removed from the whole text in one pass before anything else reads it. A <!-- outside code
// opens a comment that the first --> after it closes, inside code or not. One that starts a line (an HTML
// block) may span lines, or hide the rest when never closed. One after text stays inside its line when that
// line is a block (heading, list, quote), else inside its paragraph; unclosed there, it is shown as text.
function mdStripComments(src) {
  // A line that ends a paragraph for an opener after text. A table row counts, so no comment crosses cells.
  const ends = (l) => !l.trim() || l.includes('|') || MD_BLOCK.test(l) || MD_HR.test(l) || /^\s{0,3}(=+|-+)\s*$/.test(l)
  // Code spans masked out; in a table row each cell pairs its own backticks, as the table renderer reads them.
  const sp = (c) => ' '.repeat(c.length)
  // Cells split on unescaped pipes only, as cells() reads a row.
  const maskOf = (t, row) => (row ? t.split(/(?<!\\)\|/).map((cell) => mdCode(cell, sp)).join('|') : mdCode(t, sp))
  const lineAt = (k) => src.slice(k, src.indexOf('\n', k) < 0 ? src.length : src.indexOf('\n', k))
  const parts = [] // the output, joined once at the end
  let head = '' // the first characters of the current output line, enough to spot a block marker
  const write = (t) => {
    parts.push(t)
    if (head.length < 64) head += t.slice(0, 64)
  }
  let pos = 0
  let fence = false
  let close = -1 // the last --> search: searches only move forward, so its answer is reused while it holds
  let from = Infinity
  const nextClose = (k) => (k >= from && (close < 0 || close >= k) ? close : ((from = k), (close = src.indexOf('-->', k))))
  let row = false // the current line is a table row
  let shown = -1 // up to here an opener after text is known to have no --> in reach
  while (pos < src.length) {
    let eol = src.indexOf('\n', pos)
    if (eol < 0) eol = src.length
    const lineStart = pos === 0 || src[pos - 1] === '\n'
    const seg = src.slice(pos, eol)
    const nl = eol < src.length ? '\n' : ''
    const isFence = lineStart && /^```/.test(seg)
    if (isFence) fence = !fence
    // A table row: a line with | that is a separator, sits right above one, or follows another row.
    if (lineStart) {
      const nextLine = lineAt(eol + 1)
      row = seg.includes('|') && (MD_SEP.test(seg.trim()) || MD_SEP.test(nextLine.trim()) || row)
    }
    let masked = fence || isFence ? '' : maskOf(seg, row)
    let next = -1 // where the text goes on after a comment that closed on a later line
    let done = 0 // the part of this line already written out
    let remask = 0
    let block // the logical line (what is left of it after an earlier comment) starts a block; read once
    for (let open = masked.indexOf('<!--'); open >= 0; open = masked.indexOf('<!--', Math.max(open + 4, done))) {
      const at = pos + open
      const c = nextClose(at + 4)
      let ok
      if (lineStart && !done && /^\s{0,3}$/.test(seg.slice(0, open))) {
        if (c < 0) return parts.join('') + seg.slice(0, open)
        ok = true
      } else {
        ok = at >= shown && c >= 0
        if (ok && c > eol) {
          // A block line or a table row keeps its comment on the line; no later opener here closes on it either.
          if (block === undefined) {
            block = MD_BLOCK.test((lineStart ? '' : head) + seg) || row
          }
          if (block) break
          // Every line after the opener's, up to the one holding -->, must still belong to the paragraph.
          for (let k = eol + 1; ok && k <= c; k = src.indexOf('\n', k) + 1 || src.length + 1)
            if (ends(lineAt(k))) (ok = false), (shown = k)
        } else if (ok && row && seg.slice(open, c - pos).includes('|')) ok = false
      }
      if (!ok) continue
      write(seg.slice(done, open) + ' ')
      // A comment closed on this line: go on in the same scan. A backtick inside it no longer pairs with later
      // ones, so the rest is masked again; after 50 such comments on one line the rest is shown as written.
      if (c < eol) {
        done = c + 3 - pos
        if (seg.slice(open, done).includes('`')) {
          if (++remask > 50) break
          masked = ' '.repeat(done) + maskOf(seg.slice(done), row)
        }
      } else {
        next = c + 3
        break
      }
    }
    if (next < 0) write(seg.slice(done) + nl), (pos = eol + 1), (head = '')
    else pos = next
  }
  return parts.join('')
}

function mdHtml(src) {
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
  // A whole [text](url) link while it is a placeholder: emphasis may wrap it but never cross its edge.
  const L = '\\u0001\\d+\\u0001[^\\u0001\\u0002]*\\u0002'
  // A link target is used only when it is plain http(s) text: no placeholder, quote or angle bracket can reach an href.
  const safeUrl = (u) => /^https?:\/\/[^\s<>"\u0000-\u0003]+$/.test(u)
  const unent = (u) => u.replace(/&amp;(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, '&$1;')
  const inline = (raw) => {
    // Code spans, bare URLs and link targets are set aside as placeholders, so no later rule can change them.
    const keep = []
    const urls = []
    const put = (html) => `\u0000${keep.push(html) - 1}\u0000`
    let s = esc(mdCode(raw.replace(/[\u0000-\u0003]/g, ''), (m, c) => put(`<code>${esc(c)}</code>`)))
      // HTML that GitHub and GitLab draw: comments hidden, images as their alt text, http links kept, wrappers dropped.
      // Each pattern stops at the next opening of its own kind, so a crafted line stays linear.
      .replace(/&lt;img\b((?:(?!&gt;|&lt;)[^<>])*)&gt;/gi, (m, at) => (mdAttr(at, 'alt') ? put(`<span class="md-img">${unent(mdAttr(at, 'alt'))}</span>`) : ''))
      .replace(/&lt;a\b((?:(?!&gt;|&lt;)[^<>])*)&gt;((?:(?!&lt;\/?a\b)[\s\S])*?)&lt;\/a&gt;/gi, (m, at, inner) => {
        const href = mdAttr(at, 'href')
        return safeUrl(href) ? `\u0001${urls.push(unent(href)) - 1}\u0001${inner}\u0002` : inner
      })
      .replace(/&lt;\/?(?:div|p|center|section)\b(?:(?!&gt;|&lt;)[^<>])*&gt;/gi, ' ')
      .replace(/&lt;\/?(?:span|picture|source|font)\b(?:(?!&gt;|&lt;)[^<>])*&gt;/gi, '\u0003')
      .replace(/&lt;br\b(?:(?!&gt;|&lt;)[^<>])*&gt;/gi, '<br>')
      // One pass for both link forms: a second pass matched the URL inside the href written by the first
      // and broke out of its quotes, so a PR description could add an event handler to the link.
      // URLs keep one level of balanced parentheses, and never contain [ or an unbalanced ( so a failed match ends early.
      .replace(
        /(\u0001\d+\u0001[^\u0001\u0002]*\u0002)|(!?)\[([^[\]]*)\]\((https?:\/\/(?:[^\s()[\]\u0000-\u0003]|\([^\s()[\]\u0000-\u0003]*\))+)\)|&lt;(https?:\/\/(?:(?!&lt;|&gt;)[^\s\u0000-\u0003])+)&gt;|(^|[\s(*_~]|&gt;)(https?:\/\/(?:(?!&lt;|&gt;)[^\s<()[\]\u0000-\u0003]|\((?:(?!&lt;|&gt;)[^\s<()[\]\u0000-\u0003])*\))+)/g,
        (m, anchor, img, text, url, auto, pre, bare, at, whole) => {
          // An HTML link already set aside keeps its label as written: nothing inside it is linked again.
          if (anchor) return anchor
          if (url && img) return `\u0001${urls.push(unent(url)) - 1}\u0001${put(`<span class="md-img">${text.replace(/\u0001\d+\u0001|[\u0002\u0003]/g, '') || 'image'}</span>`)}\u0002`
          if (url) return text ? `\u0001${urls.push(unent(url)) - 1}\u0001${text}\u0002` : m
          if (auto) return put(`<a href="${unent(auto)}" data-ext="1">${auto}</a>`)
          const seen = {} // each delimiter is looked up once per URL
          const link = bare.slice(0, mdUrlEnd(bare, (ch) => (seen[ch] ??= pre === ch || whole.lastIndexOf(ch, at) >= 0)))
          return `${pre}${put(`<a href="${unent(link)}" data-ext="1">${link}</a>`)}${bare.slice(link.length)}`
        }
      )
    for (let n = 0, prev; n < 8 && prev !== s; n++) (prev = s), (s = s.replace(MD_TAG_PAIR, (m, tag, inner) => `<${tag.toLowerCase()}>${inner}</${tag.toLowerCase()}>`))
    s = s
      .replace(new RegExp(`\\*\\*((?:${L}|[^*\\u0001\\u0002])+)\\*\\*`, 'g'), '<strong>$1</strong>')
      .replace(new RegExp(`(^|[\\s(>\\u0001])\\*((?:${L}|[^*\\s\\u0001\\u0002])(?:${L}|[^*\\u0001\\u0002])*)\\*`, 'g'), '$1<em>$2</em>')
      .replace(new RegExp(`(^|[\\s(>\\u0001])_((?:${L}|[^_\\s\\u0001\\u0002])(?:${L}|[^_\\u0001\\u0002])*)_(?=$|[\\s).,:;!?<\\u0002])`, 'g'), '$1<em>$2</em>')
      .replace(/:([a-z0-9_+-]+):/g, (m, k) => (Object.hasOwn(MD_EMOJI, k) ? MD_EMOJI[k] : m))
      // Last, so an entity written as text (&lt;b&gt;) never turns into a tag above.
      .replace(/&amp;(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, '&$1;')
    return s
      .replace(/\u0001(\d+)\u0001/g, (m, n) => `<a href="${urls[n]}" data-ext="1">`)
      .replace(/\u0002/g, '</a>')
      .replace(/\u0003/g, '')
      .replace(/\u0000(\d+)\u0000/g, function back(m, n) {
        return keep[n].replace(/\u0000(\d+)\u0000/g, back)
      })
  }
  const cells = (ln) => {
    let s = ln.trim()
    if (s.startsWith('|')) s = s.slice(1)
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
    return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
  }
  // Placeholder characters become spaces first, so every step below reads the same text.
  const lines = mdStripComments(String(src || '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0003]/g, ' ')).split('\n')
  let html = ''
  let list = null
  let code = null
  const closeList = () => list && ((html += `</${list}>`), (list = null))
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
    if (code !== null) {
      if (/^```/.test(ln)) (html += `<pre><code>${esc(code)}</code></pre>`), (code = null)
      else code += (code ? '\n' : '') + ln
      continue
    }
    if (/^```/.test(ln)) {
      closeList()
      code = ''
      continue
    }
    // <!-- outside code (code spans masked as inline() reads them) with no --> after it on this line.
    let m, t
    const sepLine = i + 1 < lines.length && ln.includes('|') && lines[i + 1].includes('|') && !MD_BLOCK.test(ln) ? lines[i + 1].trim() : ''
    const width = sepLine && MD_SEP.test(sepLine) ? cells(ln).length : 0
    if (width && width <= MD_MAX_COLS && width === cells(sepLine).length) {
      closeList()
      const head = cells(ln)
      const align = cells(sepLine).map((c) => (/^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : /^:-/.test(c) ? 'left' : ''))
      const cell = (tag, text, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${inline(text || '')}</${tag}>`
      html += `<div class="md-table"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>`
      for (i += 2; i < lines.length && lines[i].trim() && !MD_BLOCK.test(lines[i]) && !MD_HR.test(lines[i]); i++) {
        const row = cells(lines[i])
        html += `<tr>${head.map((_, k) => cell('td', row[k], k)).join('')}</tr>`
      }
      i--
      html += '</tbody></table></div>'
    } else if ((t = ln.trim()).startsWith('<') && (m = t.match(/^(<details(?:\s+open)?>)?(?:\s*<summary>(.*?)<\/summary>)?(?:\s*(<\/details>))?$/i)) && (m[1] || m[2] !== undefined || m[3])) {
      closeList()
      html += (m[1] ? `<details${/open/i.test(m[1]) ? ' open' : ''}>` : '') + (m[2] !== undefined ? `<summary>${inline(m[2])}</summary>` : '') + (m[3] ? '</details>' : '')
    } else if ((m = ln.match(/^(#{1,6})\s+(.*)/))) {
      closeList()
      const lvl = Math.min(6, m[1].length + 2)
      html += `<h${lvl}>${inline(m[2])}</h${lvl}>`
    } else if (MD_HR.test(ln)) {
      closeList()
      html += '<hr>'
    } else if ((m = ln.match(/^\s*[-*+]\s+(\[[ xX]\]\s+)?(.*)/))) {
      if (list !== 'ul') closeList(), (html += '<ul>'), (list = 'ul')
      // round 9, item 3: a task's state is a picture, not a check box nobody can press
      const done = m[1] && /x/i.test(m[1])
      const box = m[1] ? `<span class="md-task${done ? ' done' : ''}" role="img">${done ? '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>' : ''}</span> ` : ''
      html += `<li>${box}${inline(m[2])}</li>`
    } else if ((m = ln.match(/^\s*\d+[.)]\s+(.*)/))) {
      if (list !== 'ol') closeList(), (html += '<ol>'), (list = 'ol')
      html += `<li>${inline(m[1])}</li>`
    } else if ((m = ln.match(/^>\s?(.*)/))) {
      closeList()
      html += `<blockquote>${inline(m[1])}</blockquote>`
    } else if (!ln.trim()) closeList()
    else {
      closeList()
      const body = inline(ln)
      const under = body.trim() && lines[i + 1]?.match(/^\s{0,3}(=+|-+)\s*$/)
      if (under) (html += `<h${under[1][0] === '=' ? 3 : 4}>${body}</h${under[1][0] === '=' ? 3 : 4}>`), i++
      else if (body.trim()) html += `<p>${body}</p>`
    }
  }
  if (code !== null) html += `<pre><code>${esc(code)}</code></pre>`
  closeList()
  return html
}
/*@md-end*/

function mdRender(src) {
  const el = h('div', { class: 'md' })
  el.innerHTML = mdHtml(src)
  for (const x of el.querySelectorAll('.md-task')) x.setAttribute('aria-label', x.classList.contains('done') ? t('Done') : t('Not done'))
  el.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-ext]')
    if (!a) return
    e.preventDefault()
    openLink(a.getAttribute('href'))
  })
  return el
}

/** The last few answers of one kind of read, newest kept: a view opened again draws from them while it reads anew. */
function lastAnswers(max) {
  const m = new Map()
  return {
    get: (k) => m.get(k),
    delete: (k) => m.delete(k),
    clear: () => m.clear(),
    set(k, v) {
      m.delete(k)
      m.set(k, v)
      if (m.size > max) m.delete(m.keys().next().value)
    }
  }
}
function allowAhead(pressed) {
  if (!isShown()) return false
  if (pressed) return true
  const now = Date.now()
  aheadTimes = aheadTimes.filter((at) => now - at < 60_000)
  if (aheadTimes.length >= 8) return false
  aheadTimes.push(now)
  return true
}
function readAhead(key, fn, pressed = false) {
  const now = Date.now()
  if (now - (aheadReads.get(key)?.at || 0) < AHEAD_MS || !allowAhead(pressed)) return
  const p = fn()
  p.catch(() => {})
  aheadReads.set(key, { at: now, p })
}
function readNow(key, fn) {
  const a = aheadReads.get(key)
  aheadReads.delete(key)
  const age = a ? Date.now() - a.at : Infinity
  if (age >= 0 && age <= 1000) return { fresh: a.p.catch(fn) }
  return { preview: age >= 0 && age < AHEAD_MS ? a.p : null, fresh: fn() }
}
// A slow preview must never replace the fresh answer or its error.
async function withPreview({ preview, fresh }, draw) {
  if (!preview) return fresh
  let waiting = true
  preview.then((value) => waiting && draw(value), () => {})
  try {
    return await fresh
  } finally {
    waiting = false
  }
}
/** `fn(pressed)` runs when the pointer rests on `el` for a moment (false) or presses it (true). */
function aim(el, fn) {
  if (!el) return el
  let timer = null
  const go = (e) => {
    clearTimeout(timer)
    timer = null
    // a press on a control inside it (a checkbox, Approve) is not on its way to opening it
    const inner = e?.target?.closest?.('button, input, a, select')
    if (inner && inner !== el && el.contains(inner)) return
    try {
      fn(e?.type === 'pointerdown')
    } catch {}
  }
  el.addEventListener('pointerenter', (e) => e.pointerType !== 'touch' && (clearTimeout(timer), (timer = setTimeout(go, 50))))
  el.addEventListener('pointerleave', () => clearTimeout(timer))
  el.addEventListener('pointerdown', go)
  return el
}
const mrDetailKey = (it) => `mr|${it.url}`
const mrDetailRead = (it) => request('reviews.detail', { ...it, ci: undefined }, 90000)
const mrDetailLast = lastAnswers(12) // a request's address -> { at, d }: its detail as last read
const mrNoun = (it) => (it.provider === 'gitlab' ? t('merge request') : t('pull request'))
const mrRef = (it) => `${it.provider === 'gitlab' ? '!' : '#'}${it.number}`
const isOwnMr = (it) => it.roles?.length > 0 && it.roles.every((r) => r === 'mine' || r === 'repo') && it.roles.includes('mine')
const initials = (n) => (String(n || '?').replace(/[^A-Za-z0-9]/g, '')[0] || '?').toUpperCase()

/** The detail page of one pull/merge request: header, Overview / Commits / Changes / Pipeline, and the decision bar. */
async function reviewDetailSheet(it, tab = 'overview') {
  rvMarkSeen(it)
  const body = h('div', { class: 'mrd' }, h('div', { class: 'inline-skeleton', style: { margin: '16px' } }, h('span'), h('span'), h('span')))
  const refresh = h('button', { class: 'btn sm mrd-refresh', title: t('Refresh'), onClick: () => reread('manual') }, icon('refresh', 12), t('Refresh'))
  openSheet(`${mrRef(it)} · ${it.title}`, body, [
    // round 9o, item 18: where the bar has no room, Explain and AI review are icon buttons here, one click each
    h('button', { class: 'btn sm mrd-hdr-ai', title: t('AI explains what this changes and why, in plain words'), 'aria-label': t('Explain'), onClick: () => explainSheet({ item: it }) }, icon('wand', 12)),
    h('button', { class: 'btn sm mrd-hdr-ai', title: t('AI review…'), 'aria-label': t('AI review…'), onClick: () => aiReviewModal(it) }, icon('sparkle', 12)),
    h('button', { class: 'btn sm mrd-open', title: t('Open the {noun} in the browser', { noun: mrNoun(it) }), 'aria-label': t('Open in browser'), onClick: () => openLink(it.url) }, icon('open', 12), h('span', { class: 'btn-words' }, t('Open in browser'))),
    detachBtn(() => mrDesc(it, 'mrDetail'), () => state.sheets.at(-1) === sheet && closeSheet())
  ])
  const sheet = state.sheets[state.sheets.length - 1]
  sheet.openKey = 'mr:' + it.url // round 9j, item 10
  sheet.el.classList.add('wide-sheet', 'mr-detail')
  viewReloadSet('mr-page', sheet.el, () => reread('manual'))
  placeSheet(sheet.el)
  let d
  let fresh = true // false while `d` is a preview or the last answer of an earlier visit
  let wantTab = null // Changes or Pipeline, pressed while that earlier answer showed
  const actions = sheet.el.querySelectorAll('.sheet-head .btn:not(.mrd-refresh), .sheet-head .detach-btn')
  /** Until the fresh answer arrives, only the tabs and Refresh can be used (mouse or keyboard). */
  function lock() {
    for (const button of actions) button.inert = !fresh
    body.classList.toggle('mrd-stale', !fresh)
    for (const el of body.children) el.inert = !fresh && el !== tabs
  }
  let newest = true
  let reading = false
  let mergeBusy = false
  let lastRead = 0
  let revision = 0
  const posted = new Map()
  const choices = {}
  // known from the list here; in a detached tab (no list) from the detail and the project's checkout once loaded
  let own = isOwnMr(it)
  let localRepo = !!(state.status && (it.inOpenRepo || (state.reviews?.repo === state.repo && inThisRepo(it, state.reviews))))
  let checkout = null
  function heading() {
    const stateLabel = d.state === 'merged' ? t('Merged') : d.state === 'closed' ? t('Closed') : d.draft ? t('Draft') : t('Open|one')
    const ci = d.merge?.ci || it.ci
    return h(
      'div',
      { class: 'mrd-head' },
      h('h2', { class: 'mrd-title' }, d.title, h('span', { class: 'mrd-ref mono' }, ` ${mrRef(it)}`)),
      h(
        'div',
        { class: 'mrd-meta' },
        h('span', { class: `mrd-state s-${d.draft && d.state === 'open' ? 'draft' : d.state}` }, stateLabel),
        d.source && h('span', { class: 'mrd-route' }, h('span', { class: 'ref' }, icon('branch', 10), h('span', { class: 'ref-t' }, d.source)), icon('right', 12), h('span', { class: 'ref' }, icon('branch', 10), h('span', { class: 'ref-t' }, d.target))),
        h('span', { class: 'dim' }, t('{author} · opened {ago} · {repo}', { author: d.author, ago: ago(d.created), repo: it.repo })),
        // round 9, item 1: CI state once, in the merge box (Overview) and the Pipeline tab
      )
    )
  }
  const tabs = h('div', { class: 'mrd-tabs', role: 'tablist' })
  const pane = h('div', { class: 'mrd-pane' })
  function drawTabs(cur) {
    const TABS_MR = [
      ['overview', t('Overview')],
      ['commits', t('Commits'), d.commits.length],
      ['changes', t('Changes'), d.stats.files],
      ['pipeline', t('Pipeline')]
    ]
    clear(tabs)
    for (const [id, label, n] of TABS_MR) {
      const b = h('button', { class: `mrd-tab ${cur === id ? 'on' : ''}`, role: 'tab', 'aria-selected': cur === id, onClick: () => go(id) }, label, n != null && h('span', { class: 'mrd-count mono' }, String(n)))
      // on the way to Changes or Pipeline: read meanwhile, for what the fresh answer names
      if (id === 'changes') aim(b, (pressed) => fresh && readAhead(mrDiffKey(it), () => mrDiffRead(it), pressed))
      if (id === 'pipeline') aim(b, (pressed) => fresh && localRepo && d.headSha && pipesAheadOf({ sha: d.headSha, branch: d.source }, pressed))
      tabs.append(b)
    }
  }
  function go(id) {
    // Changes and Pipeline open their own page over this one (Back returns here)
    // Changes and Pipeline open their own page, with its own actions, for what the fresh answer names
    if (!fresh && (id === 'changes' || id === 'pipeline')) {
      wantTab = id
      if (!reading) reread('manual')
      return
    }
    wantTab = null
    if (id === 'changes') return reviewDiffSheet(it)
    if (id === 'pipeline') {
      if (localRepo && d.headSha) return openPipelines({ sha: d.headSha, branch: d.source })
      return openLink(it.provider === 'github' ? `${d.url}/checks` : it.provider === 'bitbucket' ? `${d.url.replace(/\/pull-requests\/\d+\/?$/, '')}/pipelines` : `${d.url}/pipelines`)
    }
    tab = id
    drawTabs(id)
    clear(pane).append(id === 'commits' ? commitsPane() : overviewPane())
  }

  const visible = () => sheet.el.isConnected && isShown()
  const poll = (e) => {
    if (!visible() || reading || mergeBusy || (e?.type === 'resize' && Date.now() - lastRead < 10000)) return
    reread('poll')
  }
  const timer = setInterval(poll, 15000)
  document.addEventListener('visibilitychange', poll)
  window.addEventListener('resize', poll)
  sheet.dispose = () => {
    revision++
    clearInterval(timer)
    document.removeEventListener('visibilitychange', poll)
    window.removeEventListener('resize', poll)
  }
  sheet.reviewItem = it
  sheet.posted = (comment) => {
    if (comment?.id != null && d && !d.comments.some((c) => c.id === comment.id)) {
      posted.set(comment.id, comment)
      d.comments.unshift(comment)
      pane.querySelector('.mrd-activity')?.replaceWith(activityBlock())
      if (visible()) {
        const row = pane.querySelector(`.mrd-comment[data-note-id="${CSS.escape(String(comment.id))}"]`)
        row?.scrollIntoView({ block: 'center' })
      }
    }
    reread('posted')
  }
  async function reread(reason) {
    const seq = ++revision
    reading = true
    lastRead = Date.now()
    if (reason === 'manual' || !d || !fresh) {
      refresh.disabled = true
      clear(refresh).append(h('span', { class: 'spinner sm' }), t('Refresh'))
    }
    try {
      const read = () => mrDetailRead(it)
      const now = reason === 'initial' ? await withPreview(readNow(mrDetailKey(it), read), (value) => {
        if (seq === revision && !mergeBusy) previewDetail(value)
      }) : await read()
      if (seq !== revision || mergeBusy) return
      if (d && fresh && now.commentsUnavailable) {
        now.comments = d.comments
      } else {
        // GitLab's notes list can lag behind a successful POST.
        for (const c of now.comments) posted.delete(c.id)
        now.comments.unshift(...posted.values())
      }
      const { comments, ...meta } = now
      const { comments: oldComments, ...oldMeta } = d || {}
      d = now
      fresh = true
      lock()
      mrDetailLast.set(it.url, { at: Date.now(), d: structuredClone(now) })
      const want = wantTab
      wantTab = null
      if (d.me) own = d.author === d.me
      checkout ||= checkoutOf(it).then((p) => {
        // found after the detail was drawn: Pipeline and the commits open here, not in the browser
        if (localRepo || !p || !sameRepoPath(p, state.repo)) return
        localRepo = true
        if (d && sheet.el.isConnected && !mergeBusy) drawDetail()
      })
      if (reason === 'action' || JSON.stringify(meta) !== JSON.stringify(oldMeta)) drawDetail()
      else if (JSON.stringify(comments) !== JSON.stringify(oldComments)) pane.querySelector('.mrd-activity')?.replaceWith(activityBlock())
      if (want && state.sheets.at(-1) === sheet) go(want)
    } catch (e) {
      if (seq !== revision) return
      wantTab = null
      // the answer of an earlier visit is not left on screen, locked, when this visit's read fails: the reason shows
      if (d && !fresh) {
        mrDetailLast.delete(it.url)
        for (const button of actions) button.inert = false
        d = null
      }
      if (!d && sheet.base) return notLoaded('mr', t('This {noun} could not be loaded', { noun: mrNoun(it) }))
      if (!d) append(clear(body), [h('div', { class: 'empty' }, icon('alert', 28), h('div', null, e.message), h('div', { class: 'empty-actions' }, h('button', { class: 'btn sm', onClick: () => reread('action') }, icon('refresh', 12), t('Try again'))) /* round 9v: the head keeps Open in browser: one door */)])
      else if (reason !== 'poll') toast(e.message, 'error')
    } finally {
      if (seq === revision) {
        reading = false
        refresh.disabled = mergeBusy
        clear(refresh).append(icon('refresh', 12), t('Refresh'))
      }
    }
  }

  async function editReviewers() {
    const original = d.reviewers.map((r) => ({ id: r.id, username: r.name, name: r.name }))
    const picker = peoplePicker(t('Search…'), { inline: true })
    picker.set(original)
    const search = $('.pp-input', picker.el)
    search.setAttribute('aria-label', t('Reviewers'))
    const status = h('div', { class: 'hint', role: 'status' })
    const content = h('div', { class: 'field mrd-picker' }, picker.el, status)
    let timer, seq = 0
    async function load(query) {
      const id = ++seq
      status.textContent = t('Loading members…')
      try {
        const { people, singleReviewer } = await request('reviews.members', { ...it, ci: undefined, query })
        if (id !== seq) return
        picker.setPeople(people.filter((p) => p.username !== d.author), null, singleReviewer)
        status.textContent = singleReviewer ? t('This GitLab server allows one reviewer. Choosing another replaces the current reviewer.') : ''
      } catch (e) {
        if (id === seq) status.textContent = t('Could not load members: {error}', { error: e.message })
      }
    }
    search.addEventListener('input', () => {
      clearTimeout(timer)
      seq++
      timer = setTimeout(() => load(search.value.trim()), 300)
    })
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') e.preventDefault()
    })
    load('')
    const saved = await dialog({ title: t('Edit reviewers'), content, ok: t('Save') })
    clearTimeout(timer)
    seq++
    if (!saved || !state.sheets.includes(sheet)) return
    const previous = original.map((r) => r.id)
    const ids = picker.value().map((r) => r.id)
    if (previous.length === ids.length && previous.every((id) => ids.includes(id))) return
    try {
      setBusy(1)
      const result = await request('reviews.setReviewers', { ...it, ci: undefined, previous, ids }, 90000)
      if (result.partial) toast(t('GitLab skipped some reviewers. Check the saved list.'), 'error')
      if (state.sheets.includes(sheet)) {
        d.reviewers = result.reviewers.map((r) => ({ ...r, state: d.approvals.names?.includes(r.name) ? 'approved' : 'pending' }))
        drawDetail()
      }
      refreshReviewsAfterAction()
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(-1)
      if (state.sheets.includes(sheet)) await reread('saved')
    }
  }

  function person(name, extra) {
    return h('div', { class: 'mrd-person' }, h('span', { class: 'mrd-avatar' }, initials(name)), h('span', { class: 'grow ellipsis' }, name), extra)
  }
  function activityBlock() {
    const sorted = [...d.comments].sort((a, b) => (newest ? -1 : 1) * (a.at - b.at || (a.id || 0) - (b.id || 0)))
    const order = h('button', {
      type: 'button', class: 'btn sm mrd-sort', title: newest ? t('Oldest first') : t('Newest first'),
      onClick: () => {
        newest = !newest
        order.closest('.mrd-activity').replaceWith(activityBlock())
        $('.mrd-sort', pane).focus({ preventScroll: true })
      }
    }, icon(newest ? 'down' : 'up', 12), newest ? t('Newest first') : t('Oldest first'))
    return h(
      'div',
      { class: 'mrd-activity' },
      h('div', { class: 'section-head mrd-sec' }, t('Activity'), h('span', { class: 'count' }, d.comments.length), h('span', { class: 'grow' }), order),
      d.comments.length
        ? h(
            'div',
            { class: 'mrd-thread' },
            sorted.map((c) =>
              h(
                'div',
                { class: `mrd-comment ${c.kind ? 'k-' + c.kind : ''}`, 'data-note-id': c.id },
                h('span', { class: 'mrd-avatar' }, initials(c.author)),
                h(
                  'div',
                  { class: 'grow', style: { minWidth: 0 } },
                  h(
                    'div',
                    { class: 'mrd-c-head' },
                    h('b', null, c.author),
                    c.kind === 'approved' && h('span', { class: 'mrd-tag ok' }, icon('check', 11), t('approved')),
                    c.kind === 'changes' && h('span', { class: 'mrd-tag bad' }, t('requested changes')),
                    c.file && h('span', { class: 'mono dim mrd-c-file' }, `${c.file}${c.line ? ':' + c.line : ''}`),
                    h('span', { class: 'dim' }, ago(c.at))
                  ),
                  mdRender(c.body)
                )
              )
            )
          )
        : h('div', { class: 'dim mrd-none' }, t('No comments yet'))
    )
  }
  function overviewPane() {
    const left = h(
      'div',
      { class: 'mrd-main' },
      h('div', { class: 'mrd-desc' }, h('div', { class: 'mrd-label' }, t('Description')), d.body.trim() ? mdRender(d.body) : h('div', { class: 'dim' }, t('No description'))),
      mergeWidget()
    )
    const activity = activityBlock()
    const stateIcon = (s) => (s === 'approved' ? h('span', { class: 'mrd-rs ok', title: t('Approved') }, icon('check', 12)) : s === 'changes' ? h('span', { class: 'mrd-rs bad', title: t('Requested changes') }, icon('x', 12)) : h('span', { class: 'mrd-rs', title: t('Waiting') }, icon('minus', 12)))
    const side = h(
      'aside',
      { class: 'mrd-side' },
      // round 9, item 1: author on the title line and approvals in the merge box, each once
      h('div', { class: 'mrd-box mrd-reviewers' },
        h('div', { class: 'mrd-label' }, t('Reviewers'),
          it.provider === 'gitlab' && d.state === 'open' && h('button', { type: 'button', class: 'link-btn mrd-edit-reviewers', 'aria-label': t('Edit reviewers'), onClick: editReviewers }, t('Edit…'))),
        d.reviewers.length ? d.reviewers.map((r) => person(r.name, stateIcon(r.state))) : h('div', { class: 'dim' }, t('None'))),
      // Bitbucket has no assignees
      it.provider !== 'bitbucket' && h('div', { class: 'mrd-box' }, h('div', { class: 'mrd-label' }, t('Assignees')), d.assignees.length ? d.assignees.map((a) => person(a)) : h('div', { class: 'dim' }, t('None'))),
      d.labels.length > 0 && h('div', { class: 'mrd-box' }, h('div', { class: 'mrd-label' }, t('Labels')), h('div', { class: 'mrd-labels' }, d.labels.map((l) => h('span', { class: 'pill role' }, l)))),
      // the number of files is on the Changes tab; the lines added and removed under their own name (round 9h, item 8: not a second "Changes")
      d.stats.add != null &&
        h('div', { class: 'mrd-box' }, h('div', { class: 'mrd-label' }, t('Lines')), h('div', { class: 'mono' }, d.stats.add != null && [h('span', { class: 'a' }, `+${d.stats.add}`), ' ', h('span', { class: 'd' }, `−${d.stats.del}`)]))
    )
    return h('div', { class: 'mrd-overview' }, left, side, activity)
  }
  // Like GitLab's merge widget: pipeline, then approvals (Approve / Revoke), then Merge with its options.
  function mergeWidget() {
    const m = d.merge || {}
    const ci = m.ci || it.ci
    const target = d.target ? ' ' + t('into {branch}', { branch: d.target }) : ''
    const open = d.state === 'open'
    const rowEl = (cls, ic, ...kids) => h('div', { class: `mrw-row ${cls}` }, h('span', { class: 'mrw-ic' }, ic), ...kids)
    const rowElShort = (short, ...a) => { const r = rowEl(...a); r.dataset.short = short; return r }
    const busy = (b, text) => ((b.disabled = true), clear(b).append(h('span', { class: 'spinner' }), text))
    async function act(b, action, options, text) {
      const keep = [...b.childNodes]
      if (mergeBusy) return
      mergeBusy = true
      refresh.disabled = true
      try {
        if (action === 'merge' && !options.auto) {
          const message = d.title + (options.squash ? '\n' + t('Commits are squashed into one.') : '') + (options.removeSource ? '\n' + t('The branch {branch} is deleted afterwards.', { branch: d.source }) : '')
          if (!(await confirmBox(t('Merge {ref}{target} now?', { ref: mrRef(it), target }), message, t('Merge'))) || !b.isConnected) return
        }
        busy(b, text)
        const r = await doReviewAction(it, action, options)
        widget.classList.add(`mrw-done-${action}`)
        toast({ approve: t('Approved: {title}', { title: it.title }), unapprove: t('Approval revoked: {title}', { title: it.title }), merge: r?.state === 'auto' ? t('Set to merge when the pipeline passes: {title}', { title: it.title }) : t('Merged: {title}', { title: it.title }) }[action])
        await new Promise((res) => setTimeout(res, 600))
        refreshReviewsAfterAction()
        if (state.sheets.includes(sheet)) {
          mergeBusy = false
          await reread('action')
        }
      } catch (e) {
        toast(e.message, 'error')
        b.disabled = false
        clear(b).append(...keep)
        widget.classList.add('rv-shake')
        setTimeout(() => widget.classList.remove('rv-shake'), 600)
      } finally {
        mergeBusy = false
        refresh.disabled = false
      }
    }
    const rows = []
    if (ci)
      rows.push(
        rowEl(`ci-${ci}`, ci === 'running' || ci === 'pending' ? h('span', { class: 'spinner sm' }) : ciIcon(ci), h('span', { class: 'grow' }, h('b', { class: 'nw' }, t('Pipeline {state}', { state: ciWord(ci) })), d.headSha && h('span', { class: 'dim mono ci-sha' }, ' · ' + d.headSha.slice(0, 8)) /* round 9t, item 3: a state and a sha, no sentence */))
      )
    const approvedBy = d.approvals.names || d.reviewers.filter((r) => r.state === 'approved').map((r) => r.name)
    const need = d.approvals.required
    const apText = approvedBy.length
      // round 9r, item 20: the box gives the count; the reviewers' list beside it already ticks who approved, so the box names
      // only those who approved and are not in that list ("you approved" stays, below)
      ? [h('b', null, need ? t('{given} of {need} approvals', { given: d.approvals.given, need }) : approvedBy.length === 1 ? t('{n} approval', { n: 1 }) : t('{n} approvals', { n: approvedBy.length })),
          ...(() => { const others = approvedBy.filter((n) => !d.reviewers.some((r) => r.name === n || r.username === n)); return others.length ? [h('span', { class: 'dim' }, ' · ' + t('also approved by {names}', { names: others.join(', ') }))] : [] })()]
      : need
        ? [h('b', null, need > 1 ? t('Requires {n} approvals', { n: need }) : t('Requires {n} approval', { n: need })), h('span', { class: 'dim' }, ' · ' + t('none yet'))]
        : [h('b', null, t('Approval is optional'))]
    const apOk = need ? d.approvals.given >= need : approvedBy.length > 0
    rows.push(
      rowEl(
        apOk ? 'ok' : '',
        icon(apOk ? 'check' : 'user', 13),
        h('span', { class: 'grow' }, ...apText, d.myApproved && h('span', { class: 'mrw-you' }, ' · ' + t('you approved'))),
        open && d.canApprove && !d.myApproved && h('button', { class: 'btn primary mrw-approve', onClick: (e) => act(e.currentTarget, 'approve', null, t('Approving…')) }, icon('check', 12), t('Approve')),
        open && !d.canApprove && !d.myApproved && d.approveBlock && h('span', { class: 'dim mrw-noapprove', title: d.approveError || '' }, d.approveBlock === 'own' ? t('You opened it, so you cannot approve it') : t('Approve is not shown: could not tell who is signed in')),
        open && d.myApproved && d.canUnapprove && h('button', { class: 'btn mrw-revoke', title: t('Take back your approval'), onClick: (e) => act(e.currentTarget, 'unapprove', null, t('Revoking…')) }, t('Revoke'))
      )
    )
    if (!open) rows.push(rowEl(d.state === 'merged' ? 'merged' : '', icon(d.state === 'merged' ? 'merge' : 'x', 13), h('span', { class: 'grow' }, h('b', null, d.state === 'merged' ? t('Merged') : t('Closed')))))
    else {
      const squash = h('input', { type: 'checkbox' })
      squash.checked = choices.squash ?? !!m.squash
      squash.onchange = () => { choices.squash = squash.checked }
      const remove = h('input', { type: 'checkbox' })
      remove.checked = choices.remove ?? !!m.removeSource
      remove.onchange = () => { choices.remove = remove.checked }
      const opts = () => ({ squash: squash.checked, removeSource: remove.checked })
      const can = m.ready || m.canAuto
      rows.push(
        rowElShort(
          mergeShort(m),
          `mrw-merge ${m.ready ? 'ok' : m.autoSet ? 'auto' : 'blocked'}`,
          icon('merge', 13),
          h(
            'div',
            { class: 'grow mrw-merge-body' },
            h('div', null, m.autoSet ? h('b', null, t('Set to merge when the pipeline passes')) : m.ready ? h('b', null, t('Ready to merge{target}', { target })) : h('b', null, t('Merge blocked')), !m.ready && !m.autoSet && m.reason && h('span', { class: 'dim' }, ` · ${mergeReason(m.reason)}`)),
            (can || ci === 'running' || ci === 'pending') && h('div', { class: 'mrw-opts' }, h('label', { class: 'check' }, remove, t('Delete source branch')), h('label', { class: 'check' }, squash, t('Squash commits')))
          ),
          m.ready
            ? h('button', { class: 'btn primary mrw-merge-btn', onClick: (e) => act(e.currentTarget, 'merge', opts(), t('Merging…')) }, icon('merge', 12), t('Merge now…'))
            : m.canAuto && !m.autoSet
              ? h('button', { class: 'btn primary mrw-merge-btn', title: t('GitLab merges it as soon as the pipeline passes'), onClick: (e) => act(e.currentTarget, 'merge', { ...opts(), auto: true }, t('Setting…')) }, h('span', { class: 'spinner sm' }), t('Merge when pipeline passes'))
              : !m.autoSet && (ci === 'running' || ci === 'pending')
                ? h('button', { class: 'btn primary mrw-merge-btn', title: t('Merges in the background as soon as the pipeline passes (and whatever else it waits for)'), onClick: async (e) => ((e.currentTarget.disabled = true), await queueMerge([it], false, opts()), toast(t('{ref} merges when the pipeline passes', { ref: mrRef(it) }))) }, h('span', { class: 'spinner sm' }), t('Merge when pipeline passes'))
                : !m.autoSet && h('button', { class: 'btn mrw-merge-btn', disabled: true, title: m.reason ? mergeReason(m.reason) : '', 'aria-label': t('Merge'), 'aria-description': m.reason ? mergeReason(m.reason) : null }, icon('merge', 12), t('Merge'))
        )
      )
    }
    const widget = h('div', { class: 'mrw' }, ...rows)
    return widget
  }

  function commitsPane() {
    if (!d.commits.length) return h('div', { class: 'empty' }, t('No commits'))
    return h(
      'div',
      { class: 'mrd-commits' },
      d.commits.map((c) =>
        h(
          'button',
          {
            class: 'mrd-commit',
            title: localRepo ? t('Show this commit') : t('Open this commit in the browser'),
            onClick: async () => {
              if (localRepo && (await call('commitShow', { hash: c.sha }).then(() => true, () => false))) return openCommit(c.sha)
              openLink(it.provider === 'github' ? `${d.url}/commits/${c.sha}` : it.provider === 'bitbucket' ? `${d.url.replace(/\/pull-requests\/\d+\/?$/, '')}/commits/${c.sha}` : `${d.url}/diffs?commit_id=${c.sha}`)
            }
          },
          h('span', { class: 'mono dim' }, c.sha.slice(0, 7)),
          h('span', { class: 'grow ellipsis' }, c.subject),
          h('span', { class: 'dim' }, c.author),
          h('span', { class: 'dim mrd-when' }, ago(c.at))
        )
      )
    )
  }

  function drawDetail() {
    const title = $('.sheet-title', sheet.el)
    title.textContent = it.provider === 'gitlab' ? t('Merge request') : t('Pull request')
    title.title = `${mrRef(it)} · ${d.title}`
    // round 9p, item 20: where the word does not fit (es at 320: "Solicitud de f…") the heading is the request's number
    // round 9r, row 28: measured unrounded, and again when the pane changes width, so no language keeps a cut title
    const word = title.textContent
    const fitTitle = () => {
      if (!title.isConnected) return
      title.textContent = word
      const cs = getComputedStyle(title)
      const rg = document.createRange(); rg.selectNodeContents(title)
      if (title.scrollWidth > title.clientWidth + 1 || rg.getBoundingClientRect().width > title.getBoundingClientRect().width - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0) + 0.25) title.textContent = mrRef(it)
      // round 9v, part 5 (one door): the number once: when the head shows it, the heading's own copy steps aside
      for (const r of sheet.el.querySelectorAll('.mrd-title > .mrd-ref')) r.hidden = title.textContent === mrRef(it)
    }
    title.__fit = fitTitle
    requestAnimationFrame(fitTitle)
    if (window.ResizeObserver && !title.__fitRo) { title.__fitRo = new ResizeObserver(() => title.__fit?.()); title.__fitRo.observe(title.parentElement) }
    const scroller = $('.sheet-body', sheet.el)
    const scroll = scroller.scrollTop
    const bar = h(
      'div',
      { class: 'mrd-bar' },
      h('span', { class: 'dim grow' }, own ? t('Your own {noun}', { noun: mrNoun(it) }) : d.state !== 'open' ? (d.state === 'merged' ? t('This {noun} is merged', { noun: mrNoun(it) }) : d.state === 'closed' ? t('This {noun} is closed', { noun: mrNoun(it) }) : t('This {noun} is {state}', { noun: mrNoun(it), state: mrStateWord(d.state) })) : ''),
      // round 9o, item 18: Approve or Merge first (the state), then Request changes…, Comment…, Explain and AI review…; never behind "…"
      d.state === 'open' && !own && h('button', { class: 'btn mrd-extra mrd-changes', 'aria-label': t('Request changes…'), onClick: () => reviewDialog(it, 'changes') }, icon('x', 12), h('span', { class: 'btn-words' }, t('Request changes…'))),
      d.state === 'open' && h('button', { class: 'btn mrd-comment-btn', 'aria-label': t('Comment…'), onClick: () => reviewDialog(it, 'comment') }, icon('edit', 12), h('span', { class: 'btn-words' }, t('Comment…'))),
      h('button', { class: 'btn mrd-extra mrd-ai', title: t('AI explains what this changes and why, in plain words'), onClick: () => explainSheet({ item: it }) }, icon('wand', 12), t('Explain')),
      h('button', { class: 'btn mrd-extra mrd-ai', onClick: () => aiReviewModal(it) }, icon('sparkle', 12), t('AI review…'))
    )
    fitMrBar(bar)
    // One bar: while the box's Approve / Merge rows are not wholly in view, the bar itself shows the state and those buttons first
    const state = h('div', { class: 'mrd-bar-state', hidden: true, role: 'group', 'aria-label': t('Merge') })
    bar.prepend(state)
    append(clear(body), [heading(), tabs, pane, bar])
    lock()
    go(tab === 'commits' ? 'commits' : 'overview')
    scroller.scrollTop = scroll
    // round 9t, item 8: a button of the box counts as in view only when all of it is: below the sticky heading and above the bar's top edge
    const topEdge = () => Math.max(scroller.getBoundingClientRect().top, ...[...body.querySelectorAll('*')].filter((e) => e.getClientRects().length && getComputedStyle(e).position === 'sticky' && !e.closest('.mrd-bar') && e.getBoundingClientRect().top <= scroller.getBoundingClientRect().top + 60).map((e) => e.getBoundingClientRect().bottom))
    // round 9u, part 4: what a person reads is the button's words. It counts as in view while its words, their whole
    // height, are below the sticky heading and above the bar's top; then the bar has no copy, otherwise the bar has it.
    // Asked of the page itself: a point 1.5 px inside the words' top line, their middle and 1.5 px inside their bottom
    // line each hit the button (not the heading, the bar or anything else over it); the bottom and top edges passed in
    // are kept as a first, cheap answer
    const words = (b) => {
      const rg = document.createRange(); rg.selectNodeContents(b)
      const rs = [...rg.getClientRects()].filter((q) => q.width > 0.5 && q.height > 0.5)
      if (!rs.length) return null
      return { top: Math.min(...rs.map((q) => q.top)), bottom: Math.max(...rs.map((q) => q.bottom)), x: (Math.min(...rs.map((q) => q.left)) + Math.max(...rs.map((q) => q.right))) / 2 }
    }
    const whole = (b, bottom, top = topEdge()) => {
      const r = words(b)
      if (!r || r.bottom - 1.5 > bottom + 2 || r.top + 1.5 < top - 2) return false
      return [r.top + 1.5, (r.top + r.bottom) / 2, r.bottom - 1.5].every((y) => { if (y < 0 || y > innerHeight) return false; const e = document.elementFromPoint(r.x, y); return !!e && (e === b || b.contains(e)) })
    }
    const boxBtns = () => [...body.querySelectorAll('.mrw .mrw-approve, .mrw .mrw-merge-btn')]
    const sync = () => {
      // round 9v, part 5, item 1: measured as drawn by itself (a button hidden below is not hit by elementFromPoint)
      const had = document.activeElement
      for (const b of boxBtns()) b.style.removeProperty('opacity'), b.style.removeProperty('pointer-events')
      for (let i = 0; i < 4 && syncOnce(); i++);
      // round 9n: the bar's height can go back and forth with what it holds; then a copy whose button is in sight above it steps aside
      const top = Math.min(scroller.getBoundingClientRect().bottom, bar.getBoundingClientRect().top), st = scroller.getBoundingClientRect().top
      const seen = new Set([...body.querySelectorAll('.mrw .mrw-approve, .mrw .mrw-merge-btn')].filter((b) => whole(b, top) || b === document.activeElement).map((b) => b.textContent.trim())) // the one the keyboard is on is the one drawn
      for (const c of state.querySelectorAll('button[data-of]')) c.hidden = seen.has(c.textContent.trim())
      // round 9o, item 19: the bar's words never stand beside the box's own state line
      const tEdge = topEdge() // round 9u, item 1: a row under the sticky heading is not in sight
      const boxSeen = [...body.querySelectorAll('.mrw .mrw-row')].some((r) => { const q = r.getBoundingClientRect(); return q.height > 0 && q.bottom > Math.max(st, tEdge) + 0.5 && q.top < top - 0.5 })
      state.querySelector('.mrd-bar-t')?.classList.toggle('mrd-t-off', boxSeen)
      state.hidden = !state.querySelector('button[data-of]:not([hidden])') && (boxSeen || !state.querySelector('button[data-of]'))
      bar.classList.toggle('with-state', !state.hidden)
      // round 9v, part 5, item 1: exactly one of each drawn. While the bar holds a button, the box's own is hidden, in
      // the same frame; the focus goes with it, to the bar's copy and back
      const copies = state.hidden ? [] : [...state.querySelectorAll('button[data-of]')].filter((c) => !c.hidden)
      for (const b of boxBtns()) {
        const copy = copies.find((c) => c.textContent.trim() === b.textContent.trim())
        // not drawn, yet still in the Tab order (visibility would take it out): reaching it scrolls it into sight, and then it is drawn again
        // not drawn and out of the Tab order while the bar's copy (drawn, in the Tab order) stands for it
        // not drawn while the bar's copy stands for it, yet in the Tab order: the keyboard reaching it draws it (and steps the copy aside)
        if (copy && had !== b) b.style.setProperty('opacity', '0'), b.style.setProperty('pointer-events', 'none'); else b.style.removeProperty('opacity'), b.style.removeProperty('pointer-events')
        if (copy && had === b) copy.focus({ preventScroll: true })
      }
      if (had && had.matches?.('button[data-of]') && !had.isConnected) { const back = boxBtns().find((b) => b.textContent.trim() === had.textContent.trim()); back?.focus({ preventScroll: true }) }
      else if (had && had.matches?.('button[data-of]') && (had.hidden || state.hidden)) { const back = boxBtns().find((b) => b.textContent.trim() === had.textContent.trim() && b.style.opacity !== '0'); back?.focus({ preventScroll: true }) }
    }
    const syncOnce = () => {
      if (!bar.isConnected) return false
      const rows = [...body.querySelectorAll('.mrw .mrw-row')].filter((row) => row.querySelector('.mrw-approve, .mrw-merge-btn'))
      const btns = rows.flatMap((row) => [...row.querySelectorAll('.mrw-approve, .mrw-merge-btn')]).filter((b) => !b.disabled && b.getAttribute('aria-disabled') !== 'true') // round 9o, item 18: a disabled Merge takes no room (the box says why)
      const sr = scroller.getBoundingClientRect(), br = bar.getBoundingClientRect()
      // round 9h, item 8: the bar copies the buttons only while none of the box's own buttons is on screen (never both)
      // round 9n: judged against the bar as it is with the state in it, so the choice does not flip as the bar's height changes
      const bottom = Math.min(sr.bottom, br.top)
      // round 9j, item 1: a button counts as seen only when it is wholly visible above the bar; until then the bar shows it
      const unseen = btns.filter((b) => !whole(b, bottom)) // round 9t, item 8: until all of it is in view the bar has it
      const show = unseen.length > 0
      const key = unseen.map((b) => b.textContent.trim()).join('|')
      if (state.dataset.k !== key) { clear(state); state.dataset.k = key }
      if (show && !state.childNodes.length) {
        const full = (row) => [...row.querySelectorAll('.mrw-merge-body > div:first-child, .grow')].slice(0, 1).map((n) => n.textContent.replace(/\s+/g, ' ').trim())[0] || [...row.childNodes].filter((n) => n.nodeName !== 'BUTTON' && !n.querySelector?.('button')).map((n) => n.textContent.trim()).filter(Boolean).join(' ')
        const last = rows.filter((row) => full(row)).slice(-1)[0]
        const text = last ? full(last) : ''
        const short = last?.dataset.short || text
        state.append(h('span', { class: 'mrd-bar-t ellipsis', title: text, 'aria-hidden': 'true' }, mergeLongOf.has(short) ? [h('span', { class: 'mrd-long' }, mergeLongOf.get(short)), h('span', { class: 'mrd-short' }, short)] : short), h('span', { class: 'sr-only' }, text), ...unseen.map((b) => h('button', { class: 'btn' + (b.classList.contains('primary') ? ' primary' : ''), 'data-of': b.classList.contains('mrw-approve') ? 'approve' : 'merge', disabled: b.disabled, title: b.title || null, onClick: () => b.click() }, b.textContent.trim())))
      }
      if (!show) clear(state)
      state.hidden = !show
      bar.classList.toggle('with-state', show)
      const top0 = bar.getBoundingClientRect().top
      fitMrBar(bar, true) // round 9n: the state's buttons came or went: one row again
      // the bar's height changed with it: what is seen above it changed too, so look once more
      // round 9n: the bar's height changed with it, so what is seen above it changed too: tell the caller to look again
      const b2 = Math.min(sr.bottom, bar.getBoundingClientRect().top)
      // round 9u, part 4: by the same rule as above (the words, whole), so a second look never undoes the first
      return btns.filter((b) => !whole(b, b2)).map((b) => b.textContent.trim()).join('|') !== key
    }
    if (!scroller._mrdSync) { scroller._mrdSync = true; scroller.addEventListener('scroll', () => scroller._mrdSyncFn?.(), { passive: true }); addEventListener('resize', () => scroller._mrdSyncFn?.()) }
    scroller._mrdSyncFn = sync
    // round 9v: the keyboard reaching a box button the bar holds for now: it is drawn again at once, the bar's copy steps aside
    body.addEventListener('focusin', (e) => { const b = e.target; if (!(b instanceof Element) || !b.matches('.mrw .mrw-approve, .mrw .mrw-merge-btn') || b.style.opacity !== '0') return; b.scrollIntoView({ block: 'nearest' }); sync() })
    body.addEventListener('focusout', (e) => { if (e.target instanceof Element && e.target.matches('.mrw .mrw-approve, .mrw .mrw-merge-btn')) requestAnimationFrame(sync) })
    // round 9n: the bar's height settles a moment later (its fit): look again then
    if (window.ResizeObserver) { let raf = 0; new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => scroller._mrdSyncFn === sync && sync()) }).observe(bar) }
    requestAnimationFrame(sync)
    // round 9t, item 8: and again after the fonts load and after the page's late parts arrive
    document.fonts?.ready.then(() => scroller._mrdSyncFn === sync && sync())
    if (window.MutationObserver) { let raf2 = 0; const mo = new MutationObserver(() => { if (!bar.isConnected) return mo.disconnect(); cancelAnimationFrame(raf2); raf2 = requestAnimationFrame(() => scroller._mrdSyncFn === sync && sync()) }); mo.observe(pane, { childList: true, subtree: true }) }
  }
  function previewDetail(value) {
    d = value
    if (d.me) own = d.author === d.me
    fresh = false
    drawDetail()
  }
  // Opened before: its last answer shows at once, read-only, until the fresh answer redraws what changed.
  const last = mrDetailLast.get(it.url)
  if (last && Date.now() - last.at < 30 * 60_000) previewDetail(structuredClone(last.d))
  await reread('initial')
}

/* =========================================================================
   CI status, undo, branch clean-up, conflict resolver, review diffs
   ========================================================================= */
const ciIcon = (st) => icon(st === 'passed' ? 'check' : st === 'failed' ? 'x' : st === 'running' ? 'refresh' : st === 'pending' ? 'history' : 'minus', 11) // round 9o, item 24: pending its own mark (the stage marks too)
/* =========================================================================
   Pipelines: GitHub Actions runs / GitLab pipelines, their jobs and logs
   ========================================================================= */

const pipeJobsLast = lastAnswers(20) // repository|project|run -> its jobs as last read
const jobLogLast = lastAnswers(4) // repository|project|job -> the log of a job that has ended (it does not change)
const JOB_ENDED = new Set(['passed', 'failed', 'canceled', 'skipped'])
const PIPE_LABEL = { passed: t('Passed'), failed: t('Failed'), running: t('Running'), pending: t('Pending'), canceled: t('Canceled'), manual: t('Manual'), skipped: t('Skipped') }
// round 9o, item 15: durations in each language's units
const dur = (s) => (s == null ? '' : s < 60 ? t('{s}s|dur', { s }) : s < 3600 ? t('{m}m {s}s|dur', { m: Math.floor(s / 60), s: s % 60 }) : t('{h}h {m}m|dur', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) }))
const pipeBadge = (st) => h('span', { class: `ci ci-${st} pipe-state` }, ciIcon(st), ciLabel(st))

/* =========================================================================
   Pipelines tab: the latest runs of every branch in one place
   ========================================================================= */
let pipesTimer = null
// round 9h, item 6: every source GitLab, GitHub and Bitbucket can send, in words (an unknown one stays as sent)
const PIPE_SRC = {
  push: t('push'), web: t('run by hand'), api: 'API', trigger: t('trigger'), schedule: t('schedule'), external: t('external'), chat: t('chat'),
  webide: t('web IDE'), pipeline: t('downstream'), parent_pipeline: t('child'), merge_request_event: t('merge request'),
  external_pull_request_event: t('external pull request'), ondemand_dast_scan: t('security scan'), ondemand_dast_validation: t('security scan'),
  security_orchestration_policy: t('security policy'), container_registry_push: t('image pushed'), duo_workflow: t('AI workflow'),
  pull_request: t('pull request'), pull_request_target: t('pull request'), pull_request_review: t('review'), pull_request_review_comment: t('review'),
  workflow_dispatch: t('run by hand'), repository_dispatch: t('dispatch'), workflow_run: t('after another workflow'), workflow_call: t('called by a workflow'),
  release: t('release'), merge_group: t('merge queue'), issue_comment: t('comment'), issues: t('issue'), check_run: t('check'), check_suite: t('check'),
  deployment: t('deployment'), deployment_status: t('deployment'), create: t('branch or tag created'), delete: t('branch or tag deleted'),
  page_build: t('pages'), status: t('status'), registry_package: t('package'), discussion: t('discussion'), fork: t('fork'), watch: t('star'), label: t('label'), milestone: t('milestone'), project: t('project'), gollum: t('wiki')
}
/** A pipeline's ref the way GitLab shows it: a merge request as !N, a tag with its icon, else the branch. */
// round 9n, F5: a branch or tag name looks the same everywhere: the Graph's label (sans, its icon, radius 4)
const nameChip = (name, kind = 'branch', cls = '') => h('span', { class: `ref ref-name ${kind === 'tag' ? 'tag' : ''} ${cls}`.trim(), title: kind === 'tag' ? t('Tag {name}', { name }) : name }, icon(kind === 'tag' ? 'tag' : 'branch', 10), h('span', { class: 'ref-t' }, name))
function refChip(p) {
  if (p.pr) return h('span', { class: 'ref pc-mr', title: t('Pull request #{n} from {branch}', { n: p.pr, branch: p.branch }) }, icon('pr', 10), h('span', { class: 'ref-t' }, `#${p.pr}`))
  const mr = String(p.branch || '').match(/^refs\/merge-requests\/(\d+)\/(head|merge)$/)
  if (mr) return h('span', { class: 'ref pc-mr', title: p.branch }, icon('pr', 10), h('span', { class: 'ref-t' }, `!${mr[1]}`))
  if (p.tag) return h('span', { class: 'ref tag', title: t('Tag {name}', { name: p.branch }) }, icon('tag', 10), h('span', { class: 'ref-t' }, p.branch))
  return h('span', { class: 'ref', title: p.branch }, icon('branch', 10), h('span', { class: 'ref-t' }, p.branch || '?'))
}
// The last list per repository: the tab shows it at once, then refreshes in the background.
const pipesCache = new Map() // repo → { at, data, full }
let pipesLoading = null
const pipesAhead = new Set() // repositories whose rows were asked ahead
/** The Pipelines tab's rows, asked once per repository after it has loaded (one light request), so its first visit has them. */
function readPipesAhead() {
  const repo = state.repo
  if (DETACHED || !repo || !state.status?.oid || !isShown() || pipesCache.has(repo) || pipesAhead.has(repo)) return
  pipesAhead.add(repo)
  setTimeout(() => {
    if (state.repo !== repo || pipesCache.has(repo) || pipesLoading?.repo === repo) return
    call('pipelines', { all: true, light: true }).then(
      (data) => !pipesCache.has(repo) && pipesLoading?.repo !== repo && pipesCache.set(repo, { at: Date.now(), data, full: false }),
      () => {} // the tab asks itself, and says why it cannot
    )
  }, 300)
}
function refreshPipes(repo) {
  if (pipesLoading?.repo === repo) return pipesLoading.p
  const had = pipesCache.get(repo)
  // first time: the bare list first (one request), so rows show while the details load
  // rows read moments ago (ahead of the visit): the details only. Older rows are read again first
  const steps = had?.full || (had?.data && Date.now() - had.at < 5000) ? [{ all: true }] : [{ all: true, light: true }, { all: true }]
  const redraw = () => state.repo === repo && state.tab === 'pipelines' && !document.querySelector('.overlay, .sheet') && renderView({ force: true })
  const p = (async () => {
    try {
      for (const args of steps) {
        const data = await request('git', { op: 'pipelines', repo, args }, 120000) // this repository's, also when another one opened meanwhile
        pipesCache.set(repo, { at: Date.now(), data, full: !args.light })
        if (args.light) redraw() // the rows now; the details follow
      }
    } catch (e) {
      // no list yet: the tab says why; a list already shown stays, with a toast
      if (!pipesCache.get(repo)?.data) pipesCache.set(repo, { at: Date.now(), error: e.message, english: e.english, http: e?.data?.kind === 'http-login' ? e.data : null })
      else {
        pipesCache.set(repo, { ...pipesCache.get(repo), at: Date.now(), tried: Date.now() }) // not asked again at once
        if (state.tab === 'pipelines' && state.repo === repo) toast(e.message, 'error') // not for a repo left behind
      }
    } finally {
      pipesLoading = null
      redraw()
    }
  })()
  pipesLoading = { repo, p }
  return p
}
async function viewPipelinesTab() {
  clearTimeout(pipesTimer)
  const root = h('div', { class: 'view pipes-tab' })
  if (noRemoteWhy(state.status)) return (root.append(noRemoteNotice()), root)
  const repo = state.repo
  const c = pipesCache.get(repo)
  // stale (or details missing): refresh in the background; a failure waits for Try again
  if (!pipesLoading && !c?.error && (!c || (!c.full && Date.now() - (c.tried || 0) > 4000) || Date.now() - c.at > 4000)) refreshPipes(repo)
  if (!c?.data) {
    if (c?.error && !pipesLoading) {
      const again = () => (pipesCache.delete(repo), renderView({ force: true }))
      // round 9, item 1: one message and one Try again
      // round 9q, item 7: the MR tab's order: what is wrong (or the sign-in box) first, then what could not be loaded
      if (c.http) root.append(httpBar(c.http, again))
      else root.append(...problemNotices([c.english && /refused the saved Git login/.test(c.english) ? c.english : c.error], again)) // round 9u, part 5, B: a refused login known by its English words; round 9r, item 1: the MR tab's notice bar, or its sign-in box as it stands there
      // round 9s, item 15: the notice above says it; no second message below it
      return root
    }
    root.append(h('div', { class: 'skeleton-list' }, ...Array.from({ length: 6 }, () => h('div', { class: 'skeleton-row' }, h('span', { class: 'bar' })))))
    return root
  }
  const data = c.data
  const updating = !!pipesLoading && pipesLoading.repo === repo
  viewReloadSet('pipelines', root, () => refreshPipes(repo))
  const f = (state.pipeFilter ||= { state: 'all', text: '' })
  const counts = { all: data.items.length, running: 0, failed: 0, passed: 0 }
  for (const p of data.items) {
    if (p.state === 'running' || p.state === 'pending') counts.running++
    else if (p.state === 'failed') counts.failed++
    else if (p.state === 'passed') counts.passed++
  }
  const chips = h(
    'div',
    { class: 'segmented rv-filter' },
    [
      ['all', t('All')],
      ['running', t('Running')],
      ['failed', t('Failed')],
      ['passed', t('Passed')]
    ].map(([k, l]) => h('button', { class: f.state === k ? 'on' : '', onClick: () => ((f.state = k), renderView({ force: true })) }, l, h('span', { class: `rv-n ${k === 'failed' && counts.failed ? 'hot-bad' : k === 'running' && counts.running ? 'hot' : ''}` }, String(counts[k]))))
  )
  const search = h('input', { type: 'text', class: 'rv-search', placeholder: t('Filter pipelines…'), title: t('Filter by branch, title or who started it…'), 'aria-label': t('Filter by branch, title or who started it…'), value: f.text, onInput: (e) => ((f.text = e.target.value), draw()) })
  root.append(
    h('div', { class: 'history-bar' }, chips, h('span', { class: 'grow' }), h('span', { class: 'dim pipes-src', style: { fontSize: 'var(--text-sm)' } }, `${{ github: 'GitHub Actions', bitbucket: 'Bitbucket Pipelines' }[data.kind] || 'GitLab CI'} · ${data.host}`), h('button', { class: 'btn sm pipes-open', title: t('Open in browser'), 'aria-label': t('Open in browser'), onClick: () => openLink(data.web) }, icon('open', 12), h('span', { class: 'btn-words' }, t('Open in browser')))),
    h('div', { class: 'rv-filters' }, h('div', { class: 'rv-search-wrap' }, icon('search', 12), search))
  )
  const list = h('div', { class: 'pipe-list' })
  root.append(list)
  function draw() {
    const words = f.text.toLowerCase().split(/\s+/).filter(Boolean)
    const items = data.items.filter((p) => (f.state === 'all' || (f.state === 'running' ? p.state === 'running' || p.state === 'pending' : p.state === f.state)) && words.every((w) => `${p.branch} ${p.title} ${p.name} ${p.by} ${p.sha}`.toLowerCase().includes(w)))
    clear(list)
    if (!items.length) return list.append(h('div', { class: 'empty' }, !data.items.length && icon('check', 28), h('div', null, data.items.length ? t('Nothing matches') : t('No pipelines yet')), h('div', { class: 'dim' }, data.items.length ? t('Clear the filter to see every pipeline.') : t('Push a commit; its pipeline shows up here.'))))
    fitPipeColumns(list)
    list.append(h('div', { class: 'pc-head' }, h('span', null, t('Status')), h('span', null, t('Pipeline')), h('span', null, t('Branch / commit')), h('span', null, t('Stages')), h('span', null, t('Started by')), h('span')))
    for (const p of items)
      list.append(
        h(
          'button',
          { class: `pipe-row pr-${p.state}`, 'data-open-key': 'pipe:' + p.id, onClick: () => openPipelines({ branch: p.branch, openId: p.id, run: p, runProject: data.project, fromTab: true }), _aim: (pressed) => pipesAheadOf({ branch: p.branch, openId: p.id, project: data.project }, pressed) },
          // status, with how long it took and when
          h('div', { class: 'pc-status' }, pipeBadge(p.state), h('div', { class: 'dim pc-time', title: fmtDate(p.at * 1000, 'sec') }, p.duration != null && [icon('history', 10), dur(p.duration), ' · '], ago(p.finished || p.at))),
          // what it ran on: the commit's message, the pipeline number, what started it
          h('div', { class: 'pc-main' }, h('div', { class: 'ellipsis pc-title', title: p.commitTitle || p.title || '' }, p.commitTitle || p.title || p.name), h('div', { class: 'pc-sub' }, h('span', { class: 'pc-id' }, p.name), p.event && h('span', { class: 'pill pc-src' }, PIPE_SRC[p.event] || String(p.event).replace(/_/g, ' ')))),
          // branch, tag or merge request, and the commit
          h('div', { class: 'pc-ref' }, refChip(p), h('span', { class: 'mono dim pc-sha' }, icon('commit', 10), (p.sha || '').slice(0, 8))),
          // the stages, like GitLab's dots
          h('div', { class: 'pc-stages' }, (p.stages || []).map((s) => h('span', { class: `pc-dot st-${s.state}`, title: s.jobs > 1 ? t('{name}: {state} ({n} jobs)', { name: s.name, state: ciLabel(s.state), n: s.jobs }) : t('{name}: {state} ({n} job)', { name: s.name, state: ciLabel(s.state), n: s.jobs }) }, s.state === 'passed' ? icon('check', 9) : s.state === 'failed' ? icon('x', 9) : s.state === 'running' ? h('span', { class: 'spinner sm' }) : s.state === 'canceled' ? icon('minus', 9) : s.state === 'pending' ? icon('history', 9) : null))),
          // narrow: number, branch, duration and age on one line (the cells above are hidden there)
          h('div', { class: 'pc-line' }, h('span', { class: 'pc-id' }, p.name), refChip(p), h('span', { class: 'pc-line-t' }, [p.duration != null ? dur(p.duration) : null, ago(p.finished || p.at)].filter(Boolean).join(' · '))),
          // who started it
          h('div', { class: 'pc-by', title: p.byName || p.by || '' }, (p.by || p.byName) ? [h('span', { class: 'mrd-avatar' }, initials(p.byName || p.by)), h('span', { class: 'ellipsis' }, p.by || p.byName)] : null),
          icon('right', 14)
        )
      )
  }
  draw()
  // runs still going: look again shortly while the tab is open
  if (counts.running) pipesTimer = setTimeout(() => state.tab === 'pipelines' && !document.querySelector('.overlay, .sheet') && renderView({ force: true }), 15000)
  return root
}

/** Open the pipeline sheet: the list for the branch, or straight into one pipeline. */
// The reads of a Pipelines page, by what they ask: started ahead by the row or tab that leads to it
const pipesKey = (args) => `pipes|${state.repo}|${JSON.stringify([args.branch ?? null, args.sha ?? null, args.project ?? null])}`
const pipeJobsKey = (id, project) => `jobs|${state.repo}|${JSON.stringify(project ?? null)}|${id}`
const jobLogKey = (id, project) => `log|${state.repo}|${JSON.stringify(project ?? null)}|${id}`
function pipesAheadOf({ branch, sha, openId, project } = {}, pressed = false) {
  // Spend the last hover read on the jobs the row opens.
  if (openId != null) readAhead(pipeJobsKey(openId, project), () => call('pipelineJobs', { id: openId, project }), pressed)
  readAhead(pipesKey({ branch, sha, project }), () => call('pipelines', { branch, sha, project }), pressed)
}
// round 9f, item 2: fromTab - opened over the Pipelines tab's own list: the sheet is the run (titled by it, no second
// list, no "Pipelines ›"); its close or Back is the way back to the tab's list
async function openPipelines({ branch, sha, openId, jobId, project, run, runProject, fromTab = false } = {}) {
  const body = h('div', { class: 'pipes' }, h('div', { class: 'inline-skeleton' }, h('span'), h('span'), h('span')))
  let listBranch = null
  // the view on screen, for Detach: the list, a run or a job's log, with the project of the answer it came from
  const onScreen = { pipelineId: openId ?? null, jobId: jobId ?? null, runBranch: openId != null ? branch || null : null, runSha: run?.sha || null, project: project || (openId != null && runProject) || null }
  const descNow = () => {
    // a scope the tab can open again: a run's own branch, else its commit; the list's branch, else the checked-out commit
    const onRun = onScreen.pipelineId != null
    const b = sha ? null : onRun ? onScreen.runBranch : branch || listBranch || state.status?.branch || null
    const s = sha || (b ? null : (onRun && onScreen.runSha) || state.status?.oid || null)
    const sheet = { kind: 'pipelines', ...(b ? { branch: b } : {}), ...(s ? { sha: s } : {}), ...(onScreen.pipelineId != null ? { pipelineId: onScreen.pipelineId } : {}), ...(onScreen.jobId != null ? { jobId: onScreen.jobId } : {}), project: onScreen.project }
    return { sheet, label: t('Pipelines {ref}', { ref: b || s?.slice(0, 7) || 'HEAD' }) }
  }
  const detach = detachBtn(
    async () => {
      if (!onScreen.project) onScreen.project = (await call('pipelines', { branch, sha, project })).project || null // still loading: ask once
      if (!onScreen.project) throw new Error(t('This pipeline could not be loaded'))
      return descNow()
    },
    // close only the view that was sent: the sheet may have moved to another run while Orca opened the tab
    (sent) => state.sheets.at(-1) === sheet && JSON.stringify(sent.sheet) === JSON.stringify(descNow().sheet) && closeSheet()
  )
  openSheet(t('Pipelines · {branch}', { branch: refLabel(branch) || (DETACHED ? sha?.slice(0, 7) : state.status?.branch) || 'HEAD' }), body, detach ? [detach] : [])
  const sheet = state.sheets[state.sheets.length - 1]
  sheet.el.classList.add('wide-sheet')
  placeSheet(sheet.el)
  let timer = null
  let shown = false // the tab's first run has been drawn
  sheet.dispose = () => clearTimeout(timer)
  const alive = () => state.sheets.includes(sheet) && document.body.contains(sheet.el)
  const later = (fn, ms) => {
    clearTimeout(timer)
    timer = setTimeout(() => alive() && fn(), ms)
  }

  // a detached tab reads from and acts on only the project it was opened for (R15)
  // Later list refreshes may follow a new remote unless this is a detached tab.
  const firstProject = project || runProject
  let listAhead = true
  // the last answer: nothing but the way back can be used, and the fresh draw sets the next poll
  function lockPreview() {
    for (const el of body.children) for (const x of el.classList.contains('history-bar') ? el.querySelectorAll(':scope > :not(.crumb)') : [el]) x.inert = true
    if (detach) detach.inert = true
  }
  viewReloadSet('pipeline-sheet', sheet.el, () => showList())
  async function showList() {
    sheet.openKey = null
    plainRunTitle()
    const seq = ++showSeq
    clearTimeout(timer) // the view left behind sets no more reads
    let data
    const target = listAhead ? firstProject : project
    // Only the initial list opens a run. Going back during its preview supersedes both reads.
    const id = listAhead ? openId : null
    // a run opened by its id: its jobs are read beside the list, not after it
    const jobsKey = id == null ? null : pipeJobsKey(id, target)
    const jobsAsked = jobsKey && { key: jobsKey, ...readNow(jobsKey, () => call('pipelineJobs', { id, project: target })) }
    jobsAsked?.fresh.catch(() => {})
    try {
      const read = () => call('pipelines', { branch, sha, project: target })
      const list = listAhead ? readNow(pipesKey({ branch, sha, project: target }), read) : { fresh: read() }
      listAhead = false
      // The hover budget may have covered the jobs alone, so don't wait for the list to preview them.
      let showingJobs = false
      if (jobsAsked && run) {
        const preview = jobsAsked.preview || (list.preview && jobsAsked.fresh)
        preview?.then((jobs) => {
          if (data || !alive() || seq !== showSeq) return // the fresh list owns the view even if the run is gone
          showingJobs = true
          drawPipeline(run, { project: target }, jobs, true)
        }, () => {})
      }
      data = await withPreview(list, (value) => {
        if (alive() && seq === showSeq && !showingJobs && !fromTab) drawList(value, true)
      })
    } catch (e) {
      if (seq !== showSeq) return
      showSeq++
      return append(clear(body), [errorBox(e, () => showList())])
    }
    if (!alive() || seq !== showSeq) return
    listBranch = data.branch || null
    if (id != null) {
      const it = data.items.find((x) => String(x.id) === String(id))
      if (it) return showPipeline(it, data, jobsAsked)
      // a run that has left the recent list: read it by its id
      let one
      try {
        one = await call('pipeline', { id, project: target || data.project })
      } catch (e) {
        if (!alive() || seq !== showSeq) return
        if (sheet.base && (e.english || e.message) === 'not found') return notLoaded('pipeline')
        if (sheet.base) return append(clear(body), [errorBox(e, () => showList())])
      }
      if (!alive() || seq !== showSeq) return
      if (one?.item) return showPipeline(one.item, { ...data, caps: one.caps || data.caps, project: one.project || data.project }, jobsAsked)
      // round 9f: a run opened from the tab has no list behind it: it says the run is gone (not another run)
      if (fromTab) return append(clear(body), [h('div', { class: 'empty pipe-gone' }, icon('alert', 28), h('div', null, notLoadedText('pipeline')))])
    }
    // the chip pressed over the tab: straight to the run whose state it shows (the newest for its commit)
    // round 9g, item 4: the chip opens the run whose state it shows: on its commit and in its state, even when a
    // newer run exists on the same commit or branch
    if (fromTab && data.items.length) {
      const same = (x) => sha && x.sha && (x.sha.startsWith(sha) || sha.startsWith(x.sha))
      const ciSt = state.ci?.sha && sha && state.ci.sha.startsWith(sha) ? state.ci.state : null
      const pick = data.items.find((x) => String(x.id) === String(onScreen.pipelineId ?? openId)) || data.items.find((x) => same(x) && (!ciSt || x.state === ciSt)) || data.items.find(same) || data.items[0]
      return showPipeline(pick, data)
    }
    if (detach) detach.inert = false
    drawList(data, false)
  }
  function drawList(data, preview) {
    const target = project || data.project
    if (!preview) Object.assign(onScreen, { pipelineId: null, jobId: null, runBranch: null, runSha: null, project: project || data.project || null })
    append(clear(body), [
      h('div', { class: 'history-bar' }, h('span', { class: 'dim' }, data.sha ? t('{n} runs of commit {sha}', { n: data.items.length, sha: String(data.sha).slice(0, 7) }) : data.branch ? t('{n} recent on {branch}', { n: data.items.length, branch: data.branch }) : t('{n} recent on all branches', { n: data.items.length })), h('span', { class: 'grow' }), h('button', { class: 'btn sm', onClick: () => openLink(data.web) }, icon('open', 12), t('Open in browser'))),
      data.items.length
        ? h(
            'div',
            { class: 'pipe-list' },
            data.items.map((p) =>
              h(
                'button',
                { class: `pipe-row s-${p.state}`, onClick: () => showPipeline(p, data), _aim: (pressed) => readAhead(pipeJobsKey(p.id, target), () => call('pipelineJobs', { id: p.id, project: target }), pressed) },
                pipeBadge(p.state),
                // round 9g, item 3: the same parts as the tab's rows: the commit's title, then the number, the ref chip (!142 for a
                // merge request) and the commit; the time and age stay whole, the ref takes the …
                h('div', { class: 'pipe-main' }, h('div', { class: 'ellipsis pipe-title', title: p.commitTitle || p.title || '' }, p.commitTitle || p.title || (p.sha || '').slice(0, 7) || t('Pipeline')), h('div', { class: 'pipe-meta' }, h('b', { class: 'pc-id' }, p.name), refChip(p), h('span', { class: 'mono dim pc-sha' }, (p.sha || '').slice(0, 7)))),
                h('span', { class: 'dim mono pipe-when', title: p.at ? fmtDate(p.at * 1000, 'sec') : '' }, [p.duration != null ? dur(p.duration) : null, ago(p.finished || p.at)].filter(Boolean).join(' · ')),
                icon('right', 13)
              )
            )
          )
        : h('div', { class: 'empty' }, icon('commit', 28), h('div', null, t('No pipelines for this branch yet')))
    ])
    if (preview) lockPreview()
    else if (data.items.some((p) => p.state === 'running' || p.state === 'pending')) later(showList, 10000)
  }

  // round 9g, item 1: the sheet's title names the run; in a job's log it is the way back: "Pipeline #318 › unit tests"
  // round 9j, item 6: a job's log carries its way back in the title bar: "Pipelines › Pipeline #318" from the chip,
  // "Pipeline #318" from the tab, each part a link back; the title the sheet had comes back when the log is left
  let plainTitle = null
  function setLogTitle(p, data) {
    const tt = sheet.el.querySelector('.sheet-title')
    if (!tt) return
    if (plainTitle == null) plainTitle = tt.textContent
    const run = t('Pipeline {name}', { name: p.name })
    tt.title = (fromTab ? '' : t('Pipelines') + ' › ') + run
    append(clear(tt), [
      !fromTab && h('button', { class: 'crumb sheet-title-crumb', onClick: showList }, t('Pipelines')),
      !fromTab && icon('right', 12),
      h('button', { class: 'crumb sheet-title-crumb', onClick: () => showPipeline(p, data) }, run)
    ])
  }
  function plainRunTitle() {
    const tt = sheet.el.querySelector('.sheet-title')
    if (tt && plainTitle != null && !fromTab) { tt.textContent = plainTitle; tt.title = plainTitle }
  }
  function setRunTitle(p, j, data) {
    const tt = sheet.el.querySelector('.sheet-title')
    if (!tt) return
    const run = t('Pipeline {name}', { name: p.name })
    tt.title = j ? `${run} › ${j.name}` : run
    if (!j) return void (tt.textContent = run)
    append(clear(tt), [h('button', { class: 'crumb sheet-title-crumb', onClick: () => showPipeline(p, data) }, run), icon('right', 12), h('span', { class: 'ellipsis' }, j.name)])
  }
  let showSeq = 0 // the newest draw of this sheet: an answer for an older one is dropped
  async function showPipeline(p, data, asked) {
    const seq = ++showSeq
    if (fromTab) setRunTitle(p)
    else plainRunTitle()
    clearTimeout(timer)
    const target = project || data.project
    sheet.openKey = 'pipe:' + p.id // round 9j, item 10
    Object.assign(onScreen, { pipelineId: p.id, jobId: null, runBranch: p.branch || null, runSha: p.sha || null, project: target || null })
    const key = pipeJobsKey(p.id, target)
    const read = asked?.key === key ? asked : readNow(key, () => call('pipelineJobs', { id: p.id, project: target }))
    // read before (the way back from a job's log): its jobs show at once, to read only, until read again
    const had = pipeJobsLast.get(key)
    if (had) drawPipeline(p, data, had, true)
    else append(clear(body), [h('div', { class: 'inline-skeleton' }, h('span'), h('span'), h('span'))])
    let jobs
    try {
      jobs = await withPreview(read, (value) => {
        if (alive() && seq === showSeq) drawPipeline(p, data, value, true)
      })
    } catch (e) {
      if (!alive() || seq !== showSeq) return
      pipeJobsLast.delete(key)
      // the tab's own run, gone since the list was read: not loaded, as for an unknown run
      if (sheet.base && !shown && (e.english || e.message) === 'not found') return notLoaded('pipeline')
      return append(clear(body), [errorBox(e, () => showList())])
    }
    if (!alive() || seq !== showSeq) return
    pipeJobsLast.set(key, jobs)
    if (detach) detach.inert = false
    shown = true
    if (jobId != null) {
      // a tab detached on a job's log opens on it (a job no longer in the run leaves the run on screen)
      const j = jobs.find((x) => String(x.id) === String(jobId))
      jobId = null
      if (j) return showLog(p, j, data)
    }
    drawPipeline(p, data, jobs, false)
  }
  function drawPipeline(p, data, jobs, preview) {
    const target = project || data.project
    // every action shows it is working on its own button, then reloads the pipeline
    const act = async (action, label, extra = {}, btn) => {
      const was = btn ? [...btn.childNodes] : null
      if (btn) {
        btn.disabled = true
        append(clear(btn), [h('span', { class: 'spinner' }), t('Sending…')])
      }
      try {
        await call('pipelineAct', { id: p.id, action, ...extra, project: target })
        toast(t('{action}. The pipeline updates here as it runs.', { action: label }))
        p = { ...p, state: action === 'cancel' ? 'canceled' : 'pending' }
        later(() => showPipeline(p, data), 1200)
      } catch (e) {
        toast(e.message, 'error')
        if (btn) {
          btn.disabled = false
          append(clear(btn), was)
        }
      }
    }
    // a Bitbucket pipeline paused at a manual step is still running there: Cancel stops it
    const running = p.state === 'running' || p.state === 'pending' || (data.kind === 'bitbucket' && p.state === 'manual')
    const failed = jobs.filter((j) => j.state === 'failed')
    const stages = [...new Set(jobs.map((j) => j.stage))]
    append(clear(body), [
      h(
        'div',
        { class: 'history-bar pd-bar' },
        h('span', { class: 'pd-facts' },
          !fromTab && h('button', { class: 'crumb', onClick: showList }, t('Pipelines')),
          !fromTab && icon('right', 12),
          pipeBadge(p.state),
          !fromTab && h('b', null, p.name),
          h('span', { class: 'dim' }, [p.sha?.slice(0, 7), dur(p.duration)].filter(Boolean).join(' · '))),
        h('span', { class: 'pd-acts' },
        failed.length > 0 && data.caps?.retryFailed !== false && h('button', { class: 'btn sm', onClick: (e) => act('retryFailed', t('Retrying the failed jobs'), {}, e.currentTarget) }, icon('refresh', 12), t('Retry failed')),
        !running && h('button', { class: 'btn sm', onClick: (e) => act('retry', t('Pipeline restarted'), {}, e.currentTarget) }, icon('refresh', 12), t('Retry all')),
        running && h('button', { class: 'btn sm danger', onClick: async (e) => (await confirmBox(t('Cancel pipeline {name}?', { name: p.name }), t('Running jobs are stopped.'), t('Cancel pipeline'), true)) && act('cancel', t('Pipeline canceled'), {}, e.currentTarget) }, icon('x', 12), t('Cancel…')),
        h('button', { class: 'btn sm pd-open', title: t('Open in browser'), 'aria-label': t('Open in browser'), onClick: () => openLink(p.url) }, icon('open', 12), h('span', { class: 'btn-words' }, t('Open in browser'))))
      ),
      failed.length > 0 &&
        h(
          'div',
          { class: 'pipe-failed' },
          icon('alert', 15),
          h('div', { class: 'grow' }, h('b', null, failed.length === 1 ? t('{n} job failed', { n: failed.length }) : t('{n} jobs failed', { n: failed.length }))),  // round 9f, item 4: the names stand on the job cards below, once
          h('button', { class: 'btn primary', title: t('Show the log of {job}', { job: failed[0].name }), 'aria-label': t('Show the error') + ': ' + t('Show the log of {job}', { job: failed[0].name }), onClick: () => showLog(p, failed[0], data) }, icon('alert', 12), t('Show the error'))
        ),
      h(
        'div',
        { class: 'pipe-stages' },
        stages.map((st) =>
          h(
            'div',
            { class: 'pipe-stage' },
            h('div', { class: 'section-head' }, st),
            jobs
              .filter((j) => j.stage === st)
              .map((j) =>
                h(
                  'div',
                  { class: `pipe-job s-${j.state}`, role: 'button', tabindex: 0, onClick: () => showLog(p, j, data), onKeydown: (e) => e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ') && !e.repeat && (e.preventDefault(), showLog(p, j, data)), _aim: (pressed) => !(JOB_ENDED.has(j.state) && jobLogLast.get(jobLogKey(j.id, target))) && readAhead(jobLogKey(j.id, target), () => call('jobLog', { id: j.id, project: target }), pressed) },
                  h('span', { class: `ci ci-${j.state} pipe-dot`, title: ciLabel(j.state) }, ciIcon(j.state)),
                  h('span', { class: 'pipe-job-name' }, j.name, j.allowFailure && h('span', { class: 'dim' }, ' ' + t('(allowed to fail)'))),
                  h('span', { class: 'dim mono' }, dur(j.duration)),
                  /* round 9r, item 19: with one failed job "Retry failed" above sends the same thing: only that stays */
                  j.state === 'failed' && data.caps?.retryJob !== false && !(failed.length === 1 && data.caps?.retryFailed !== false) && h('button', { class: 'icon-btn', title: t('Retry this job'), onClick: (e) => (e.stopPropagation(), act('retryJob', t('Retrying {name}', { name: j.name }), { job: j.id }, e.currentTarget)) }, icon('refresh', 12))
                )
              )
          )
        )
      ),
      !jobs.length && h('div', { class: 'empty' }, t('No jobs'), h('div', { class: 'dim' }, t('This pipeline has no jobs yet. Refresh in a moment.')))
    ])
    if (preview) lockPreview()
    else if (running) later(() => showPipeline(p, data), 10000)
  }

  async function showLog(p, j, data) {
    const seq = ++showSeq
    setLogTitle(p, data) // round 9j, item 6: the way back in the title bar, from both doors
    clearTimeout(timer)
    const target = project || data.project
    sheet.openKey = 'pipe:' + p.id
    Object.assign(onScreen, { pipelineId: p.id, jobId: j.id, runBranch: p.branch || null, runSha: p.sha || null, project: target || null })
    append(clear(body), [h('div', { class: 'inline-skeleton' }, h('span'), h('span'), h('span'))])
    const logKey = jobLogKey(j.id, target)
    let r = JOB_ENDED.has(j.state) && jobLogLast.get(logKey)
    try {
      if (!r) r = await withPreview(readNow(logKey, () => call('jobLog', { id: j.id, project: target })), (value) => {
        if (alive() && seq === showSeq) drawLog(p, j, data, value, true)
      })
      if (JOB_ENDED.has(j.state)) jobLogLast.set(logKey, r)
    } catch (e) {
      if (!alive() || seq !== showSeq) return
      return append(clear(body), [h('div', { class: 'history-bar' }, h('button', { class: 'btn sm', onClick: () => showPipeline(p, data) }, icon('left', 12), p.name), h('span', { class: 'grow' }), j.url && h('button', { class: 'btn sm pipe-log-open', onClick: () => openLink(j.url) }, icon('open', 12), t('Open in browser'))), h('div', { class: 'empty' }, icon('alert', 28), h('div', null, e.message))])
    }
    if (!alive() || seq !== showSeq) return
    if (detach) detach.inert = false
    drawLog(p, j, data, r, false)
  }
  function drawLog(p, j, data, r, preview) {
    const BAD = /(##\[error\]|\berror\b|\bfailed\b|\bfailure\b|exception|✗|✖|ERR!|FATAL|exit code [1-9])/i
    const lines = r.log.split('\n')
    let firstBad = -1
    const pre = h('div', { class: 'pipe-log' })
    const frag = document.createDocumentFragment()
    lines.forEach((ln, i) => {
      const bad = BAD.test(ln)
      if (bad && firstBad < 0) firstBad = i
      frag.append(h('div', { class: `pl ${bad ? 'bad' : ''}` }, h('span', { class: 'pl-n' }, String(i + 1)), h('span', { class: 'pl-t' }, ln.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z /, ''))))
    })
    pre.append(frag)
    const errors = lines.filter((l) => BAD.test(l)).length
    // step through the error lines (n / total), or show only them; find any text; wrap long lines
    const bads = () => [...pre.querySelectorAll('.pl.bad:not(.hide)')]
    let at = -1
    const counter = h('span', { class: 'dim mono pl-counter' }, errors ? `${errors}` : '')
    const goErr = (d) => {
      const list = bads()
      if (!list.length) return
      at = (at + d + list.length) % list.length
      pre.querySelector('.pl.cur')?.classList.remove('cur')
      list[at].classList.add('cur')
      list[at].scrollIntoView({ block: 'center' })
      counter.textContent = `${at + 1} / ${list.length}`
    }
    const onlyErr = h('input', { type: 'checkbox' })
    onlyErr.addEventListener('change', () => {
      pre.classList.toggle('only-bad', onlyErr.checked)
      store.set('pipeOnlyErrors', onlyErr.checked)
    })
    const wrap = h('input', { type: 'checkbox', checked: store.get('pipeWrap', true) })
    pre.classList.toggle('wrap', wrap.checked)
    wrap.addEventListener('change', () => (pre.classList.toggle('wrap', wrap.checked), store.set('pipeWrap', wrap.checked)))
    let findT = null
    const find = h('input', { type: 'text', class: 'pl-find', placeholder: t('Find in log…'), spellcheck: 'false' })
    const found = h('span', { class: 'dim mono' })
    find.addEventListener('input', () => {
      clearTimeout(findT)
      findT = setTimeout(() => {
        const q = find.value.trim().toLowerCase()
        let n = 0
        let first = null
        for (const row of pre.children) {
          const hit = q && row.lastChild.textContent.toLowerCase().includes(q)
          row.classList.toggle('hit', !!hit)
          if (hit && !n++) first = row
        }
        found.textContent = q ? (n ? (n === 1 ? t('{n} line', { n }) : t('{n} lines', { n })) : t('no match')) : ''
        first?.scrollIntoView({ block: 'center' })
      }, 200)
    })
    find.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return
      const hits = [...pre.querySelectorAll('.pl.hit')]
      if (!hits.length) return
      const cur = hits.findIndex((x) => x.classList.contains('cur'))
      pre.querySelector('.pl.cur')?.classList.remove('cur')
      const next = hits[(cur + (e.shiftKey ? -1 : 1) + hits.length) % hits.length]
      next.classList.add('cur')
      next.scrollIntoView({ block: 'center' })
    })
    const live = j.state === 'running' || j.state === 'pending'
    append(clear(body), [
      // the way back and the error bar stay on screen together while the log scrolls
      h(
        'div',
        { class: 'pipe-top' },
      h(
        'div',
        { class: 'history-bar pipe-crumbs pipe-jobhead' },
        // round 9i, item 3 and 9j, item 6: one head for a job's log from both doors; the way back is in the sheet's
        // title bar (setLogTitle), here the job's state and its whole name, then its actions
        h('span', { class: 'pj-name' }, pipeBadge(j.state), h('b', { class: 'pj-job', title: j.name }, j.name), live && h('span', { class: 'pl-live' }, h('i'), t('live'))),
        h('span', { class: 'grow' }),
        j.state === 'failed' && data.caps?.retryJob !== false && h('button', { class: 'btn sm', onClick: async (e) => { const b = e.currentTarget; b.disabled = true; append(clear(b), [h('span', { class: 'spinner' }), t('Sending…')]); try { await call('pipelineAct', { id: p.id, action: 'retryJob', job: j.id, project: project || data.project }); toast(t('Retrying {name}', { name: j.name })); later(() => showPipeline({ ...p, state: 'pending' }, data), 1200) } catch (err) { toast(err.message, 'error'); b.disabled = false; append(clear(b), [icon('refresh', 12), t('Retry job')]) } } }, icon('refresh', 12), t('Retry job')),
        false && h('button', { class: 'btn sm', title: t('Jump to the first error line'), onClick: () => pre.querySelector('.pl.bad')?.scrollIntoView({ block: 'center' }) }, icon('alert', 12), errors > 1 ? t('{n} error lines', { n: errors }) : t('{n} error line', { n: errors })),
        h('button', { class: 'btn sm', onClick: () => copy(r.log).then(() => toast(t('Log copied'))) }, icon('copy', 12), t('Copy log')),
        h('button', { class: 'btn sm pd-open', title: t('Open in browser'), 'aria-label': t('Open in browser'), onClick: () => openLink(j.url) }, icon('open', 12), h('span', { class: 'btn-words' }, t('Open in browser')))
      ),
      h(
        'div',
        { class: 'pipe-logbar' },
        errors > 0
          ? h('div', { class: 'pl-errnav' }, icon('alert', 13), h('b', null, errors === 1 ? t('{n} error line', { n: errors }) : t('{n} error lines', { n: errors })), h('button', { class: 'icon-btn', title: t('Previous error'), onClick: () => goErr(-1) }, icon('left', 13)), counter, h('button', { class: 'icon-btn', title: t('Next error'), onClick: () => goErr(1) }, icon('right', 13)), h('label', { class: 'check' }, onlyErr, t('Errors only')))
          : h('div', { class: 'pl-errnav ok' }, icon('check', 13), live ? t('No errors so far') : t('No error lines found')),
        h('span', { class: 'grow' }),
        h('div', { class: 'pl-findrow' }, find, found, h('label', { class: 'check' }, wrap, t('Wrap')))
      )
      ),
      r.truncated && h('div', { class: 'dim pipe-note' }, t('Showing the last part of a long log.')),
      pre
    ])
    if (store.get('pipeOnlyErrors', false) && errors) (onlyErr.checked = true), pre.classList.add('only-bad')
    // a running job: follow its log (stays at the bottom unless scrolled up)
    if (preview) lockPreview()
    else if (live) {
      const stick = () => pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 40
      later(async () => {
        const wasBottom = stick()
        const keep = pre.scrollTop
        await showLog(p, { ...j }, data)
        const np = body.querySelector('.pipe-log')
        if (np && !wasBottom) np.scrollTop = keep
      }, 5000)
    }
    // show where it went wrong: the first error line, else the end
    requestAnimationFrame(() => (firstBad >= 0 && !live ? goErr(1) : (pre.scrollTop = pre.scrollHeight)))
  }

  showList()
}

// a CI state in the panel's language (the forge sends English words)
// the git operation under way, in the panel's language
// round 9m: the operation as a noun, for "{op} in progress" and "Abort {op}?" (Spanish "Fusión en curso", not the verb)
function opNoun(s) {
  return { merge: t('Merge|op'), rebase: t('Rebase|op'), 'cherry-pick': t('Cherry-pick|op'), revert: t('Revert|op') }[s] || s
}
function opWord(s) {
  return { merge: t('merging'), rebase: t('rebasing'), 'cherry-pick': t('cherry-picking'), revert: t('reverting') }[s] || s
}
// round 9q, item 6: the word in a badge is one casing in every view (Passed, Failed…), the Pipelines tab's; ciWord is
// the same state inside a sentence. Neither ever shows the raw state (item 4)
const mrStateWord = (st) => ({ open: t('open'), opened: t('open'), merged: t('merged'), closed: t('closed'), locked: t('locked|mr'), draft: t('draft') }[st] || t('unknown'))
function ciLabel(s) {
  return PIPE_LABEL[s] || t('Unknown')
}
function ciWord(s) {
  return { passed: t('passed'), failed: t('failed'), running: t('running'), canceled: t('canceled'), pending: t('pending'), skipped: t('skipped'), manual: t('manual') }[s] || t('unknown')
}
function ciBadge() {
  const ci = state.ci
  if (!ci || !ci.state || ci.sha !== state.status?.oid) return null
  const label = { passed: t('CI passed'), failed: t('CI failed'), running: t('CI running'), canceled: t('CI canceled') }[ci.state]
  return h('button', { class: `ci ci-${ci.state}`, title: t('{status} for {sha}. Click to see the pipeline.', { status: label, sha: ci.sha.slice(0, 7) }), onClick: () => openPipelines({ sha: ci.sha, fromTab: state.tab === 'pipelines' }), 'aria-label': label }, ciIcon(ci.state), h('span', { class: 'ci-words' }, label), h('span', { class: 'ci-mark', 'aria-hidden': 'true' }, 'CI'))
}
/**
 * The branch row's lookup: the open merge requests of the checked-out branch, asked of the worker in the
 * background (never a spinner, a toast or a wait). The answer is kept for 5 minutes; an older request that
 * lands after a newer one, or for another branch, is dropped.
 */
const BRANCH_MR_MS = 5 * 60 * 1000
const branchMrKey = () => (state.repo && state.status?.branch ? `${state.repo}|${state.status.branch}` : '')
async function loadBranchMr({ force = false } = {}) {
  const m = state.branchMr
  const key = branchMrKey()
  if (!key) {
    Object.assign(m, { key: '', answer: null, pending: false, seq: m.seq + 1 })
    return
  }
  const same = key === m.key
  if (same && !force && (m.pending || Date.now() - m.at < BRANCH_MR_MS)) return
  const seq = m.seq + 1
  const { repo } = state
  const { branch } = state.status
  Object.assign(m, { key, seq, pending: true, ...(same ? {} : { answer: null, at: 0 }) })
  let answer = null
  try {
    answer = await request('mr.branch', { repo }, 30000)
  } catch {}
  if (m.seq !== seq) return // a newer lookup, a switch or a detached HEAD took over
  m.pending = false
  const ok = !!answer && key === branchMrKey() && answer.branch === branch
  const failed = ok && answer.failed && !answer.noLogin // not signed in is an answer: nothing to retry
  m.at = ok && !failed ? Date.now() : Date.now() - (BRANCH_MR_MS - 30000) // no answer: the next try is in 30 seconds, not on the next poll
  // a failed lookup does not replace what is known about the same project and branch
  const keep = failed && m.answer && m.answer.project === answer.project && m.answer.source === answer.source
  if (ok && !keep) m.answer = answer
  renderHeader()
}
/** The Create button, the pill of the open merge request, or nothing while there is no answer (or no sense). */
function branchMrChip() {
  const { answer, key } = state.branchMr
  if (!answer?.eligible || key !== branchMrKey()) return null
  // A pill closed by hand (its merge request was merged or closed elsewhere and the lookup has not caught up, or
  // cannot) stays away until the panel is loaded again, so the Create button is back at once.
  const items = (answer.items || []).filter((i) => !state.branchMr.closed.has(i.url))
  const [first] = items
  if (first)
    return h(
      'span',
      { class: 'mr-pill-wrap' },
      h(
        'button',
        { class: 'pill mr-pill', title: t('Open {ref}: {title}', { ref: mrRef(first), title: first.title || '' }) + (items.length > 1 ? '\n' + t('+{n}: also open for this branch: {refs}', { n: items.length - 1, refs: items.slice(1).map(mrRef).join(', ') }) : ''), onClick: () => openBranchMr(first) },
        `${first.provider === 'gitlab' ? 'MR' : 'PR'} ${mrRef(first)}`,
        first.draft && h('span', null, ' ' + t('Draft')),
        items.length > 1 && h('span', { class: 'dim' }, ` +${items.length - 1}`)
      ),
      h('button', { class: 'mr-pill-x', title: t('Hide {ref}', { ref: mrRef(first) }), 'aria-label': t('Hide {ref}', { ref: mrRef(first) }), onClick: () => (state.branchMr.closed.add(first.url), loadBranchMr({ force: true }), renderHeader()) }, icon('x', 11))
    )
  // no Create while the lookup failed, was refused or still runs: one may exist already (round 6, item 24)
  if (answer.failed || answer.noLogin || state.branchMr.pending) return null
  const noun = answer.kind === 'gitlab' ? t('merge request') : t('pull request')
  return h('button', { class: 'rov-nav-btn mr-create-btn', title: t('Create a {noun} for {branch}', { noun, branch: state.status.branch }), onClick: () => mergeRequestDialog(undefined, undefined, false, { fromButton: true }) }, icon('pr', 12), h('span', { class: 'rov-nav-t' }, answer.kind === 'gitlab' ? t('Create MR') : t('Create PR')))
}
/**
 * The pill opens the merge request's detail sheet. On a repository of another machine the item names it
 * (`locator`), so the sheet's requests run there, with the sign-in found there.
 */
function openBranchMr(item) {
  const it = isRemotePath(state.repo) ? { ...item, locator: state.repo } : { ...item }
  Object.defineProperty(it, 'inOpenRepo', { value: true }) // not enumerable: never sent to the worker
  return reviewDetailSheet(it)
}
let ciLoading = false
async function loadCi() {
  if (ciLoading || !state.repo || !state.status?.oid || !isShown()) return
  if (state.ci?.sha === state.status.oid && Date.now() - state.ci.at < (state.ci.state === 'running' ? 30000 : 120000)) return
  ciLoading = true
  const repo = state.repo
  try {
    const r = await request('git', { op: 'ciStatus', repo, args: {} }, 40000)
    if (repo !== state.repo) return
    state.ci = { ...r, at: Date.now() }
    renderHeader()
  } catch {
  } finally {
    ciLoading = false
  }
}
fullTab(() => setInterval(loadCi, 15000))
// The Review & MR count: fetched in the background (soon after opening, on a repo switch, then every
// 3 minutes) so the tab shows how many wait for you without opening it.
let reviewsPolledFor = null
function pollReviews() {
  if (!state.repo || state.followPreview || state.loadingRepo || !isShown() || reviewsLoading) return
  if ((reviewsPolledFor === state.repo || state.reviews?.scanFailed) && freshReviews(170000)) return
  reviewsPolledFor = state.repo
  loadReviews(true)
    .then(() => state.tab === 'reviews' && renderView({ force: true }))
    .catch(() => {})
}
fullTab(() => {
  setTimeout(pollReviews, 4000)
  setInterval(() => ((reviewsPolledFor = freshReviews(170000) ? state.repo : null), pollReviews()), 15000)
})

const undoLast = repoAction(async () => {
  let u
  try {
    u = await call('undoInfo')
  } catch (e) {
    return toast(e.message, 'error')
  }
  if (u.blocked) return toast(wt(u.blocked), 'error')
  const keep = u.mode === 'soft' ? t('Its changes stay staged, ready to commit again.') : u.mode === 'switch' ? '' : t('Uncommitted changes are kept.')
  // round 9m: in the panel's language (the worker's description is English); Git's own reflog line is named as Git's
  const what = u.mode === 'switch' ? (u.detach ? t('Checks out {sha} again (detached). No branch moves.', { sha: u.to.slice(0, 7) }) : t('Switches back to {branch}. No branch moves; uncommitted changes go along.', { branch: u.switchTo })) : t('The branch goes back to {sha}.', { sha: u.to.slice(0, 7) }) + ' ' + keep
  if (!(await confirmBox(t('Undo the last action?'), `${t("Git's message")}: ${u.what}\n${ago(u.at)}\n\n${what}\n` + t('The Reflog tab can take you forward again.'), t('Undo')))) return
  invalidateHistory()
  run('undoLast', {}, { success: t('Undone: {what}', { what: u.what.split(':')[0] }) })
})

const cleanupBranches = repoAction(async () => {
  let c
  try {
    c = await call('branchCleanup')
  } catch (e) {
    return toast(e.message, 'error')
  }
  const rows = [...c.gone.map((n) => ({ name: n, why: t('deleted on the server'), force: true })), ...c.merged.filter((n) => !c.gone.includes(n)).map((n) => ({ name: n, why: t('merged into {branch}', { branch: c.base }) }))]
  if (!rows.length) return toast(t('No merged or gone branches (compared with {branch}).', { branch: c.base }))
  closeOverlays()
  const checks = rows.map((r) => ({ ...r, box: h('input', { type: 'checkbox', checked: true }) }))
  // the action (and any queued workspace switch behind it) lasts until this window closes
  let closed
  const shut = new Promise((r) => (closed = r))
  const close = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKey)
    closed()
  }
  const onKey = (e) => e.key === 'Escape' && isTopOverlay(overlay) && close()
  const box = h(
    'div',
    { class: 'dialog', role: 'dialog' },
    h('h3', null, t('Clean up branches')),
    h('p', null, t('Local branches already merged into {branch}, or whose remote branch was deleted. Their commits stay reachable in the Reflog for a while.', { branch: c.base })),
    h('div', { class: 'cleanup-list' }, checks.map((r) => h('label', { class: 'check cleanup-row' }, r.box, h('span', { class: 'mono grow ellipsis' }, r.name), h('span', { class: `pill ${r.force ? 'role-review' : ''}` }, r.why)))),
    h(
      'div',
      { class: 'buttons' },
      h('button', { type: 'button', class: 'btn', onClick: close }, t('Cancel')),
      h(
        'button',
        {
          type: 'button',
          class: 'btn danger solid',
          onClick: async () => {
            const pick = checks.filter((r) => r.box.checked)
            if (!pick.length) return close()
            close()
            const res = await run('branchDeleteMany', { names: pick.map((r) => r.name), force: pick.filter((r) => r.force).map((r) => r.name) }, { quiet: true })
            if (res) {
              const bad = res.filter((x) => !x.ok)
              toast(bad.length ? t('Deleted {n}; kept {names}:', { n: res.length - bad.length, names: bad.map((b) => b.name).join(', ') }) + `\n${bad[0].error}` : res.length > 1 ? t('Deleted {n} branches', { n: res.length }) : t('Deleted {n} branch', { n: res.length }), bad.length ? 'error' : 'ok')
            }
          }
        },
        icon('trash', 13),
        t('Delete selected')
      )
    )
  )
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && close() }, box)
  mountOverlay(overlay, close)
  document.addEventListener('keydown', onKey)
  await shut
})

/** The two sides of the operation in progress, by name: Current is HEAD (git's "ours"), Incoming is what comes in. */
function conflictSides(block) {
  const st = state.status || {}
  const s = st.sides || {}
  const cur = s.current || (block?.oursLabel && block.oursLabel !== 'HEAD' ? block.oursLabel : st.branch) || 'HEAD'
  const inc = s.incoming || block?.theirsLabel || 'incoming'
  return { current: cur, incoming: inc, op: { merge: t('Merging'), rebase: t('Rebasing'), 'cherry-pick': t('Cherry-picking'), revert: t('Reverting') }[st.state] || t('Merging') }
}
/** A long branch name shortened in the middle, so its start and its end both stay readable. */
const midName = (name, max = 18) => (name && name.length > max ? `${name.slice(0, Math.ceil((max - 1) * 0.6))}…${name.slice(-Math.floor((max - 1) * 0.4))}` : name || '')
// round 9g, item 6: the full name for a screen reader and in the title, also where the word is hidden
const sideChip = (kind, name, max = 24) => h('span', { class: `side-chip ${kind}`, role: 'img', 'aria-label': `${kind === 'current' ? t('Current') : t('Incoming')}: ${name}`, title: `${kind === 'current' ? t('Current') : t('Incoming')}: ${name}` }, h('span', { class: 'side-k' }, kind === 'current' ? t('Current') : t('Incoming')), h('span', { class: 'side-n mono' }, midName(name, max)))

/* ---------- conflicts: the parts that need no choice ---------- */
/** A file with conflict markers → plain text runs and blocks { ours, base, theirs, labels }. */
function parseConflictText(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const parts = []
  let buf = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('<<<<<<<')) {
      if (buf.length) parts.push(buf.join(eol))
      buf = []
      const block = { ours: [], base: [], theirs: [], oursLabel: lines[i].slice(8).trim(), theirsLabel: '', choice: null, result: null }
      let where = 'ours'
      for (i++; i < lines.length; i++) {
        const l = lines[i]
        if (l.startsWith('|||||||')) where = 'base'
        else if (l.startsWith('=======')) where = 'theirs'
        else if (l.startsWith('>>>>>>>')) {
          block.theirsLabel = l.slice(8).trim()
          break
        } else block[where].push(l)
      }
      parts.push(block)
    } else buf.push(lines[i])
  }
  if (buf.length) parts.push(buf.join(eol))
  return { parts, eol }
}
/**
 * A block that needs no choice, and its result: both sides made the same change; only one side
 * changed it (compared with the base); after their shared first and last lines, one side is the base;
 * or they differ only in spaces. null when it is a real conflict.
 */
function autoBlock(b, hasBase) {
  const same = (x, y) => x.length === y.length && x.every((l, i) => l === y[i])
  const { ours, theirs, base } = b
  if (same(ours, theirs)) return ours
  if (hasBase) {
    if (same(ours, base)) return theirs
    if (same(theirs, base)) return ours
    let p = 0
    while (p < ours.length && p < theirs.length && p < base.length && ours[p] === theirs[p] && base[p] === ours[p]) p++
    let s = 0
    while (s < ours.length - p && s < theirs.length - p && s < base.length - p && ours[ours.length - 1 - s] === theirs[theirs.length - 1 - s] && base[base.length - 1 - s] === ours[ours.length - 1 - s]) s++
    const o = ours.slice(p, ours.length - s)
    const t = theirs.slice(p, theirs.length - s)
    const bm = base.slice(p, base.length - s)
    if (p + s > 0 && same(o, bm)) return [...ours.slice(0, p), ...t, ...ours.slice(ours.length - s)]
    if (p + s > 0 && same(t, bm)) return [...ours.slice(0, p), ...o, ...ours.slice(ours.length - s)]
    // same number of lines on all three: line by line, each changed by one side only
    if (ours.length === base.length && theirs.length === base.length) {
      const out = []
      for (let i = 0; i < base.length; i++) {
        if (ours[i] === theirs[i] || theirs[i] === base[i]) out.push(ours[i])
        else if (ours[i] === base[i]) out.push(theirs[i])
        else return null
      }
      return out
    }
  }
  const squash = (x) => x.map((l) => l.replace(/\s+/g, ' ').trim()).join('\n')
  if (squash(ours) === squash(theirs)) return ours
  return null
}
/** What git can tell about a conflicted file's blocks: with the base, how many need no choice. */
async function conflictAnalysis(file) {
  const { text, hasBase } = await call('conflictText', { file })
  const { parts } = parseConflictText(text)
  const blocks = parts.filter((x) => typeof x === 'object')
  return { parts, blocks, hasBase, auto: blocks.filter((b) => autoBlock(b, hasBase)).length }
}
/** Give the blocks of the file on disk their base, from git's stages, when the file has none. */
async function withBase(file, blocks) {
  if (blocks.some((b) => b.base.length)) return true
  try {
    const a = await conflictAnalysis(file)
    if (a.blocks.length !== blocks.length) return false
    blocks.forEach((b, i) => (b.base = a.blocks[i].base))
    return a.hasBase
  } catch {
    return false
  }
}
/** Resolve the blocks that need no choice in one file; the rest stay marked. Staged when nothing is left. */
async function applyNonConflicting(file, sides) {
  const text = await call('readWorkFile', { file })
  const { parts, eol } = parseConflictText(text)
  const blocks = parts.filter((x) => typeof x === 'object')
  const hasBase = await withBase(file, blocks)
  let applied = 0
  let left = 0
  const out = parts.map((x) => {
    if (typeof x === 'string') return x
    const r = autoBlock(x, hasBase)
    if (r) return applied++, r.join(eol)
    left++
    return [`<<<<<<< ${x.oursLabel || sides.current}`, ...x.ours, '=======', ...x.theirs, `>>>>>>> ${x.theirsLabel || sides.incoming}`].join(eol)
  })
  if (applied) await call('writeWorkFile', { file, text: out.join(eol), stage: left === 0 })
  return { applied, left }
}

/* ---------- reset: say what each kind does, and how to get it back ---------- */
const resetTo = repoAction(async (hash, mode = 'mixed') => {
  const cur = state.status?.branch || 'HEAD'
  const short = hash.slice(0, 7)
  const leaving = await call('rebaseTodo', { base: hash }).then((t) => t.length, () => null)
  const files = state.status?.files?.length || 0
  return new Promise((resolve) => {
    let pick = mode
    const opts = [
      ['soft', t('Keep the changes, staged'), t('The commits are undone; their changes wait in Staged, ready to commit again.')],
      ['mixed', t('Keep the changes, not staged'), t('The commits are undone; their changes stay in your files. Recommended.')],
      ['keep', t('Keep only my uncommitted work'), t('The commits and their changes go; files you are editing now stay (stops if they would be overwritten).')],
      ['hard', t('Throw the changes away'), files ? (files > 1 ? t('The commits and your {n} uncommitted files are gone from your files.', { n: files }) : t('The commits and your {n} uncommitted file are gone from your files.', { n: files })) : t('The commits and any uncommitted change are gone from your files.')]
    ]
    const list = h('div', { class: 'choice-list' })
    const draw = () => {
      clear(list)
      for (const [k, title, text] of opts)
        list.append(
          h(
            'label',
            { class: `choice ${pick === k ? 'on' : ''} ${k === 'hard' ? 'danger' : ''}` },
            h('input', { type: 'radio', name: 'reset-mode', checked: pick === k, onChange: () => ((pick = k), draw(), sync()) }),
            h('div', null, h('b', null, title, h('span', { class: 'dim mono' }, `  ${k}`)), h('div', { class: 'dim' }, text))
          )
        )
    }
    const what = h('div', { class: 'choice-what' })
    const go = h('button', { class: 'btn primary', onClick: () => finish(true) }, t('Reset'))
    const sync = () => {
      go.className = `btn ${pick === 'hard' ? 'danger' : 'primary'}`
      clear(what).append(
        icon(pick === 'hard' ? 'alert' : 'undo', 13),
        h('span', null, leaving === 0 ? (pick === 'soft' ? t('No commit is removed and nothing changes: {branch} is already here.', { branch: cur }) : pick === 'hard' ? t('No commit is removed, but every uncommitted change in your files is thrown away.') : t('No commit is removed: staged changes are unstaged, your files stay as they are.')) : leaving != null ? (leaving === 1 ? t('{n} commit leaves {branch}.', { n: leaving, branch: cur }) : t('{n} commits leave {branch}.', { n: leaving, branch: cur })) : t('{branch} moves to {ref}.', { branch: cur, ref: short }), leaving !== 0 && ' ', leaving !== 0 && (pick === 'hard' ? t('Uncommitted changes cannot be recovered; the commits can, from Reflog.') : t('You can get the commits back with Undo or from Reflog.')))
      )
    }
    draw()
    sync()
    const close = () => finish(false)
    function finish(ok) {
      overlay.remove()
      document.removeEventListener('keydown', onKey)
      resolve(ok)
      if (!ok) return
      if (state.sheets.length) closeSheet()
      resetHistory()
      run('reset', { hash, mode: pick }, { success: t('Reset {branch} to {ref} ({mode})', { branch: cur, ref: short, mode: pick }) })
    }
    const onKey = (e) => isTopOverlay(overlay) && (e.key === 'Escape' ? close() : e.key === 'Enter' && pick !== 'hard' && finish(true))
    const box = h('div', { class: 'dialog choice-dialog', role: 'dialog' }, h('h3', null, t('Reset {branch} to {ref}?', { branch: cur, ref: short })), list, what, h('div', { class: 'buttons' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onClick: close }, t('Cancel')), go))
    const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && close() }, box)
    mountOverlay(overlay, close)
    document.addEventListener('keydown', onKey)
  })
})

/* ---------- the git commands that ran ---------- */
async function openCmdLog() {
  const body = h('div', { class: 'cmd-log' }, h('div', { class: 'inline-skeleton', style: { margin: '12px' } }, h('span'), h('span')))
  openSheet(t('Git commands'), body, [
    h('label', { class: 'check sm' }, (() => {
      const c = h('input', { type: 'checkbox', checked: !!store.get('showCmds', false), onChange: (e) => (store.set('showCmds', e.target.checked), toast(e.target.checked ? t('Each action now shows its git command') : t('Commands hidden'))) })
      return c
    })(), t('Show with each action'))
  ])
  let list
  try {
    list = await call('gitLog')
  } catch (e) {
    return append(clear(body), [h('div', { class: 'empty' }, e.message)])
  }
  if (!list.length) return append(clear(body), [h('div', { class: 'empty' }, icon('history', 28), h('div', null, t('No git commands yet')), h('div', { class: 'dim' }, t('Fetch, commit, merge… each shows up here with the exact command.')))])
  clear(body).append(
    h('p', { class: 'dim cmd-lead' }, t('The commands Git Control ran for you, newest first. Reading commands (status, log…) are left out.')),
    ...list
      .slice()
      .reverse()
      .map((c) =>
        h(
          'div',
          { class: `cmd-row ${c.code === 0 ? '' : 'bad'}` },
          h('span', { class: 'cmd-t dim' }, fmtDate(c.at, 'time')),
          h('code', { class: 'grow cmd-c', title: c.cmd }, c.cmd),
          h('span', { class: 'dim cmd-ms' }, c.code === 0 ? t('{n} ms', { n: c.ms }) : t('exit {code}', { code: c.code })),
          iconBtn('copy', t('Copy the command'), () => copy(c.cmd))
        )
      )
  )
}
/** After an action, when "show git commands" is on: the commands it ran, under its message. */
async function cmdNote(since) {
  if (!store.get('showCmds', false)) return
  const list = await call('gitLog').catch(() => [])
  const mine = list.filter((c) => c.at >= since).map((c) => c.cmd)
  if (mine.length) toast(h('div', { class: 'cmd-toast' }, ...mine.slice(-4).map((c) => h('code', null, c))), 'ok', 6000)
}

/** How each file of the operation in progress was resolved (current, incoming, AI, by hand), for the conflicts page. */
const cfLog = new Map()
/** The conflicts of the operation in progress, in one place: every file, all at once or one by one, then Commit. */
function openConflicts() {
  const st = state.status
  if (!st?.state) return toast(t('Nothing is being merged right now'))
  const files = st.files.filter((f) => f.conflict)
  const sides = conflictSides()
  const opKey = `${st.state}:${sides.incoming}>${sides.current}`
  if (cfLog.key !== opKey) (cfLog.clear(), (cfLog.key = opKey), (cfLog.many = false)) // a new merge starts clean
  const body = h('div', { class: 'cf-hub' })
  const finishLabel = st.state === 'merge' ? t('Commit merge') : t('Continue')
  let busy = false
  // while an action runs, every button on the page shows it cannot be pressed
  const setBusyPage = (on) => body.querySelectorAll('button').forEach((b) => (b.disabled = on))
  const reopen = () => {
    if (state.sheets.includes(sheet)) closeSheet()
    if (state.status?.state) openConflicts()
  }
  /** Keep one side of whole files (several at once): one refresh at the end. */
  // act only on files that still conflict (the page may be a moment behind what was just done)
  const stillConflicted = (paths) => {
    const now = new Set((state.status?.files || []).filter((f) => f.conflict).map((f) => f.path))
    return paths.filter((x) => now.has(x))
  }
  const takeWhole = repoAction(async (paths, side) => {
    if (busy) return
    paths = stillConflicted(paths)
    if (!paths.length) return reopen()
    busy = true
    setBusyPage(true)
    setBusy(1)
    const name = side === 'ours' ? sides.current : sides.incoming
    let n = 0
    try {
      for (const p of paths) {
        await call('useSide', { file: p, side })
        cfLog.set(p, side === 'ours' ? 'current' : 'incoming')
        n++
      }
      toast(n > 1 ? t('Kept {name} in {n} files', { name, n }) : t('Kept {name} in {n} file', { name, n }))
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(-1)
      await refreshAll() // the page stays busy until it shows the new state
      busy = false
      reopen()
    }
  })
  /** AI resolves the files one by one; each is saved and staged, then shown as "AI · Review". */
  const aiFiles = repoAction(async (paths) => {
    if (busy) return
    paths = stillConflicted(paths)
    if (!paths.length) return reopen()
    busy = true
    setBusyPage(true)
    let done = 0
    const fails = []
    for (const p of paths) {
      const row = body.querySelector(`.cf-file[data-path="${CSS.escape(p)}"]`)
      row?.classList.add('cf-working')
      const tag = row?.querySelector('.cf-state')
      if (tag) append(clear(tag), [h('span', { class: 'ai-dots' }, h('i'), h('i'), h('i')), t('AI is resolving…')])
      try {
        const r = await request('ai.resolveFile', { repo: state.repo, file: p }, 118000)
        await call('writeWorkFile', { file: p, text: r.text, stage: true })
        cfLog.set(p, 'ai')
        done++
        row?.classList.replace('cf-working', 'cf-ok')
        if (tag) append(clear(tag), [icon('check', 11), t('Resolved by {agent}', { agent: r.agent })])
      } catch (e) {
        fails.push(`${basename(p)}: ${e.message}`)
        row?.classList.remove('cf-working')
        if (tag) append(clear(tag), [icon('alert', 11), t('AI could not resolve it')])
      }
    }
    if (done) toast(done > 1 ? t('AI resolved {n} files. Review them before you commit.', { n: done }) : t('AI resolved {n} file. Review it before you commit.', { n: done }), 'ok', 7000)
    if (fails.length) toast(fails.join('\n'), 'error', 9000)
    await refreshAll()
    busy = false
    reopen()
  })
  const left = files.map((f) => f.path)
  const done = [...cfLog.entries()].filter(([p]) => !left.includes(p))

  body.append(
    h('div', { class: 'cf-route' }, sideChip('incoming', sides.incoming), icon('right', 14), sideChip('current', sides.current)),
    h(
      'p',
      { class: 'cf-lead' },
      files.length
        ? files.length > 1
          ? t('{op} {incoming} into {current}. {n} files changed on both sides. Keep one side for all of them, let AI do it, or go file by file.', { op: sides.op, incoming: sides.incoming, current: sides.current, n: files.length })
          : t('{op} {incoming} into {current}. {n} file changed on both sides. Keep one side for all of them, let AI do it, or go file by file.', { op: sides.op, incoming: sides.incoming, current: sides.current, n: files.length })
        : st.state === 'merge'
          ? t('Every conflict is resolved. Check the result, then commit the merge.')
          : t('Every conflict is resolved. Check the result, then continue.')
    )
  )
  // one step for everything
  // round 9p, item 1: with one file the whole merge is that file, so the row would repeat its Current / Incoming / AI.
  // A merge that had more files and is down to its last one keeps a line of the same height in the row's place
  // (it says one file is left), so the list under the pointer does not move
  if (files.length > 1) cfLog.many = true
  if (files.length === 1 && cfLog.many)
    body.append(h('div', { class: 'cf-all cf-all-last' }, h('span', { class: 'cf-all-k' }, t('One file left: choose for it below')), h('span', { class: 'cf-auto-slot' })))
  if (files.length > 1)
    body.append(
      h(
        'div',
        { class: 'cf-all' },
        h('span', { class: 'cf-all-k' }, files.length > 1 ? t('All {n} files', { n: files.length }) : t('Whole merge')),
        h('span', { class: 'cf-auto-slot' }),
        h('button', { class: 'btn sm cf-cur', title: t("Keep {branch}'s version wherever they conflict", { branch: sides.current }), onClick: () => takeWhole(left, 'ours') }, icon('left', 12), t('Accept all current')),
        h('button', { class: 'btn sm cf-inc', title: t("Keep {branch}'s version wherever they conflict", { branch: sides.incoming }), onClick: () => takeWhole(left, 'theirs') }, t('Accept all incoming'), icon('right', 12)),
        h('span', { class: 'grow' }),
        h('button', { class: 'btn sm ai-gen', title: t('AI merges both sides of every file; you review before committing'), onClick: () => aiFiles(left) }, icon('wand', 13), files.length > 1 ? t('AI resolve all {n}', { n: files.length }) : t('AI resolve'))
      )
    )
  // which parts need no choice: counted in the background, then one button applies them all
  async function analyze(paths) {
    const info = {}
    await Promise.all(paths.map((p) => conflictAnalysis(p).then((a) => (info[p] = a), () => null)))
    if (!sheet.el.isConnected) return
    let total = 0
    for (const p of paths) {
      const a = info[p]
      if (!a) continue
      total += a.auto
      const tag = body.querySelector(`.cf-file[data-path="${CSS.escape(p)}"] .cf-state`)
      if (tag && !tag.textContent) tag.textContent = (a.blocks.length === 1 ? t('{n} conflict', { n: a.blocks.length }) : t('{n} conflicts', { n: a.blocks.length })) + (a.auto ? ` · ${t('{n} automatic', { n: a.auto })}` : '')
    }
    const slot = body.querySelector('.cf-auto-slot')
    if (slot && total)
      slot.replaceWith(
        h('button', { class: 'btn sm primary cf-auto', title: t('Parts where both sides made the same change, only one side really changed, or only spaces differ'), onClick: () => applyAuto(paths.filter((p) => info[p]?.auto)) }, icon('check', 12), t('Apply {n} non-conflicting', { n: total }))
      )
  }
  const applyAuto = repoAction(async (paths) => {
    if (busy) return
    paths = stillConflicted(paths)
    if (!paths.length) return reopen()
    busy = true
    setBusyPage(true)
    setBusy(1)
    let n = 0
    let whole = 0
    try {
      for (const p of paths) {
        const r = await applyNonConflicting(p, sides)
        n += r.applied
        if (r.applied && !r.left) (cfLog.set(p, 'auto'), whole++)
      }
      toast((n === 1 ? t('Merged {n} part automatically', { n }) : t('Merged {n} parts automatically', { n })) + (whole ? ` · ${whole === 1 ? t('{n} file done', { n: whole }) : t('{n} files done', { n: whole })}` : '') + '. ' + t('The rest need your choice.'))
    } catch (e) {
      toast(e.message, 'error')
    } finally {
      setBusy(-1)
      await refreshAll()
      busy = false
      reopen()
    }
  })
  if (files.length) setTimeout(() => analyze(left), 0)
  // file by file
  if (files.length) {
    body.append(h('div', { class: 'section-head' }, t('To resolve'), h('span', { class: 'count' }, files.length)))
    const list = h('div', { class: 'cf-files' })
    // only the next sensible step is filled: Resolve on the first file still to do
    for (const [fi, f] of files.entries())
      list.append(
        h(
          'div',
          { class: 'cf-file', 'data-path': f.path },
          icon('alert', 13),
          // round 9p, item 1: the name is text (Resolve opens the file); selectable, the full path in its title
          h('span', { class: 'grow ellipsis cf-name', title: f.path }, f.path),
          h('span', { class: 'cf-state dim' }),
          files.length === 1 && !cfLog.many && h('span', { class: 'cf-auto-slot' }),
          h('button', { class: 'btn sm', title: t("Keep {branch}'s version of this file", { branch: sides.current }), onClick: () => takeWhole([f.path], 'ours') }, t('Current')),
          h('button', { class: 'btn sm', title: t("Keep {branch}'s version of this file", { branch: sides.incoming }), onClick: () => takeWhole([f.path], 'theirs') }, t('Incoming')),
          h('button', { class: 'btn sm', title: t('Let AI merge this file; you review it'), onClick: () => aiFiles([f.path]) }, icon('wand', 12), t('AI')),
          h('button', { class: `btn sm${fi === 0 ? ' primary' : ''}`, onClick: () => resolveConflict(f.path) }, icon('edit', 12), t('Resolve'))
        )
      )
    body.append(list)
  }
  // what is done: how, with a look at the result
  if (done.length) {
    const how = { current: t('Kept current ({branch})', { branch: sides.current }), incoming: t('Kept incoming ({branch})', { branch: sides.incoming }), ai: t('Resolved by AI'), manual: t('Resolved by you'), auto: t('Merged automatically') }
    body.append(h('div', { class: 'section-head' }, t('Resolved'), h('span', { class: 'count' }, done.length)))
    const list = h('div', { class: 'cf-files' })
    for (const [p, kind] of done)
      list.append(
        h(
          'div',
          { class: `cf-file cf-ok ${kind === 'ai' ? 'cf-ai' : ''}` },
          icon('check', 13),
          h('span', { class: 'grow ellipsis mono cf-name' }, p),
          h('span', { class: 'cf-state' }, how[kind] || t('Resolved')),
          h('button', { class: 'btn sm', title: t('See the result against your branch'), onClick: () => showDiff(t('{file} · result', { file: basename(p) }), () => call('diff', { file: p, staged: true }), [], undefined, undefined, { ref: ':' }) }, t('Review'))
        )
      )
    body.append(list)
  }
  if (!files.length && !done.length) body.append(h('div', { class: 'empty cf-done' }, icon('check', 28), h('div', null, t('All conflicts resolved'))))
  else if (!files.length) body.append(h('div', { class: 'cf-ready' }, icon('check', 16), h('span', null, t('All conflicts resolved')))) // round 9v, part 5, item 2: the one finish button is the head's
  function finish() {
    closeSheet()
    cfLog.clear()
    run('continue', {}, { success: st.state === 'merge' ? t('Merge committed') : t('Continued') })
  }
  openSheet(t('Conflicts · {incoming} → {current}', { incoming: midName(sides.incoming, 16), current: midName(sides.current, 16) }), body, [
    h('button', { class: 'btn danger cf-abort', onClick: async () => (await confirmBox(t('Abort {op}?', { op: opNoun(st.state) }), t('{branch} goes back to how it was before.', { branch: sides.current }), t('Abort'), true)) && (closeSheet(), cfLog.clear(), run('abort', {}, { success: t('Aborted') })) }, t('Abort…')),
    h('button', { class: 'btn primary cf-finish', disabled: files.length > 0, title: files.length ? t('Resolve every file first') : '', onClick: finish }, icon('check', 12), finishLabel)
  ])
  const sheet = state.sheets[state.sheets.length - 1]
  sheet.el.classList.add('wide-sheet', 'cf-sheet')
  // round 9v, part 6, A2: at 820 px and under the close cross shares the title's row and the actions take the next one:
  // the DOM follows, so Tab goes title row first (above 820 all are one row, the cross last)
  {
    const mq = matchMedia('(max-width: 820px)')
    const place = () => { const head = sheet.el.querySelector('.sheet-head'), x = head?.querySelector(':scope > .sheet-close'), tl = head?.querySelector(':scope > .sheet-title'); if (!x || !tl) return; if (mq.matches) tl.after(x); else head.append(x) }
    place(); mq.addEventListener('change', place)
  }
  sheet.el.querySelector('.sheet-title').title = t('Conflicts · {incoming} → {current}', { incoming: sides.incoming, current: sides.current })
  placeSheet(sheet.el)
}

/**
 * Resolve one file, conflict by conflict: Current (left) or Incoming (right), each with its branch's
 * name, or both; the result is shown and can be edited. Saving opens the next conflicted file.
 */
const resolveConflict = repoAction(async (file) => {
  let text
  try {
    text = await call('readWorkFile', { file })
  } catch (e) {
    return toast(e.message, 'error')
  }
  const eolStr = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const parts = [] // strings and conflict blocks
  let buf = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('<<<<<<<')) {
      if (buf.length) parts.push(buf.join(eolStr))
      buf = []
      const block = { ours: [], base: [], theirs: [], oursLabel: lines[i].slice(8).trim(), theirsLabel: '', choice: null, result: null }
      let where = 'ours'
      for (i++; i < lines.length; i++) {
        const l = lines[i]
        if (l.startsWith('|||||||')) where = 'base'
        else if (l.startsWith('=======')) where = 'theirs'
        else if (l.startsWith('>>>>>>>')) {
          block.theirsLabel = l.slice(8).trim()
          break
        } else block[where].push(l)
      }
      parts.push(block)
    } else buf.push(lines[i])
  }
  if (buf.length) parts.push(buf.join(eolStr))
  const blocks = parts.filter((x) => typeof x === 'object')
  if (!blocks.length) {
    if (await confirmBox(t('No conflict markers left'), t('{file} has no conflict markers. Mark it as resolved?', { file }), t('Mark resolved'))) {
      await run('stage', { files: [file], single: true }, { success: t('Marked resolved') })
      nextConflict(file)
    }
    return
  }
  const sides = conflictSides(blocks[0])
  const hasBase = await withBase(file, blocks)
  const all = (state.status?.files || []).filter((f) => f.conflict).map((f) => f.path)
  const pos = all.indexOf(file)
  const body = h('div', { class: 'resolver' })
  const saveBtn = h('button', { class: 'btn sm primary', disabled: true, onClick: repoAction(save) }, icon('check', 12), all.length > 1 ? t('Save & next file') : t('Save & mark resolved'))
  const progress = h('span', { class: 'res-progress' })
  const update = () => {
    const done = blocks.filter((b) => b.choice).length
    progress.textContent = t('{done} of {total} resolved', { done, total: blocks.length })
    progress.classList.toggle('ok', done === blocks.length)
    saveBtn.disabled = done !== blocks.length
  }
  body.append(
    h(
      'div',
      { class: 'res-top' },
      h('div', { class: 'cf-route' }, sideChip('incoming', sides.incoming), icon('right', 14), sideChip('current', sides.current)),
      h('span', { class: 'grow' }),
      pos >= 0 && all.length > 1 && h('span', { class: 'dim' }, t('File {n} of {total}', { n: pos + 1, total: all.length })),
      blocks.length > 1 && h('button', { class: 'btn sm res-all', title: t("Keep {branch}'s side in every conflict below", { branch: sides.current }), onClick: () => blocks.forEach((b) => b.pick('ours')) }, t('Accept all current')),
      blocks.length > 1 && h('button', { class: 'btn sm res-all', title: t("Keep {branch}'s side in every conflict below", { branch: sides.incoming }), onClick: () => blocks.forEach((b) => b.pick('theirs')) }, t('Accept all incoming')),
      hasBase && h('button', { class: 'btn sm', title: t('Show what the file looked like before either side changed it'), onClick: (e) => (body.classList.toggle('show-base'), e.currentTarget.classList.toggle('on')) }, icon('history', 12), t('Show base')),
      h('button', { class: 'btn sm ai-gen', title: t('AI merges both sides of this file; you check and edit before saving'), onClick: (e) => aiSuggest(e.currentTarget) }, icon('wand', 13), t('AI resolve'))
    )
  )
  blocks.forEach((b, n) => {
    const card = h('div', { class: 'res-block' })
    const result = h('textarea', { class: 'res-result mono', spellcheck: 'false', rows: 3 })
    const resultBox = h('div', { class: 'res-result-box hidden' }, h('div', { class: 'res-label' }, t('Result'), h('span', { class: 'dim' }, ` · ${t('you can edit it')}`)), result)
    result.addEventListener('input', () => {
      b.result = result.value.split('\n')
      b.choice ||= 'edit'
      update()
    })
    const side = (which, name, ls) =>
      h(
        'div',
        { class: `res-side ${which === 'ours' ? 'current' : 'incoming'}`, role: 'button', tabindex: 0, title: t('Use this ({name})', { name }), onClick: () => b.pick(which), onKeydown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), b.pick(which)) },
        h('div', { class: 'res-side-head' }, h('span', { class: 'side-k' }, which === 'ours' ? t('Current') : t('Incoming')), h('span', { class: 'mono side-n', title: name }, `(${name})`), h('span', { class: 'grow' }), h('span', { class: 'res-pick' }, icon('check', 11), t('Use this'))),
        h('pre', { class: 'res-code' }, ls.join('\n') || ' ')
      )
    b.pick = (choice) => {
      b.choice = choice
      b.result = choice === 'auto' ? b.autoRes : choice === 'ours' ? b.ours : choice === 'theirs' ? b.theirs : [...b.ours, ...b.theirs]
      result.value = b.result.join('\n')
      result.rows = Math.min(14, Math.max(2, b.result.length))
      resultBox.classList.remove('hidden')
      card.dataset.c = choice
      card.querySelectorAll('.res-actions .btn').forEach((x) => x.classList.toggle('primary', x.dataset.c === choice))
      card.classList.add('done')
      update()
    }
    card.append(
      h(
        'div',
        { class: 'res-head' },
        h('strong', null, t('Conflict {n} of {total}', { n: n + 1, total: blocks.length })),
        h('span', { class: 'pill res-auto', title: t('Only one side really changed this part (or both made the same change); it was merged for you. Pick a side to change it.') }, icon('check', 10), t('Merged automatically')),
        h('span', { class: 'grow' }),
        h('div', { class: 'res-actions' }, ...[['ours', t('Accept current')], ['theirs', t('Accept incoming')], ['both', t('Accept both')]].map(([c, l]) => h('button', { class: 'btn sm', 'data-c': c, onClick: () => b.pick(c) }, l)))
      ),
      h('div', { class: 'res-sides' }, side('ours', sides.current, b.ours), hasBase && h('div', { class: 'res-side base' }, h('div', { class: 'res-side-head' }, h('span', { class: 'side-k' }, t('Base')), h('span', { class: 'side-n' }, t('(before both)'))), h('pre', { class: 'res-code' }, b.base.join('\n') || ' ')), side('theirs', sides.incoming, b.theirs)),
      resultBox
    )
    body.append(card)
    b.autoRes = autoBlock(b, hasBase)
    if (b.autoRes) b.pick('auto')
  })
  update()
  // AI: the whole file merged by AI, shown for checking and editing; Save writes it
  let aiText = null
  const aiArea = h('textarea', { class: 'res-result mono res-ai', spellcheck: 'false' })
  async function aiSuggest(btn) {
    btn.disabled = true
    const t0 = Date.now()
    const tick = () => append(clear(btn), [h('span', { class: 'ai-dots' }, h('i'), h('i'), h('i')), t('AI is resolving… {n}s', { n: Math.floor((Date.now() - t0) / 1000) })])
    tick()
    const timer = setInterval(tick, 1000)
    try {
      const r = await request('ai.resolveFile', { repo: state.repo, file }, 118000)
      aiText = r.text
      aiArea.value = r.text
      aiArea.rows = Math.min(30, Math.max(8, r.text.split('\n').length))
      body.querySelectorAll('.res-block').forEach((x) => x.remove())
      body.append(h('div', { class: 'res-block done' }, h('div', { class: 'res-head' }, h('strong', null, t('Resolved by {agent}', { agent: r.agent })), h('span', { class: 'dim' }, ` · ${t('check it, edit if needed, then save')}`)), h('div', { class: 'res-result-box' }, aiArea)))
      progress.textContent = t('AI result ready')
      progress.classList.add('ok')
      saveBtn.disabled = false
      btn.remove()
    } catch (e) {
      toast(e.message, 'error')
      btn.disabled = false
      append(clear(btn), [icon('wand', 13), t('AI resolve')])
    } finally {
      clearInterval(timer)
    }
  }
  async function save() {
    const out = aiText != null ? aiArea.value : parts.map((x) => (typeof x === 'string' ? x : x.result.join(eolStr))).join(eolStr)
    try {
      await call('writeWorkFile', { file, text: out, stage: true })
      cfLog.set(file, aiText != null ? 'ai' : 'manual')
      toast(t('{file} resolved', { file: basename(file) }))
      closeSheet()
      await refreshAll()
      nextConflict(file)
    } catch (e) {
      toast(e.message, 'error')
    }
  }
  openSheet(t('Resolve {file}', { file: basename(file) }), body, [progress, saveBtn])
  const sheet = state.sheets[state.sheets.length - 1]
  sheet.el.classList.add('wide-sheet')
  placeSheet(sheet.el)
})
/** After a file is resolved: the next conflicted one, or the conflicts page to commit. */
function nextConflict(done) {
  const left = (state.status?.files || []).filter((f) => f.conflict && f.path !== done)
  if (left.length) return resolveConflict(left[0].path)
  if (state.status?.state) openConflicts()
}

/** A pull/merge request's diff; click a line to comment on it. */
const mrDiffKey = (it) => `mrdiff|${it.url}`
const mrDiffRead = (it) => request('reviews.diff', { ...it, ci: undefined }, 90000)
async function reviewDiffSheet(it, { file } = {}) {
  const ref = `${it.repo} ${it.provider === 'gitlab' ? '!' : '#'}${it.number}`
  const keep = { path: file || null } // the selected file, for Detach and a detached tab's start
  openSheet(it.title ? `${ref} · ${it.title}` : ref, h('div', { class: 'inline-skeleton', style: { margin: '12px' } }, h('span'), h('span'), h('span')), [
    h('button', { class: 'btn sm', onClick: () => aiReviewModal(it) }, icon('wand', 12), t('AI review')),
    h('button', { class: 'btn sm primary', onClick: () => reviewDialog(it) }, icon('edit', 12), t('Review…')),
    detachBtn(() => mrDesc(it, 'mrDiff', keep.path ? { file: keep.path } : {}), () => state.sheets.at(-1) === sheet && closeSheet())
  ])
  const sheet = state.sheets[state.sheets.length - 1]
  sheet.el.classList.add('wide-sheet')
  placeSheet(sheet.el)
  let res
  // Open file only in a checkout of the request's own project (another project's files are not in this one),
  // looked for meanwhile: the diff shows without waiting for it
  const openIn = checkoutOf(it)
  try {
    const read = readNow(mrDiffKey(it), () => mrDiffRead(it))
    const actions = sheet.el.querySelectorAll('.sheet-head .btn, .sheet-head .detach-btn')
    if (read.preview) for (const button of actions) button.inert = true
    res = await withPreview(read, (value) => {
      if (!sheet.el.isConnected) return
      const preview = renderDiff(value.diff || '', null)
      preview.inert = true
      clear(sheet.el.querySelector('.sheet-body')).append(preview)
    })
    for (const button of actions) button.inert = false
  } catch (e) {
    const active = sheet.el.isConnected || state.sheets.includes(sheet)
    if (sheet.base) return notLoaded('diff')
    if (state.sheets[state.sheets.length - 1] === sheet) closeSheet()
    if (active) toast(e.message, 'error')
    return
  }
  if (!sheet.el.isConnected) return
  const { diff, title, cut, cutFiles, head } = res
  if (title && !it.title) {
    const fullTitle = `${ref} · ${title}`
    const titleEl = sheet.el.querySelector('.sheet-title')
    if (titleEl) {
      titleEl.textContent = fullTitle
      titleEl.title = fullTitle
    }
  }
  const whole = {
    preview: !!head,
    collapsed: new Set(res.collapsedFiles || []),
    patch: (f) => request('reviews.filePatch', { ...it, ci: undefined, path: f.path, head, diffRefs: res.diffRefs }, 90000),
    get: (f) =>
      head
        ? request('reviews.fileText', { ...it, ci: undefined, path: f.path, head }, 90000)
        : Promise.reject(new Error(t('the service did not say which commit this diff ends at'))),
    cut: !!cut,
    cutFiles: Array.isArray(cutFiles) ? cutFiles : [],
    pinned: !!head?.pinned
  }
  const wrap = renderDiff(diff || '', null, {
    keep,
    openIn,
    whole,
    onLine: async ({ path: file, side, line, text }) => {
      const r = await dialog({ title: t('Comment on {file}:{line}', { file: basename(file), line }), message: text.slice(0, 200), fields: [{ key: 'body', label: t('Comment'), type: 'textarea' }], ok: t('Comment') })
      if (!r?.body.trim()) return
      try {
        const result = await request('reviews.lineComment', { item: it, locator: it.locator, path: file, line, side, body: r.body, headSha: head?.sha }, 90000)
        state.sheets.find((s) => s.reviewItem === it)?.posted(result?.comment)
        toast(t('Comment posted'))
      } catch (e) {
        toast(e.message, 'error')
      }
    }
  })
  if (sheet.el.isConnected) clear(sheet.el.querySelector('.sheet-body')).append(wrap)
}

let queuedUi = null
let initialLoadPending = false
function flushUi() {
  if (pendingPick || pendingOpen || !isShown()) return
  // A preview is not a completed choice. If startup or its replacement was
  // interrupted, resolve the document or focus again before showing its tab.
  if (initialLoadPending) return chooseRepo({ full: true })
  if (!queuedUi) return
  const ui = queuedUi
  queuedUi = null
  applyUi(ui)
}
/** The status bar asked for a tab (MR/PR) or Repo Overview. */
function applyUi({ tab, overview } = {}) {
  if (overview) return reposOverview()
  if (tab && TABS.some(([id]) => id === tab) && state.tab !== tab) setTab(tab)
}
// the status bar "reviews" item opens this tab on Reviews
if (hasOrca) fullTab(() => {
  try {
    window.orca.plugin?.on?.('changes.selected', ({ repo, source, sheet }) => {
      if (repo === changesRepo() && source === changesSource && state.tab === 'changes' && !state.loadingRepo) showChangesSelection(sheet)
    })
    // shown now: at once; hidden (another tab in front, Orca brings this one up next): when it shows
    window.orca.plugin?.on?.('ui.show', (ui = {}) => (isShown() ? applyUi(ui) : (queuedUi = ui)))
    // the status bar's ↻ checked MR / PR now: an open MR / PR tab reads the new list
    // The worker has a newer list: it is the shared answer now, so no Refresh (which would read the hosts once more).
    // On another tab the badge follows it; a hidden panel marks what it keeps as old and reads when MR / PR opens.
    window.orca.plugin?.on?.('reviews.changed', () => {
      if (!isShown()) {
        // asked again when the panel is back, not from every hidden one now; a lookup on its way is dropped
        Object.assign(state.branchMr, { at: 0, pending: false, seq: state.branchMr.seq + 1 })
        const old = () => {
          if (state.reviews) state.reviews.at = 0
          const kept = store.get('reviewsCache', null)
          if (kept) store.set('reviewsCache', { ...kept, at: 0 })
        }
        old()
        reviewsLoading?.then(old, () => {}) // a list on its way may carry the older answer: it is old too
        return
      }
      if (!state.repo || state.followPreview || state.loadingRepo) return
      loadBranchMr({ force: true })
      // after a list request already on its way, which may carry the older answer
      Promise.resolve(reviewsLoading).catch(() => {}).then(() => loadReviews(true)).then(() => state.tab === 'reviews' && renderView({ force: true }), () => {})
    })
  } catch {}
  setTimeout(() => request('ui.pending', {}).then((p) => p && applyUi(p), () => {}), 800)
})


/* =========================================================================
   Phones and tablets (Orca's web client in a mobile browser)
   ========================================================================= */
// The branch sidebar becomes a drawer behind the ☰ button on narrow screens.
// round 9, item 4: the drawer over the page (phone) makes what is behind it inert
const setSide = (open) => {
  document.body.classList.toggle('side-open', open)
  const over = open && innerWidth <= 820
  for (const el of [document.querySelector('header'), $('#tabs'), $('#main')?.parentElement]) if (el && !el.contains($('#side'))) el.inert = over
}
$('#sideToggle')?.addEventListener('click', () => setSide(!document.body.classList.contains('side-open')))
$('#sideBackdrop')?.addEventListener('click', () => setSide(false))
document.addEventListener('click', (e) => {
  // picking something in the drawer closes it (but not opening its menus)
  if (e.target.closest?.('#side .side-item, #side .item') && !e.target.closest('.hover-actions, .icon-btn')) setSide(false)
})
// Long-press = right-click, so the commit, branch and file menus work by touch.
{
  let timer = null
  let start = null
  document.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1) return
      const t = e.touches[0]
      start = { x: t.clientX, y: t.clientY, target: e.target }
      clearTimeout(timer)
      timer = setTimeout(() => {
        start.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: start.x, clientY: start.y }))
        start.fired = true
      }, 520)
    },
    { passive: true }
  )
  document.addEventListener(
    'touchmove',
    (e) => {
      const t = e.touches[0]
      if (start && Math.hypot(t.clientX - start.x, t.clientY - start.y) > 10) clearTimeout(timer)
    },
    { passive: true }
  )
  document.addEventListener('touchend', (e) => {
    clearTimeout(timer)
    if (start?.fired) e.preventDefault() // the long-press opened a menu: no click as well
    start = null
  })
}

/* =========================================================================
   detached tabs: one view in its own Orca tab
   ========================================================================= */
/** The views a tab can show, by the `kind` of its description: `valid` checks the description, `open` opens the view as the tab's base sheet. */
const DETACH_VIEWS = {
  commit: { valid: (d) => /^[0-9a-f]{4,64}$/i.test(d.hash || ''), open: ({ hash }) => openCommit(hash) },
  mrDetail: { valid: (d) => mrValid(d), open: (d) => reviewDetailSheet(itemFrom(d)) },
  mrDiff: { valid: (d) => mrValid(d), open: (d) => reviewDiffSheet(itemFrom(d), { file: d.file }) },
  // a stash by its commit: a newer stash moves the places (stash@{n}), never this
  stash: {
    valid: (d) => /^[0-9a-f]{40,64}$/i.test(d.hash || ''),
    open: ({ hash }) => {
      const applied = h('span', { class: 'pill stash-applied' }, icon('check', 11), t('Applied'))
      const apply = iconBtn('check', t('Apply'), async () => {
        // the tab stays on its stash: Apply says it is done in its place
        if ((await run('stashApply', { hash }, { success: t('Applied') })) === undefined) return
        apply.replaceWith(applied)
      })
      return showDiff(`${t('Stash')} ${hash.slice(0, 7)}`, () => call('stashShow', { hash }), [apply], undefined, { old: `${hash}^1`, new: hash }, { ref: hash, what: 'stash' })
    }
  },
  // a pipeline list, run or job log, of the forge project it was detached from
  pipelines: {
    valid: (d) => !!d.project && ['gitlab', 'github', 'bitbucket'].includes(d.project.provider) && typeof d.project.host === 'string' && typeof d.project.path === 'string' && (typeof d.branch === 'string' || /^[0-9a-f]{4,64}$/i.test(d.sha || '')),
    open: (d) => openPipelines({ branch: d.branch, sha: d.sha, openId: d.pipelineId, jobId: d.jobId, project: d.project })
  },
  ...Object.fromEntries(
    Object.keys(diffValid).map((kind) => [
      kind,
      {
        valid: diffValid[kind],
        open: (d) => {
          const v = diffFromSpec(d)
          return showDiff(v.title, v.loader, v.actions, v.hunkActions, v.images, v.whole)
        }
      }
    ])
  )
}
/**
 * A merge request's tab: every field the worker's itemTarget reads, so itemFrom(d) gives back an item the
 * worker accepts without the panel's list. Identity (the tab key) is provider, host, repo, projectId, number.
 */
const mrDesc = (it, kind, extra = {}) => ({
  sheet: { kind, provider: it.provider, host: it.host, protocol: it.protocol, via: it.via, repo: it.repo, projectId: it.projectId, number: it.number, url: it.url, locator: it.locator, title: it.title, ...extra },
  label: (kind === 'mrDiff' ? t('{ref} diff {title}', { ref: mrRef(it), title: it.title || '' }) : `${mrRef(it)} ${it.title || ''}`).trim().slice(0, 40)
})
const itemFrom = ({ kind, file, ...it }) => it
const mrValid = (d) => ['gitlab', 'github', 'bitbucket'].includes(d.provider) && Number.isInteger(+d.number) && +d.number > 0 && typeof d.url === 'string' && (d.provider !== 'gitlab' || +d.projectId > 0)
/** The local checkout of a request's project (the panel's repository first), or null. */
const checkoutOf = (it) => request('reviews.checkout', { provider: it.provider, host: it.host, repo: it.repo, local: state.repo }, 30000).then((r) => r?.path || null, () => null)
/** "This … could not be loaded", per view kind. */
const notLoadedText = (what) =>
  ({
    commit: t('This commit could not be loaded'),
    diff: t('This diff could not be loaded'),
    pipeline: t('This pipeline could not be loaded'),
    stash: t('This stash could not be loaded'),
    tab: t('This tab could not be loaded')
  })[what] || t('This tab could not be loaded')
/** The tab's own view could not be loaded: say so in its place, with no actions and nothing of another item. */
function notLoaded(what, text = notLoadedText(what)) {
  let base = state.sheets[0]
  base?.dispose?.() // the view's own timers and listeners stop with it
  if (!base?.base) {
    openSheet(t('Git Control'), h('div'))
    base = state.sheets[0]
  }
  base.el.querySelectorAll('.sheet-head > :not(.sheet-title)').forEach((x) => x.remove())
  const title = base.el.querySelector('.sheet-title')
  title.textContent = title.title = text
  clear(base.el.querySelector('.sheet-body')).append(
    h('div', { class: 'empty not-loaded' }, h('div', { class: 'not-loaded-title' }, text), h('div', { class: 'dim' }, t('Close this tab and open it again from Git Control.')), h('button', { class: 'btn sm', onClick: () => location.reload() }, icon('refresh', 12), t('Reload')))
  )
}
/** Calls `fn` each time the page goes from hidden to shown: visibility, or a size of nothing and back. */
function onShown(fn) {
  let shown = isShown()
  const check = () => {
    const now = isShown()
    if (now && !shown) fn()
    shown = now
  }
  document.addEventListener('visibilitychange', check)
  window.addEventListener('resize', check)
  new ResizeObserver(check).observe(document.documentElement)
}
const canDetach = () => !!window.orca?.shell && !(DETACHED && !state.sheets.length)

async function openDetached({ sheet, label, changes }, options) {
  try {
    const result = await request('tab.detach', { repo: state.repo, folder: DETACHED ? DETACHED.folder : state.folder?.path, sheet, label, changes, ...options })
    return result?.opened === true
  } catch (e) {
    toast(t('The tab could not be opened: {error}', { error: e.message }), 'error')
    return false
  }
}

/**
 * Detach: this view in its own Orca tab. `getDesc()` gives `{ sheet, label }`; `onDone(desc)` closes the
 * view here and checks that it still shows the same item. Null where Orca opens no editor tabs (its web
 * client gives no `shell`) and on a detached tab's own view.
 */
function detachBtn(getDesc, onDone) {
  if (!canDetach()) return null
  const btn = iconBtn(
    'detach',
    t('Detach into its own tab'),
    async () => {
      if (btn.disabled) return
      btn.disabled = true
      try {
        // a view still loading may need one read to describe itself (the tab then loads on its own)
        const desc = await getDesc()
        if (desc && await openDetached(desc)) onDone(desc)
      } catch (e) {
        toast(t('The tab could not be opened: {error}', { error: e.message }), 'error')
      } finally {
        btn.disabled = false
      }
    },
    { class: 'icon-btn detach-btn' }
  )
  return btn
}
/** Open the tab's view from its description alone: no panel state, no repository choice. */
function startDetached(desc) {
  DETACHED = desc || {}
  document.body.classList.add('detached')
  state.followPreview = false
  state.loadingRepo = false
  if (typeof desc?.repo === 'string') state.repo = desc.repo // never setRepo: the panel's last repository and snapshot stay as they are
  const view = DETACH_VIEWS[desc?.sheet?.kind]
  if (!state.repo || !view || !view.valid(desc.sheet)) return notLoaded('tab')
  // the file counts as used while the tab is shown, so a tab in daily use is never cleaned up
  const touch = () => request('tab.touch', { repo: desc.repo, folder: desc.folder, key: desc.key }).catch(() => {})
  if (desc.key) {
    touch()
    onShown(touch)
  }
  Promise.resolve()
    .then(() => view.open(desc.sheet))
    .catch(() => notLoaded('tab'))
}

/* =========================================================================
   boot
   ========================================================================= */
$('#repoBtn').addEventListener('click', (e) => repoMenu(e.currentTarget))

// Right-click a branch, remote, tag, file, stash or worktree row: the same menu as its More button,
// opened at the pointer. Commit rows have their own handler; text fields keep the browser menu.
document.addEventListener('contextmenu', (e) => {
  if (e.defaultPrevented || e.target.closest('input, textarea, [contenteditable]')) return
  const row = e.target.closest('.item, .file-row, .side-item, .wt-row, .stash-row')
  // a row button's label may carry its file (round 9h: "More facets.ts"): the plain name is kept in data-base-label
  const more = row?.querySelector([t('More'), t('Resolve')].map((n) => `button[aria-label=${JSON.stringify(n)}], button[data-base-label=${JSON.stringify(n)}]`).join(', '))
  if (!more) return
  e.preventDefault()
  menuPoint = { x: e.clientX, y: e.clientY }
  more.click()
  menuPoint = null
})

if (hasOrca) fullTab(() => {
  try {
    window.orca.on('workspace.changed', () => followFocus())
  } catch {}
})
const fixedRepo = () => state.pinned || (IN_TAB && docRepo)
const repoBlocked = () => !isShown() || repoActions || state.busy
const overlayOpen = () => document.querySelector('.overlay, .menu')
const focusBlocked = () => repoBlocked() || overlayOpen()
function canResume() {
  if (pendingPick?.resume) return !pendingPick.blocked()
  // A completed destination can supersede a lookup. Focus must wait for it.
  return (pendingOpen || (!pendingPick && pendingFocus)) && !focusBlocked()
}
function resumeFocus() {
  if (!canResume()) return
  // Give a dialog continuation a chance to open its next prompt.
  setTimeout(() => {
    if (!canResume()) return
    if (pendingPick?.resume) pendingPick.resume()
    else if (pendingOpen) openPrepared()
    else if (pendingFocus) followFocus()
  }, 0)
}
fullTab(() => {
  new MutationObserver(resumeFocus).observe(document.body, { childList: true })
  window.addEventListener('resize', () => {
    flushUi()
    resumeFocus()
  })
})
async function followFocus() {
  if (pendingPick?.startup) {
    pendingPick.recheck = true
    return resumeFocus()
  }
  if (pendingPick || pendingOpen) {
    pendingFocus = true
    return resumeFocus()
  }
  if (fixedRepo()) {
    pendingFocus = false
    return
  }
  if (focusBlocked()) {
    pendingFocus = true
    return
  }
  pendingFocus = false
  const seq = ++pickSeq
  following = seq
  try {
    const resolved = await resolveRepo(seq)
    if (seq !== pickSeq || !resolved || pendingOpen || fixedRepo()) return
    if (pendingFocus || focusBlocked()) {
      pendingFocus = true
      return
    }
    const before = repoGeneration
    const preview = state.followPreview
    applyRepo(resolved)
    if (preview || repoGeneration !== before) refreshAll()
  } finally {
    if (following === seq) {
      following = null
      resumeFocus()
    }
  }
}
// The Git Control tab tells the worker when it is shown or hidden, so switching to another workspace
// while on Git Control brings that workspace's Git Control to the front. A hidden tab may only shrink
// to nothing rather than become "hidden", so its size counts too.
if (IN_TAB) fullTab(() => {
  let shown = null
  const report = () => {
    const now = document.visibilityState === 'visible' && window.innerWidth > 0 && window.innerHeight > 0
    if (now === shown) return
    const wasHidden = shown === false
    shown = now
    request('graph.visible', { visible: now }).catch(() => {})
    // back on screen after another project: one quiet check instead of polling while hidden
    if (now && wasHidden && !initialLoadPending) pollStatus(true)
    if (now) flushUi()
  }
  document.addEventListener('visibilitychange', report)
  new ResizeObserver(report).observe(document.documentElement)
  window.addEventListener('pagehide', () => request('graph.visible', { visible: false }).catch(() => {}))
  report()
})
async function onFocus() {
  const startupRead = flushUi()
  if (startupRead) return startupRead // Resuming startup already resolves this focus event.
  // a pick queued while the panel was hidden opens now; it wins over the focused workspace
  if (pendingPick || pendingOpen) return followFocus()
  const before = repoGeneration
  const lookup = followFocus()
  const seq = pickSeq
  await lookup
  if (seq === pickSeq && before === repoGeneration && !pendingFocus) pollStatus()
}
fullTab(() => {
  window.addEventListener('focus', onFocus)
  // workspace.changed may not fire for every switch, so also re-check the focused worktree now and then.
  setInterval(() => { if (!pendingPick && !following) followFocus() }, 5000)
  setInterval(pollStatus, 4000)
  // back from another panel (e.g. a push in Orca's own Git view): look for changes at once
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && onFocus())
})
/**
 * Light theme: Orca passes its colors as --orca-* variables, not a class. Read the background's
 * luminance and set html.light, again whenever Orca rewrites the variables (theme switch).
 */
function syncTheme() {
  const probe = h('div', { style: { position: 'absolute', visibility: 'hidden', background: 'var(--orca-background, var(--surface))' } })
  document.body.append(probe)
  const m = getComputedStyle(probe).backgroundColor.match(/[\d.]+/g)
  probe.remove()
  if (!m || (m.length > 3 && +m[3] === 0)) return
  const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const lum = 0.2126 * lin(+m[0]) + 0.7152 * lin(+m[1]) + 0.0722 * lin(+m[2])
  document.documentElement.classList.toggle('light', lum > 0.4)
}
syncTheme()
new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'data-theme'] })
new MutationObserver(syncTheme).observe(document.head, { childList: true, subtree: true, characterData: true })
window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', syncTheme)

/* =========================================================================
   tooltips: every title="" shows in our own tooltip instead of the browser's
   ========================================================================= */
// Elements keep their title (code, tests and screen readers use it); while one is hovered its title
// moves to data-tip so the browser's own tooltip stays away, and comes back when the pointer leaves.
const tip = { el: null, target: null, timer: 0, warmUntil: 0 }
function tipEl() {
  if (!tip.el) {
    tip.el = h('div', { class: 'tip', role: 'tooltip' })
    document.body.append(tip.el)
  }
  return tip.el
}
const sameText = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim()
/** Is this element's text (or a child's) cut short on screen: an ellipsis, or a name shortened with "…"? */
function isCut(el) {
  const cut = (x) => x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).textOverflow === 'ellipsis'
  if (cut(el)) return true
  const kids = el.querySelectorAll('*')
  for (let i = 0; i < kids.length && i < 30; i++) if (cut(kids[i])) return true
  return false
}
function showTip(target) {
  const text = target.dataset.tip
  if (!text || !target.isConnected) return
  const el = tipEl()
  el.textContent = text
  el.classList.remove('on')
  el.style.left = '0px'
  el.style.top = '0px'
  const r = target.getBoundingClientRect()
  const t = el.getBoundingClientRect()
  const gap = 6
  const below = r.bottom + gap + t.height <= innerHeight - 4
  const top = below ? r.bottom + gap : r.top - gap - t.height
  const left = Math.max(6, Math.min(innerWidth - t.width - 6, r.left + r.width / 2 - t.width / 2))
  el.style.left = zpx(Math.round(left))
  el.style.top = zpx(Math.round(Math.max(4, top)))
  el.dataset.side = below ? 'below' : 'above'
  el.classList.add('on')
}
function hideTip(restore = true) {
  clearTimeout(tip.timer)
  if (tip.el?.classList.contains('on')) tip.warmUntil = Date.now() + 400
  tip.el?.classList.remove('on')
  const t = tip.target
  tip.target = null
  if (restore && t && t.dataset.tip != null) {
    if (!t.dataset.tipAuto && !t.hasAttribute('title')) t.setAttribute('title', t.dataset.tip)
    delete t.dataset.tip
    delete t.dataset.tipAuto
  }
}
document.addEventListener(
  'mouseover',
  (e) => {
    let t = e.target.closest?.('[title], [data-tip]')
    let auto = false
    if (!t) {
      // no title: text the layout cut with "…" shows whole
      for (let el = e.target, i = 0; el && el !== document.body && i < 4; el = el.parentElement, i++) {
        if (el.nodeType === 1 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === 'ellipsis' && el.textContent.trim()) {
          t = el
          auto = true
          break
        }
      }
    }
    if (t === tip.target) return
    hideTip()
    // round 7, item 12: none on touch, and none after a press until the pointer has left what it pressed
    // ...and none for a pointer that did not move: a redraw under a resting pointer is not someone pointing at a control
    if (!t || matchMedia('(hover: none)').matches || tip.touch || tip.pressed || Date.now() - (tip.lastMove || 0) > 600) return
    const text = auto ? t.textContent.trim() : t.getAttribute('title') ?? t.dataset.tip
    if (!text || !text.trim()) return
    t.dataset.tip = text
    if (auto) t.dataset.tipAuto = '1'
    t.removeAttribute('title')
    // the title says nothing the screen does not already show in full: no tooltip (and no browser one)
    if (!auto && sameText(t.textContent, text) && !isCut(t)) {
      tip.target = t
      return
    }
    tip.target = t
    tip.timer = setTimeout(() => tip.target === t && showTip(t), Date.now() < tip.warmUntil ? 0 : 450)
  },
  true
)
document.addEventListener('mouseout', (e) => tip.target && !tip.target.contains(e.relatedTarget) && hideTip(), true)
// a press, a key, a scroll or the window losing focus: the tooltip gets out of the way
for (const ev of ['mousedown', 'keydown', 'wheel', 'blur']) window.addEventListener(ev, () => hideTip(), true)
window.addEventListener('pointerdown', (e) => {
  tip.touch = e.pointerType === 'touch' || e.pointerType === 'pen'
  // the place pressed: a redraw may put another control with a tooltip under the pointer, which has not moved
  const r = e.target.closest?.('button, a, [role=tab], [role=button], [title], [data-tip]')?.getBoundingClientRect()
  tip.pressed = r ? { l: r.left - 2, t: r.top - 2, r: r.right + 2, b: r.bottom + 2 } : { l: e.clientX - 4, t: e.clientY - 4, r: e.clientX + 4, b: e.clientY + 4 }
}, true)
window.addEventListener('pointermove', (e) => {
  tip.lastMove = Date.now()
  if (e.pointerType === 'mouse') tip.touch = false
  const p = tip.pressed
  if (p && (e.clientX < p.l || e.clientX > p.r || e.clientY < p.t || e.clientY > p.b)) tip.pressed = null
}, true)
document.addEventListener('scroll', () => tip.el?.classList.contains('on') && hideTip(), true)

/* =========================================================================
   graph: row quick actions, date chip, keyboard, command palette
   ========================================================================= */
/** Buttons that appear on the hovered (or keyboard-selected) row; the full menu stays on right-click. */
function rowActions(c) {
  const act = (name, title, fn) => iconBtn(name, title, (e) => (e.stopPropagation(), fn(e)), { class: 'icon-btn ra-btn' })
  return h(
    'div',
    { class: 'row-actions', onClick: (e) => e.stopPropagation(), onContextmenu: (e) => e.stopPropagation() },
    act('commit', t('Checkout this commit'), () => checkoutCommit(c.hash)),
    act('branch', t('New branch here'), () => newBranch(c.hash)),
    act('copy', t('Copy hash'), () => copy(c.hash)),
    act('more', t('More…'), async (e) => {
      const anchor = e.currentTarget
      const full = { ...c, ...(await call('commitShow', { hash: c.hash }).catch(() => ({ message: c.subject || '' }))), refs: c.refs, remotes: c.remotes, parents: c.parents }
      if (anchor.isConnected) commitMenu(anchor, full)
    })
  )
}

/** The day of the first visible row, pinned over the list while it scrolls ("Today", "Yesterday", "Nov 5"). */
function dayLabel(ts) {
  const d = new Date(ts * 1000)
  const today = new Date()
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000)
  if (days === 0) return t('Today')
  if (days === 1) return t('Yesterday')
  return fmtDate(d, { weekday: days < 7 ? 'short' : undefined, month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}
let dateTick = 0
function updateDateFloat() {
  const chip = document.getElementById('dateFloat')
  if (!chip || state.tab !== 'history') return
  const main = $('#main')
  const bar = main.querySelector('.history-bar')
  const head = main.querySelector('.graph-head') // pinned over the rows while scrolling
  const topY = Math.max(bar ? bar.getBoundingClientRect().bottom : 0, head ? head.getBoundingClientRect().bottom : 0, main.getBoundingClientRect().top) + 2
  let first = null
  for (const r of main.querySelectorAll('.commit-row[data-time]')) {
    if (r.getBoundingClientRect().bottom > topY) {
      first = r
      break
    }
  }
  // round 9j, item 7: only while the list scrolls (gone 1.2 s after), never on a fresh page
  const show = first && first !== main.querySelector('.commit-row[data-time]') && main.scrollTop > ROW_H * 3 && updateDateFloat.scrolling
  chip.classList.toggle('on', !!show)
  if (show) chip.textContent = dayLabel(+first.dataset.time)
}
updateDateFloat.scrolling = false
$('#main')?.addEventListener(
  'scroll',
  () => {
    updateDateFloat.scrolling = true
    clearTimeout(updateDateFloat.quiet)
    updateDateFloat.quiet = setTimeout(() => ((updateDateFloat.scrolling = false), updateDateFloat()), 1200)
    if (dateTick) return
    dateTick = requestAnimationFrame(() => ((dateTick = 0), updateDateFloat()))
  },
  { passive: true }
)

/** ↑/↓ (or j/k) move through the graph; Enter opens; / searches; Esc closes. Ctrl+.: commands (Ctrl+K belongs to Orca). */
fullTab(() => document.addEventListener('keydown', (e) => {
  if (state.followPreview || state.loadingRepo || !state.status) return
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z' && !e.target.closest?.('input, textarea, [contenteditable]') && !document.querySelector('.overlay, .menu') && state.repo) {
    e.preventDefault()
    return undoLast()
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === 'Period' || e.key === '.')) {
    if (!state.repo || document.querySelector('.overlay')) return
    e.preventDefault()
    return commandPalette()
  }
  // round 9q, item 2: the side panel takes the graph's keys too (the dialog lists them); it gets them only while it has the focus
  if (!refsReady || state.tab !== 'history' || $('#main .view')?.inert || e.ctrlKey || e.metaKey || e.altKey) return
  if (e.target.closest?.('input, textarea, select, [contenteditable], .overlay, .menu, .sheet:not(.dock), .dv') || document.querySelector('.overlay, .menu')) return
  const H = state.history
  if (e.key === '/') {
    e.preventDefault()
    // round 9q, item 2: where the search is folded behind its magnifier (phone, side panel) it opens first
    searchBox?.closest('.history-bar')?.classList.add('search-open')
    searchBox?.focus()
    return searchBox?.select()
  }
  const down = e.key === 'ArrowDown' || e.key === 'j'
  const up = e.key === 'ArrowUp' || e.key === 'k'
  if (down || up) {
    const rows = [...document.querySelectorAll('#main .commit-row[data-hash]')]
    if (!rows.length) return
    e.preventDefault()
    let cur = rows.findIndex((r) => r.classList.contains('kbd'))
    if (cur < 0) cur = rows.findIndex((r) => r.classList.contains('selected'))
    const next = rows[cur < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, cur + (down ? 1 : -1)))]
    rows.forEach((r) => r.classList.remove('kbd'))
    next.classList.add('kbd')
    next.scrollIntoView({ block: 'nearest' })
    // round 9q, item 2: the focus goes with the row, so Enter opens it even when a tab or a button had the focus
    // (a list that moves its own focus with the arrows, as the sidebar's branches and the rows themselves, keeps it)
    if (!e.target.closest?.('#side, .commit-row, [role=tree], [role=treeitem], [role=listbox], [role=grid], [role=row]')) {
      if (!next.hasAttribute('tabindex')) next.setAttribute('tabindex', '-1')
      next.focus({ preventScroll: true })
    }
    // docked: the details follow the selection; inline: Enter opens it
    if (dockMode() && state.sheets.some((s) => s.dock)) {
      const c = H.commits.find((x) => x.hash === next.dataset.hash)
      if (c) openDock(c)
    }
    return
  }
  if (e.key === 'Enter') {
    if (e.target.closest?.('button, a, [role="button"]')) return
    const row = document.querySelector('#main .commit-row.kbd') || document.querySelector('#main .commit-row.selected')
    if (!row) return
    e.preventDefault()
    row.click()
    return
  }
  if (e.key === 'Escape' && !state.sheets.length && H.open) {
    document.querySelector('#main .commit-inline')?.remove()
    document.querySelector('#main .commit-row.selected')?.classList.remove('selected')
    H.open = null
  }
}))
// the mouse takes over from the keyboard selection
document.addEventListener('mousemove', () => document.querySelector('#main .commit-row.kbd')?.classList.remove('kbd'), { passive: true })

/** Ctrl+.: type what to do (push, new branch, stash, a tab…) and press Enter. */
function commandPalette() {
  closeOverlays()
  const st = state.status || {}
  const cmds = [
    [t('Fetch all'), 'fetch', () => run('fetch', {}, { success: t('Fetched') }), !!noRemoteWhy(st)],
    [t('Repo Overview'), 'grid', () => reposOverview()],
    ...(state.folder ? state.folder.children.filter((c) => !sameRepoPath(c.path, state.repo || '')).map((c) => [t('Switch to repository {name}', { name: c.name }), 'folder', () => pinRepo(c.path)]) : []),
    [st.behind ? t('Pull ({n} waiting)', { n: st.behind }) : t('Pull'), 'pull', () => run('pull', {}, { success: t('Pulled') }), !!unmergedWhy(st) || !!noRemoteWhy(st)],
    [t('Pull with rebase'), 'pull', () => run('pull', { rebase: true }, { success: t('Pulled with rebase') }), !!unmergedWhy(st) || !!noRemoteWhy(st)],
    [st.ahead ? t('Push ({n} waiting)', { n: st.ahead }) : t('Push'), 'push', () => run('push', {}, { success: t('Pushed') })],
    [t('Stash changes'), 'stash', () => run('stashSave', { untracked: true }, { success: t('Stashed') }), !st.files?.length || !!unmergedWhy(st)],
    [t('Switch branch…'), 'branch', () => quickSwitch($('.branch-chip') || $('#toolbar')), !refsReady || !!unmergedWhy(st)],
    [t('New branch…'), 'plus', () => newBranch(st.oid || 'HEAD')],
    [t('Merge request…'), 'pr', () => mergeRequestDialog(), !!noRemoteWhy(st)],
    [t('Go to the checked-out commit'), 'current', () => goToHead()],
    [t('Search commits'), 'search', () => (setTab('history'), setTimeout(() => searchBox?.focus(), 50))],
    [t('Undo the last action… ({key})', { key: MOD + 'Z' }), 'undo', () => undoLast()],
    [t('Undo history: go back to any earlier point'), 'history', () => setTab('reflog')],
    [t('Refresh'), 'refresh', () => manualRefresh()],
    // round 9n: offered only where it can change the rows (not with touch, where they are 40 px)
    [ROW_H > (TOUCH_MQ.matches ? 40 : 28) ? t('Compact rows') : t('Comfortable rows'), 'rows', () => setDensity(ROW_H > (TOUCH_MQ.matches ? 40 : 28) ? 'compact' : 'comfortable')], // round 9p, item 2: on touch too
    [t('Keyboard shortcuts…'), 'keyboard', () => shortcutsHelp()],
    ...(IN_TAB ? [[t("What's new"), 'sparkle', () => whatsNew(true)]] : []),
    [t('Show git commands'), 'history', () => openCmdLog()],
    ...TABS.map(([id, label, ic]) => [t('Go to {tab}', { tab: label }), ic, () => (setTab(id), setTimeout(() => document.querySelector(`#tabs .tab[data-tab="${id}"]`)?.focus(), 80)), false, label]) // round 9v, part 6, A2: the focus goes to the tab it opened, at every width // round 9s, item 16: its object (c[4]), the tab
  ].filter((c) => !c[3])
  const input = h('input', { type: 'text', class: 'pal-input', placeholder: t('Type a command…'), spellcheck: 'false' })
  const list = h('div', { class: 'pal-list', role: 'listbox' })
  let sel = 0
  let shown = cmds
  const done = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKey, true)
  }
  const runCmd = (c) => {
    done()
    c?.[2]()
  }
  const draw = () => {
    const q = input.value.trim().toLowerCase()
    shown = q ? cmds.filter((c) => q.split(/\s+/).every((w) => c[0].toLowerCase().includes(w))) : cmds
    // round 9r, item 29: an entry whose name is what was typed comes first, then one that starts with it, then one that
    // holds it whole; the rest keep their order ("Go to Commit" before "Go to the checked-out commit"), in every language
    if (q) { const fit = (c) => { const n = c[0].toLowerCase().replace(/[…]+$/, ''), o = String(c[4] || '').toLowerCase(); return n === q || o === q ? 0 : n.startsWith(q) || (o && o.startsWith(q)) ? 1 : n.includes(q) ? 2 : 3 }; shown = shown.map((c, i) => [fit(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]) }
    sel = Math.min(sel, Math.max(0, shown.length - 1))
    clear(list)
    shown.forEach((c, i) =>
      list.append(h('button', { type: 'button', class: `pal-item ${i === sel ? 'on' : ''}`, role: 'option', onMousemove: () => sel !== i && ((sel = i), draw()), onClick: () => runCmd(c), title: c[0] }, icon(c[1], 14), h('span', { class: 'pal-words ellipsis' }, c[0])))
    )
    if (!shown.length) list.append(h('div', { class: 'pal-none' }, t('Nothing matches')))
    list.querySelector('.on')?.scrollIntoView({ block: 'nearest' })
  }
  const onKey = (e) => {
    if (!overlay.isConnected) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      done()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % Math.max(1, shown.length)
      draw()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      runCmd(shown[sel])
    }
  }
  input.addEventListener('input', () => ((sel = 0), draw()))
  const overlay = h('div', { class: 'overlay pal-overlay', onMousedown: (e) => e.target === overlay && done() }, h('div', { class: 'palette' }, input, list, h('div', { class: 'pal-foot kbd-hint' }, t('↑↓ choose · Enter run · Esc close'))))
  mountOverlay(overlay, done)
  document.addEventListener('keydown', onKey, true)
  draw()
  input.focus()
}

function shortcutsHelp() {
  const rows = [
    [`${MOD}.`, t('Commands')],
    ['/', t('Search commits')],
    ['↑ ↓ or j k', t('Move through the graph')],
    ['Enter', t('Open the commit')],
    ['Esc', t('Close')],
    [IS_MAC ? '⌘R' : 'F5 / Ctrl+R', t('Refresh')]
  ]
  const box = h('div', { class: 'dialog kbd-dialog' }, h('h3', null, t('Keyboard shortcuts')), h('div', { class: 'kbd-help' }, rows.map(([k, v]) => [h('kbd', null, k), h('span', null, v)])), h('div', { class: 'buttons' }, h('button', { class: 'btn primary', onClick: () => done() }, t('Close'))))
  const done = () => {
    overlay.remove()
    document.removeEventListener('keydown', onKey, true)
  }
  const onKey = (e) => e.key === 'Escape' && overlay.isConnected && (e.preventDefault(), e.stopPropagation(), done())
  const overlay = h('div', { class: 'overlay', onMousedown: (e) => e.target === overlay && done() }, box)
  mountOverlay(overlay, done)
  document.addEventListener('keydown', onKey, true)
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && state.sheets.length && !document.querySelector('.overlay, .menu')) closeSheet()
  if (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key === 'r')) {
    e.preventDefault()
    if (IN_TAB && !tabBooted) return // not known yet whether this tab is a detached view: nothing to refresh
    if (DETACHED) location.reload() // a detached tab has no refresh of its own: load its view again
    else manualRefresh()
  }
})

// Pick up the language setting; a change since the last start reloads once in the new language.
// The language kept by Git Control (picked in another window) may differ from this tab's. The answer can come
// late on a busy worker: once a person has typed or clicked, a reload would lose their work, so it waits for a press.
let touchedSinceStart = false
for (const ev of ['keydown', 'pointerdown', 'input']) addEventListener(ev, () => { touchedSinceStart = true }, { capture: true, once: true })
if (hasOrca) request('ui.language', {}, 10000).then((r) => {
  if (!r?.lang || pickLang(r.lang) === LANG) return
  if (!touchedSinceStart) return applyLang(r.lang)
  try { localStorage.setItem(LANG_KEY, pickLang(r.lang)) } catch {}
  toast(t('The language was changed in another window.'), 'ok', 15000, { label: t('Reload'), run: () => location.reload() })
}).catch(() => {})

fullTab(() => {
  initialLoadPending = true
  chooseRepo({ full: true, startup })
})
if (IN_TAB) trustedDoc().then(bootTab)
else startFullTab()
function startFullTab() {
  for (const fn of fullTabStarts.splice(0)) fn()
}
/** A tab file with a `sheet` is a detached view; an empty or plain one (Git.control) is the full tab. */
let tabBooted = false
function bootTab(t) {
  tabBooted = true
  if (t.failed || t.bad) return startDetached(null) // never the full tab for a file that cannot be read
  // a key: a tab file, even with its view missing. Its view opens only when the worker's signature holds
  if (t.desc && (t.desc.sheet || t.desc.key)) return startDetached(t.ok ? t.desc : null)
  startFullTab() // an unsigned file names no repository: the full tab follows the focused workspace
}
async function startup(seq) {
  // opened from the status bar (MR/PR, Overview): asked before anything is drawn, so the tab opens
  // straight on it instead of showing the tab used last first
  let pending = null
  if (IN_TAB) {
    const [named, ui] = await Promise.all([trustedRepo(), hasOrca ? request('ui.pending', {}, 3000).catch(() => null) : null])
    docRepo ||= named
    // ui.pending is consumed once, independently of which repository wins.
    if (seq !== pickSeq) {
      if (ui) queuedUi ??= ui
      flushUi()
      return
    }
    pending = ui
  }
  const start = state.pinned || (IN_TAB ? docRepo : store.get('lastRepo', null))
  if (start) {
    setRepo(start, !fixedRepo())
    if (pending?.tab && TABS.some(([id]) => id === pending.tab)) state.tab = pending.tab
    if (pending?.overview) state.tab = 'repos'
    // kept as this repository's tab, so restoring it later does not go back to the one before
    if (pending?.tab || pending?.overview) viewMem.set({ tab: state.tab, scroll: 0, scrollTab: state.tab, open: null })
  } else if (pending) queuedUi ??= pending
}

/* Accessibility for every view, kept true as views redraw:
   - an icon-only button takes its tooltip as its name; a field without a label takes its placeholder;
   - a segmented control's parts say which one is pressed. */
function a11yFix(root) {
  if (!root?.querySelectorAll) return
  for (const b of root.querySelectorAll('button:not([aria-label]), [role="button"]:not([aria-label])'))
    if (!b.textContent.trim() && b.title) b.setAttribute('aria-label', b.title)
  for (const i of root.querySelectorAll('input:not([type="hidden"]):not([aria-label]), textarea:not([aria-label]), select:not([aria-label])'))
    if (!i.labels?.length && !i.getAttribute('aria-labelledby')) { const n = i.placeholder || i.title || i.closest('.field')?.querySelector('label')?.textContent; if (n) i.setAttribute('aria-label', n.trim()) }
  for (const b of root.querySelectorAll('.segmented > button')) b.setAttribute('aria-pressed', String(b.classList.contains('on')))
}
new MutationObserver((list) => {
  for (const m of list) {
    if (m.type === 'attributes') { const b = m.target; if (b.parentElement?.classList.contains('segmented')) b.setAttribute('aria-pressed', String(b.classList.contains('on'))) }
    else for (const n of m.addedNodes) if (n.nodeType === 1) a11yFix(n.parentElement || n)
  }
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] })
a11yFix(document.body)

/* Round 6, item 26: focus comes back after a dialog or a page laid over the view closes. The control that opened it
   gets the focus again; when a redraw replaced it, the control of the same name in the same place; when it is gone,
   the next sensible one (the first action of the page now on top, else the chosen tab). Nothing moves the focus
   while something else already has it. */
;(() => {
  const LAYERS = '.overlay, .sheet:not(.dock)'
  let lastOutside = null
  const stack = []
  const describe = (e) => e && { el: e, label: e.getAttribute?.('aria-label') || '', text: (e.textContent || '').trim().slice(0, 40), tip: e.title || '', op: e.dataset?.op || '', ref: e.dataset?.ref || '', hash: e.dataset?.hash || '', path: e.dataset?.path || '', inSheet: !!e.closest?.('.sheet:not(.dock)') }
  const visible = (e) => e && e.isConnected && !e.disabled && e.getClientRects().length > 0 && !e.closest('[inert], [hidden]')
  document.addEventListener('focusin', (e) => {
    const t = e.target
    if (t instanceof Element && !t.closest('.overlay, .menu, .combo-list, .tip, #toasts')) lastOutside = t
  }, true)
  const find = (d) => {
    // round 9, item 4: nothing had the focus before (a shortcut opened it): the chosen tab gets it
    if (!d) return document.querySelector('.sheet:not(.dock) .sheet-head button') || document.querySelector('#tabs .tab[aria-selected="true"]')
    if (visible(d.el)) return d.el
    const top = document.querySelector('.sheet:not(.dock)')
    const area = top || document.querySelector('#main') || document.body
    // round 9, item 4: a row redrawn while the dialog was open (graph, branches) is found again by what it names
    const row = (d.hash && document.querySelector(`.commit-row[data-hash="${d.hash}"]`)) || (d.ref && document.querySelector(`#side [data-ref="${CSS.escape(d.ref)}"]`)) || (d.path && document.querySelector(`[data-path="${CSS.escape(d.path)}"]`))
    if (row && visible(row)) return row
    const item = d.text && [...document.querySelectorAll('#side .item')].find((x) => visible(x) && (x.textContent || '').trim().slice(0, 40) === d.text)
    if (item) return item
    const all = [...area.querySelectorAll('button, a[href], [role=tab], [role=button], [tabindex="0"], input, select, textarea')].filter(visible)
    const same = all.find((e) => (d.op && e.dataset.op === d.op) || (d.ref && e.dataset.ref === d.ref)) ||
      all.find((e) => d.label && e.getAttribute('aria-label') === d.label) ||
      all.find((e) => d.text && (e.textContent || '').trim().slice(0, 40) === d.text) ||
      all.find((e) => d.tip && e.title === d.tip)
    if (same) return same
    if (top) return top.querySelector('.sheet-body .btn.primary:not(:disabled), .sheet-body button:not(:disabled), .sheet-head button:not(:disabled)')
    const hdr = [...document.querySelectorAll('header button, #toolbar button')].find((e) => visible(e) && ((d.op && e.dataset.op === d.op) || (d.label && e.getAttribute('aria-label') === d.label) || (d.tip && e.title === d.tip)))
    return hdr || document.querySelector('#tabs .tab[aria-selected="true"]')
  }
  const lost = () => { const a = document.activeElement; return !a || a === document.body || !a.isConnected }
  const restore = (d) => { for (const ms of [0, 60, 200, 450, 900]) setTimeout(() => { if (!document.querySelector('.overlay') && lost()) find(d)?.focus({ preventScroll: false }) }, ms) }
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) if (n instanceof Element && n.matches(LAYERS) && !stack.some((s) => s.layer === n)) stack.push({ layer: n, opener: describe(lastOutside && !n.contains(lastOutside) ? lastOutside : null) })
      for (const n of m.removedNodes) {
        if (!(n instanceof Element) || !n.matches(LAYERS)) continue
        const i = stack.findIndex((s) => s.layer === n)
        if (i < 0) continue
        const [s] = stack.splice(i, 1)
        // a sheet replaced by another one (openSheet swaps them) is not closed: only restore when nothing covers it
        // round 9b, item 3: a dialog that closed gives the focus back at once (no moment on the page body); a sheet
        // waits a tick, as it may only be replaced by another one
        if (n.matches('.overlay')) queueMicrotask(() => { if (!document.querySelector('.overlay') && lost()) find(s.opener)?.focus({ preventScroll: false }) }) // after the dialog helper lifts inert
        setTimeout(() => { if (!n.isConnected) restore(s.opener) }, 0)
      }
    }
  }).observe(document.body, { childList: true, subtree: true })
})()

/* Round 9, item 4: one helper for every dialog the panel opens (each one is an .overlay laid over the page):
   role="dialog" and aria-modal on the box, a name (its heading, else its first field's label), Tab and Shift+Tab stay
   inside, Escape closes it (the same way as a click beside it), the page behind is inert while it is open, and the
   focus goes back to the opener when it closes (round 6's restore, above). */
;(() => {
  const FOCUSABLE = 'button, a[href], input:not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])'
  const open = [] // { overlay, made: [elements set inert] }
  let seq = 0
  // what Tab can reach: of a radio group only the chosen one (or the first)
  const focusables = (box) => [...box.querySelectorAll(FOCUSABLE)].filter((e) => !e.disabled && e.getClientRects().length > 0 && !e.closest('[inert]') && !(e.type === 'radio' && !e.checked && (box.querySelector(`input[type=radio][name="${CSS.escape(e.name)}"]:checked`) || box.querySelector(`input[type=radio][name="${CSS.escape(e.name)}"]`) !== e)))
  function adopt(overlay) {
    if (open.some((o) => o.overlay === overlay)) return
    const box = overlay.querySelector(':scope > .dialog, :scope > .palette, :scope > form, :scope > [role=dialog]') || overlay.firstElementChild || overlay
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-modal', 'true')
    if (!box.getAttribute('aria-label') && !box.getAttribute('aria-labelledby')) {
      const head = box.querySelector('h1, h2, h3, h4, .dialog-title')
      if (head) { head.id ||= `dlg-title-${++seq}`; box.setAttribute('aria-labelledby', head.id) }
      else { const field = box.querySelector('input, textarea'); box.setAttribute('aria-label', field?.getAttribute('aria-label') || field?.placeholder || t('Dialog')) }
    }
    // the page behind: inert while the dialog is open (a menu or list opened later from the dialog stays usable)
    const made = []
    for (const el of document.body.children) if (el !== overlay && !el.inert && !el.matches('#toasts, .tip, .menu, .combo-list, script, style')) { el.inert = true; made.push(el) }
    open.push({ overlay, box, made })
    overlay.addEventListener('keydown', (e) => {
      if (open.at(-1)?.overlay !== overlay) return
      if (e.key === 'Tab') {
        const list = focusables(box)
        if (!list.length) return e.preventDefault()
        const i = list.indexOf(document.activeElement)
        if (e.shiftKey && (i <= 0)) { e.preventDefault(); list.at(-1).focus() }
        else if (!e.shiftKey && (i === -1 || i === list.length - 1)) { e.preventDefault(); list[0].focus() }
      } else if (e.key === 'Escape' && !document.querySelector('.menu, .combo-list:not([hidden])')) {
        // a dialog that handles Escape itself is gone by now; the others close as on a click beside them
        setTimeout(() => overlay.isConnected && overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })), 0)
      }
    })
    // the focus moves into the dialog when nothing inside has it yet
    setTimeout(() => { if (overlay.isConnected && !box.contains(document.activeElement)) (box.querySelector('[autofocus]') || focusables(box).find((e) => e.matches('input, textarea, select')) || focusables(box)[0])?.focus() }, 30)
  }
  function drop(overlay) {
    const i = open.findIndex((o) => o.overlay === overlay)
    if (i < 0) return
    const [o] = open.splice(i, 1)
    for (const el of o.made) el.inert = false
  }
  // whatever moved the focus out of the top dialog (a radio group, the browser), it comes back in
  document.addEventListener('focusin', (e) => {
    const top = open.at(-1)
    if (!top || !top.overlay.isConnected || top.overlay.contains(e.target) || e.target.closest?.('.menu, .combo-list, #toasts')) return
    const list = focusables(top.box)
    ;(list[0] || top.box).focus?.()
  })
  for (const o of document.querySelectorAll('.overlay')) adopt(o)
  new MutationObserver((muts) => {
    for (const m of muts) {
      for (const n of m.addedNodes) if (n instanceof Element && n.matches('.overlay')) adopt(n)
      for (const n of m.removedNodes) if (n instanceof Element && n.matches('.overlay')) drop(n)
    }
  }).observe(document.body, { childList: true })
})()

/* Round 6, item 27: the graph rows and the branch list work with the keyboard and a screen reader. Each list is one
   Tab stop (the chosen or current row), the arrows move (j / k too in the graph, as before), Enter opens, every row
   has a role and a name, and the ContextMenu key or Shift+F10 opens the same menu as a right-click. */
;(() => {
  const LISTS = [
    { sel: '#main .commit-row[data-hash]', name: () => t('Commits'), pick: (rows) => rows.find((r) => r.classList.contains('kbd')) || rows.find((r) => r.classList.contains('selected')) },
    { sel: '#side .item', name: () => t('Branches'), pick: (rows) => rows.find((r) => r.classList.contains('current') || r.classList.contains('on') || r.querySelector('.cur, [data-current]')) }
  ]
  const shown = (e) => e.isConnected && e.getClientRects().length > 0
  const nameOf = (r) => (r.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 160)
  const listOf = (el) => LISTS.find((l) => el?.matches?.(l.sel))
  function sync() {
    for (const l of LISTS) {
      const rows = [...document.querySelectorAll(l.sel)]
      if (!rows.length) continue
      const box = rows[0].parentElement
      if (box && !box.getAttribute('role')) { box.setAttribute('role', 'listbox'); box.setAttribute('aria-label', l.name()) }
      for (const r of rows) {
        if (!r.getAttribute('role')) r.setAttribute('role', 'option')
        const n = nameOf(r); if (r.getAttribute('aria-label') !== n) r.setAttribute('aria-label', n)
        r.setAttribute('aria-selected', String(r.classList.contains('selected') || r.classList.contains('kbd')))
      }
      const stop = rows.find((r) => r.tabIndex === 0 && shown(r)) || l.pick(rows.filter(shown)) || rows.find(shown) || rows[0]
      for (const r of rows) { const v = r === stop ? 0 : -1; if (r.tabIndex !== v) r.tabIndex = v }
    }
  }
  let queued = 0
  new MutationObserver(() => { if (!queued) queued = requestAnimationFrame(() => ((queued = 0), sync())) }).observe(document.body, { childList: true, subtree: true })
  const moveTo = (rows, cur, next) => {
    if (!next) return
    for (const r of rows) r.tabIndex = r === next ? 0 : -1
    next.focus({ preventScroll: true })
    next.scrollIntoView({ block: 'nearest' })
  }
  const menuAt = (r) => {
    const b = r.getBoundingClientRect()
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: Math.round(b.left + Math.min(60, b.width / 2)), clientY: Math.round(b.top + b.height / 2), button: 2 }))
  }
  let swallow = 0
  document.addEventListener('keydown', (e) => {
    const r = e.target
    const l = listOf(r)
    // round 9n, F2: any other row with a right-click menu opens it from the keyboard too (its Esc comes back here)
    if (!l && (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10'))) {
      const row = r?.closest?.('#main [data-path], #main [data-wt], #main [data-stash], #main .review-row, #main .pipe-row, #main .reflog-row, #main .rov-row, #main [data-hash]')
      if (row && !r.closest('input, textarea, .menu')) { e.preventDefault(); e.stopPropagation(); swallow = Date.now(); return menuAt(row) }
    }
    if (!l) return
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      e.preventDefault(); e.stopPropagation()
      swallow = Date.now()
      return menuAt(r)
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const rows = [...document.querySelectorAll(l.sel)].filter(shown)
    const i = rows.indexOf(r)
    if (l === LISTS[0]) {
      // the graph: the keyboard cursor starts at the focused row; the graph's own handler moves it, the focus follows
      if (['ArrowDown', 'ArrowUp', 'j', 'k'].includes(e.key)) {
        rows.forEach((x) => x.classList.toggle('kbd', x === r))
        setTimeout(() => moveTo(rows, r, document.querySelector('#main .commit-row.kbd') || r), 0)
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault()
        const n = e.key === 'Home' ? rows[0] : rows[rows.length - 1]
        rows.forEach((x) => x.classList.toggle('kbd', x === n))
        moveTo(rows, r, n)
      }
      return
    }
    // the branch list
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step) { e.preventDefault(); return moveTo(rows, r, rows[Math.max(0, Math.min(rows.length - 1, i + step))]) }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); return moveTo(rows, r, e.key === 'Home' ? rows[0] : rows[rows.length - 1]) }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.click() }
  }, true)
  // the browser's own menu event that follows the ContextMenu key: ours is already open
  document.addEventListener('contextmenu', (e) => { if (Date.now() - swallow < 400 && e.isTrusted && listOf(e.target)) { e.preventDefault(); e.stopImmediatePropagation() } }, true)
})()

// round 9n, F4: a scrolled page lets the rows above it give way in a short window (style.css, max-height: 420px)
{
  const m = document.getElementById('main')
  if (m) m.addEventListener('scroll', () => document.body.classList.toggle('scrolled', m.scrollTop > 8), { passive: true })
}

// Round 9t, part 5, B: an action whose button goes away or changes when it is done leaves the focus where the person was:
// on what took the control's place, the next step when there is one (after Approve: Merge now when it can merge, else
// Revoke), else the first control of the same box, row or list; never on the page's body
{
  const BOX = '.history-bar, .pd-bar, .pd-acts, .mrw, .mr-detail .mrd-bar, .item, .commit-row, .review-row, .pipe-row, .rov-row, .wt-row, .stash-row, .reflog-row, .job-row, .branch-row, .ref-row, .side-item, .note, .mrd-thread, .cf-file, .srv-row, .idp-card, .cfg-group, .changes-list, .stash-view, .commit-box, .sheet, .op-banner'
  const LIST = '.changes-list, .rv-list, .stash-view, .wt-list, .side-section, .mrw, .mrd-pane, .sheet-body, .cfg, .sheet, #side, #main > .view'
  const FOC = 'button:not([disabled]):not([hidden]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  const NEXT = { approve: ['.mrw-merge-btn:not([disabled])', '.mrw-revoke'], unapprove: ['.mrw-approve'] }
  const key = (e) => { if (!e) return null; const a = [...e.classList].filter((c) => !/^(on|sel|active|busy|hover|focus)/.test(c)).slice(0, 2).map((c) => '.' + CSS.escape(c)).join(''); const d = [...e.attributes].filter((x) => /^data-(path|hash|ref|iid|id|repo|key|name|file|k)$/.test(x.name)).map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join(''); return (e.tagName.toLowerCase() + a + d) || null }
  let last = null
  const mark = (ev) => {
    const b = ev.target.closest?.('button, [role="button"], a.btn')
    if (!b || b.closest('.menu, .overlay:not(.sheet-wrap)') && !b.closest('.sheet')) return
    const box = b.closest(BOX), list = b.closest(LIST)
    const op = b.classList.contains('mrw-approve') ? 'approve' : b.classList.contains('mrw-revoke') ? 'unapprove' : ''
    const all = list ? [...list.querySelectorAll(FOC)] : []
    last = { at: Date.now(), op, box: key(box), list: key(list), idx: Math.max(0, all.indexOf(b)), btn: key(b), tab: !!b.closest('[role="tab"], .tab') }
  }
  // the keyboard only (Enter or Space on the focused control): a mouse or a script puts the focus where it clicks
  document.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ' ? e.isTrusted && mark(e) : last && /^(Tab|Arrow|Escape|Home|End|Page)/.test(e.key) && (last.moved = true)), true)
  document.addEventListener('pointerdown', () => last && (last.moved = true), true)
  const vis = (e) => e && e.getClientRects().length && !e.closest('[hidden], [inert]')
  const restore = () => {
    if (!last || Date.now() - last.at > 6000) return
    const a = document.activeElement
    if (document.querySelector('.overlay .dialog, .menu') || last.moved) return
    // round 9u, item 6: a spot the page falls back to (a tab, a sheet's Close) is lost too, unless the action started there
    const lost = !a || a === document.body || !a.isConnected || (a.matches('[role="tab"], .tab, .sheet-close, .close-x, [aria-label^="Close"]') && key(a) !== last.btn && !(a.matches('[role="tab"], .tab') && (last.tab || (a.closest('#tabs')?._keyAt || 0) >= last.at))) || (() => { const top = [...document.querySelectorAll('.sheet')].filter(vis).at(-1); return !!top && !top.contains(a) && !a.closest('.overlay, .menu, header, #toolbar') })()
    if (NEXT[last.op] && (lost || !a.matches(NEXT[last.op].join(', ')))) { for (const sel of NEXT[last.op]) { const x = [...document.querySelectorAll(sel)].find(vis); if (x) return x.focus() } }
    if (!lost) return
    const pick = (root) => root && [...root.querySelectorAll(FOC)].filter(vis)
    const list = last.list && [...document.querySelectorAll(last.list)].filter(vis).at(-1)
    const box = last.box && ((list && [...list.querySelectorAll(last.box)].find(vis)) || [...document.querySelectorAll(last.box)].filter(vis).at(-1))
    const inList = pick(list) || []
    // round 9u, item 6: the same control inside its box, else the box's first, else the same place in its list; the same
    // control anywhere only when its key names it (a path, a ref)
    const sameIn = (root) => root && last.btn && [...root.querySelectorAll(last.btn)].find(vis)
    const named = last.btn && /\[data-/.test(last.btn) && [...document.querySelectorAll(last.btn)].find(vis)
    const to = sameIn(box) || pick(box)?.[0] || sameIn(list) || inList[Math.min(last.idx, inList.length - 1)] || named || pick(document.querySelector('#main'))?.[0]
    if (to) to.focus({ preventScroll: false })
  }
  let raf = 0
  new MutationObserver(() => { if (!last) return; cancelAnimationFrame(raf); raf = requestAnimationFrame(restore) }).observe(document.documentElement, { childList: true, subtree: true })
  document.addEventListener('focusout', () => last && setTimeout(restore, 0), true)
}

// Round 9v, part 3, item 3: a choice turns bold when chosen, so its words are held at their bold width: each word of a
// tab, segment or MR sub-tab is a .bw whose hidden bold copy (data-t, ::after) sets the width. Choosing another one
// then moves no neighbour. Done for every such control the page draws, whenever it draws one.
{
  const SEL = 'nav.tabs .tab, .mrd-tab, .segmented > button, .rv-filter button, .folder-tab, .rov-chip, .density-btn, .rov-nav-btn, .tm-chip'
  const hold = (b) => {
    for (const n of [...b.childNodes]) {
      if (n.nodeType === 3 && n.textContent.trim()) {
        const w = document.createElement('span')
        w.className = 'bw'
        w.dataset.t = n.textContent
        n.replaceWith(w)
        w.append(n)
      } else if (n.nodeType === 1 && n.tagName === 'SPAN' && !n.classList.contains('bw') && !/count|badge|pill|rv-n|kbd|\bci\b/.test(n.className) && !n.querySelector('*') && n.textContent.trim()) { // a count keeps its own box
        if (n.dataset.t !== n.textContent) (n.dataset.t = n.textContent), n.classList.add('bw')
      } else if (n.nodeType === 1 && n.classList?.contains('bw') && n.dataset.t !== n.textContent) n.dataset.t = n.textContent
    }
  }
  let queued = false
  const run = () => {
    queued = false
    for (const b of document.querySelectorAll(SEL)) hold(b)
  }
  new MutationObserver(() => { if (!queued) (queued = true), queueMicrotask(run) }).observe(document.documentElement, { subtree: true, childList: true, characterData: true })
}

// Round 9v, part 7: the What's new card above the tab's page, once after an update (the worker keeps when it was
// shown and closed). It is no dialog: it takes no focus and blocks nothing. Asked for (the palette, Settings), it
// opens again, and the focus goes to it.
// Settings' line names the version the card is about (the worker keeps it with the card), not the one running
function wnAbout() {
  const el = h('div', null, t('What changed in this version, and where things moved'))
  request('ui.whatsNew', {}, 10000).then((r) => { if (r?.version) el.textContent = t('What changed in Git Control {version}, and where things moved', { version: r.version }) }).catch(() => {})
  return el
}
async function whatsNew(asked = false) {
  const host = $('#whatsNew')
  if (!IN_TAB || !host || DETACHED) return // the main tab only: a detached view asks for its own view and nothing else
  let r
  try {
    r = await request('ui.whatsNew', {}, 10000)
  } catch {
    return
  }
  if (!r?.show && !asked) return host.replaceChildren()
  const close = async () => {
    const had = host.contains(document.activeElement)
    host.replaceChildren()
    if (had) ($('#tabs .tab.active') || $('#main'))?.focus()
    await request('ui.whatsNew', { op: 'close' }, 10000).catch(() => {})
  }
  const head = h('h2', { class: 'wn-head', id: 'wnHead', tabindex: '-1' }, icon('sparkle', 14), h('span', null, t("What's new in Git Control {version}", { version: r.version })))
  const lines = [t('Settings: in the last tab only; the toolbar gear is gone'), t('Repo Overview: now the first tab, no longer a button by the branch'), t('Approve and Merge: in the bottom bar once you scroll down an MR')]
  const card = h(
    'section',
    { class: 'wn-card', 'aria-labelledby': 'wnHead' },
    head,
    h('ul', { class: 'wn-list' }, ...lines.map((l) => { const k = l.indexOf(':'); return h('li', null, h('strong', null, l.slice(0, k + 1)), l.slice(k + 1)) })),
    h('div', { class: 'wn-foot' }, h('button', { class: 'btn sm primary', onClick: close }, t('Got it')), h('a', { class: 'wn-link', href: r.url, onClick: (e) => (e.preventDefault(), openLink(r.url)) }, t('See all changes')))
  )
  host.replaceChildren(card)
  if (asked) head.focus()
}
if (IN_TAB) setTimeout(() => whatsNew(false), 1200)

// Round 9v: a merge request's pinned bar and tabs never cover what the keyboard reaches: the page keeps scroll padding of
// their real height (the bar takes two rows on a phone; in a short window the tabs scroll with the page)
{
  const fit = () => {
    for (const body of document.querySelectorAll('.mr-detail .sheet-body')) {
      const bar = body.querySelector('.mrd-bar') || body.parentElement?.querySelector('.mrd-bar')
      const tabs = body.querySelector('.mrd-tabs')
      const pinned = (e) => e && e.getClientRects().length && /sticky|fixed/.test(getComputedStyle(e).position)
      body.style.setProperty('scroll-padding-bottom', `${pinned(bar) ? Math.ceil(bar.getBoundingClientRect().height) + 8 : 8}px`, 'important')
      body.style.setProperty('scroll-padding-top', `${pinned(tabs) ? Math.ceil(tabs.getBoundingClientRect().height) + 8 : 8}px`, 'important')
    }
  }
  let queued = false
  const soon = () => { if (!queued) (queued = true), requestAnimationFrame(() => ((queued = false), fit())) }
  new MutationObserver(soon).observe(document.documentElement, { subtree: true, childList: true })
  addEventListener('resize', soon)
}
