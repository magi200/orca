// Checks the phone page of the running, installed app, then pairs a real browser with it.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const APP_PORT = 9333
const BROWSER_PORT = 9444
const ORIGIN = 'http://127.0.0.1:6768'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(what, probe, seconds = 60) {
  const deadline = Date.now() + seconds * 1000
  let last
  while (Date.now() < deadline) {
    try {
      const value = await probe()
      if (value) return value
      last = value
    } catch (error) {
      last = error.message
    }
    await sleep(1000)
  }
  throw new Error(`${what}: gave up after ${seconds} s (${last})`)
}

async function evaluate(port, expression) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  let last = new Error('no page yet')
  // Orca can have more than one window; only its main one answers.
  for (const target of targets.filter(({ type, url }) => type === 'page' && !url.startsWith('devtools:'))) {
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    try {
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('no debugger')) })
      const reply = await new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('no reply')), 30_000).unref()
        socket.onmessage = ({ data }) => resolve(JSON.parse(data))
        socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => (${expression}))()`, awaitPromise: true, returnByValue: true } }))
      })
      if (!reply.result?.exceptionDetails) return reply.result?.result?.value
      last = new Error(reply.result.exceptionDetails.exception?.description ?? 'page error')
    } catch (error) {
      last = error
    } finally {
      socket.close()
    }
  }
  throw last
}

async function get(pathname) {
  const reply = await fetch(ORIGIN + pathname)
  if (reply.status !== 200) throw new Error(`${pathname} answered ${reply.status}`)
  return reply
}

const page = await until('/mobile-web', () => get('/mobile-web'))
const html = await page.text()
const policy = page.headers.get('content-security-policy') ?? ''
if (!html.includes('<div id="root">') || !html.includes('/mobile-web/app.webmanifest')) throw new Error(`Not the phone page: ${html.slice(0, 300)}`)
if (!policy.includes("script-src 'self';")) throw new Error(`The phone page has no content policy: "${policy}"`)
const install = await (await get('/mobile-web/app.webmanifest')).json()
if (install.start_url !== '/mobile-web') throw new Error(`Bad install manifest: ${JSON.stringify(install)}`)
const manifest = await (await get('/mobile-web/manifest.json')).json()
const scripts = manifest.assets.filter(({ path: file }) => file.startsWith('assets/') && file.endsWith('.js'))
if (scripts.length === 0) throw new Error('The bundle manifest lists no script')
for (const { path: file, byteLength } of scripts.slice(0, 20)) {
  const { byteLength: received } = await (await get(`/${file}`)).arrayBuffer()
  if (received !== byteLength) throw new Error(`${file} is ${received} bytes, listed as ${byteLength}`)
}
console.log(`OK: /mobile-web, its manifests and ${Math.min(20, scripts.length)} of ${scripts.length} scripts; build ${manifest.buildId.slice(0, 12)}`)

// The code goes into the browser only; never print it, this log is public.
const pairingUrl = await until('pairing code', () => evaluate(APP_PORT,
  `await window.api.mobile.getPairingQR({ address: 'ws://127.0.0.1:6768', connectionMode: 'local-only', rotate: true }).then((offer) => offer.pairingUrl)`))
const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
  .map((root) => path.join(root, 'Microsoft/Edge/Application/msedge.exe')).find(existsSync)
if (!edge) throw new Error('This runner has no Edge')
const browser = spawn(edge, ['--headless=new', '--no-first-run', `--remote-debugging-port=${BROWSER_PORT}`,
  `--user-data-dir=${mkdtempSync(path.join(tmpdir(), 'edge-'))}`, `${ORIGIN}/mobile-web#pairing=${encodeURIComponent(pairingUrl)}`], { stdio: 'ignore' })
try {
  await until('pairing in Edge', () => evaluate(BROWSER_PORT, `localStorage.getItem('orca.mobileWeb.pairing') !== null`))
  const used = new URL(pairingUrl).searchParams.get('code') ?? new URL(pairingUrl).hash.slice(1)
  const sent = JSON.parse(Buffer.from(used, 'base64url').toString()).deviceToken
  if (!sent) throw new Error('Could not read the pairing code')
  const kept = await evaluate(BROWSER_PORT, `JSON.parse(localStorage.getItem('orca.mobileWeb.pairing')).deviceToken`)
  if (!kept || kept === sent) throw new Error('The browser kept the code from the link as its key')
  if (!(await evaluate(BROWSER_PORT, 'location.href')).startsWith(`${ORIGIN}/`)) throw new Error('Left the page')
  if ((await evaluate(BROWSER_PORT, 'location.href')).includes('pairing')) throw new Error('The code is still in the address')
  await until('signed-in device', () => evaluate(APP_PORT,
    `(await window.api.mobile.listDevices()).devices.some((device) => device.lastSeenAt > 0)`))
  console.log('OK: Edge paired with a key of its own and is signed in')
} finally {
  browser.kill()
}
