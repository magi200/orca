import { apiOrNull, config, fork, run } from './lib.mjs'
import { lackedRunner, MAX_RUN_ATTEMPTS } from './capacity.mjs'

const { RUN_ID: id, RUN_ATTEMPT: attempt } = process.env
const newest = (repo) => apiOrNull(`repos/${repo}/releases/latest`)?.tag_name
if (newest(fork) === newest(config.upstream)) {
  console.log('The newest version is already published')
} else if (Number(attempt) >= MAX_RUN_ATTEMPTS || !lackedRunner(id)) {
  console.log('Nothing to retry')
} else {
  run('gh', ['run', 'rerun', id, '--failed', '--repo', fork])
  console.log(`Run ${id}: attempt ${Number(attempt) + 1} started for the jobs that did not finish`)
}
