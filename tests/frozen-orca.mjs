// Orca hands the worker a frozen `orca` object, with its commands, events, host, panels and storage parts frozen too
// (stablyai/orca src/shared/plugins/workers/plugin-worker-orca-api.ts). Every fake goes through this, so a worker
// that assigns to it (orca.panels.handle = …) fails in the tests as it does in Orca: a TypeError in a module.
// The parts read through to the test's own object, so a test may still change its fake afterwards.
const PARTS = ['commands', 'events', 'host', 'panels', 'storage']
const view = (src, inner = (v) => v) => {
  const out = {}
  for (const k of Object.keys(src)) Object.defineProperty(out, k, { enumerable: true, get: () => (typeof src[k] === 'function' ? src[k].bind(src) : inner(src[k], k)) })
  return Object.freeze(out)
}
export function frozenOrca(orca) {
  if (!orca || typeof orca !== 'object' || Object.isFrozen(orca)) return orca
  const parts = new Map()
  return view(orca, (v, k) => {
    if (!PARTS.includes(k) || !v || typeof v !== 'object') return v
    if (!parts.has(v)) parts.set(v, view(v))
    return parts.get(v)
  })
}
/** A worker module's activate, given the fake frozen as Orca gives it. */
export const frozenActivate = (mod) => (orca) => mod.default(frozenOrca(orca))
