// Uploads to a draft, checks it, and only then makes it the version installed apps are offered.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { api, apiOrNull, compareVersions, config, fork, output, run, tryRun } from './lib.mjs'

const [dir, reportPath] = process.argv.slice(2)
const report = JSON.parse(readFileSync(reportPath, 'utf8'))
const { tag, source, base } = report
const REQUIRED = [
  'orcavip-windows-setup.exe', 'orcavip-windows-setup.exe.blockmap', 'latest.yml', 'stable.yml',
  'orca-runtime-win32-x64.exe', 'orca-runtime-win32-x64.exe.sha256',
  'orca-ios-unsigned.ipa', 'altstore-source.json'
]
const files = readdirSync(dir)
const missing = REQUIRED.filter((name) => !files.includes(name))
if (missing.length) throw new Error(`Missing assets: ${missing.join(', ')}`)

const latest = apiOrNull(`repos/${fork}/releases/latest`)?.tag_name
if (latest === tag) {
  console.log(`${tag} was published by another run`)
  process.exit(0)
}
if (latest && compareVersions(tag, latest) < 0) throw new Error(`${latest} is already published`)
const existingTag = apiOrNull(`repos/${fork}/git/ref/tags/${tag}`)
if (existingTag) throw new Error(`Tag ${tag} already exists on ${fork} without a release; look at it before removing it`)
for (const release of api(`repos/${fork}/releases?per_page=100`)) {
  if (release.draft && release.tag_name === tag) run('gh', ['api', '-X', 'DELETE', `repos/${fork}/releases/${release.id}`])
}

const notes = `**OrcaVIP: an unofficial personal build of Orca.** Not made, signed, reviewed or supported by the Orca team. For the official app go to https://github.com/${config.upstream}.

Built from [${config.upstream} ${tag}](https://github.com/${config.upstream}/releases/tag/${tag}) (\`${base.slice(0, 10)}\`) plus these patches:

${report.applied.map(({ id, subject, pull, head }) => `- ${subject} (\`${id}\`${pull ? `, upstream pull ${pull} at \`${head?.slice(0, 10)}\`` : ''})`).join('\n')}
${report.dropped.length ? `\nNo longer carried:\n\n${report.dropped.map(({ id, reason }) => `- \`${id}\`: ${reason}`).join('\n')}\n` : ''}
**Windows:** \`orcavip-windows-setup.exe\`. It has no signing certificate, so Windows warns the first time. It installs beside official Orca, with its own data, and neither touches the other.

**iPhone and iPad:** \`orca-ios-unsigned.ipa\` must be signed by a sideload tool. AltStore and SideStore can follow \`https://github.com/${fork}/releases/latest/download/altstore-source.json\`.

Check where a file was built: \`gh attestation verify <file> --repo ${fork}\`

Orca is MIT licensed, copyright (c) 2026 Lovecast Inc. The source of this build is the commit this tag points at.
`
writeFileSync('release-notes.md', notes)
run('gh', ['release', 'create', tag, '--repo', fork, '--target', source, '--draft', '--title', `OrcaVIP ${tag} (unofficial)`, '--notes-file', 'release-notes.md'])
run('gh', ['release', 'upload', tag, '--repo', fork, ...REQUIRED.map((name) => path.join(dir, name))])

const draft = api(`repos/${fork}/releases?per_page=100`).find((release) => release.draft && release.tag_name === tag)
for (const name of REQUIRED) {
  const asset = draft.assets.find((candidate) => candidate.name === name)
  const digest = `sha256:${createHash('sha256').update(readFileSync(path.join(dir, name))).digest('hex')}`
  if (asset?.state !== 'uploaded' || asset.digest !== digest) throw new Error(`${name} did not upload intact`)
}
run('gh', ['release', 'edit', tag, '--repo', fork, '--draft=false', '--latest'])
const published = tryRun('gh', ['api', `repos/${fork}/releases/latest`, '--jq', '.tag_name']).stdout.trim()
if (published !== tag) throw new Error(`Latest release is ${published}, expected ${tag}`)
output({ url: `https://github.com/${fork}/releases/tag/${tag}` })
