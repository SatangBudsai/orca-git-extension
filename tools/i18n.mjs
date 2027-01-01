// Translation keys: every t('English text') in panel/app.js is a key, and so is every say('...') and tr('...') in worker/*.mjs
// (tools/worker-texts.mjs); panel/locales/<lang>.json maps it to
// that language. An empty value means "not translated yet" and shows the English.
//   node tools/i18n.mjs          report what each language is missing
//   node tools/i18n.mjs --sync   add new keys (empty) and drop keys the code no longer uses, in code order
//   node tools/i18n.mjs --check  exit 1 if a key is missing, untranslated, or a {placeholder} does not match
//   node tools/i18n.mjs --keys   print the English keys as JSON (for translators)
// --check also reads tools/terms.json (one word for one thing): a value may not hold a word the language's table
// forbids, may not be English only unless it is on that language's short list, and in ja and zh-CN has no space
// between a placeholder that becomes words ({when}, {op}, {state} ...) and the CJK text beside it ("たった今 に更新"). Without --check these show as warnings.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { workerKeys, unwrapped } from './worker-texts.mjs'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const locDir = path.join(root, 'panel', 'locales')
const src = readFileSync(path.join(root, 'panel', 'app.js'), 'utf8')

// t('...'), t("...") and t(`...`) with a plain literal as the first argument
const keys = []
const seen = new Set()
const bad = []
const re = /\bt\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/g
for (const m of src.matchAll(re)) {
  const raw = m[1] ?? m[2] ?? m[3]
  if (m[3] != null && raw.includes('${')) {
    bad.push(`line ${src.slice(0, m.index).split('\n').length}: t(\`...\${}\`) — use t('... {name}', { name }) instead`)
    continue
  }
  const key = m[3] != null ? raw.replace(/\\`/g, '`').replace(/\\\\/g, '\\') : JSON.parse('"' + raw.replace(/\\'/g, "'").replace(/"/g, '\\"') + '"')
  if (!seen.has(key)) seen.add(key), keys.push(key)
}

// the worker's texts (say() and tr() in worker/*.mjs) are keys too, after the panel's
const wk = workerKeys()
for (const b of wk.bad) bad.push(b)
const panelCount = keys.length
for (const k of wk.keys) if (!seen.has(k)) seen.add(k), keys.push(k)
// and a text a person reads that goes through neither fails the check (tools/worker-texts.mjs lists the exceptions, each with its reason)
const loose = unwrapped()

const TERMS = JSON.parse(readFileSync(path.join(root, 'tools', 'terms.json'), 'utf8'))
const holders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')
const mode = process.argv[2] || ''
if (mode === '--keys') {
  console.log(JSON.stringify(keys, null, 2))
  process.exit(0)
}
let failed = bad.length > 0
for (const b of bad) console.log('✗ ' + b)
console.log(`${keys.length} keys: ${panelCount} in panel/app.js, ${keys.length - panelCount} more from worker/`)
console.log(`worker/: ${loose.length} texts a person reads without a key`)
for (const l of loose.slice(0, mode === '--check' ? 1000 : 30)) console.log('  ✗ ' + l)
if (mode === '--check' && loose.length) failed = true
// round 9o, item 16: English labels hold to the table's 'en' rules (an action's label, not a sentence)
if (TERMS.en) {
  const enBad = []
  for (const r of TERMS.en.labels || []) for (const k of keys) if (new RegExp(r.avoid).test(k) && !(r.except || []).includes(k)) enBad.push(`English label ${JSON.stringify(k)}: use "${r.use}" (${r.source})`)
  console.log(`en: ${enBad.length} labels against tools/terms.json`)
  for (const b of enBad) console.log('  ✗ ' + b)
  if (mode === '--check' && enBad.length) failed = true
}
for (const f of readdirSync(locDir).filter((f) => f.endsWith('.json')).sort()) {
  const file = path.join(locDir, f)
  const dict = JSON.parse(readFileSync(file, 'utf8'))
  const missing = keys.filter((k) => !(k in dict))
  const empty = keys.filter((k) => k in dict && !dict[k])
  const unused = Object.keys(dict).filter((k) => !seen.has(k))
  const wrong = keys.filter((k) => dict[k] && holders(dict[k]) !== holders(k))
  console.log(`${f}: ${keys.length - missing.length - empty.length} translated, ${missing.length} missing, ${empty.length} empty, ${unused.length} unused, ${wrong.length} with wrong {placeholders}`)
  for (const k of wrong) console.log(`  ✗ {placeholders} differ: ${JSON.stringify(k)} → ${JSON.stringify(dict[k])}`)
  const lang = f.replace(/\.json$/, '')
  const tb = TERMS[lang]
  const termBad = []
  if (tb) {
    const own = { ja: /[\u3040-\u30ff\u4e00-\u9fff]/, 'zh-CN': /[\u4e00-\u9fff]/, ko: /[\uac00-\ud7a3]/, th: /[\u0e00-\u0e7f]/ }[lang]
    const latin = !own
    // A value in another script may keep English words, but only those the table allows:
    // the Git nouns it keeps in English, product names and the like.
    const wordsOf = s => s.toLowerCase().match(/[a-z][\w.+#-]*/g) || []
    const okWords = new Set([...tb.english_ok.flatMap(wordsOf), ...tb.terms.flatMap(tm => wordsOf(tm.use))].map(w => w.replace(/[.#-]+$/, '')))
    for (const k of keys) {
      const v = dict[k]
      if (!v) continue
      const letters = v.replace(/\{\w+\}|`[^`]*`|"[^"]*"/g, ' ')
      for (const tm of tb.terms) for (const a of tm.avoid) {
        const hit = a.startsWith("=") ? v === a.slice(1) : latin || /^[A-Za-z]/.test(a) ? new RegExp(`(^|[^\\p{L}])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(letters) : letters.includes(a)
        if (hit) termBad.push(`"${a}" is not the word for ${tm.en} (use "${tm.use}"): ${JSON.stringify(k)} → ${JSON.stringify(v)}`)
      }
      const english = /[A-Za-z]/.test(letters) && (latin ? v === k.split('|')[0] && /[a-z]{3}/.test(letters) : !own.test(letters))
      const allowed = tb.english_ok.includes(v) || (!latin && wordsOf(letters).every(w => okWords.has(w.replace(/[.#-]+$/, ''))))
      if (english && !allowed) termBad.push(`English only, not on the allowed list: ${JSON.stringify(k)} → ${JSON.stringify(v)}`)
      if ((lang === 'ja' || lang === 'zh-CN') && (/\{(?:op|when|ago)\} [\u3040-\u30ff\u4e00-\u9fff]/.test(v) || /[\u3040-\u30ff\u4e00-\u9fff] \{(?:op|when|ago)\}/.test(v))) termBad.push(`a space between a {placeholder} and the text beside it: ${JSON.stringify(k)} → ${JSON.stringify(v)}`)
    }
    // round 9q, item 5: two keys that differ only in case or a trailing "…" / ":" say the same thing, so their
    // translations differ by exactly that (zh-CN 通过 / 已通过, es "en curso" / "En ejecución" were two words)
    const tail = (x) => x.replace(/[…:：]+$/, '').replace(/\.\.\.$/, '').trim()
    const same = (x) => tail(x).toLocaleLowerCase(lang)
    const groups = new Map()
    // round 9r, item 4: "key" and "key|variant" are twins too (Merge blocked / Merge blocked|short); a plural form
    // (|one, |few, |many, |two, |zero) may differ by its number, any other variant that differs is listed with its reason
    const PLURAL = /\|(one|two|few|many|zero|other)$/
    for (const k of keys) if (dict[k] && !PLURAL.test(k)) { const g = same(k.split('|')[0]); (groups.get(g) || groups.set(g, []).get(g)).push(k) }
    const twinOk = new Set(TERMS.twins_ok || [])
    const okTwin = (k) => twinOk.has(same(k)) || twinOk.has(same(k.split('|')[0])) || twinOk.has(k)
    for (const ks of groups.values()) if (ks.length > 1) {
      const v0 = same(dict[ks[0]])
      for (const k of ks.slice(1)) if (same(dict[k]) !== v0 && !okTwin(k) && !okTwin(ks[0])) termBad.push(`twins say two things: ${JSON.stringify(ks[0])} → ${JSON.stringify(dict[ks[0]])}, ${JSON.stringify(k)} → ${JSON.stringify(dict[k])}`)
    }
    // round 9r, item 6: a text that names a control ("press Check again", "use the Reflog tab", "Settings → Remotes")
    // holds that control's own translation, so nobody is sent to a button the panel does not show. Every English text
    // that names one of TERMS.controls is listed in TERMS.control_names with the controls it names; an unlisted one fails
    const ctl = TERMS.controls || [], named = TERMS.control_names || {}
    const lc = (x) => String(x || '').toLowerCase().replace(/[“”"「」『』]/g, '')
    for (const k of keys) {
      const found = ctl.filter((c) => k !== c && !k.startsWith(c + '|') && new RegExp(`(?<![\\w-])${c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\w-])`).test(k))
      for (const c of found) {
        if (!(named[k] || []).includes(c)) { termBad.push(`names the control "${c}" but is not listed in terms.json control_names: ${JSON.stringify(k)}`); continue }
        if (dict[k] && dict[c] && !lc(dict[k]).includes(lc(dict[c]))) termBad.push(`names "${c}" (${JSON.stringify(dict[c])}) by another word: ${JSON.stringify(k)} → ${JSON.stringify(dict[k])}`)
      }
    }
    // round 9r, item 10: one word for an action from its button to its result (TERMS.families)
    for (const [btn, ks] of Object.entries(TERMS.families || {})) {
      if (!dict[btn]) continue
      let st = (TERMS.family_stems || {})[`${lang}:${btn}`]
      if (!st) { const v = dict[btn].replace(/[…?.:]+$/, '').trim(); st = lang === 'es' ? v.split(/\s+/)[0].slice(0, 4) : lang === 'ko' ? v[0] : v }
      for (const k of ks) if (dict[k] && !dict[k].toLowerCase().includes(st.toLowerCase())) termBad.push(`says "${btn}" (${JSON.stringify(dict[btn])}) by another word: ${JSON.stringify(k)} → ${JSON.stringify(dict[k])}`)
    }
    // round 9s, item 3: two different English labels that stand on one screen (the tabs, headings, buttons and menu entries
    // a view draws: its short t('...') labels, three words at most, no {placeholder}, not a sentence) have two words in every
    // language (ja and ko Description / Explain were both 説明 / 설명). The same thing said twice (singular and plural, a state
    // and its longer form) is listed in TERMS.same_screen_ok with its reason
    {
      const lines = src.split('\n')
      const at = (n) => lines.findIndex((l) => new RegExp(`^(async )?function ${n}\\(`).test(l))
      const okPair = new Set(Object.keys(TERMS.same_screen_ok || {})
        .filter((k) => !k.startsWith('_')).map((k) => k.split(' | ').map((x) => x.toLowerCase()).sort().join(' | ')))
      const base = (k) => k.replace(/\|.*$/, '').replace(/…$/, '').replace(/:\s*$/, '').trim()
      const norm = (v) => v.replace(/…$/, '').replace(/[:：]\s*$/, '').trim().toLocaleLowerCase(lang)
      for (const [name, [a, b]] of Object.entries(TERMS.screens || {})) {
        if (name.startsWith('_')) continue
        const i = at(a), j = at(b)
        if (i < 0 || j < 0) { termBad.push(`screens: no function ${i < 0 ? a : b} in app.js (for ${name})`); continue }
        const text = lines.slice(i, j).join('\n')
        const labels = new Set([...text.matchAll(/\bt\((['"])((?:(?!\1).){1,40})\1\s*\)/g)].map((m) => m[2]).filter((k) => !k.includes('{') && !/[.!?]$/.test(k) && base(k).split(/\s+/).length <= 3 && dict[k]))
        const by = new Map()
        for (const k of labels) { const w = norm(dict[k]); (by.get(w) || by.set(w, new Map()).get(w)).set(base(k).toLowerCase(), base(k)) }
        for (const [w, m] of by) if (m.size > 1) {
          const ks = [...new Set(m.values())].sort((x, y) => x.localeCompare(y))
          const pairs = []
          for (let x = 0; x < ks.length; x++) for (let y = x + 1; y < ks.length; y++) if (!okPair.has([ks[x], ks[y]].map((z) => z.toLowerCase()).sort().join(' | '))) pairs.push(`${ks[x]} | ${ks[y]}`)
          if (pairs.length) termBad.push(`one word for two labels on ${name}: ${pairs.join(', ')} → ${JSON.stringify(w)} (give each its own word, or list the pair in terms.json same_screen_ok with the reason)`)
        }
      }
    }
    // round 9t, item 7: one table of concepts (TERMS.concepts: states, actions, things) with one word per language: a key
    // whose English uses a concept (any of its forms) holds that concept's word, unless TERMS.concept_except lists the key
    // with its reason; and two concepts of one group never share a word unless TERMS.concept_share_ok lists the pair
    {
      const fold = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLocaleLowerCase(lang)
      const exc = TERMS.concept_except || {}, share = TERMS.concept_share_ok || {}
      for (const [g, cs] of Object.entries(TERMS.concepts || {})) {
        const list = Object.entries(cs).map(([name, c]) => ({ name, res: c.en.map((r) => (r.startsWith('=') ? new RegExp(r.slice(1)) : new RegExp(r, 'i'))), forms: (c[lang] || []).map(fold) })).filter((c) => c.forms.length)
        for (const c of list) for (const k of keys) {
          if (!dict[k]) continue
          const en = k.replace(/\|(\w+)$/, (m, x) => (x === 'state' || x === 'one' ? ' |' + x : '')).replace(/\{\w+\}/g, '{}').replace(/`[^`]*`/g, ' ')
          if (!c.res.some((r) => r.test(en))) continue
          const v = fold(dict[k].replace(/\{\w+\}/g, ' '))
          if (c.forms.some((f) => v.includes(f))) continue
          if (exc[`${g}:${c.name} | ${k}`] || exc[`${lang}:${g}:${c.name} | ${k}`]) continue
          termBad.push(`${g}:${c.name} is "${c.forms[0]}": ${JSON.stringify(k)} → ${JSON.stringify(dict[k])}`)
        }
        for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
          const both = list[a].forms.filter((f) => list[b].forms.includes(f))
          if (both.length && !share[`${g}:${list[a].name} | ${list[b].name} | ${lang}`] && !share[`${g}:${list[b].name} | ${list[a].name} | ${lang}`]) termBad.push(`${g}: ${list[a].name} and ${list[b].name} share the word "${both[0]}" (give each its own, or list "${g}:${list[a].name} | ${list[b].name} | ${lang}" in concept_share_ok with the reason)`)
        }
      }
    }
    console.log(`  terms: ${termBad.length} against tools/terms.json`)
    for (const b of termBad.slice(0, mode === '--check' ? 400 : 20)) console.log('  ✗ ' + b)
  }
  if (mode === '--check' && (missing.length || empty.length || wrong.length || termBad.length)) failed = true
  if (mode === '--sync') {
    const out = Object.fromEntries(keys.map((k) => [k, dict[k] ?? '']))
    writeFileSync(file, JSON.stringify(out, null, 2) + '\n')
  }
}
process.exit(failed ? 1 : 0)
