// A PATH without the person's real gh and glab, so that no test ever reaches a signed-in account.
// Folders that hold gh or glab are left out. Where such a folder holds other programs too (on Linux
// and macOS gh often sits in /usr/bin or /opt/homebrew/bin, next to git and sh), those programs stay
// reachable through a new folder of links to them, made once per run; Windows keeps them in folders
// of their own, so there the folder is only left out.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const HIDE = ['gh.exe', 'glab.exe', 'gh', 'glab']
const holds = (d, b) => {
  try {
    return fs.statSync(path.join(d, b)).isFile()
  } catch {
    return false
  }
}

export function pathWithoutForgeClis(value = process.env.PATH || '') {
  const out = []
  let links = null
  for (const d of value.split(path.delimiter)) {
    if (!HIDE.some((b) => holds(d, b))) {
      out.push(d)
      continue
    }
    if (process.platform === 'win32') continue
    if (!links) {
      links = fs.mkdtempSync(path.join(os.tmpdir(), 'gitx-path-'))
      out.push(links)
    }
    let names = []
    try {
      names = fs.readdirSync(d)
    } catch {}
    for (const n of names) {
      if (HIDE.includes(n) || fs.existsSync(path.join(links, n))) continue
      try {
        fs.symlinkSync(path.join(d, n), path.join(links, n))
      } catch {}
    }
  }
  return out.join(path.delimiter)
}
