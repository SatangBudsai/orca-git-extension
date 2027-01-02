// Round 9v, part 7: the What's new card. The worker says when to show it: once after an update (an older version
// left data in the plugin's storage), never on a new install, never without storage, and once closed it stays closed,
// also after a restart and a later update. Run: node tests/whats-new.mjs
import { frozenActivate } from './frozen-orca.mjs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
process.env.GIT_CONTROL_ORCA_BIN = process.env.GIT_CONTROL_GH_BIN = process.env.GIT_CONTROL_GLAB_BIN = path.join(ROOT, 'fake-orca.mjs')
process.env.GITX_NO_BROWSER = '1'
process.env.GITX_FIRST_POLL = '3600000'
const worker = await import(pathToFileURL(path.join(ROOT, '..', 'worker', 'main.mjs')).href)

let fails = 0
const ok = (c, n, x = '') => (c || fails++, console.log(`${c ? 'PASS' : 'FAIL'} ${n}${!c && x ? ' :: ' + x : ''}`))
/** Start the worker as Orca does, on this storage (kept between starts, as Orca keeps it); null: no storage. */
async function start(store, version = '0.30.0') {
  process.env.GITX_VERSION = version
  const handlers = {}
  frozenActivate(worker)({
    api: { major: 1, minor: 3 },
    log() {},
    panels: { handle: (n, f) => (handlers[n] = f), post() {} },
    commands: { register: () => ({ dispose() {} }) },
    events: { on: () => ({ dispose() {} }) },
    host: {
      has: (m) => (store ? /^storage\./.test(m) : false),
      call: async (m, a = {}) => (m === 'storage.get' ? { value: store[a.key] ?? null } : m === 'storage.set' ? ((store[a.key] = structuredClone(a.value)), {}) : {})
    }
  })
  const ask = async (input) => {
    try {
      return await handlers['ui.whatsNew'](input)
    } catch (e) {
      return { error: e.message }
    }
  }
  if (!handlers['ui.whatsNew']) return { ask: async () => ({ error: 'no ui.whatsNew' }) }
  return { ask }
}

// a new install: nothing stored
{
  const store = {}
  const a = await (await start(store)).ask()
  ok(a.show === false, 'a new install shows no card', JSON.stringify(a))
  const b = await (await start(store)).ask()
  ok(b.show === false, 'nor after its restart', JSON.stringify(b))
  const c = await (await start(store, '0.31.0')).ask()
  ok(c.show === false, "nor after its next update (this card's changes were there from the start)", JSON.stringify(c))
}
// no storage: cannot be told, so not shown
{
  const a = await (await start(null)).ask()
  ok(a.show === false, 'without storage no card', JSON.stringify(a))
}
// an update from an older version (it kept a language and a server list)
{
  const store = { 'ui.lang': 'th', 'servers.v1': { manual: [], prefs: {} } }
  const a = await (await start(store)).ask()
  ok(a.show === true, 'after an update the card shows', JSON.stringify(a))
  ok(a.version === '0.30.0' && a.url === 'https://github.com/SatangBudsai/orca-git-extension/releases/tag/v0.30.0', "the link is this version's release page", JSON.stringify(a))
  const b = await (await start(store)).ask()
  ok(b.show === true, 'not closed: it shows again after a restart', JSON.stringify(b))
  const s = await start(store)
  const d = await s.ask({ op: 'close' })
  ok(d.show === false, 'Got it closes it', JSON.stringify(d))
  const e = await (await start(store)).ask()
  ok(e.show === false, 'closed: it stays closed after a restart', JSON.stringify(e))
  const f = await (await start(store, '0.31.0')).ask()
  ok(f.show === false, 'and after a later update', JSON.stringify(f))
}
// an update from a version that already kept the seen version
{
  const store = { 'whatsNew.v1': { seen: '0.30.0', closed: [], due: [] } }
  const a = await (await start(store, '0.30.0')).ask()
  ok(a.show === false, 'the same version again: no card', JSON.stringify(a))
  const b = await (await start(store, '0.30.1')).ask()
  ok(b.show === true, 'a newer version after one that had not shown it: the card shows', JSON.stringify(b))
}
console.log(fails ? `${fails} failed` : 'all passed')
process.exit(fails ? 1 : 0)
