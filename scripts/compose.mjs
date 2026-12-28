// Puts the patches on an upstream release and pushes the result for the build. With CHECK=1 it only tries them on
// upstream's main, reports every conflict, and pushes nothing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { applyPatches, chooseVersions, optionalPatches, readStack } from './apply-patches.mjs'
import { api, apiOrNull, config, fork, output, run, STABLE_TAG, tryRun } from './lib.mjs'
import { pruneCatalog } from './prune-catalog.mjs'
import { versionOf } from './revision.mjs'

const [tag, workDir] = process.argv.slice(2)
const checking = process.env.CHECK === '1'
const release = process.env.RELEASE || tag
const onMain = tag === 'main' && (checking || process.env.MODE === 'build-only')
if (!onMain && (checking || !STABLE_TAG.test(tag))) throw new Error(`Bad tag ${tag}`)
const optional = optionalPatches(config.patches)
const stackRef = process.env.STACK_REF || config.stackBranch
const reportFile = path.resolve('compose-report.json')
const repo = path.resolve(workDir)
const git = (...args) => run('git', args, { cwd: repo })
const report = { tag, release, stackRef, applied: [], dropped: [], skipped: [], conflicts: [], conflict: null, gaps: '', outdated: [] }
const saveReport = () => writeFileSync(reportFile, JSON.stringify(report, null, 2))

mkdirSync(repo, { recursive: true })
git('init', '-q')
git('config', 'user.name', 'github-actions[bot]')
git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com')
git('config', 'gc.auto', '0')
git('remote', 'add', 'upstream', `https://github.com/${config.upstream}.git`)
git('remote', 'add', 'fork', `https://github.com/${fork}.git`)
git('fetch', '-q', '--depth=1', '--no-tags', 'upstream', `${onMain ? 'refs/heads/main' : `refs/tags/${tag}`}:refs/base`)
const base = git('rev-parse', 'refs/base^{commit}')

const STACK_DEPTH = 300

let releaseCommits
/** A stack stands on a stable upstream release, or on upstream's main where second versions are prepared. */
function isUpstream(commit) {
  releaseCommits ??= new Set(git('ls-remote', '--tags', 'upstream', 'v*').split('\n').map((line) => line.split('\t'))
    .filter(([, ref]) => STABLE_TAG.test(ref.replace('refs/tags/', '').replace('^{}', ''))).map(([sha]) => sha))
  if (releaseCommits.has(commit)) return true
  const status = apiOrNull(`repos/${config.upstream}/compare/${commit}...main?per_page=1`)?.status
  return status === 'ahead' || status === 'identical'
}

// Never with a blob filter: git then asks the fork for files it has just merged itself, and dies on the refusal.
function stackCommits(ref, local, ownBase = false) {
  git('fetch', '-q', `--depth=${STACK_DEPTH}`, '--no-tags', 'fork', `${ref}:${local}`)
  try {
    const stack = readStack({ repo, ref: local, name: ref, depth: STACK_DEPTH, isUpstream, ownBase })
    console.log(`${ref}: ${stack.length} patch commits`)
    return stack
  } catch (error) {
    console.error(`::error::${error.message}`)
    throw error
  }
}

function branchCommits({ id, branch, topOnly }) {
  if (topOnly) return stackCommits(branch, `refs/extra/${id}`)
  const [owner] = config.upstream.split('/')
  const { commits, total_commits: total } = api(`repos/${fork}/compare/${owner}:main...${branch}?per_page=100`)
  if (total > commits.length) throw new Error(`${branch} is ${total} commits ahead of upstream; rebase it`)
  git('fetch', '-q', `--depth=${total + 2}`, '--no-tags', 'fork', `${branch}:refs/extra/${id}`)
  return commits.map(({ sha }) => ({ commit: sha, id }))
}

