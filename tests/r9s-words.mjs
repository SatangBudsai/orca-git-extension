// Round 9s, items 3-5: the words. Every point fails on 69ba389.
import { readFileSync } from 'fs'
import path from 'path'
const root = path.resolve(process.argv[2] || '..')
const L = (lc) => JSON.parse(readFileSync(path.join(root, 'panel', 'locales', `${lc}.json`), 'utf8'))
const src = readFileSync(path.join(root, 'panel', 'app.js'), 'utf8')
const bad = []
const want = (lc, k, v) => { const d = L(lc); if (d[k] !== v) bad.push(`${lc} ${JSON.stringify(k)} is ${JSON.stringify(d[k])}, want ${JSON.stringify(v)}`) }
// 3: Explain is not the word of Description (ja, ko)
want('ja', 'Explain', 'AI で説明'); want('ja', 'Explain again', 'AI でもう一度説明'); want('ja', 'Explain · {what}', 'AI で説明 · {what}')
want('ko', 'Explain', 'AI 설명'); want('ko', 'Explain again', 'AI 다시 설명'); want('ko', 'Explain · {what}', 'AI 설명 · {what}')
// 4: th, the state is not the action, one word for detached, identity, Revoke, Go back
want('th', 'Changes requested', 'มีคำขอให้แก้ไข'); want('th', 'Requested changes', 'มีคำขอให้แก้ไข')
if (L('th')['Changes requested'] === L('th')['Request changes']) bad.push('th: the state Changes requested is the action Request changes')
want('th', 'Detached at a commit', 'ไม่ได้อยู่บน Branch')
for (const k of ['Global identity: ', 'Commits use this']) if (!(L('th')[k] || '').includes('ข้อมูลผู้ใช้')) bad.push(`th ${JSON.stringify(k)} does not say ข้อมูลผู้ใช้: ${L('th')[k]}`)
want('th', 'Revoke', 'ถอนการอนุมัติ'); want('th', 'Go back', 'กลับไปแก้')
// 5: one apostrophe in English: no curly ’ in a text a person reads
for (const m of src.matchAll(/\bt\((['"])((?:(?!\1).)*’(?:(?!\1).)*)\1/g)) bad.push(`en: a curly apostrophe in ${JSON.stringify(m[2])}`)
for (const lc of ['es', 'ja', 'ko', 'th', 'zh-CN']) for (const k of Object.keys(L(lc))) if (k.includes('’')) bad.push(`${lc}: a key with a curly apostrophe: ${JSON.stringify(k)}`)
for (const b of bad) console.log('CHECK FAIL r9s-words', b)
console.log(bad.length ? `r9s-words: ${bad.length} failed` : 'r9s words: all passed')
process.exit(bad.length ? 1 : 0)
