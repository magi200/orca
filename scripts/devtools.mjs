// Runs an expression in the first page that can answer it, through an app's debugging port.
import { spawn } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export async function evaluate(port, expression) {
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
