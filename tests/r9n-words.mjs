// Round 9n: the runtime's own error words ("The operation was aborted due to timeout") are shown in ours, with how
// long we waited. Reads runtimeWords out of panel/app.js and runs it on the texts Node and the browser give.
import { readFileSync } from 'node:fs'
import path from 'node:path'
const src = readFileSync(path.join(process.argv[2] || '.', 'panel', 'app.js'), 'utf8')
const a = src.indexOf('const RUNTIME_WORDS'), b = src.indexOf('function runtimeWords')
if (a < 0 || b < 0) { console.log('CHECK FAIL R9n-runtime the panel has no runtimeWords: runtime texts are shown as they come'); process.exit(1) }
const end = src.indexOf('\n}', b) + 2
const t = (k, v = {}) => k.replace(/\{(\w+)\}/g, (m, x) => v[x])
const runtimeWords = new Function('t', src.slice(a, end) + '\nreturn runtimeWords')(t)
const RAW = [
  'Could not reach gitlab.example.test (The operation was aborted due to timeout). Check the network or VPN, then try again.',
  'Could not reach gitlab.example.test (This operation was aborted). Check the network or VPN, then try again.',
  'Could not reach git.example.test (getaddrinfo ENOTFOUND git.example.test). Check the network or VPN, then try again.',
  'Could not reach git.example.test (connect ECONNREFUSED 127.0.0.1:443). Check the network or VPN, then try again.',
  'Could not reach git.example.test (read ECONNRESET). Check the network or VPN, then try again.',
  'Could not reach git.example.test (fetch failed). Check the network or VPN, then try again.',
  'Could not reach git.example.test (self-signed certificate in certificate chain). Check the network or VPN, then try again.',
  'Could not reach git.example.test (connect ETIMEDOUT 10.0.0.1:443). Check the network or VPN, then try again.'
]
const LEFT = /aborted|timeout|ENOTFOUND|ECONN|ETIMEDOUT|fetch failed|self-signed|getaddrinfo/i
let bad = 0
for (const r of RAW) {
  const w = runtimeWords(r)
  if (LEFT.test(w)) { bad++; console.log('CHECK FAIL R9n-runtime still the runtime\'s words:', w) }
  else console.log('CHECK ok R9n-runtime', w)
}
if (!/60 seconds/.test(runtimeWords(RAW[0]))) { bad++; console.log('CHECK FAIL R9n-runtime the timeout does not say how long we waited') }
process.exit(bad ? 1 : 0)
