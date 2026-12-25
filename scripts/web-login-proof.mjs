// Drives the installed app's web sign-in: throwaway details, a stand-in for the tunnel, a real browser.
import { createHmac, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import path from 'node:path'
import { answerWelcome, evaluate, screenshot, startEdge, tap, until } from './devtools.mjs'

const [part, pfx, shots] = process.argv.slice(2)
const [APP, BROWSER, PORT, FRONT, SITE] = [9333, 9446, 6880, 8443, 'https://orca.example']
const inApp = (expression) => evaluate(APP, expression)
const say = (good, what) => { console.log(`${good ? 'OK  ' : 'FAIL'} ${what}`); if (!good) process.exitCode = 1 }
const saved = path.join(process.env.RUNNER_TEMP, 'web-login-throwaway.json')
const noted = path.join(process.env.RUNNER_TEMP, 'web-login-noted.json')

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
function code(secret, step = Math.floor(Date.now() / 30_000)) {
  const bits = [...secret].map((char) => BASE32.indexOf(char).toString(2).padStart(5, '0')).join('')
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)))).update(counter).digest()
  return String((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
/** What Cloudflare adds for a visitor on https, or on plain http. */
const through = (scheme) => ({ 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-proto': scheme, 'cf-visitor': JSON.stringify({ scheme }) })
const asTunnel = (pathname, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: '127.0.0.1', port: PORT, path: pathname, headers: { host: 'orca.example', ...through('https'), ...headers } }, (reply) => {
    let body = ''
    reply.on('data', (chunk) => { body += chunk }).on('end', () => resolve({ status: reply.statusCode, body, headers: reply.headers }))
  }).on('error', reject)
})

async function turnOn() {
  const first = await inApp('await window.api.webLogin.get()')
  say(!first.enabled && !first.running && first.port === PORT && !first.hasPassword, 'off, with nothing set, on port 6880')
  say((await inApp('await window.api.webLogin.setEnabled(true)')).problem === 'incomplete', 'cannot be turned on without details')
  const password = randomBytes(18).toString('base64url')
  const steps = [
    await inApp(`await window.api.webLogin.configure({ publicUrl: '${SITE}', ownerName: 'proof', front: 'cloudflare' })`),
    await inApp(`await window.api.webLogin.setPassword('${password}')`)
  ]
  const { secret } = await inApp('await window.api.webLogin.beginAuthenticator()')
  const step = Math.floor(Date.now() / 30_000)
  steps.push(await inApp(`await window.api.webLogin.confirmAuthenticator('${code(secret, step)}')`))
  const on = await inApp('await window.api.webLogin.setEnabled(true)')
  say(steps.every(({ ok }) => ok) && on.ok && on.view.running, 'set up and turned on')
  say(on.view.secretsProtected, 'its keys are encrypted by Windows')
  writeFileSync(saved, JSON.stringify({ password, secret, step }))
}

// A stand-in for the tunnel and a browser that keeps its profile from one visit to the next.
async function visit(work, address = '/mobile-web', language = 'vi-VN') {
  const front = https.createServer({ pfx: readFileSync(pfx), passphrase: 'proof' }, (request, response) => {
    const onward = http.request({ host: '127.0.0.1', port: PORT, method: request.method, path: request.url, headers: { ...request.headers, ...through('https') } }, (reply) => {
      response.writeHead(reply.statusCode, reply.headers)
      reply.pipe(response)
    })
    onward.on('error', () => response.destroy())
    request.pipe(onward)
  })
  front.on('upgrade', (request, client, head) => {
    const app = net.connect(PORT, '127.0.0.1')
    const headers = Object.entries({ ...request.headers, ...through('https') }).map(([name, value]) => `${name}: ${value}\r\n`).join('')
    app.write(`GET ${request.url} HTTP/1.1\r\n${headers}\r\n`)
    app.write(head)
    app.pipe(client).pipe(app)
    for (const [one, other] of [[app, client], [client, app]]) one.on('error', () => other.destroy()).on('close', () => other.destroy())
  })
  await new Promise((resolve) => front.listen(FRONT, '127.0.0.1', resolve))
  const edge = await startEdge(BROWSER, path.join(process.env.RUNNER_TEMP, 'sign-in-browser'), SITE + address,
    [`--host-resolver-rules=MAP orca.example 127.0.0.1:${FRONT}`, '--ignore-certificate-errors', `--lang=${language}`, `--accept-lang=${language}`, '--window-size=420,860'])
  const inPage = (expression) => evaluate(BROWSER, expression)
  try {
    await work(inPage)
  } catch (error) {
    await screenshot(BROWSER, path.join(shots, 'failed.png')).catch(() => {})
    throw error
  } finally {
    await edge.close()
    front.closeAllConnections()
    front.close()
  }
}

async function use() {
  const { password, secret, step } = JSON.parse(readFileSync(saved, 'utf8'))
  const page = await asTunnel('/mobile-web')
  say(page.status === 200 && page.body.includes('<title>OrcaVIP</title>') && page.body.includes('apple-mobile-web-app-title" content="OrcaVIP"'), 'the page and its Home Screen name say OrcaVIP')
  const install = JSON.parse((await asTunnel('/mobile-web/app.webmanifest')).body)
  say(install.name === 'OrcaVIP' && install.short_name === 'OrcaVIP', `the install manifest says ${install.name}`)
  const worker = await asTunnel('/mobile-web/sw.js')
  say(worker.body.includes("'OrcaVIP'") && !worker.body.includes('My Orca'), 'notifications say OrcaVIP')
  say(JSON.parse((await asTunnel('/web-login/state')).body).session === null, 'a stranger is signed out')
  say((await asTunnel('/mobile-web', { host: '127.0.0.1:6880' })).status === 421, 'another host name is refused')
  say((await asTunnel('/mobile-web', { 'cf-connecting-ip': '' })).status >= 400, 'a visitor without an address is refused')
  const main = await fetch('http://127.0.0.1:6868/web-login/state')
  say(!main.headers.get('content-type')?.includes('json'), 'the sign-in is not on port 6868')

  await visit(async (inPage) => {
    const submit = (password, code) => inPage(`(() => {
      for (const [name, value] of Object.entries(${JSON.stringify({ username: 'proof', password, code })})) {
        const field = document.querySelector('input[name=' + name + ']')
        field.value = value
        field.dispatchEvent(new Event('input', { bubbles: true }))
      }
      document.querySelector('.orca-shell-panel button[type=submit]').click()
      return true
    })()`)
    const text = await until('the sign-in page', async () => (await inPage(`document.querySelector('input[name=password]') && document.body.innerText`)))
    say(/OrcaVIP/.test(text) && !/My Orca|\bOrca\b/.test(text), `the sign-in page says "${text.split('\n').find((line) => line.includes('OrcaVIP'))}"`)
    await screenshot(BROWSER, path.join(shots, 'sign-in.png'))
    // Each code works once, and the app also takes the next one, so no try reuses a code.
    const first = Math.max(step + 1, Math.floor(Date.now() / 30_000))
    await submit('wrong wrong wrong', code(secret, first))
    await until('the refusal', async () => (await inPage(`document.querySelector('.orca-shell-panel')?.innerText`))?.match(/Sai tên|Wrong/))
    say((await inApp('(await window.api.webLogin.get()).sessions')).length === 0, 'a wrong password is refused')
    await until('an unused code', () => Math.floor(Date.now() / 30_000) >= first, 40)
    await submit(password, code(secret, first + 1))
    // The app opens with its welcome questions and stays connected only once they are answered.
    await until('signing in', async () => {
      await answerWelcome(BROWSER)
      return (await inApp('(await window.api.webLogin.get()).sessions')).some(({ connected }) => connected)
    })
    say(true, 'the right details sign in, and the page is connected to the app')
    await until('the home page', () => inPage(`!document.querySelector('.orca-shell-panel') && document.body.innerText.length > 20`))
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await screenshot(BROWSER, path.join(shots, 'signed-in.png'))
  })
}

/** What an update may not change; the time of the last visit moves by itself. */
function keptState() {
  const file = path.join(process.env.APPDATA, 'orcavip/web-login.json')
  if (!existsSync(file)) return {}
  const state = JSON.parse(readFileSync(file, 'utf8'))
  return { ...state, sessions: state.sessions.map(({ lastUsedAt: _moves, ...session }) => session) }
}

function note() {
  const state = keptState()
  writeFileSync(noted, JSON.stringify(state))
  console.log(`Noted: ${state.enabled ? 'on' : 'off'}, ${state.sessions?.length ?? 0} signed in`)
}

// Names only: the values are throwaway, but this log is public.
function same() {
  const [before, now] = [JSON.parse(readFileSync(noted, 'utf8')), keptState()]
  const differs = [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((name) => JSON.stringify(before[name]) !== JSON.stringify(now[name]))
  say(differs.length === 0, `the saved sign-in is as before (${Object.keys(before).length} settings) ${differs.join(', ')}`)
}

async function comeBack() {
  const [{ id }] = JSON.parse(readFileSync(noted, 'utf8')).sessions
  await visit(async (inPage) => {
    await until('the browser being let in', async () => {
      await answerWelcome(BROWSER)
      return (await inApp('(await window.api.webLogin.get()).sessions')).some((session) => session.id === id && session.connected)
    })
    say(await until('the home page', () => inPage(`!document.querySelector('.orca-shell-panel') && document.body.innerText.length > 20`)), 'the browser that was signed in still is, without signing in again')
    await screenshot(BROWSER, path.join(shots, 'came-back.png'))
  })
}

/** The phone app in an English browser, switched to Vietnamese in its own settings. */
async function vietnamese() {
  const words = (inPage) => inPage(`document.querySelector('.orca-shell-panel, #orca-launch') ? '' : document.body.innerText`)
  await visit(async (inPage) => {
    say(await until('the language row', async () => /^Language$/m.test(await words(inPage))), 'an English browser shows the settings in English')
    await tap(BROWSER, 'Language')
    await tap(BROWSER, 'Tiếng Việt')
    say(await until('the settings in Vietnamese', async () => /^Ngôn ngữ$/m.test(await words(inPage))), 'choosing Tiếng Việt changes them at once')
    await screenshot(BROWSER, path.join(shots, 'language-chosen.png'))
    await inPage(`(location.assign('/mobile-web'), true)`)
    const home = await until('Home in Vietnamese', async () => {
      await answerWelcome(BROWSER)
      const text = await words(inPage)
      return /^Hoạt động$/m.test(text) && text
    })
    say(/^Phiên$/m.test(home) && /^Thêm$/m.test(home) && !/^(Sessions|Activity|More)$/m.test(home), 'after opening it again, Home and its tabs are in Vietnamese')
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await screenshot(BROWSER, path.join(shots, 'home-vietnamese.png'))
  }, '/mobile-web?at=%2Fappearance-settings', 'en-US')
}

/** A visitor who typed http:// gets the https address and nothing else. The sign-in over https is proved in `use`. */
async function plainHttp() {
  const secure = await asTunnel('/mobile-web')
  say(secure.status === 200, `over https the page opens (${secure.status})`)
  say(secure.body.includes('id="orca-launch"'), 'it is the phone app itself, not the old web page')
  const plain = await asTunnel('/mobile-web', through('http'))
  say(plain.status === 308 && plain.headers.location === `${SITE}/mobile-web` && plain.body === '', `over http the page is only a redirect (${plain.status} ${plain.headers.location})`)
  const ask = (method, pathname, headers) => new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: PORT, method, path: pathname, headers: { host: 'orca.example', origin: SITE, ...headers } }, (reply) => { reply.resume(); resolve(reply.statusCode) })
    request.on('upgrade', (reply, socket) => { socket.destroy(); resolve(reply.statusCode) }).on('error', reject).end()
  })
  const signIn = await ask('POST', '/web-login/sign-in', through('http'))
  say(signIn === 403, `over http signing in is refused (${signIn})`)
  const upgrade = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': randomBytes(16).toString('base64') }
  const socket = await ask('GET', '/', { ...through('http'), ...upgrade })
  say(socket === 403, `over http the socket is refused (${socket})`)
}

async function turnOff() {
  say((await inApp('(await window.api.webLogin.get()).sessions')).length === 1, 'the signed-in browser is remembered after a restart')
  const off = await inApp('await window.api.webLogin.turnOffAndSignOutAll()')
  say(off.ok && !off.view.enabled && !off.view.running && off.view.sessions.length === 0, 'turned off, everyone signed out')
}

await { on: turnOn, use, note, same, back: comeBack, http: plainHttp, vietnamese, off: turnOff }[part]()
process.exit()
