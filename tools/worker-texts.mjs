// The worker's texts: what tools/i18n.mjs and tools/build.mjs read from worker/*.mjs.
//   workerKeys()  every say('...') and tr('...') first argument: keys in panel/locales like the panel's own t('...')
//   unwrapped()   texts a person can read that do not go through say() or tr(): tools/i18n.mjs --check fails on them
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = path.join(root, 'worker')
export const workerFiles = () => readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort().map((f) => ({ name: `worker/${f}`, src: readFileSync(path.join(dir, f), 'utf8') }))

const lineOf = (src, i) => src.slice(0, i).split('\n').length
export function workerKeys() {
  const keys = []
  const bad = []
  const re = /\b(?:say|tr)\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`)/g
  for (const { name, src: file } of workerFiles()) {
    // comments may show how to call say() and tr(): not keys
    const src = file.replace(/^\s*\/\/.*$/gm, (c) => ' '.repeat(c.length))
    for (const m of src.matchAll(re)) {
      const raw = m[1] ?? m[2] ?? m[3]
      if (m[3] != null && raw.includes('${')) {
        bad.push(`${name}:${lineOf(src, m.index)}: say(\`...\${}\`) — use say('... {name}', { name }) instead`)
        continue
      }
      // the same reading as JavaScript's own for these simple literals
      keys.push(m[3] != null ? raw.replace(/\\`/g, '`').replace(/\\n/g, '\n').replace(/\\\\/g, '\\') : JSON.parse('"' + raw.replace(/\\'/g, "'").replace(/(?<!\\)"/g, '\\"') + '"'))
    }
  }
  return { keys: [...new Set(keys)], bad }
}

// Texts a person never reads, each with its reason. A line matches an entry when it contains its text.
export const NOT_SHOWN = {
  "new Error('findRepos needs a remote host')": 'round 9u: a programming error; the panel asks findRepos only with a server, so a person never reads it',
  "new Error('changed')": 'a signal inside maskedAnswer(): caught there, the AI answer is refused with its own say() text',
  "new Error('dropped')": 'a signal inside maskedAnswer(): caught there, as above',
  "new Error('masked')": 'a signal inside maskedAnswer(): caught there, as above',
  "new Error('no list')": 'a signal: the GitLab list read counts it as no answer and says so with its own say() text',
  'new Error(`spawn ${bin} ENOENT`)': "stands for Node's own spawn error (code ENOENT), which callers read by its code and replace with their own text",
  "new Error(`ENOENT: no such file or directory, '${p}'`)": "stands for Node's own file error on a server (code ENOENT); callers read the code",
  'new Error(`cannot pass ${JSON.stringify(s)} to a .cmd or .bat program`)': 'a guard (code EINVAL) for an argument Git Control never builds; it would mean a bug, and stays as the log line',
  'Auto stash before switching to ${ref}': 'a stash message written into the repository, where every Git tool and every person reads it: it stays in one language',
  "text: 'Git'": 'the name of the program',
  "title: 'Git Control'": 'the name of the program, as the title of its notifications',
  "reason: 'git'": 'a code the caller reads (why a state is unknown), never shown',
  'text: `MR/PR ${openNow.length}': 'the name of the item, MR/PR, as the panel keeps "MR / PR" in every language; its words (for you) go through tr()',
  "description: 'Answers from its input only, with no tools'": "an OpenCode agent definition that OpenCode reads, not a person"
}

// What a person reads, looked for line by line outside comments
const SHOWN = [
  [/new (?:GitError|HostError|Error)\(\s*[`'"]/, 'an error message'],
  [/\b(?:title|body|tooltip|text|note|reason|blocked|description|problem|hint)\s*:\s*[`'"][^`'"]*[A-Za-z]{2}/, 'a text in an answer, a notification or the status bar'],
  [/\breturn\s+[`'"][A-Z][a-z]/, "a command's answer"],
  [/\b(?:stop|set)\(\s*(?:'\w+',\s*)?[`'"][A-Za-z]+ [a-z]/, 'a note or a reason'],
  [/\|\|\s*[`'"][A-Za-z][a-z]+ [a-z][^`'"]*[`'"]\s*\)/, "an error's fallback text"],
  // round 9v (0.29.8): a notification the status bar commands tell, and such a text kept in a constant
  [/\btell\(\s*[`'"]/, 'a notification'],
  [/\bconst\s+[A-Z][A-Z0-9_]+\s*=\s*[`'"][A-Z][a-z]+ [a-z]/, 'a text kept in a constant']
]
export function unwrapped() {
  const out = []
  for (const { name, src } of workerFiles())
    src.split('\n').forEach((line, k) => {
      const code = line.replace(/^\s*(\/\/|\*|\/\*).*$/, '').replace(/\s\/\/ .*$/, '')
      for (const [re, what] of SHOWN)
        if (re.test(code) && !Object.keys(NOT_SHOWN).some((s) => code.includes(s))) {
          // a say() or tr() right before the literal is fine
          const at = code.search(re)
          const m = code.slice(at).match(re)[0]
          const lit = code.slice(at + m.search(/[`'"]/))
          const before = code.slice(0, at + m.search(/[`'"]/))
          if (/(?:say|tr)\(\s*$/.test(before)) continue
          // a literal that is only values and punctuation (`${ref}: ${title}`) holds no words of ours
          const q = lit[0]
          let own = ''
          for (let end = 1, d = 0; end < lit.length; end++) {
            const c = lit[end]
            if (c === '\\') end++
            else if (q === '`' && lit.startsWith('${', end)) d++, end++
            else if (d && c === '{') d++
            else if (d && c === '}') d--
            else if (!d && c === q) break
            else if (!d) own += c
          }
          if (!/[A-Za-z]{2}/.test(own)) continue
          out.push(`${name}:${k + 1}: ${what} not in say() or tr(): ${lit.slice(0, 90).trim()}`)
          break
        }
    })
  return out
}
