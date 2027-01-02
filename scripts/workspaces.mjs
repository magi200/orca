// Two workspaces of one project in official Orca's folder, one made by each app: which of them OrcaVIP lists,
// suggests and deletes. Before the update both were suggested; after it only OrcaVIP's own may be.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { evaluate, until } from './devtools.mjs'

const [mode, project, own, official, notes] = process.argv.slice(2)
const OLD_FOLDER = path.join(homedir(), 'orca', 'workspaces')
const app = (expression) => evaluate(9333, expression)
const same = (left, right) => path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase()
let failed = 0
function check(good, text) {
  console.log(`${good ? 'OK  ' : 'FAIL'} ${text}`)
  if (!good) failed += 1
}

/** Everything of a workspace that deleting or emptying it would touch. Git may refresh its index at any time. */
function filesOf(workspace) {
  const admin = readFileSync(path.join(workspace, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim()
  return Object.fromEntries([workspace, admin].flatMap((root) =>
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name !== 'index')
      .map((entry) => path.join(entry.parentPath, entry.name))
      .sort()
      .map((file) => [file, createHash('sha256').update(readFileSync(file)).digest('hex')])))
}

const repo = (await app('await window.api.repos.list()')).find((entry) => same(entry.path, project))
const listed = async () => (await app(`await window.api.worktrees.listDetected({ repoId: ${JSON.stringify(repo.id)} })`)).worktrees
const named = (rows) => [[own, 'its own'], [official, "official Orca's"]]
  .filter(([folder]) => rows.some((row) => same(row.path, folder))).map(([, name]) => name).join(' and ') || 'neither'
const suggested = async (scope) => {
  const { candidates, errors } = await app(`await window.api.workspaceCleanup.scan(${JSON.stringify(scope)})`)
  if (errors.length) throw new Error(`Cleanup: ${JSON.stringify(errors)}`)
  return named(candidates)
}

if (mode === 'before') {
  // Fresh profiles show threads only. Exercise the workspace cards and their menus across the upgrade.
  const view = await app('(await window.api.settings.get()).unifiedSidebarView')
  await app(`(await window.api.settings.set({ unifiedSidebarView: ${JSON.stringify({ ...view, workspaces: true, showProjectsSection: true })} }), true)`)
  await app(`(await window.api.settings.set({ workspaceDir: ${JSON.stringify(OLD_FOLDER)} }), true)`)
  await app(`(await window.api.repos.update({ repoId: ${JSON.stringify(repo.id)}, updates: { externalWorktreeVisibility: 'show' } }), true)`)
  const { workspaceDir } = await app('await window.api.settings.get()')
  check(same(workspaceDir, OLD_FOLDER), `The saved workspace folder is the old default (${workspaceDir})`)
  const inside = (folder, parent) => path.resolve(folder).toLowerCase().startsWith(parent.toLowerCase() + path.sep)
  check(inside(official, OLD_FOLDER), `${official} is in it`)
  check(named(await listed()) === "its own and official Orca's", 'OrcaVIP sees both workspaces')
  // Tells whether the checks after the update can fail at all: revision 1 suggests both and works in the old folder,
  // later versions suggest only their own and have a folder of their own.
  const now = await suggested({ includeAllWorkspaces: true })
  const expected = now === 'its own' ? path.join(homedir(), 'orcavip', 'workspaces') : OLD_FOLDER
  console.log(`     This version suggests for cleanup: ${now}`)
  check(inside(own, expected), `${own} is in ${expected}`)
  writeFileSync(notes, JSON.stringify(filesOf(official)))
}

if (mode === 'after') {
  check(await app('(await window.api.settings.get()).unifiedSidebarView?.workspaces === true'), 'The workspace view stays enabled after upgrading')
  const unchanged = () => existsSync(path.join(official, '.git')) && JSON.stringify(filesOf(official)) === readFileSync(notes, 'utf8')
  const { workspaceDir } = await app('await window.api.settings.get()')
  check(same(workspaceDir, path.join(homedir(), 'orcavip', 'workspaces')), `New workspaces go to its own folder (${workspaceDir})`)
  const parent = await app('await window.api.repos.getDefaultCreateProjectParent()')
  check(same(parent, path.join(homedir(), 'orcavip', 'projects')), `New projects go to its own folder (${parent})`)
  const rows = await listed()
  check(named(rows) === "its own and official Orca's", `OrcaVIP still sees both workspaces (${named(rows)})`)
  check(unchanged(), "Official Orca's workspace is as before")

  const idOf = (folder) => rows.find((row) => same(row.path, folder)).id
  const all = await suggested({ includeAllWorkspaces: true })
  check(all === 'its own', `Cleanup lists only its own (${all})`)
  const asked = await suggested({ worktreeIds: [idOf(own), idOf(official)] })
  check(asked === 'its own', `Cleanup, asked about both, answers only for its own (${asked})`)
  const space = await app('await window.api.workspaceSpace.analyze()')
  const sizes = (space.analysis ?? space).worktrees
  const deletable = named(sizes.filter(({ canDelete }) => canDelete))
  check(deletable === 'its own', `The disk space list can delete only its own (${deletable})`)

  for (const [folder, name, offered] of [[own, 'its own', true], [official, "official Orca's", false]]) {
    const row = JSON.stringify(`[data-worktree-id=${JSON.stringify(idOf(folder))}] [data-worktree-context-menu-scope]`)
    const items = await until(`the menu of ${name}`, () => app(`(async () => {
      const row = document.querySelector(${row})
      if (!row) return null
      const { x, y } = row.getBoundingClientRect()
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x + 20, clientY: y + 10 }))
      await new Promise((resolve) => setTimeout(resolve, 1000))
      const items = [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].map((item) => item.textContent.trim())
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 500))
      return items.length ? items : null
    })()`), 30)
    check(items.some((item) => item.startsWith('Delete')) === offered, `The menu of ${name} ${offered ? 'has' : 'does not have'} Delete (${items.length} items)`)
  }

  const refusal = await app(`await window.api.worktrees.remove({ worktreeId: ${JSON.stringify(idOf(official))}, force: true }).then((reply) => JSON.stringify(reply), (error) => error.message)`)
  check(/left it in place/.test(refusal), `Deleting official Orca's from the window is refused (${refusal})`)
  check(unchanged(), "Official Orca's workspace is still as before")
}

if (mode === 'swapped') {
  const all = await suggested({ includeAllWorkspaces: true })
  check(all === 'neither', `Cleanup does not list a checkout that replaced one of its own (${all})`)
}

// What the window itself does: refused as long as nobody was asked, and after its question the workspace goes.
if (mode === 'chosen') {
  const row = await until('the workspace in the list', async () => (await listed()).find((entry) => same(entry.path, own)), 30)
  const refusal = await app(`await window.api.worktrees.remove({ worktreeId: ${JSON.stringify(row.id)}, force: true }).then((reply) => JSON.stringify(reply), (error) => error.message)`)
  check(/Only a person can delete it/.test(refusal) && existsSync(path.join(own, 'secret.env')), `Without the question the window may not delete it either (${refusal})`)
  // The first-run welcome covers the window and is a dialog too.
  await app(`(await window.api.onboarding.update({ closedAt: Date.now(), outcome: 'dismissed' }), window.beforeReload = true, setTimeout(() => location.reload(), 200), true)`)
  await until('the window without its welcome', () => app(`!window.beforeReload && document.querySelector('[data-worktree-id]') !== null && !document.body.textContent.includes('Welcome to OrcaVIP')`), 60)
  const item = JSON.stringify(`[data-worktree-id=${JSON.stringify(row.id)}] [data-worktree-context-menu-scope]`)
  await until('its Delete', () => app(`(async () => {
    const row = document.querySelector(${item})
    if (!row) return null
    row.scrollIntoView({ block: 'center' })
    const { x, y } = row.getBoundingClientRect()
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: x + 20, clientY: y + 10 }))
    await new Promise((resolve) => setTimeout(resolve, 1000))
    const entry = [...document.querySelectorAll('[role="menu"] [role^="menuitem"]')].find((found) => found.textContent.trim().startsWith('Delete'))
    entry?.click()
    return Boolean(entry)
  })()`), 60)
  const dialog = `[...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].find((found) => [...found.querySelectorAll('button')].some((button) => button.textContent.trim().startsWith('Delete')))`
  // Confirm only after the change scan shows both files a person is about to lose.
  const question = await until('the question with both files and an enabled Delete button', () => app(`(() => {
    const prompt = ${dialog}
    const text = prompt?.textContent
    const ready = prompt && [...prompt.querySelectorAll('button')].some((button) => !button.disabled && button.textContent.trim().startsWith('Delete'))
    return ready && text.includes('uncommitted.txt') && text.includes('secret.env') && text
  })()`), 20)
  check(question.includes('OrcaVIP did not make this workspace. Official Orca may still be using it.'), `The question says whose it may be (${question.slice(0, 220)})`)
  check(existsSync(path.join(own, 'secret.env')), 'Nothing is deleted while it asks')
  await app(`([...${dialog}.querySelectorAll('button')].find((button) => button.textContent.trim().startsWith('Delete')).click(), true)`)
  check(await until('the workspace to go', () => !existsSync(path.join(own, 'secret.env')), 60), 'After a person confirmed, it is deleted')
}

if (mode === 'unchanged') check(existsSync(official) && JSON.stringify(filesOf(official)) === readFileSync(notes, 'utf8'), "Official Orca's workspace is as before the update")
process.exitCode = failed ? 1 : 0
