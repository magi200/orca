// Runs an expression in the first page that can answer it, through an app's debugging port.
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

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(await evaluate(process.argv[2], process.argv[3])))
}
