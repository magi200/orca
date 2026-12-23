// Decides whether this run has anything to build.
import { api, apiOrNull, compareVersions, config, fork, output, run, STABLE_TAG } from './lib.mjs'
import { lackedRunner, MAX_RUN_ATTEMPTS } from './capacity.mjs'
import { readSignal } from './signal-issue.mjs'

const MAX_ATTEMPTS = 6
const scheduled = process.env.EVENT_NAME === 'schedule'
const buildOnly = process.env.MODE === 'build-only'
const stackRef = process.env.STACK_REF || config.stackBranch

const tag = process.env.UPSTREAM_TAG || api(`repos/${config.upstream}/releases/latest`).tag_name
if (!STABLE_TAG.test(tag)) throw new Error(`${tag} is not a stable desktop release`)

const latest = apiOrNull(`repos/${fork}/releases/latest`)?.tag_name ?? null
const heads = [stackRef, ...config.extraBranches.filter((extra) => extra.enabled).map((extra) => extra.branch)]
  .map((ref) => api(`repos/${fork}/commits/${ref}`).sha.slice(0, 12))
const key = `${tag}:${heads.join('+')}:${process.env.GITHUB_SHA ?? ''}`

let decision = 'build'
if (!buildOnly && latest && compareVersions(tag, latest) <= 0) {
  if (process.env.UPSTREAM_TAG && compareVersions(tag, latest) < 0) {
    throw new Error(`${tag} is older than the published ${latest}; use build-only mode`)
  }
  decision = 'up-to-date'
} else if (scheduled) {
  const signal = readSignal()
  // The same inputs give the same conflict; a build failure may be a busy or flaky runner, so it gets retries.
  if (signal?.key === key && signal.attempts >= MAX_ATTEMPTS) decision = 'blocked'
  // A waiting run is a retry that already has finished jobs; starting over would throw them away.
  const others = api(`repos/${fork}/actions/workflows/sync.yml/runs?per_page=10`).workflow_runs
    .filter((other) => String(other.id) !== process.env.GITHUB_RUN_ID)
  // Between two attempts a run looks finished for a minute or two.
  const retrySoon = (other) => other.conclusion === 'failure' && other.run_attempt < MAX_RUN_ATTEMPTS &&
    Date.now() - Date.parse(other.updated_at) < 10 * 60_000 && lackedRunner(other.id)
  if (others.some((other) => ['pending', 'queued'].includes(other.status) || retrySoon(other))) decision = 'blocked'
}

const testflight = ['ASC_KEY_ID', 'ASC_ISSUER_ID', 'ASC_API_KEY_P8', 'APPLE_TEAM_ID', 'IOS_DIST_CERT_P12', 'IOS_DIST_CERT_PASSWORD']
  .every((name) => process.env[name])

output({ decision, tag, version: tag.slice(1), key, latest: latest ?? '', testflight })
