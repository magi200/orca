// The server part builds beside the installer; wait for it only when packaging needs it.
import { api, fork } from './lib.mjs'

const run = `repos/${fork}/actions/runs/${process.env.GITHUB_RUN_ID}`
const deadline = Date.now() + 75 * 60_000
while (Date.now() < deadline) {
  const server = api(`${run}/jobs?per_page=100`).jobs.find(({ name }) => name === 'server')
  if (server?.conclusion === 'success') process.exit(0)
  if (server?.conclusion) throw new Error(`The server part ended with ${server.conclusion}`)
  await new Promise((resolve) => setTimeout(resolve, 15_000))
}
throw new Error('Timed out waiting for the server part')