// Merged is not enough: the merge must already be inside this release.
function shippedUpstream(number) {
  const pull = api(`repos/${config.upstream}/pulls/${number}`)
  if (!pull.merged_at || !pull.merge_commit_sha) return false
  const { status } = api(`repos/${config.upstream}/compare/${pull.merge_commit_sha}...${base}?per_page=1`)
  return status === 'ahead' || status === 'identical'
}

// This trial carries the two optional patches on its second parent.
if (process.env.MODE !== 'build-only' || base !== 'd785a30f152398afcc3be6f59f7c3c41b3a38d4c') throw new Error('Wrong trial base')
git('fetch', '-q', '--depth=12', '--no-tags', 'fork', process.env.GITHUB_SHA)
const candidate = git('rev-parse', 'FETCH_HEAD^2')
const released = '7ce003816ceacd611900a75847b94172bffeeec3'
const trials = readStack({ repo, ref: candidate, depth: 10, isUpstream: sha => sha === released })
const others = config.otherVersions.flatMap((branch, index) => git('ls-remote', 'fork', `refs/heads/${branch}`)
  ? stackCommits(branch, `refs/other-versions-${index}`, true)
  : [])
const patches = chooseVersions(repo, base, [
  ...stackCommits(stackRef, 'refs/stack'),
  ...config.extraBranches.filter((extra) => extra.enabled).flatMap(branchCommits),
  ...trials
], others)
const known = new Map()
const shipped = (number) => {
  if (!known.has(number)) known.set(number, shippedUpstream(number))
  return known.get(number)
}
Object.assign(report, applyPatches({ repo, base, tag, patches, optional, shipped, tryAll: checking }), { base })
if (report.gitFailure) {
  saveReport()
  console.error(`${report.gitFailure.reason}\n::error::git could not apply patch "${report.gitFailure.id}" to ${tag}, and not because of a conflict`)
  process.exit(1)
}
if (report.conflict) {
  const { id, files, shipped: pull } = report.conflict
  saveReport()
  console.error(pull
    ? `::error::${tag} contains upstream #${pull}, which patch "${id}" was based on`
    : `::error::Required patch "${id}" does not apply to ${tag}: ${files.join(', ') || 'git failed, see log'}`)
  process.exit(1)
}
for (const { id } of report.skipped) console.log(`::warning::Patch "${id}" does not fit ${tag} and is left out`)
for (const { id, pull, head } of report.applied) {
  // Never taken automatically: new commits on a pull request are someone's unreviewed work.
  const current = pull && head && api(`repos/${config.upstream}/pulls/${pull}`).head.sha
  if (current && current !== head) report.outdated.push({ id, pull, head, current })
}

// The translation follows upstream's main, so it can hold texts this release has no English for.
for (const { id, catalog, english } of config.extraBranches.filter((extra) => extra.enabled && extra.catalog)) {
  if (!existsSync(path.join(repo, catalog))) continue
  const read = (file) => JSON.parse(readFileSync(path.join(repo, file), 'utf8'))
  const translated = read(catalog)
  const pruned = pruneCatalog(translated, read(english))
  if (pruned.length === 0) continue
  writeFileSync(path.join(repo, catalog), `${JSON.stringify(translated, null, 2)}\n`)
  git('commit', '-q', '-m', `chore: leave out ${pruned.length} ${id} texts this release does not use`, '--', catalog)
  console.log(`${id}: left out ${pruned.join(', ')}`)
}

// Untranslated text falls back to English, so it is reported and never blocks a release.
for (const { gapReport } of config.extraBranches.filter((extra) => extra.enabled && extra.gapReport)) {
  if (!existsSync(path.join(repo, gapReport))) continue
  const { GH_TOKEN: _token, ...env } = process.env
  const gap = tryRun('node', [gapReport], { cwd: repo, env })
  const attention = (gap.stdout ?? '').split(/^(?=Gone from English)/m)[0].trim()
  if (gap.status !== 0) report.gaps += `${gapReport} failed: ${gap.stderr.trim().slice(0, 500)}\n`
  else if (/^ {2}/m.test(attention)) report.gaps += `${attention}\n`
}

