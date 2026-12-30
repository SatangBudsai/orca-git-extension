// Every text a person reads that the worker writes goes through one of these two, so it has a key in panel/locales.
//   say('Could not reach {host}', { host })  the English text, filled. For errors and answers the panel shows: their
//                                            message stays plain English (logs, tests, older callers), and the panel
//                                            finds the template again and shows it in its own language.
//   tr('Merged')                             the text in the language chosen in Git Control (ui.language), for what
//                                            Orca shows itself: notifications, the status bar, a command's answer.
// tools/i18n.mjs collects the first argument of both as keys and fails when a language lacks one.
import { readFileSync } from 'node:fs'

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s)
const english = (key) => key.replace(/\|[a-z-]+$/, '')

// the last texts say() wrote, so one that reaches Orca later (a notification about a failed merge) is told again in its language
const recent = new Map()
export const say = (key, vars) => {
  const out = fill(english(key), vars)
  recent.delete(out)
  recent.set(out, [key, vars])
  if (recent.size > 300) recent.delete(recent.keys().next().value)
  return out
}
/** A text say() wrote, in the chosen language (its values too, when they are such texts); anything else as it is. */
export function trSaid(text, depth = 0) {
  const hit = typeof text === 'string' && depth < 4 && recent.get(text)
  if (!hit) return text
  const [key, vars] = hit
  return tr(key, vars && Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, trSaid(v, depth + 1)])))
}

let lang = 'en'
let dict = {}
const LOCALES = new URL('../panel/locales/', import.meta.url)
/** The language Orca's texts are written in; an unknown one (or a file that cannot be read) is English. */
export function setLang(next) {
  next = typeof next === 'string' && /^[a-zA-Z-]{2,10}$/.test(next) ? next : 'en'
  let d = {}
  if (next !== 'en')
    try {
      d = JSON.parse(readFileSync(new URL(`${next}.json`, LOCALES), 'utf8'))
    } catch {
      next = 'en'
    }
  const changed = next !== lang
  lang = next
  dict = d
  return changed
}
export const currentLang = () => lang
/** A BCP-47 tag for dates and times in that language. */
export const langTag = () => (lang === 'en' ? 'en-US' : lang)

export function tr(key, vars) {
  let out = dict[key] || english(key)
  // a count of one reads the key's singular form where the language has one ('{n} open|one')
  if (vars && vars.n === 1 && dict[key + '|one']) out = dict[key + '|one']
  return fill(out, vars)
}

/** "merge in progress" and the like, for the status bar's tooltip. */
export const opInProgress = (op) => ({ rebase: tr('rebase in progress'), 'cherry-pick': tr('cherry-pick in progress'), revert: tr('revert in progress') })[op] || tr('merge in progress')
