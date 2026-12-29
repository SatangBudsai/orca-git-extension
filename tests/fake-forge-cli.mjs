// A stand-in for gh and glab in tests (any OS), started by the worker with Node because its path ends
// in .mjs. It answers what the worker asks of the tools: `--version`, `auth status --hostname <host>`,
// `api ...` (with or without `-X`, forwarding every `-H`; with `-i` the status line and headers first; an
// error names the URL, as gh does), and `gh pr view` / `gh pr diff`, by asking
// the stand-in service at FAKE_FORGE_URL with the test token. FAKE_FORGE_KIND (github or gitlab) picks
// the token header and the path prefix; FAKE_FORGE_CLI_LOG names a file that gets each call's arguments
// as one JSON line, and FAKE_FORGE_CLI_HOST_LOG each call's arguments with its GITLAB_HOST. As glab does,
// `api --hostname` with a port fails for gitlab.
import fs from 'node:fs'

const args = process.argv.slice(2)
if (process.env.FAKE_FORGE_CLI_LOG) fs.appendFileSync(process.env.FAKE_FORGE_CLI_LOG, JSON.stringify(args) + '\n')
if (process.env.FAKE_FORGE_CLI_HOST_LOG) fs.appendFileSync(process.env.FAKE_FORGE_CLI_HOST_LOG, JSON.stringify({ args, GITLAB_HOST: process.env.GITLAB_HOST || null }) + '\n')
if (args[0] === '--version' || args[0] === 'auth') process.exit(0)
// like glab 1.139 and 1.140: `glab api --hostname` refuses a host with a port (GITLAB_HOST takes it)
const hostFlag = args.indexOf('--hostname')
if (process.env.FAKE_FORGE_KIND === 'gitlab' && args[0] === 'api' && hostFlag > 0 && String(args[hostFlag + 1]).includes(':')) {
  process.stderr.write('error parsing --hostname: invalid hostname.\n')
  process.exit(1)
}

process.stdout.on('error', () => process.exit(0))

const github = process.env.FAKE_FORGE_KIND === 'github'
const base = process.env.FAKE_FORGE_URL || ''
const authHeaders = github ? { Authorization: 'Bearer TESTTOKEN' } : { 'PRIVATE-TOKEN': 'TESTTOKEN' }

async function streamOrFail(res, include = false) {
  if (res.status >= 400) {
    const text = await res.text().catch(() => '')
    process.stderr.write(`HTTP ${res.status}${text ? ': ' + text : ''} (${res.url})\n`) // as gh does: the URL at the end
    process.exitCode = 1
    return
  }
  if (include) process.stdout.write(`HTTP/1.1 ${res.status} ${res.statusText}\r\n${[...res.headers].map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n`)
  if (res.body) {
    for await (const chunk of res.body) {
      if (!process.stdout.write(chunk)) await new Promise((r) => process.stdout.once('drain', r))
    }
  }
}

if (args[0] === 'api') {
  let method = 'GET'
  let apiPath = ''
  const headers = { ...authHeaders }
  for (let i = 1; i < args.length; i++) {
    const a = args[i]
    if (a === '--hostname' || a === '--input' || a === '-f' || a === '-F') {
      i++
      continue
    }
    if (a === '-X' || a === '--method') {
      method = args[++i] || 'GET'
      continue
    }
    if (a === '-H' || a === '--header') {
      const h = args[++i] || ''
      const colon = h.indexOf(':')
      if (colon > 0) headers[h.slice(0, colon).trim()] = h.slice(colon + 1).trim()
      continue
    }
    if (!a.startsWith('-')) apiPath = a
  }
  if (!apiPath) process.exit(1)
  let body
  if (args.includes('--input')) {
    body = ''
    for await (const chunk of process.stdin) body += chunk
  }
  const res = await fetch(base + (github ? '/' : '/api/v4/') + apiPath.replace(/^\/+/, ''), { method, headers, body })
  await streamOrFail(res, args.includes('-i') || args.includes('--include'))
} else if (github && args[0] === 'pr' && (args[1] === 'view' || args[1] === 'diff')) {
  const m = String(args[2] || '').match(/\/([^/]+\/[^/]+)\/pull\/(\d+)/)
  if (!m) process.exit(1)
  const apiUrl = `${base}/repos/${m[1]}/pulls/${m[2]}`
  if (args[1] === 'diff') {
    const res = await fetch(apiUrl, { headers: { ...authHeaders, Accept: 'application/vnd.github.diff' } })
    await streamOrFail(res)
  } else {
    const res = await fetch(apiUrl, { headers: { ...authHeaders } })
    if (res.status >= 400) {
      await streamOrFail(res)
    } else {
      const p = await res.json()
      const full = p.head?.repo?.full_name || null
      const [owner, name] = full ? full.split('/') : [null, null]
      process.stdout.write(
        JSON.stringify({
          title: p.title || '',
          body: p.body || '',
          baseRefName: p.base?.ref || '',
          headRefName: p.head?.ref || '',
          headRefOid: p.head?.sha || '',
          headRepository: name ? { name } : null,
          headRepositoryOwner: owner ? { login: owner } : null
        })
      )
    }
  }
} else {
  process.exit(1)
}
