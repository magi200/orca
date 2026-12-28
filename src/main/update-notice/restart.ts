import type { ServerResponse } from 'node:http'

const waiting = new Set<ServerResponse>()
let installing = false

export function publishRestart(next: boolean): void {
  installing = next
  if (next) {
    for (const response of waiting) {
      response.end('updating')
    }
    waiting.clear()
  }
}

export function watchRestart(response: ServerResponse): void {
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Content-Type', 'text/plain')
  if (installing) {
    response.end('updating')
    return
  }
  waiting.add(response)
  const timer = setTimeout(() => {
    waiting.delete(response)
    response.end('ready')
  }, 7000)
  response.once('close', () => {
    clearTimeout(timer)
    waiting.delete(response)
  })
}
