// Round 9p, item 14: the style sheet's braces and blocks parse: no stray "}", no block left open, no rule without a
// selector. A stray "}" makes the browser drop the rule after it without a word. node tools/css-check.mjs [file]
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
export function cssFaults(src) {
  const out = []
  let line = 1, depth = 0, i = 0, head = '', headLine = 1
  const opened = []
  while (i < src.length) {
    const c = src[i]
    if (c === '\n') line++
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); const body = src.slice(i, e < 0 ? src.length : e + 2); line += (body.match(/\n/g) || []).length; if (e < 0) { out.push(`line ${line}: a comment is never closed`); break } i = e + 2; continue }
    if (c === '"' || c === "'") { let j = i + 1; while (j < src.length && src[j] !== c) { if (src[j] === '\\') j++; if (src[j] === '\n') { out.push(`line ${line}: a string runs past its line`); break } j++ } i = j + 1; continue }
    if (c === '{') { if (!head.trim()) out.push(`line ${line}: a block with no selector`); opened.push(line); depth++; head = ''; i++; continue }
    if (c === '}') { if (depth === 0) out.push(`line ${line}: a stray "}" (the browser drops the rule after it)`); else { depth--; opened.pop() } head = ''; i++; continue }
    if (c === ';') { head = ''; i++; continue }
    if (!head.trim()) headLine = line
    head += c; i++
  }
  for (const l of opened) out.push(`line ${l}: a block opened here is never closed`)
  return out
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'panel', 'style.css')
  const f = cssFaults(readFileSync(file, 'utf8'))
  for (const x of f) console.log('CSS FAIL', x)
  console.log(f.length ? `css-check: ${f.length} fault(s) in ${file}` : 'css-check: the style sheet parses')
  process.exit(f.length ? 1 : 0)
}
