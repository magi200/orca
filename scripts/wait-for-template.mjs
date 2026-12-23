// The server template builds beside the installer; wait for it only when packaging needs it.
import { api, fork } from './lib.mjs'

const run = `repos/${fork}/actions/runs/${process.env.GITHUB_RUN_ID}`
const deadline = Date.now() + 60 * 60_000
while (Date.now() < deadline) {
  const jobs = [1, 2].flatMap((page) => api(`${run}/jobs?per_page=100&page=${page}`).jobs)
    .filter((job) => job.name.startsWith('template / '))
  const failed = jobs.find((job) => job.status === 'completed' && !['success', 'skipped'].includes(job.conclusion))
  if (failed) throw new Error(`Server template failed: ${failed.name}`)
  if (jobs.length && jobs.every((job) => job.status === 'completed') &&
    api(`${run}/artifacts?name=orcad-template`).artifacts.length) process.exit(0)
  await new Promise((resolve) => setTimeout(resolve, 20_000))
}
throw new Error('Timed out waiting for the server template')
