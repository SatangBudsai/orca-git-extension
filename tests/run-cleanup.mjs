// Round 9j: a test run removes the folders it made itself, also when it is stopped (SIGINT, SIGTERM), crashes
// (uncaught error) or a promise is rejected unhandled. Import it first: it tracks every mkdtemp of this process (never a
// folder made by another run), and closes what was registered (browsers, servers) before removing them.
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

const made = new Set()
const closers = []
const raw = fs.mkdtempSync
fs.mkdtempSync = (...a) => { const d = raw(...a); made.add(d); return d }
const rawP = fs.promises.mkdtemp
fs.promises.mkdtemp = async (...a) => { const d = await rawP(...a); made.add(d); return d }
syncBuiltinESMExports()

/** Run fn (a browser's or server's close) before the folders are removed on a stop or crash. */
export const atCleanup = (fn) => { closers.push(fn) }
export const madeFolders = () => [...made]

const removeAll = () => { for (const d of made) { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 3 }) } catch {} } made.clear() }
let busy = false
async function stop(code, why) {
  if (busy) return
  busy = true
  if (why) console.log('STOPPED', why)
  const t = setTimeout(() => (removeAll(), process.exit(code)), 8000) // a hanging close may not keep the folders
  for (const fn of closers.reverse()) { try { await Promise.race([fn(), new Promise((r) => setTimeout(r, 3000))]) } catch {} }
  clearTimeout(t)
  removeAll()
  process.exit(code)
}
process.on('SIGINT', () => stop(130, 'SIGINT'))
process.on('SIGTERM', () => stop(143, 'SIGTERM'))
process.on('uncaughtException', (e) => stop(1, 'uncaught: ' + (e?.stack || e)))
process.on('unhandledRejection', (e) => stop(1, 'unhandled rejection: ' + (e?.stack || e)))
process.on('exit', removeAll)
