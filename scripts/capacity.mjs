// GitHub drops a job it finds no free runner for within about 15 minutes; Mac runners hit this most.
import { api, fork } from './lib.mjs'

export const MAX_RUN_ATTEMPTS = 6

export function lackedRunner(runId) {
  const pages = [1, 2].flatMap((page) => api(`repos/${fork}/actions/runs/${runId}/jobs?per_page=100&page=${page}`).jobs)
  // Only the Windows job fails as a knock-on, when the server template it waits for got no runner.
  if (pages.some((job) => job.conclusion === 'failure' && job.name !== 'windows')) return false
  return pages
    .filter((job) => job.conclusion === 'cancelled' || job.conclusion === 'failure')
    .some((job) => api(`repos/${fork}/check-runs/${job.id}/annotations`)
      .some(({ message }) => /not acquired by Runner/i.test(message)))
}