// The Actions token may not push workflow files, and upstream's must not run here anyway.
git('rm', '-r', '-q', '--cached', '.github/workflows')
const patchedTree = git('write-tree')
if (patchedTree !== git('rev-parse', candidate + '^{tree}')) {
  saveReport()
  throw new Error('The composed trial differs from the tested candidate')
}

// Upstream's gate judges the patches under upstream's names; everything that ships is built from the renamed tree.
const { GH_TOKEN: _token, ...renameEnv } = process.env
const rename = tryRun('node', ['config/scripts/private-build/apply-app-identity.mjs', '.'], { cwd: repo, env: renameEnv })
console.log(rename.stdout, rename.stderr)
if (rename.status !== 0) {
  report.rename = rename.stderr.split('\n').filter((line) => line.startsWith('::error::')).map((line) => line.slice(9)).join('\n') || 'the rename script crashed, see log'
  saveReport()
  process.exit(checking ? 0 : 1)
}
if (checking) {
  saveReport()
  process.exit(0)
}
if (release !== tag) {
  const file = path.join(repo, 'package.json')
  const before = readFileSync(file, 'utf8')
  // Upstream's main keeps an old version number.
  const [line, version] = /"version": "([^"]+)"/.exec(before) ?? []
  if (!onMain && version !== versionOf(tag)) throw new Error(`package.json is version ${version}, not ${versionOf(tag)}`)
  const after = before.replace(line, `"version": "${versionOf(release)}"`)
  writeFileSync(file, after)
}
git('add', '-A', '--', '.', ':!.github/workflows')
const tree = git('write-tree')
const previous = tryRun('git', ['fetch', '-q', '--depth=2', '--no-tags', 'fork', `${config.sourceBranch}:refs/previous`], { cwd: repo })
const remote = git('ls-remote', 'fork', `refs/heads/${config.sourceBranch}`)
if (previous.status !== 0 && remote) throw new Error(`Could not fetch ${config.sourceBranch}: ${previous.stderr}`)

const message = [
  `source: ${release} with this fork's patches`,
  '',
  `Upstream: ${config.upstream}@${base}`,
  ...report.applied.map(({ id, subject, commit, pull, head }) => `Patch ${id}: ${subject} (${commit.slice(0, 10)}${pull ? `, #${pull} at ${head?.slice(0, 10)}` : ''})`),
  ...report.dropped.map(({ id, reason }) => `Dropped ${id}: ${reason}`),
  ...report.skipped.map(({ id }) => `Left out ${id}: it does not fit this release`)
].join('\n')
// Unchanged source keeps its commit, so a retry reuses the caches keyed on it.
const treeOf = (ref) => tryRun('git', ['rev-parse', '-q', '--verify', `${ref}^{tree}`], { cwd: repo }).stdout.trim()
const unchangedSource = remote && treeOf('refs/previous') === tree && treeOf('refs/previous^') === patchedTree
const parents = remote ? ['-p', 'refs/previous'] : []
const patched = unchangedSource
  ? git('rev-parse', 'refs/previous^')
  : git('commit-tree', patchedTree, ...parents, '-m', message)
const sha = unchangedSource
  ? git('rev-parse', 'refs/previous')
  : git('commit-tree', tree, '-p', patched, '-m', message.replace('patches\n', 'patches, named OrcaVIP\n'))
const auth = Buffer.from(`x-access-token:${process.env.GH_TOKEN}`).toString('base64')
if (!unchangedSource) {
  git('-c', `http.https://github.com/.extraheader=AUTHORIZATION: basic ${auth}`, 'push', '-q', 'fork', `${sha}:refs/heads/${config.sourceBranch}`)
}

report.source = sha
saveReport()
output({ source: sha, patched, base })
