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
    spoken: [...document.querySelectorAll('[data-bot-row] [aria-current="true"]')].filter(seen).map(nameOf).sort()
  }
})()`)

async function expectMarks(when, wanted, rows = 3) {
  const same = (state) => ['drawn', 'withBar', 'spoken'].every((kind) => state[kind].join() === wanted.join())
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
// A real mouse click rests on the row; its hover card would cover the picture and the next click.
const page = async (label) => { await tap(port, label); await new Promise((resolve) => setTimeout(resolve, 1000)) }

await open('Ada')
await expectMarks('Ada is open', ['Ada', 'chat of Ada'])
await open('Bea')
await expectMarks('Bea is open', ['Bea', 'chat of Bea'])
await open('Team')
await expectMarks('The group chat is open', ['Team'])
await page('Settings')
await expectMarks('Settings over the group chat', [], 0)
await page('Back to app')
await expectMarks('Back from Settings to the group chat', ['Team'])
await open('Ada')
await expectMarks('Ada after the group chat', ['Ada', 'chat of Ada'])
await page('Automations')
await expectMarks('Automations over Ada', [])
await page('Settings')
await expectMarks('Settings over Ada', [], 0)
await page('Back to app')
await open('Ada')
await expectMarks('Ada again', ['Ada', 'chat of Ada'])
process.exit(failed ? 1 : 0)
