// Tells apart the ways a run ends without finishing: a real failure, no free runner, or a person cancelling it.
import { api, fork } from './lib.mjs'

export const MAX_RUN_ATTEMPTS = 8

function unfinishedJobs(runId) {
  return [1, 2]
    .flatMap((page) => api(`repos/${fork}/actions/runs/${runId}/jobs?per_page=100&page=${page}`).jobs)
    .filter((job) => job.conclusion && !['success', 'skipped', 'neutral'].includes(job.conclusion))
}

const says = (job, pattern) =>
  api(`repos/${fork}/check-runs/${job.id}/annotations`).some(({ message }) => pattern.test(message))

export const saysNoRunner = (job) => says(job, /not acquired by Runner/i)

// GitHub drops a job it finds no free runner for within about 15 minutes.
export function lackedRunner(runId) {
  const jobs = unfinishedJobs(runId)
  // Only the Windows job fails as a knock-on, when the server part it waits for got no runner.
  if (jobs.some((job) => job.conclusion !== 'cancelled' && job.name !== 'windows')) return false
  return jobs.some(saysNoRunner)
}

export function cancelledByHand(runId) {
  const jobs = unfinishedJobs(runId)
  return jobs.every((job) => job.conclusion === 'cancelled') &&
    !jobs.some((job) => says(job, /not acquired by Runner|maximum execution time/i))
}
