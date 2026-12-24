// The issues about this automation. Each has one title for good, is edited while its problem lasts, and then closed.
import { api, fork, run } from './lib.mjs'

// A watcher on the owner's PC looks for this title.
export const STOPPED = { title: 'Automatic updates have stopped', label: 'sync-signal' }
export const NOTICE = { title: 'Updates work; something small needs a look', label: 'sync-notice' }
export const FORECAST = { title: 'Patches will conflict with the next Orca release', label: 'patch-forecast' }
const MARKER = /<!-- signal (\{.*?\}) -->/

export function readSignal({ label }) {
  const [issue] = api(`repos/${fork}/issues?state=open&labels=${label}&per_page=1`)
  if (!issue) return null
  const marker = MARKER.exec(issue.body ?? '')
  return { number: issue.number, ...(marker ? JSON.parse(marker[1]) : {}) }
}

export function raiseSignal(kind, state, text) {
  const existing = readSignal(kind)
  const body = `${text}\n\n<!-- signal ${JSON.stringify(state)} -->`
  if (existing) {
    run('gh', ['api', '-X', 'PATCH', `repos/${fork}/issues/${existing.number}`, '-f', `title=${kind.title}`, '-f', `body=${body}`])
    return existing.number
  }
  run('gh', ['label', 'create', kind.label, '--repo', fork, '--color', kind === STOPPED ? 'B60205' : 'FBCA04', '--force'])
  const issue = api(
    `repos/${fork}/issues`,
    '-f', `title=${kind.title}`, '-f', `body=${body}`, '-f', `labels[]=${kind.label}`,
    '-f', `assignees[]=${fork.split('/')[0]}`
  )
  return issue.number
}

export function clearSignal(kind, text) {
  const existing = readSignal(kind)
  if (!existing) return
  run('gh', ['issue', 'close', String(existing.number), '--repo', fork, '--comment', text])
}
