// The mark on the open bot in the sidebar, seen in the installed app: exactly the open bot or group, and nothing
// while another page covers it. Bots Ada and Bea and the group Team must exist.
import path from 'node:path'
import { evaluate, press, screenshot, tap, until } from './devtools.mjs'

const [port, shots] = process.argv.slice(2)
let failed = false
let picture = 0

// Drawn as current and said to a screen reader, each as the row's name.
const read = () => evaluate(port, `(() => {
  const seen = (element) => element.checkVisibility() && element.getBoundingClientRect().width > 0
  const nameOf = (element) => element.closest('[data-bot-sidebar-chat]')
    ? 'chat of ' + rowName(element) : rowName(element)
  const rowName = (element) => ['Ada', 'Bea', 'Team'].find((name) =>
    element.closest('[data-bot-row]')?.querySelector('[data-worktree-title-inline-rename]')?.textContent.includes(name)) ?? 'another row'
  const bar = (element) => getComputedStyle(element, '::before')
  return {
    rows: [...document.querySelectorAll('[data-bot-row]')].filter(seen).map(rowName).sort(),
    drawn: [...document.querySelectorAll('[data-bot-current-row]')].filter(seen).map(nameOf).sort(),
    withBar: [...document.querySelectorAll('[data-bot-current-row]')].filter(seen)
      .filter((element) => bar(element).opacity === '1' && parseFloat(bar(element).width) >= 2).map(nameOf).sort(),
    // The list's own highlight, from before the mark: only a bot's or a group's row has it.
    lit: [...document.querySelectorAll('[data-bot-row] [data-worktree-card-active="primary"], [data-bot-row] [data-worktree-card-selected="true"]')].filter(seen).map(nameOf).sort(),
    spoken: [...document.querySelectorAll('[data-bot-row] [aria-current="true"]')].filter(seen).map(nameOf).sort()
  }
})()`)

async function expectMarks(when, wanted, rows = 3) {
  const same = (state) => ['drawn', 'withBar', 'spoken'].every((kind) => state[kind].join() === wanted.join()) &&
    state.lit.join() === wanted.filter((name) => !name.startsWith('chat of')).join()
  let state
  await until(when, async () => same(state = await read()), 20).catch(() => {})
  // It must stay so: a slower answer may still move it.
  await new Promise((resolve) => setTimeout(resolve, 1500))
  state = await read()
  const good = same(state) && state.rows.length >= rows
  if (!good) failed = true
  console.log(`${good ? 'OK  ' : 'FAIL'} ${when}: ${wanted.join(' and ') || 'nothing'} marked${good ? '' : ` expected, got ${JSON.stringify(state)}`}`)
  await screenshot(port, path.join(shots, `${++picture}-${when.replace(/[^a-z]+/gi, '-')}.png`))
}

const row = async (name) => {
  const id = await until(`the row of ${name}`, () => evaluate(port, `[...document.querySelectorAll('[data-bot-row]')]
    .find((row) => row.querySelector('[data-worktree-title-inline-rename]')?.textContent.includes(${JSON.stringify(name)}))?.getAttribute('data-bot-row')`), 30)
  return `[data-bot-row=${JSON.stringify(id)}] [data-worktree-title-inline-rename]`
}
const open = async (name) => press(port, await row(name))
const shows = (text) => evaluate(port, `[...document.querySelectorAll('body *')].some((element) =>
  [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim() === ${JSON.stringify(text)}) && element.checkVisibility())`)
const settle = () => new Promise((resolve) => setTimeout(resolve, 1000))
/** Without the page itself on the screen, "nothing is marked" would say nothing. */
async function settings() {
  await tap(port, 'Settings')
  await settle()
  // The gear opens a menu first.
  if (!await shows('Back to app')) {
    await until('Settings in the menu', () => evaluate(port, `(() => {
      const item = [...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent.trim().startsWith('Settings'))
      item?.setAttribute('data-proof-settings', '')
      return Boolean(item)
    })()`), 10)
    await press(port, '[data-proof-settings]')
  }
  await until('the Settings page', () => shows('Back to app'), 20)
}
async function automations() {
  await tap(port, 'Automations')
  await until('the Automations page', () => evaluate(port, `[...document.querySelectorAll('h2')].some((element) => element.checkVisibility() && /automation/i.test(element.textContent))`), 20)
}
const back = async () => { await tap(port, 'Back to app'); await settle() }

process.on('uncaughtException', async (error) => {
  console.log(`FAIL ${error.message}`)
  await screenshot(port, path.join(shots, 'stopped-here.png')).catch(() => {})
  process.exit(1)
})

await open('Ada')
await expectMarks('Ada is open', ['Ada', 'chat of Ada'])
await open('Bea')
await expectMarks('Bea is open', ['Bea', 'chat of Bea'])
await open('Team')
await expectMarks('The group chat is open', ['Team'])
await settings()
await expectMarks('Settings over the group chat', [], 0)
await back()
await expectMarks('Back from Settings to the group chat', ['Team'])
await open('Ada')
await expectMarks('Ada after the group chat', ['Ada', 'chat of Ada'])
// With the rail, every other page hides the list. Without it, as in profiles from before the rail, Automations keeps it.
await evaluate(port, '(await window.api.settings.set({ experimentalAppRail: false }), setTimeout(() => location.reload(), 200), true)')
await new Promise((resolve) => setTimeout(resolve, 8000))
await open('Ada')
await expectMarks('Ada without the rail', ['Ada', 'chat of Ada'])
await automations()
await expectMarks('Automations beside the list', [])
await open('Bea')
await expectMarks('Bea after Automations', ['Bea', 'chat of Bea'])
await settings()
await expectMarks('Settings over Bea', [], 0)
await back()
await expectMarks('Back from Settings to Bea', ['Bea', 'chat of Bea'])
process.exit(failed ? 1 : 0)
