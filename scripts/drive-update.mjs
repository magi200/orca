// Presses the app's own update buttons through its debugging port.
const [expected] = process.argv.slice(2)
const deadline = Date.now() + 12 * 60_000
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function evaluate(expression) {
  const targets = await (await fetch('http://127.0.0.1:9333/json')).json()
  for (const target of targets.filter(({ type }) => type === 'page')) {
    const socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
    const reply = await new Promise((resolve, reject) => {
      socket.onmessage = ({ data }) => { const message = JSON.parse(data); if (message.id === 1) resolve(message) }
      setTimeout(() => reject(new Error('no reply')), 60_000)
      socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => window.api?.updater ? (${expression}) : '__none')()`, awaitPromise: true, returnByValue: true } }))
    })
    socket.close()
    if (reply.result?.exceptionDetails) throw new Error(JSON.stringify(reply.result.exceptionDetails))
    if (reply.result?.result?.value !== '__none') return reply.result?.result?.value
  }
  throw new Error('No Orca window yet')
}

async function until(state) {
  let seen = ''
  while (Date.now() < deadline) {
    const status = await evaluate('await window.api.updater.getStatus()').catch((error) => ({ state: `(${error.message})` }))
    const line = JSON.stringify({ ...status, changelog: undefined })
    if (line !== seen) console.log((seen = line))
    if (status.state === state) {
      if (status.version !== expected) throw new Error(`Offered ${status.version}, expected ${expected}`)
      return
    }
    if (status.state === 'error') throw new Error(line)
    await sleep(2000)
  }
  throw new Error(`Never reached "${state}"`)
}

let started = false
while (!started && Date.now() < deadline) {
  started = await evaluate('(void window.api.updater.check(), true)').catch(() => false)
  if (!started) await sleep(2000)
}
console.log('Running', await evaluate('await window.api.updater.getVersion()'))
await until('available')
await evaluate('(void window.api.updater.download(), true)')
await until('downloaded')
await evaluate('(setTimeout(() => window.api.updater.quitAndInstall(), 200), true)')
console.log('Asked the app to install and restart')
