// Runs an expression in the first page that can answer it, through an app's debugging port.
import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export async function evaluate(port, expression) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(10_000) })).json()
  let last = new Error('no page yet')
  // Orca can have more than one window; only its main one answers.
  for (const target of targets.filter(({ type, url }) => type === 'page' && !url.startsWith('devtools:'))) {
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    try {
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('no debugger')) })
      const reply = await new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error('no reply')), 30_000).unref()
        socket.onclose = () => reject(new Error('the app closed'))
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

/** Clicks what shows (or, for an icon, is named) exactly this text, as a finger would: the page sees a real pointer. */
export async function tap(port, text, seconds = 20) {
  const spot = await until(`"${text}" on the page`, () => evaluate(port, `(() => {
    const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const found = [...document.querySelectorAll(${JSON.stringify(`[aria-label=${JSON.stringify(text)}]`)})]
    while (words.nextNode()) if (words.currentNode.data.trim() === ${JSON.stringify(text)}) found.push(words.currentNode.parentElement)
    const before = window.lastSpots ?? []
    window.lastSpots = []
    for (const element of found.reverse()) {
      const { left, right, top: upper, bottom } = element.getBoundingClientRect()
      if (left < 0 || right > innerWidth) continue
      // Scrolling what is in view already keeps a sheet moving.
      if (upper < 0 || bottom > innerHeight) element.scrollIntoView({ block: 'center' })
      const { x, y, width, height } = element.getBoundingClientRect()
      const at = { x: x + width / 2, y: y + height / 2 }
      // Sheets and pages slide in; a tap counts only once the thing holds still.
      const still = before.includes(JSON.stringify(at))
      window.lastSpots.push(JSON.stringify(at))
      const top = document.elementFromPoint(at.x, at.y)
      if (still && width && top && (top.contains(element) || element.contains(top))) return at
    }
  })()`), seconds)
  await pressAt(port, spot)
}

/** A real press on the middle of the last visible thing a selector finds. */
export async function press(port, selector, seconds = 20) {
  const spot = await until(`${selector} on the page`, () => evaluate(port, `(() => {
    for (const element of [...document.querySelectorAll(${JSON.stringify(selector)})].reverse()) {
      element.scrollIntoView({ block: 'center' })
      const { x, y, width, height } = element.getBoundingClientRect()
      const at = { x: x + width / 2, y: y + height / 2 }
      const still = window.lastPress === JSON.stringify(at)
      window.lastPress = JSON.stringify(at)
      const top = document.elementFromPoint(at.x, at.y)
      if (still && width && top && (top.contains(element) || element.contains(top))) return at
    }
  })()`), seconds)
  await pressAt(port, spot)
}

async function pressAt(port, spot) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const page = targets.find(({ type }) => type === 'page').webSocketDebuggerUrl
  for (const type of ['mousePressed', 'mouseReleased']) {
    await command(page, 'Input.dispatchMouseEvent', { ...spot, type, button: 'left', clickCount: 1 })
  }
}

/** The phone app asks two things when it first opens, and connects to nothing until they are answered. */
export async function answerWelcome(port) {
  // Both pages are there side by side; only the one on the screen can be answered.
  const answer = await evaluate(port, `['Keep terminal', 'Giữ terminal', 'Not now', 'Để sau'].find((label) =>
    [...document.querySelectorAll('body *')].some((element) => {
      if (element.childElementCount || element.textContent.trim() !== label) return false
      const { x, y, width, height } = element.getBoundingClientRect()
      const top = document.elementFromPoint(x + width / 2, y + height / 2)
      return top !== null && (top.contains(element) || element.contains(top))
    }))`)
  // One just answered may still be sliding away; the caller looks again.
  if (answer) await tap(port, answer, 3).catch(() => {})
}

export async function until(what, probe, seconds = 60) {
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
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`${what}: gave up after ${seconds} s (${last})`)
}

/** Opens an address with a script that runs before the page's own, until `stop` is called. */
export async function openWith(port, script, url) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const socket = new WebSocket(targets.find(({ type }) => type === 'page').webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('no debugger')) })
  let id = 0
  for (const [method, params] of [['Page.enable', {}], ['Page.addScriptToEvaluateOnNewDocument', { source: script }], ['Page.navigate', { url }]]) {
    const own = ++id
    const answered = new Promise((resolve, reject) => {
      setTimeout(() => reject(new Error(`${method}: no reply`)), 15_000).unref()
      socket.onmessage = ({ data }) => { const reply = JSON.parse(data); if (reply.id === own) resolve(reply) }
    })
    socket.send(JSON.stringify({ id: own, method, params }))
    const { error } = await answered
    if (error) throw new Error(`${method}: ${error.message}`)
  }
  return () => socket.close()
}

async function command(webSocketUrl, method, params = {}) {
  const socket = new WebSocket(webSocketUrl)
  try {
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('no debugger')) })
    return await new Promise((resolve, reject) => {
      setTimeout(() => reject(new Error('no reply')), 15_000).unref()
      socket.onclose = () => resolve(null)
      socket.onmessage = ({ data }) => resolve(JSON.parse(data).result)
      socket.send(JSON.stringify({ id: 1, method, params }))
    })
  } finally {
    socket.close()
  }
}

export async function screenshot(port, file) {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const { data } = await command(targets.find(({ type }) => type === 'page').webSocketDebuggerUrl, 'Page.captureScreenshot')
  writeFileSync(file, Buffer.from(data, 'base64'))
}

/** Closing it properly makes it save its profile. */
export async function startEdge(port, profile, url, flags = []) {
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .map((root) => path.join(root, 'Microsoft/Edge/Application/msedge.exe')).find(existsSync)
  if (!edge) throw new Error('This runner has no Edge')
  const browser = spawn(edge, ['--headless=new', '--no-first-run', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, ...flags, url], { stdio: 'ignore' })
  const version = await until('Edge', async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).json())
  return {
    async close() {
      const gone = new Promise((resolve) => browser.once('exit', resolve))
      await command(version.webSocketDebuggerUrl, 'Browser.close').catch(() => {})
      await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, 10_000))])
      browser.kill()
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await evaluate(process.argv[2], process.argv[3])))
}
