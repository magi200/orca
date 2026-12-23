// The one open issue that says updates have stopped: created once, edited while broken, closed when healthy.
import { api, fork, run } from './lib.mjs'

export const TITLE = 'Automatic updates have stopped'
const LABEL = 'sync-signal'
const MARKER = /<!-- signal (\{.*?\}) -->/

export function readSignal() {
  const [issue] = api(`repos/${fork}/issues?state=open&labels=${LABEL}&per_page=1`)
  if (!issue) return null
  const marker = MARKER.exec(issue.body ?? '')
  return { number: issue.number, ...(marker ? JSON.parse(marker[1]) : {}) }
}

export function raiseSignal(state, text) {
  const existing = readSignal()
  const body = `${text}\n\n<!-- signal ${JSON.stringify(state)} -->`
  if (existing) {
    run('gh', ['api', '-X', 'PATCH', `repos/${fork}/issues/${existing.number}`, '-f', `body=${body}`])
    return existing.number
  }
  run('gh', ['label', 'create', LABEL, '--repo', fork, '--color', 'B60205', '--force'])
  const issue = api(
    `repos/${fork}/issues`,
    '-f', `title=${TITLE}`, '-f', `body=${body}`, '-f', `labels[]=${LABEL}`,
    '-f', `assignees[]=${fork.split('/')[0]}`
  )
  return issue.number
}

export function clearSignal(text) {
  const existing = readSignal()
  if (!existing) return
  run('gh', ['issue', 'close', String(existing.number), '--repo', fork, '--comment', text])
}
