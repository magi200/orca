// Last job of every run: turns the job results into the single signal issue, or clears it.
import { existsSync, readFileSync } from 'node:fs'
import { clearSignal, raiseSignal, readSignal } from './signal-issue.mjs'
import { apiOrNull, fork } from './lib.mjs'

const jobs = JSON.parse(process.env.NEEDS)
const plan = jobs.plan.outputs ?? {}
const failed = Object.entries(jobs).filter(([, job]) => job.result === 'failure' || job.result === 'cancelled').map(([name]) => name)
const runUrl = `https://github.com/${fork}/actions/runs/${process.env.GITHUB_RUN_ID}`
const buildOnly = process.env.MODE === 'build-only'

if (failed.length === 0) {
  const signal = readSignal()
  if (!signal || buildOnly || plan.decision === 'blocked') process.exit(0)
  // An idle run proves nothing about TestFlight, so only a working upload clears that one.
  if (signal.kind === 'testflight' && jobs.testflight.result !== 'success') process.exit(0)
  clearSignal(`Working again: ${runUrl}`)
  process.exit(0)
}
if (buildOnly) process.exit(0)

const conflict = existsSync('compose-report.json') ? JSON.parse(readFileSync('compose-report.json', 'utf8')).conflict : null
const previous = readSignal()
const kind = conflict ? 'conflict' : failed.every((name) => name === 'testflight') ? 'testflight' : 'failure'
const key = plan.key ?? ''
const attempts = conflict ? 99 : previous?.key === key ? (previous.attempts ?? 0) + 1 : 1
const live = apiOrNull(`repos/${fork}/releases/latest`)?.tag_name ?? 'none yet'

const cause = conflict
  ? `The patch \`${conflict.id}\` (${conflict.subject}) no longer applies. Files in conflict:\n\n${conflict.files.map((file) => `- \`${file}\``).join('\n')}\n\nThis will not fix itself. Move the patch stack onto \`${plan.tag}\` as described in the README ("When a patch conflicts").`
  : `Failed: ${failed.map((name) => `\`${name}\``).join(', ')}. The same version is tried up to 3 times, then waits for a new upstream version, a changed patch or a manual run.`
const number = raiseSignal({ key, attempts, kind }, `Orca ${plan.tag ?? '(unknown version)'} was **not** ${kind === 'testflight' ? 'sent to TestFlight' : 'published'}. Installed apps are unaffected and stay on the last good version: **${live}**.

${cause}

- Run: ${runUrl}
- Attempt: ${conflict ? 'one is enough' : attempts}
- Updated: ${new Date().toISOString()}

This issue is edited while the problem lasts and closes itself once a run succeeds.`)
console.log(`Signal issue #${number}`)
