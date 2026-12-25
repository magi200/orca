// Decides whether this run has anything to build.
import { api, apiOrNull, config, fork, output, run, STABLE_TAG } from './lib.mjs'
import { lackedRunner, MAX_RUN_ATTEMPTS } from './capacity.mjs'
import { compareReleases, readRevision, releaseFor, versionOf } from './revision.mjs'
import { readSignal, STOPPED } from './signal-issue.mjs'

const MAX_ATTEMPTS = 6
const scheduled = process.env.EVENT_NAME === 'schedule'
const buildOnly = process.env.MODE === 'build-only'
const stackRef = process.env.STACK_REF || config.stackBranch

const tag = process.env.UPSTREAM_TAG || api(`repos/${config.upstream}/releases/latest`).tag_name

// Only a trial may pretend to be another version, to prove an update nobody has released yet.
const pretend = process.env.PRETEND_RELEASE
// Upstream's main has no release of its own, so only a trial that pretends to be the next one can build it.
if (!STABLE_TAG.test(tag) && !(tag === 'main' && buildOnly && pretend)) throw new Error(`${tag} is not a stable desktop release`)
if (pretend && !buildOnly) throw new Error('A pretended release cannot be published')
const release = pretend || releaseFor(tag, readRevision())
const version = versionOf(release)

const latest = apiOrNull(`repos/${fork}/releases/latest`)?.tag_name ?? null
const heads = [stackRef, ...config.extraBranches.filter((extra) => extra.enabled).map((extra) => extra.branch)]
  .map((ref) => api(`repos/${fork}/commits/${ref}`).sha.slice(0, 12))
heads.push(...config.otherVersions.map((branch) => apiOrNull(`repos/${fork}/git/ref/heads/${branch}`)?.object.sha.slice(0, 12) ?? 'none'))
const key = `${release}:${heads.join('+')}:${process.env.GITHUB_SHA ?? ''}`

let decision = 'build'
if (!buildOnly && latest && compareReleases(release, latest) <= 0) {
  if (process.env.UPSTREAM_TAG && compareReleases(release, latest) < 0) {
    throw new Error(`${release} is older than the published ${latest}; use build-only mode`)
  }
  decision = 'up-to-date'
} else if (scheduled) {
  const signal = readSignal(STOPPED)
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

output({ decision, tag, release, version, key, latest: latest ?? '' })
