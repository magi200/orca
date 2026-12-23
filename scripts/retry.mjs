import { fork, run } from './lib.mjs'
import { lackedRunner, MAX_RUN_ATTEMPTS } from './capacity.mjs'

const { RUN_ID: id, RUN_ATTEMPT: attempt } = process.env
if (Number(attempt) >= MAX_RUN_ATTEMPTS || !lackedRunner(id)) {
  console.log('Nothing to retry')
} else {
  run('gh', ['run', 'rerun', id, '--failed', '--repo', fork])
  console.log(`Run ${id}: attempt ${Number(attempt) + 1} started for the jobs that did not finish`)
}
