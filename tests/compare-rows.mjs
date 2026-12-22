import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')))
const appSrc = fs.readFileSync(path.join(ROOT, '../panel/app.js'), 'utf8')
const startTag = '/*@compare-rows*/'
const endTag = '/*@compare-rows-end*/'
const sIdx = appSrc.indexOf(startTag)
const eIdx = appSrc.indexOf(endTag)
if (sIdx === -1 || eIdx === -1 || eIdx <= sIdx) {
  console.error(`FAIL markers ${startTag} / ${endTag} not found in panel/app.js`)
  process.exit(1)
}
const block = appSrc.slice(sIdx + startTag.length, eIdx)
const hStub = (tag, props, ...children) => ({ tag, props, children })
const { parseDiff, pairLines, fileKind, wholeRows, foldRows, sideSize } = new Function(
  'h',
  block + '; return { parseDiff, pairLines, fileKind, wholeRows, foldRows, sideSize }'
)(hStub)

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))

// 1. 5-line file whose line 3 changed
{
  const patch = [
    'diff --git a/f.txt b/f.txt',
    'index 1111111..2222222 100644',
    '--- a/f.txt',
    '+++ b/f.txt',
    '@@ -2,3 +2,3 @@',
    ' l2',
    '-old3',
    '+new3',
    ' l4',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const res = wholeRows(f, 'l1\nl2\nnew3\nl4\nl5\n')
  const ls = res.lines
  ok(
    Array.isArray(ls) &&
      ls.length === 6 &&
      ls[0].k === 'ctx' && ls[0].o === 1 && ls[0].n === 1 && ls[0].t === 'l1' &&
      ls[1].k === 'ctx' && ls[1].o === 2 && ls[1].n === 2 &&
      ls[2].k === 'del' && ls[2].o === 3 && ls[2].t === 'old3' &&
      ls[3].k === 'add' && ls[3].n === 3 && ls[3].t === 'new3' &&
      ls[4].k === 'ctx' && ls[4].o === 4 && ls[4].n === 4 &&
      ls[5].k === 'ctx' && ls[5].o === 5 && ls[5].n === 5 && ls[5].t === 'l5',
    '5-line file line 3 changed',
    JSON.stringify(res)
  )
}

// 2a. 1 line replaced by 4
{
  const patch = [
    'diff --git a/g.txt b/g.txt',
    '--- a/g.txt',
    '+++ b/g.txt',
    '@@ -3,1 +3,4 @@',
    '-old3',
    '+a1',
    '+a2',
    '+a3',
    '+a4',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const text = ['1', '2', 'a1', 'a2', 'a3', 'a4', '7', '8'].join('\n') + '\n'
  const res = wholeRows(f, text)
  const after = res.lines?.slice(7) || []
  ok(
    after.length === 2 && after.every((l) => l.k === 'ctx' && l.o === l.n - 3),
    '1 line replaced by 4: ctx after has o = n - 3',
    JSON.stringify(res)
  )
}

// 2b. Two hunks: first hunk offset applies between and after them
{
  const patch = [
    'diff --git a/h.txt b/h.txt',
    '--- a/h.txt',
    '+++ b/h.txt',
    '@@ -3,1 +3,4 @@',
    '-o3',
    '+n3a',
    '+n3b',
    '+n3c',
    '+n3d',
    '@@ -10,1 +13,2 @@',
    '-o10',
    '+n13a',
    '+n13b',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const linesArr = Array.from({ length: 18 }, (_, i) => `L${i + 1}`)
  linesArr[2] = 'n3a'
  linesArr[3] = 'n3b'
  linesArr[4] = 'n3c'
  linesArr[5] = 'n3d'
  linesArr[12] = 'n13a'
  linesArr[13] = 'n13b'
  const res = wholeRows(f, linesArr.join('\n') + '\n')
  const between = res.lines?.filter((l) => l.k === 'ctx' && l.n >= 7 && l.n <= 12) || []
  const after = res.lines?.filter((l) => l.k === 'ctx' && l.n >= 15) || []
  ok(
    between.length === 6 &&
      between.every((l) => l.o === l.n - 3) &&
      after.length === 4 &&
      after.every((l) => l.o === l.n - 4),
    'two hunks: offsets between and after',
    JSON.stringify({ between, after })
  )
}

// 3. Hunk that only deletes in the middle
{
  const patch = [
    'diff --git a/d.txt b/d.txt',
    '--- a/d.txt',
    '+++ b/d.txt',
    '@@ -10,3 +9,0 @@',
    '-d10',
    '-d11',
    '-d12',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const text = Array.from({ length: 15 }, (_, i) => `L${i + 1}`).join('\n') + '\n'
  const res = wholeRows(f, text)
  const ls = res.lines || []
  ok(
    ls.length === 18 &&
      ls[8].k === 'ctx' && ls[8].n === 9 && ls[8].o === 9 &&
      ls[9].k === 'del' && ls[9].o === 10 &&
      ls[10].k === 'del' && ls[10].o === 11 &&
      ls[11].k === 'del' && ls[11].o === 12 &&
      ls[12].k === 'ctx' && ls[12].n === 10 && ls[12].o === 13 &&
      ls[17].k === 'ctx' && ls[17].n === 15 && ls[17].o === 18,
    'pure delete in middle keeps position and o offsets',
    JSON.stringify(ls.slice(8, 14))
  )
}

// 4a. 200-line file with one change at line 100: foldRows
{
  const patch = [
    'diff --git a/big.txt b/big.txt',
    '--- a/big.txt',
    '+++ b/big.txt',
    '@@ -99,3 +99,3 @@',
    ' line 99',
    '-old 100',
    '+line 100',
    ' line 101',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const text = Array.from({ length: 200 }, (_, i) => `line ${i + 1}`).join('\n') + '\n'
  const res = wholeRows(f, text)
  const parts = foldRows(res.lines)
  ok(
    parts.length === 3 &&
      parts[0].hidden?.length === 96 &&
      parts[0].hidden[0].n === 1 &&
      parts[0].hidden[95].n === 96 &&
      parts[1].lines?.length === 8 &&
      parts[1].lines[0].n === 97 &&
      parts[1].lines.at(-1).n === 103 &&
      parts[2].hidden?.length === 97 &&
      parts[2].hidden[0].n === 104 &&
      parts[2].hidden[96].n === 200,
    'foldRows 200-line file with change at line 100',
    JSON.stringify(parts.map((p) => (p.hidden ? { hidden: p.hidden.length } : { lines: p.lines.length, first: p.lines[0].n, last: p.lines.at(-1).n })))
  )
}

// 4b. Two changes with 10 unchanged lines between them: one part, nothing hidden
{
  const patch = [
    'diff --git a/gap.txt b/gap.txt',
    '--- a/gap.txt',
    '+++ b/gap.txt',
    '@@ -3,1 +3,1 @@',
    '-old3',
    '+line 3',
    '@@ -14,1 +14,1 @@',
    '-old14',
    '+line 14',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const text = Array.from({ length: 16 }, (_, i) => `line ${i + 1}`).join('\n') + '\n'
  const res = wholeRows(f, text)
  const parts = foldRows(res.lines)
  ok(
    parts.length === 1 && Array.isArray(parts[0].lines) && !parts.some((p) => p.hidden),
    'foldRows short gap (10 unchanged lines between changes)',
    JSON.stringify(parts.map((p) => (p.hidden ? { hidden: p.hidden.length } : { lines: p.lines.length })))
  )
}

// 5. Mismatches: ctx differs, add differs, hunk past EOF, wrong oldCount, wrong newCount, hunks out of order
{
  const pBase = [
    'diff --git a/m.txt b/m.txt',
    '--- a/m.txt',
    '+++ b/m.txt',
    '@@ -1,3 +1,3 @@',
    ' a',
    '-b',
    '+B',
    ' c',
    ''
  ].join('\n')
  const fBase = parseDiff(pBase)[0]
  ok(wholeRows(fBase, 'X\nB\nc\n').why === 'mismatch', 'mismatch: ctx differs from text')
  ok(wholeRows(fBase, 'a\nX\nc\n').why === 'mismatch', 'mismatch: add differs from text')
  ok(wholeRows(fBase, 'a\nB\n').why === 'mismatch', 'mismatch: hunk ends beyond last line')

  const pBadOld = [
    'diff --git a/m.txt b/m.txt',
    '--- a/m.txt',
    '+++ b/m.txt',
    '@@ -1,4 +1,3 @@',
    ' a',
    '-b',
    '+B',
    ' c',
    ''
  ].join('\n')
  ok(wholeRows(parseDiff(pBadOld)[0], 'a\nB\nc\n').why === 'mismatch', 'mismatch: counted lines differ from oldCount')

  const pBadNew = [
    'diff --git a/m.txt b/m.txt',
    '--- a/m.txt',
    '+++ b/m.txt',
    '@@ -1,3 +1,4 @@',
    ' a',
    '-b',
    '+B',
    ' c',
    ''
  ].join('\n')
  ok(wholeRows(parseDiff(pBadNew)[0], 'a\nB\nc\n').why === 'mismatch', 'mismatch: counted lines differ from newCount')

  const pOutOfOrder = [
    'diff --git a/m.txt b/m.txt',
    '--- a/m.txt',
    '+++ b/m.txt',
    '@@ -5,1 +5,1 @@',
    '-x',
    '+l5',
    '@@ -2,1 +2,1 @@',
    '-y',
    '+l2',
    ''
  ].join('\n')
  ok(
    wholeRows(parseDiff(pOutOfOrder)[0], 'l1\nl2\nl3\nl4\nl5\n').why === 'mismatch',
    'mismatch: hunks out of order'
  )

  const fNoHunk = parseDiff('diff --git a/r.txt b/r.txt\nrename from r.txt\nrename to r2.txt\n')[0]
  ok(wholeRows(fNoHunk, 'hello\n').why === 'mismatch', 'mismatch: file without hunks')
}

// 6. Removed line `-- old` and added line `++ new` inside a hunk
{
  const patch = [
    'diff --git a/hdr.txt b/hdr.txt',
    'index 1111111..2222222 100644',
    '--- a/hdr.txt',
    '+++ b/hdr.txt',
    '@@ -1,3 +1,3 @@',
    ' top',
    '--- old',
    '+++ new',
    ' bot',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const hk = f.hunks[0]
  const res = wholeRows(f, 'top\n++ new\nbot\n')
  ok(
    f.path === 'hdr.txt' &&
      f.oldPath === 'hdr.txt' &&
      hk.lines.length === 4 &&
      hk.lines[1].k === 'del' && hk.lines[1].t === '-- old' &&
      hk.lines[2].k === 'add' && hk.lines[2].t === '++ new' &&
      Array.isArray(res.lines),
    '--- and +++ inside hunk keep file path and hunk lines',
    JSON.stringify({ path: f.path, lines: hk.lines })
  )
}

// 7. cut true returns { why: 'cut' } whatever the text
{
  const patch = 'diff --git a/c.txt b/c.txt\n--- a/c.txt\n+++ b/c.txt\n@@ -1 +1 @@\n-a\n+b\n'
  const f = parseDiff(patch)[0]
  ok(wholeRows(f, 'completely wrong', true).why === 'cut', 'cut true returns why cut')
  ok(wholeRows({ hunks: [] }, '', true).why === 'cut', 'cut true returns why cut even without hunks')
}

// 8. text `a\nb` and `a\nb\n` both give 2 lines; last row carries noEol matching Split
{
  const pNoEol = [
    'diff --git a/e.txt b/e.txt',
    '--- a/e.txt',
    '+++ b/e.txt',
    '@@ -1,2 +1,2 @@',
    ' a',
    '-c',
    '\\ No newline at end of file',
    '+b',
    '\\ No newline at end of file',
    ''
  ].join('\n')
  const fNoEol = parseDiff(pNoEol)[0]
  const rNoEol = wholeRows(fNoEol, 'a\nb')
  const splitNoEol = pairLines(fNoEol.hunks[0].lines)
  const cmpNoEol = pairLines(rNoEol.lines)

  const pEol = [
    'diff --git a/e.txt b/e.txt',
    '--- a/e.txt',
    '+++ b/e.txt',
    '@@ -1,2 +1,2 @@',
    ' a',
    '-c',
    '+b',
    ''
  ].join('\n')
  const fEol = parseDiff(pEol)[0]
  const rEol = wholeRows(fEol, 'a\nb\n')
  const splitEol = pairLines(fEol.hunks[0].lines)
  const cmpEol = pairLines(rEol.lines)

  ok(
    cmpNoEol.length === 2 &&
      cmpNoEol.at(-1).right?.noEol === true &&
      cmpNoEol.at(-1).right?.noEol === splitNoEol.at(-1).right?.noEol &&
      cmpEol.length === 2 &&
      !cmpEol.at(-1).right?.noEol &&
      cmpEol.at(-1).right?.noEol === splitEol.at(-1).right?.noEol,
    'noEol matches Split for a\\nb and a\\nb\\n',
    JSON.stringify({ cmpNoEol, cmpEol })
  )
}

// 9. CRLF text with hunk lines with or without trailing \r
{
  const pWithCr = [
    'diff --git a/cr.txt b/cr.txt\r',
    '--- a/cr.txt\r',
    '+++ b/cr.txt\r',
    '@@ -1,3 +1,3 @@\r',
    ' one\r',
    '-old\r',
    '+two\r',
    ' three\r',
    ''
  ].join('\n')
  const pWithoutCr = [
    'diff --git a/cr.txt b/cr.txt',
    '--- a/cr.txt',
    '+++ b/cr.txt',
    '@@ -1,3 +1,3 @@',
    ' one',
    '-old',
    '+two',
    ' three',
    ''
  ].join('\n')
  const f1 = parseDiff(pWithCr)[0]
  const f2 = parseDiff(pWithoutCr)[0]
  const crlfText = 'one\r\ntwo\r\nthree\r\n'
  ok(
    f1.path === 'cr.txt' &&
      Array.isArray(wholeRows(f1, crlfText).lines) &&
      Array.isArray(wholeRows(f2, crlfText).lines),
    'CRLF text matches hunk lines with or without trailing \\r'
  )
}

// 10. fileKind checks
{
  const pNew = 'diff --git a/n.txt b/n.txt\nnew file mode 100644\n--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,2 @@\n+a\n+b\n'
  const pNewNoBadge = '--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,2 @@\n+a\n+b\n'
  const pDel = 'diff --git a/d.txt b/d.txt\ndeleted file mode 100644\n--- a/d.txt\n+++ /dev/null\n@@ -1,5 +0,0 @@\n-1\n-2\n-3\n-4\n-5\n'
  const pDelNoBadge = '--- a/d.txt\n+++ /dev/null\n@@ -1,5 +0,0 @@\n-1\n-2\n-3\n-4\n-5\n'
  const pRen = 'diff --git a/old.txt b/new.txt\nsimilarity index 100%\nrename from old.txt\nrename to new.txt\n'
  const pChg = 'diff --git a/c.txt b/c.txt\n--- a/c.txt\n+++ b/c.txt\n@@ -1,2 +1,2 @@\n a\n-b\n+c\n'
  const pInsMid = 'diff --git a/i.txt b/i.txt\n--- a/i.txt\n+++ b/i.txt\n@@ -9,0 +10,3 @@\n+x\n+y\n+z\n'
  const pDelMid = 'diff --git a/r.txt b/r.txt\n--- a/r.txt\n+++ b/r.txt\n@@ -10,3 +9,0 @@\n-x\n-y\n-z\n'
  const pEmptyNew = 'diff --git a/en.txt b/en.txt\nnew file mode 100644\nindex 0000000..e69de29\n'
  const pEmptyDel = 'diff --git a/ed.txt b/ed.txt\ndeleted file mode 100644\nindex e69de29..0000000\n'

  ok(fileKind(parseDiff(pNew)[0]) === 'added', 'fileKind: new file')
  ok(fileKind(parseDiff(pNewNoBadge)[0]) === 'added', 'fileKind: new file without badge')
  ok(fileKind(parseDiff(pDel)[0]) === 'deleted', 'fileKind: emptied file')
  ok(fileKind(parseDiff(pDelNoBadge)[0]) === 'deleted', 'fileKind: emptied file without badge')
  ok(fileKind(parseDiff(pRen)[0]) === 'renamed', 'fileKind: pure rename')
  ok(fileKind(parseDiff(pChg)[0]) === 'changed', 'fileKind: ordinary change')
  ok(fileKind(parseDiff(pInsMid)[0]) === 'changed', 'fileKind: insert in middle is changed')
  ok(fileKind(parseDiff(pDelMid)[0]) === 'changed', 'fileKind: delete in middle is changed')
  ok(fileKind(parseDiff(pEmptyNew)[0]) === 'added', 'fileKind: empty new file')
  ok(fileKind(parseDiff(pEmptyDel)[0]) === 'deleted', 'fileKind: empty deleted file')
}

// 11. noEol disagreement between patch and text
{
  const pMarksNoEol = [
    'diff --git a/x.txt b/x.txt',
    '--- a/x.txt',
    '+++ b/x.txt',
    '@@ -1,2 +1,2 @@',
    ' a',
    '-c',
    '+b',
    '\\ No newline at end of file',
    ''
  ].join('\n')
  const pMarksEol = [
    'diff --git a/x.txt b/x.txt',
    '--- a/x.txt',
    '+++ b/x.txt',
    '@@ -1,2 +1,2 @@',
    ' a',
    '-c',
    '+b',
    ''
  ].join('\n')
  ok(wholeRows(parseDiff(pMarksNoEol)[0], 'a\nb\n').why === 'mismatch', 'mismatch: patch marks noEol, text ends with newline')
  ok(wholeRows(parseDiff(pMarksEol)[0], 'a\nb').why === 'mismatch', 'mismatch: patch expects eol, text has no newline')
}

// 12. Quoted rename without changes keeps both decoded names
{
  const patch = [
    'diff --git "a/dir/caf\\303\\251 1.txt" "b/dir/caf\\303\\251 2.txt"',
    'similarity index 100%',
    'rename from "dir/caf\\303\\251 1.txt"',
    'rename to "dir/caf\\303\\251 2.txt"',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  ok(
    f.oldPath === 'dir/café 1.txt' && f.path === 'dir/café 2.txt' && fileKind(f) === 'renamed',
    'quoted rename decodes both names',
    JSON.stringify(f)
  )
}

// 13. Trailing tab on +++ and octal-quoted filename on +++
{
  const pTab = 'diff --git a/src/a file#1.txt b/src/a file#1.txt\n--- a/src/a file#1.txt\t\n+++ b/src/a file#1.txt\t\n@@ -1 +1 @@\n-x\n+y\n'
  const pOct = 'diff --git "a/caf\\303\\251 100%.txt" "b/caf\\303\\251 100%.txt"\n--- "a/caf\\303\\251 100%.txt"\n+++ "b/caf\\303\\251 100%.txt"\n@@ -1 +1 @@\n-x\n+y\n'
  const fTab = parseDiff(pTab)[0]
  const fOct = parseDiff(pOct)[0]
  ok(fTab.path === 'src/a file#1.txt' && fTab.oldPath === 'src/a file#1.txt', 'trailing tab stripped on --- and +++', fTab.path)
  ok(fOct.path === 'café 100%.txt' && fOct.oldPath === 'café 100%.txt', 'octal-quoted +++ decoded', fOct.path)
}

// 14. f.newId from index line, or undefined without one
{
  const pWithId = 'diff --git a/a.txt b/a.txt\nindex 1234abc..5678def 100644\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-x\n+y\n'
  const pWithoutId = 'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-x\n+y\n'
  ok(parseDiff(pWithId)[0].newId === '5678def', 'f.newId parsed from index line')
  ok(parseDiff(pWithoutId)[0].newId === undefined, 'f.newId is undefined without index line')
}

// 15. sideSize counts UTF-8 bytes, not characters, on both sides
{
  const patch = [
    'diff --git a/u.txt b/u.txt',
    '--- a/u.txt',
    '+++ b/u.txt',
    '@@ -1,2 +1,2 @@',
    ' ok',
    '-h\u00e9llo',
    '+caf\u00e9',
    ''
  ].join('\n')
  const f = parseDiff(patch)[0]
  const sz = sideSize(f, 'ok\ncaf\u00e9\n')
  // new: 'ok\n' (3) + 'café\n' (6) = 9 bytes; old: 'ok\n' (3) + 'héllo\n' (7) = 10 bytes
  ok(
    sz.newLines === 2 && sz.oldLines === 2 && sz.newBytes === 9 && sz.oldBytes === 10,
    'sideSize counts UTF-8 bytes on both sides',
    JSON.stringify(sz)
  )
}

// 16. wholeRows rejects extra text on added and deleted files (Finding 1)
{
  const pAdd = '--- /dev/null\n+++ b/f\n@@ -0,0 +1 @@\n+a\n'
  const fAdd = parseDiff(pAdd)[0]
  ok(wholeRows(fAdd, 'a\nextra\n').why === 'mismatch', 'mismatch: added file with trailing extra line', JSON.stringify(wholeRows(fAdd, 'a\nextra\n')))
  ok(
    Array.isArray(wholeRows(fAdd, 'a\n').lines) && wholeRows(fAdd, 'a\n').lines.length === 1 && wholeRows(fAdd, 'a\n').lines[0].k === 'add',
    'added file with exact text succeeds'
  )

  const pAddLead = '--- /dev/null\n+++ b/f\n@@ -0,0 +2,1 @@\n+a\n'
  ok(wholeRows(parseDiff(pAddLead)[0], 'extra\na\n').why === 'mismatch', 'mismatch: added file with leading extra line')

  const pDel = '--- a/f\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n'
  const fDel = parseDiff(pDel)[0]
  ok(wholeRows(fDel, 'extra\n').why === 'mismatch', 'mismatch: deleted file with non-empty text', JSON.stringify(wholeRows(fDel, 'extra\n')))
  const rDelOk = wholeRows(fDel, '')
  ok(
    Array.isArray(rDelOk.lines) && rDelOk.lines.length === 2 && rDelOk.lines.every((l) => l.k === 'del'),
    'deleted file with empty text succeeds',
    JSON.stringify(rDelOk)
  )
}

// 17. Header-only renames without rename from/to or similarity are retained (Finding 2)
{
  const files = parseDiff('diff --git a/old.txt b/new.txt\n--- a/old.txt\n+++ b/new.txt\n')
  ok(
    files.length === 1 && files[0].oldPath === 'old.txt' && files[0].path === 'new.txt' && fileKind(files[0]) === 'renamed',
    'header-only rename without rename badges is retained',
    JSON.stringify(files)
  )
  const same = parseDiff('diff --git a/same.txt b/same.txt\n--- a/same.txt\n+++ b/same.txt\n')
  ok(same.length === 0, 'header-only identical path without hunks or badges stays filtered', JSON.stringify(same))
}

// 18. sideSize counts CRLF text with LF or CRLF patches using 1 byte per line break (Finding 3)
{
  const fAddLf = parseDiff('--- /dev/null\n+++ b/f\n@@ -0,0 +1,2 @@\n+a\n+b\n')[0]
  const sz1 = sideSize(fAddLf, 'a\r\nb\r\n')
  ok(
    sz1.oldLines === 0 && sz1.newLines === 2 && sz1.oldBytes === 0 && sz1.newBytes === 4,
    'sideSize: CRLF text with LF patch counts 1 byte per line break',
    JSON.stringify(sz1)
  )

  const fChgCr = parseDiff('diff --git a/u.txt b/u.txt\r\n--- a/u.txt\r\n+++ b/u.txt\r\n@@ -1,2 +1,2 @@\r\n ok\r\n-old\r\n+caf\u00e9\r\n')[0]
  const sz2 = sideSize(fChgCr, 'ok\r\ncaf\u00e9\r\n')
  ok(
    sz2.oldLines === 2 && sz2.newLines === 2 && sz2.newBytes === 9 && sz2.oldBytes === 7,
    'sideSize: CRLF text with CRLF patch counts UTF-8 and 1 byte per line break',
    JSON.stringify(sz2)
  )

  const fNoEol = parseDiff('--- /dev/null\n+++ b/f\n@@ -0,0 +1,2 @@\n+a\n+b\n\\ No newline at end of file\n')[0]
  const sz3 = sideSize(fNoEol, 'a\r\nb')
  ok(
    sz3.oldLines === 0 && sz3.newLines === 2 && sz3.oldBytes === 0 && sz3.newBytes === 3,
    'sideSize: CRLF text without trailing newline omits final line break byte',
    JSON.stringify(sz3)
  )
}

// 19. Header-only unquoted diff --git path containing " b/" splits at midpoint (Finding 4)
{
  const f1 = parseDiff('diff --git a/dir b/file.txt b/dir b/file.txt\nnew file mode 100644\nindex 0000000..e69de29\n')[0]
  ok(
    f1 && f1.oldPath === 'dir b/file.txt' && f1.path === 'dir b/file.txt',
    'header-only unquoted diff --git path with " b/" parses intact',
    JSON.stringify(f1)
  )
  const f2 = parseDiff('diff --git a/x b/y b/z.txt b/x b/y b/z.txt\ndeleted file mode 100644\nindex e69de29..0000000\n')[0]
  ok(
    f2 && f2.oldPath === 'x b/y b/z.txt' && f2.path === 'x b/y b/z.txt',
    'header-only unquoted diff --git path with multiple " b/" parses intact',
    JSON.stringify(f2)
  )
}

// zero-context hunks at the top of an existing file (diff.context=0): not a new or emptied file, the rest of the file stays
{
  const ins = parseDiff('diff --git a/t.txt b/t.txt\n--- a/t.txt\n+++ b/t.txt\n@@ -0,0 +1 @@\n+top\n')[0]
  const rIns = wholeRows(ins, 'top\na\nb\n')
  ok(Array.isArray(rIns.lines) && rIns.lines.map((l) => l.k + ':' + l.t).join() === 'add:top,ctx:a,ctx:b', 'wholeRows keeps the file under a zero-context insert at the top', JSON.stringify(rIns))
  const del = parseDiff('diff --git a/t.txt b/t.txt\n--- a/t.txt\n+++ b/t.txt\n@@ -1 +0,0 @@\n-top\n')[0]
  const rDel = wholeRows(del, 'a\nb\n')
  ok(Array.isArray(rDel.lines) && rDel.lines.map((l) => l.k + ':' + l.t).join() === 'del:top,ctx:a,ctx:b', 'wholeRows keeps the file under a zero-context delete at the top', JSON.stringify(rDel))
}

console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
