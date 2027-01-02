// Round 9w: run a released worker (its files in the folder given) against the fake host and print what it kept in
// the plugin's storage, as an older install leaves it: "tab" signs a tab (tabSecret.v1), "reviews" lets one reviews
// poll run (reviews.known.v1). Used by whats-new.mjs. Run: node tests/whats-new-old.mjs <folder> <tab|reviews>
import { frozenActivate } from './frozen-orca.mjs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const ROOT = path.dirname(fileURLToPath(import.meta.url))
const [dir, what] = process.argv.slice(2)
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_FIRST_POLL = what === 'reviews' ? '50' : '3600000'
const worker = await import(pathToFileURL(path.join(path.resolve(dir), 'worker', 'main.mjs')).href)
const store = {}
const handlers = {}
await frozenActivate(worker)({
  api: { major: 1, minor: 3 },
  log() {},
  panels: { handle: (n, f) => (handlers[n] = f), post() {} },
  commands: { register: () => ({ dispose() {} }) },
  events: { on: () => ({ dispose() {} }) },
  host: {
    has: (m) => /^storage\./.test(m) || ['notifications.show', 'statusBar.update', 'settings.get'].includes(m),
    call: async (m, a = {}) => (m === 'storage.get' ? { value: store[a.key] ?? null } : m === 'storage.set' ? ((store[a.key] = structuredClone(a.value)), {}) : m === 'settings.get' ? { settings: {} } : {})
  }
})
if (what === 'tab') await worker.signTab({ repo: '/tmp/fake-repo', sheet: 'graph', key: 'k' })
const until = Date.now() + 15000
while (what === 'reviews' && !store['reviews.known.v1'] && Date.now() < until) await new Promise((r) => setTimeout(r, 100))
console.log(JSON.stringify(store))
process.exit(0)
