// Last job of every run: turns the job results into the single signal issue, or clears it.
import { existsSync, readFileSync } from 'node:fs'
import { clearSignal, NOTICE_TITLE, raiseSignal, readSignal, STOPPED_TITLE } from './signal-issue.mjs'
import { cancelledByHand, lackedRunner, MAX_RUN_ATTEMPTS } from './capacity.mjs'
import { apiOrNull, fork } from './lib.mjs'

const jobs = JSON.parse(process.env.NEEDS)
const plan = jobs.plan.outputs ?? {}
const failed = Object.entries(jobs).filter(([, job]) => job.result === 'failure' || job.result === 'cancelled').map(([name]) => name)
const runUrl = `https://github.com/${fork}/actions/runs/${process.env.GITHUB_RUN_ID}`
const buildOnly = process.env.MODE === 'build-only'
const report = existsSync('compose-report.json') ? JSON.parse(readFileSync('compose-report.json', 'utf8')) : null
const outdated = report?.outdated?.length
  ? `\n\nPull requests with newer commits than this build carries:\n\n${report.outdated.map((item) => `- \`${item.id}\`: stablyai/orca pull ${item.pull} is at \`${item.current.slice(0, 10)}\`, carried \`${item.head.slice(0, 10)}\``).join('\n')}`
  : ''
const gaps = report?.gaps
  ? `\n\nPhone text without an up-to-date Vietnamese translation (shown in English, never blocks a release):\n\n\`\`\`\n${report.gaps.trim().slice(0, 20_000)}\n\`\`\``
  : ''

if (failed.length === 0) {
  if ((gaps || outdated) && jobs.publish.result === 'success') {
    raiseSignal(NOTICE_TITLE, { kind: 'notice' }, `**${plan.tag}** was published normally.${gaps}${outdated}\n\nRun: ${runUrl}`)
    process.exit(0)
  }
  const signal = readSignal()
  if (!signal || buildOnly || plan.decision === 'blocked') process.exit(0)
  // An idle run proves nothing about TestFlight, so only a working upload clears that one.
  if (signal.kind === 'testflight' && jobs.testflight.result !== 'success') process.exit(0)
  if (signal.kind === 'notice' && jobs.publish.result !== 'success') process.exit(0)
  clearSignal(`Working again: ${runUrl}`)
  process.exit(0)
}
if (buildOnly) process.exit(0)
if (Number(process.env.GITHUB_RUN_ATTEMPT) < MAX_RUN_ATTEMPTS && lackedRunner(process.env.GITHUB_RUN_ID)) {
  console.log('GitHub had no free runner; retry.yml runs the unfinished jobs again')
  process.exit(0)
}
if (cancelledByHand(process.env.GITHUB_RUN_ID)) {
  console.log('Cancelled by hand; nothing to signal')
  process.exit(0)
}

const conflict = report?.conflict
const previous = readSignal()
const only = (name) => failed.every((job) => job === name)
const kind = conflict || report?.rename ? 'conflict' : only('testflight') ? 'testflight' : only('keepalive') ? 'keepalive' : 'failure'
const key = plan.key ?? ''
const attempts = kind === 'conflict' ? 99 : previous?.key === key ? (previous.attempts ?? 0) + 1 : 1
const live = apiOrNull(`repos/${fork}/releases/latest`)?.tag_name ?? 'none yet'

const cause = report?.rename
  ? `This release changed something the OrcaVIP rename relies on, or brought back a name shared with official Orca:\n\n\`\`\`\n${report.rename.slice(0, 10_000)}\n\`\`\`\n\nThis will not fix itself. Adjust \`config/scripts/private-build/app-identity-rules.mjs\` in the \`orcavip-identity\` patch.`
  : conflict?.shipped
  ? `Upstream now has its own version of the patch \`${conflict.id}\` (${conflict.subject}): stablyai/orca pull ${conflict.shipped} is part of \`${plan.tag}\`.\n\nThis will not fix itself. Fit the patch to upstream's version, or drop its commit, as described in the README ("When a patch conflicts").`
  : conflict
  ? `The patch \`${conflict.id}\` (${conflict.subject}) no longer applies. Files in conflict:\n\n${conflict.files.map((file) => `- \`${file}\``).join('\n')}\n\nThis will not fix itself. Move the patch stack onto \`${plan.tag}\` as described in the README ("When a patch conflicts").`
  : report?.gitFailure
  ? `Git could not apply the patch \`${report.gitFailure.id}\` (${report.gitFailure.subject}), and not because of a conflict:\n\n\`\`\`\n${report.gitFailure.reason}\n\`\`\`\n\nThe same version is tried up to 6 times, an hour apart.`
  : `Failed: ${failed.map((name) => `\`${name}\``).join(', ')}. The same version is tried up to 6 times, an hour apart, then waits for a new upstream version, a changed patch or a manual run.`
const headline = {
  testflight: `OrcaVIP ${plan.tag} was published, but **not** sent to TestFlight.`,
  keepalive: 'The step that keeps the hourly schedule alive failed. GitHub stops the schedule 60 days after the last commit, so this needs a look before then.'
}[kind] ?? `OrcaVIP ${plan.tag ?? '(unknown version)'} was **not** published. Installed apps are unaffected and stay on the last good version: **${live}**.`
const number = raiseSignal(STOPPED_TITLE, { key, attempts, kind }, `${headline}

${cause}${gaps}${outdated}

- Run: ${runUrl}
- Attempt: ${kind === 'conflict' ? 'one is enough' : attempts}
- Updated: ${new Date().toISOString()}

This issue is edited while the problem lasts and closes itself once a run succeeds.`)
console.log(`Signal issue #${number}`)
