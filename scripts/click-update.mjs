// The published update as a person meets it: waits for the offer, then clicks only what is on the screen.
// Usage: click-update.mjs offer|quiet|install <expected version> <folder for pictures> [start in ms]
import path from 'node:path'
import { evaluate, screenshot, tap, until } from './devtools.mjs'

const [part, expected, shots] = process.argv.slice(2)
const port = 9333
const picture = (name) => screenshot(port, path.join(shots, `${expected}-${name}.png`)).catch(() => {})
const status = () => evaluate(port, 'await window.api.updater.getStatus()')
const card = () => evaluate(port, `document.querySelector('.notification-card-stack')?.innerText.replace(/\\s*\\n+\\s*/g, ' | ') ?? ''`)

const offered = async () => {
  const now = await status()
  if (now.state === 'error') throw new Error(JSON.stringify(now))
  if (now.state !== 'available') return false
  if (now.version !== expected) throw new Error(`Offered ${now.version}, expected ${expected}`)
  return true
}

if (part === 'offer') {
  const start = Number(process.argv[5])
  await until('An offer nobody asked for', offered, 180)
  console.log('Automatic check:', (await status()).version)
  console.log(`OK   Offered ${expected} by itself, ${Math.round((Date.now() - start) / 1000)} s after the start`)
  // The app rail replaces the sidebar Help button. Use the layout that exposes it.
  await evaluate(port, '(await window.api.settings.set({ experimentalAppRail: false }), true)')
  await evaluate(port, `(await window.api.onboarding.update({ closedAt: Date.now(), outcome: 'dismissed' }), setTimeout(() => location.reload(), 200), true)`)
  console.log('Card:', await until('The card', async () => (await card()).includes('Update') && card(), 60))
  await picture('1-offer')
}

if (part === 'quiet') {
  const end = Date.now() + 60_000
  let last
  while (Date.now() < end) {
    last = await status().catch((error) => ({ state: error.message }))
    if (last.state === 'available') break
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  console.log(`One minute after starting it again: ${last.state}`)
}

if (part === 'install') {
  await evaluate(port, `(() => {
    window.checkEvents = []
    window.api.updater.onStatus(({ state, version, userInitiated, messageCode }) =>
      window.checkEvents.push({ state, version, userInitiated, messageCode }))
    return true
  })()`)
  try {
    await tap(port, 'Help')
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await picture('2-menu')
    await tap(port, 'Check for Updates')
    await until('The offer after asking', offered, 60)
    await until('Help started a manual check', () => evaluate(port,
      "window.checkEvents.some(e => e.state === 'checking' && e.userInitiated)"), 5)
    console.log('OK   Offered after Help > Check for Updates')
  } finally {
    console.log('Help check:', await evaluate(port, 'window.checkEvents'))
    await picture('2-result')
  }
  await until('The card', async () => (await card()).includes('Update'), 60)
  console.log('Card:', await card())
  await picture('3-card')
  await tap(port, 'Update')
  console.log('Clicked "Update"; nothing is clicked after this')
  let seen = ''
  const deadline = Date.now() + 10 * 60_000
  for (let failures = 0; failures < 5 && Date.now() < deadline;) {
    try {
      const text = (await card()).replace(/\d+%/, 'N%')
      if (text !== seen) {
        console.log('Card:', (seen = text))
        await picture(`4-${text.slice(0, 20).replace(/\W+/g, '-')}`)
      }
      failures = 0
    } catch (error) {
      if (failures === 0) console.log(`${new Date().toISOString()} no answer: ${error.cause?.code ?? error.message}`)
      failures += 1
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  if (Date.now() >= deadline) throw new Error('OrcaVIP never closed to install')
  console.log('OrcaVIP no longer answers')
}
