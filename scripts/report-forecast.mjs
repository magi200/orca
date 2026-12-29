// Turns the daily trial on upstream's main into its own issue, or closes that issue when everything fits.
import { existsSync, readFileSync } from 'node:fs'
import { config, fork } from './lib.mjs'
import { splitTypeErrors } from './type-errors.mjs'
import { FORECAST } from './signal-issue.mjs'

// A candidate must prove the forecast without changing the live issue.
const clearSignal = (_issue, message) => console.log(message)
const raiseSignal = (_issue, _state, message) => { throw new Error(message) }

const { base, applied, dropped, conflicts, rename } = JSON.parse(readFileSync('compose-report.json', 'utf8'))
const runUrl = `https://github.com/${fork}/actions/runs/${process.env.GITHUB_RUN_ID}`
const main = `[\`${base.slice(0, 10)}\`](https://github.com/${config.upstream}/commit/${base})`
// Skipped or not started says nothing about the patches, only that upstream's setup did not run here.
const read = (file) => existsSync(file) ? readFileSync(file, 'utf8') : ''
const { ours, upstreams } = process.env.TYPES === 'failure'
  ? splitTypeErrors(read('types.txt'), read('upstream-types.txt'))
  : { ours: [], upstreams: [] }
const typeErrors = ours.slice(0, 30).join('\n') || (process.env.TYPES === 'failure' && upstreams.length === 0 ? 'see the log' : '')
const webApp = process.env.WEB_APP === 'failure' ? read('web-app.txt').trim().split('\n').slice(-15).join('\n') || 'see the log' : ''
if (conflicts.length === 0 && !rename && !typeErrors && !webApp) {
  if (process.env.TYPES !== 'success' && upstreams.length === 0) throw new Error('The type check did not run, so this trial proves nothing')
  console.log(`All ${applied.length} commits fit upstream's main; ${dropped.length} are no longer needed`)
  if (upstreams.length) console.log(`Upstream's own type errors, without any patch:\n${upstreams.join('\n')}`)
  clearSignal(FORECAST, `Every patch fits upstream's main at ${main}: ${runUrl}`)
  process.exit(0)
}
const lines = conflicts.map(({ id, subject, files, shipped, optional }) =>
  `- **${id}** (${subject}). ${optional ? 'Optional: a release would go out without it.' : '**Required: this would stop updates.**'} ${
    shipped ? `Upstream now has its own version, stablyai/orca pull ${shipped}.` : `Files: ${files.map((file) => `\`${file}\``).join(', ')}`}`)
const number = raiseSignal(FORECAST, {}, `Tried on upstream's \`main\` at ${main}. Nothing was published, and releases are not affected yet.

${lines.length ? `These patches do not fit, in the order they are applied. A later one may fail only because an earlier one is missing.\n\n${lines.join('\n')}` : ''}${
  typeErrors ? `\n\n${lines.length ? 'With those left out, the' : 'The patches fit as text, but the'} result does not pass the type check, which would stop updates:\n\n\`\`\`\n${typeErrors}\n\`\`\`` : ''}${
  webApp ? `\n\nThe web app does not build, which would stop updates:\n\n\`\`\`\n${webApp.slice(0, 10_000)}\n\`\`\`` : ''}${
  rename ? `\n\nThe OrcaVIP rename would stop updates:\n\n\`\`\`\n${rename.slice(0, 10_000)}\n\`\`\`` : ''}

To prepare one now, add its version for \`main\` to \`${config.otherVersions[0]}\` as the README says ("When a patch conflicts").

- Run: ${runUrl}
- Updated: ${new Date().toISOString()}

This issue is updated once a day and closes itself when everything fits.`)
console.log(`Forecast issue #${number}`)
