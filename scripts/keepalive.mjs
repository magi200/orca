// GitHub stops schedules in a public repository after 60 days without activity; commit well before that.
import { api, fork, run } from './lib.mjs'

const MAX_QUIET_DAYS = 20
const branch = process.env.GITHUB_REF_NAME
const [last] = api(`repos/${fork}/commits?sha=${branch}&per_page=1`)
const days = (Date.now() - Date.parse(last.commit.committer.date)) / 86_400_000
console.log(`Last commit on ${branch}: ${days.toFixed(1)} days ago`)
if (days > MAX_QUIET_DAYS || process.env.FORCE_HEARTBEAT === 'true') {
  const content = Buffer.from(`${new Date().toISOString()}\n`).toString('base64')
  const existing = api(`repos/${fork}/contents/state?ref=${branch}`).find((file) => file.name === 'heartbeat')
  run('gh', ['api', '-X', 'PUT', `repos/${fork}/contents/state/heartbeat`,
    '-f', 'message=chore: keep the schedule alive', '-f', `content=${content}`, '-f', `branch=${branch}`,
    ...(existing ? ['-f', `sha=${existing.sha}`] : [])])
  console.log('Heartbeat committed')
}
run('gh', ['api', '-X', 'PUT', `repos/${fork}/actions/workflows/sync.yml/enable`])
