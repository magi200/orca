// Pairs a browser that keeps its profile, or checks that the same profile still signs in without pairing again.
import { readFileSync, writeFileSync } from 'node:fs'
import { answerWelcome, evaluate, startEdge, until } from './devtools.mjs'

const [mode, profile] = process.argv.slice(2)
const ORIGIN = 'http://127.0.0.1:6868/mobile-web'
const KEY = `JSON.parse(localStorage.getItem('orca.mobileWeb.pairing') ?? 'null')?.deviceToken`
const devices = () => evaluate(9333, '(await window.api.mobile.listDevices()).devices.map(({ deviceId, lastSeenAt }) => ({ deviceId, lastSeenAt }))')
const kept = `${profile}.json`

// The code goes into the browser only; never print it, this log is public.
const hash = mode === 'pair'
  ? await until('pairing code', () => evaluate(9333,
      `await window.api.mobile.getPairingQR({ address: 'ws://127.0.0.1:6868', connectionMode: 'local-only', rotate: true }).then((offer) => '#pairing=' + encodeURIComponent(offer.pairingUrl))`))
  : ''
const started = Date.now()
const edge = await startEdge(9445, profile, ORIGIN + hash)
try {
  if (mode === 'pair') {
    const key = await until('pairing', () => evaluate(9445, KEY))
    const device = await until('signed-in device', async () => (await devices()).find(({ lastSeenAt }) => lastSeenAt >= started))
    writeFileSync(kept, JSON.stringify({ key, deviceId: device.deviceId }))
  } else {
    const before = JSON.parse(readFileSync(kept, 'utf8'))
    if ((await until('the saved key', () => evaluate(9445, KEY))) !== before.key) throw new Error('The browser has another key')
    await until('the same device signing in', async () => {
      await answerWelcome(9445)
      return (await devices()).some(({ deviceId, lastSeenAt }) => deviceId === before.deviceId && lastSeenAt >= started)
    })
  }
  console.log(`OK: ${mode}`)
} finally {
  await edge.close()
}
