// Starts upstream's server lanes, waits until every one that needs no Mac has passed, and stops the rest.
import { api, fork, output, run } from './lib.mjs'
import { saysNoRunner } from './capacity.mjs'

const [source] = process.argv.slice(2)
const MAC = /macos/i
// The merge of all lanes, which upstream skips without a Mac; the build does it instead.
const NOT_A_LANE = /\/ (changes|desktop_template)$/
export const LANES = [
  'persistence (ubuntu-22.04)', 'persistence (ubuntu-24.04-arm)', 'persistence (windows-2022)', 'persistence (windows-11-arm)',
  'mobile_web_bundle', 'linux_glibc_floor (ubuntu-22.04)', 'linux_glibc_floor (ubuntu-24.04-arm)', 'linux_glibc217_compat',
  'linux_musl (ubuntu-22.04)', 'linux_musl (ubuntu-24.04-arm)'
].map((name) => `lanes / ${name}`)
const TRIES = 3
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function start(caller) {
  run('gh', ['workflow', 'run', 'server-lanes.yml', '--repo', fork, '--ref', process.env.GITHUB_REF_NAME,
    '-f', `source=${source}`, '-f', `caller=${caller}`])
  for (let look = 0; look < 30; look += 1) {
    await sleep(5000)
    const found = api(`repos/${fork}/actions/workflows/server-lanes.yml/runs?per_page=30`).workflow_runs
      .find((candidate) => candidate.display_title === `Server part for ${caller}`)
    if (found) return found.id
  }
  throw new Error('The server lanes did not start')
}

/** True when all passed, false when GitHub had no machine for one; a failed lane throws. */
async function passed(id) {
  const deadline = Date.now() + 50 * 60_000
  while (Date.now() < deadline) {
    await sleep(20_000)
    const jobs = api(`repos/${fork}/actions/runs/${id}/jobs?per_page=100`).jobs
      .filter(({ name }) => !MAC.test(name) && !NOT_A_LANE.test(name))
    const broken = jobs.filter(({ status, conclusion }) => status === 'completed' && conclusion !== 'success')
    if (broken.some((job) => job.conclusion === 'cancelled' && saysNoRunner(job))) return false
    if (broken.length) throw new Error(`Server lanes that did not pass: ${broken.map(({ name, conclusion }) => `${name} (${conclusion})`).join(', ')}`)
    const done = new Set(jobs.filter(({ status }) => status === 'completed').map(({ name }) => name))
    if (jobs.every(({ status }) => status === 'completed') && LANES.every((name) => done.has(name))) return true
  }
  const seen = api(`repos/${fork}/actions/runs/${id}/jobs?per_page=100`).jobs.map(({ name, status }) => `${name}: ${status}`)
  throw new Error(`The server lanes did not finish in time, or upstream renamed one:\n${seen.join('\n')}`)
}

for (let attempt = 1; ; attempt += 1) {
  const id = await start(`${process.env.GITHUB_RUN_ID}-${process.env.GITHUB_RUN_ATTEMPT}-${attempt}`)
  console.log(`https://github.com/${fork}/actions/runs/${id}`)
  let good = false
  try {
    good = await passed(id)
  } finally {
    const { status } = api(`repos/${fork}/actions/runs/${id}`)
    if (status !== 'completed') run('gh', ['run', 'cancel', String(id), '--repo', fork])
  }
  if (good) {
    output({ run: id })
    break
  }
  if (attempt === TRIES) throw new Error('GitHub had no free machine for a server lane')
}
