// Puts the patch stack on an upstream release. Stops on the first conflict; never resolves or forces one.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { api, config, fork, output, run, STABLE_TAG, tryRun } from './lib.mjs'
import { pruneCatalog } from './prune-catalog.mjs'

const [tag, workDir] = process.argv.slice(2)
if (!STABLE_TAG.test(tag)) throw new Error(`Bad tag ${tag}`)
const stackRef = process.env.STACK_REF || config.stackBranch
const reportFile = path.resolve('compose-report.json')
const repo = path.resolve(workDir)
const git = (...args) => run('git', args, { cwd: repo })
const report = { tag, stackRef, applied: [], dropped: [], conflict: null, gaps: '', outdated: [] }
const saveReport = () => writeFileSync(reportFile, JSON.stringify(report, null, 2))

mkdirSync(repo, { recursive: true })
git('init', '-q')
git('config', 'user.name', 'github-actions[bot]')
git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com')
git('config', 'gc.auto', '0')
git('remote', 'add', 'upstream', `https://github.com/${config.upstream}.git`)
git('remote', 'add', 'fork', `https://github.com/${fork}.git`)
git('fetch', '-q', '--depth=1', '--no-tags', 'upstream', `refs/tags/${tag}:refs/base`)
const base = git('rev-parse', 'refs/base^{commit}')

const trailer = (commit, key) =>
  git('log', '-1', `--format=%(trailers:key=${key},valueonly,separator=%x2C)`, commit)
    .split(',').map((value) => value.trim()).filter(Boolean)

// Never with a blob filter: git then asks the fork for files it has just merged itself, and dies on the refusal.
function stackCommits(ref, local) {
  git('fetch', '-q', '--depth=60', '--no-tags', 'fork', `${ref}:${local}`)
  const commits = []
  for (const commit of git('rev-list', '--first-parent', local).split('\n')) {
    const [id] = trailer(commit, 'Private-Patch')
    if (!id) break
    commits.unshift({ commit, id })
  }
  if (commits.length === 0) throw new Error(`${ref} has no commit with a Private-Patch trailer`)
  return commits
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
  const { status } = api(`repos/${config.upstream}/compare/${pull.merge_commit_sha}...${tag}?per_page=1`)
  return status === 'ahead' || status === 'identical'
}

git('checkout', '-q', '--detach', base)
const patches = [
  ...stackCommits(stackRef, 'refs/stack'),
  ...config.extraBranches.filter((extra) => extra.enabled).flatMap(branchCommits)
]

// Such a patch grew out of a pull request but holds more, so a person has to fit the two together.
for (const { commit, id } of patches) {
  const shipped = trailer(commit, 'Based-On-PR').find(shippedUpstream)
  if (!shipped) continue
  const subject = git('log', '-1', '--format=%s', commit)
  report.conflict = { id, commit, subject, files: [], shipped }
  saveReport()
  console.error(`::error::${tag} contains upstream #${shipped}, which patch "${id}" was based on`)
  process.exit(1)
}

for (const { commit, id } of patches) {
  const subject = git('log', '-1', '--format=%s', commit)
  const [pull] = [...trailer(commit, 'Upstream-PR'), ...trailer(commit, 'Based-On-PR')]
  const [head] = trailer(commit, 'Upstream-PR-Head')
  const entry = { id, commit, subject, pull, head }
  const pulls = [...trailer(commit, 'Upstream-PR'), ...trailer(commit, 'Also-Merged-By')]
  const shipped = pulls.find(shippedUpstream)
  if (shipped) {
    report.dropped.push({ ...entry, reason: `upstream #${shipped} is in ${tag}` })
    continue
  }
  const pick = tryRun('git', ['cherry-pick', commit], { cwd: repo })
  if (pick.status === 0) {
    report.applied.push(entry)
    // Never taken automatically: new commits on a pull request are someone's unreviewed work.
    const current = pull && head && api(`repos/${config.upstream}/pulls/${pull}`).head.sha
    if (current && current !== head) report.outdated.push({ id, pull, head, current })
    continue
  }
  const files = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean)
  const unchanged = tryRun('git', ['diff', '--quiet', 'HEAD'], { cwd: repo }).status === 0
  // Without this file git gave up before it compared anything, so there is no conflict to name or skip.
  if (!existsSync(path.join(repo, '.git/CHERRY_PICK_HEAD'))) {
    const reason = (pick.stderr || pick.stdout || String(pick.error ?? '')).trim()
    report.gitFailure = { ...entry, reason: reason.slice(-2000) }
    saveReport()
    console.error(`${reason}\n::error::git could not apply patch "${id}" to ${tag}, and not because of a conflict`)
    process.exit(1)
  }
  if (files.length === 0 && unchanged) {
    git('cherry-pick', '--skip')
    report.dropped.push({ ...entry, reason: `${tag} already contains the same change` })
    continue
  }
  report.conflict = { ...entry, files }
  saveReport()
  console.error(pick.stdout, pick.stderr)
  console.error(`::error::Patch "${id}" does not apply to ${tag}: ${files.join(', ') || 'git failed, see log'}`)
  process.exit(1)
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

// Upstream's gate judges the patches under upstream's names; everything that ships is built from the renamed tree.
const { GH_TOKEN: _token, ...renameEnv } = process.env
const rename = tryRun('node', ['config/scripts/private-build/apply-app-identity.mjs', '.'], { cwd: repo, env: renameEnv })
console.log(rename.stdout, rename.stderr)
if (rename.status !== 0) {
  report.rename = rename.stderr.split('\n').filter((line) => line.startsWith('::error::')).map((line) => line.slice(9)).join('\n') || 'the rename script crashed, see log'
  saveReport()
  process.exit(1)
}
git('add', '-A', '--', '.', ':!.github/workflows')
const tree = git('write-tree')
const previous = tryRun('git', ['fetch', '-q', '--depth=2', '--no-tags', 'fork', `${config.sourceBranch}:refs/previous`], { cwd: repo })
const remote = git('ls-remote', 'fork', `refs/heads/${config.sourceBranch}`)
if (previous.status !== 0 && remote) throw new Error(`Could not fetch ${config.sourceBranch}: ${previous.stderr}`)

const message = [
  `source: ${tag} with this fork's patches`,
  '',
  `Upstream: ${config.upstream}@${base}`,
  ...report.applied.map(({ id, subject, commit, pull, head }) => `Patch ${id}: ${subject} (${commit.slice(0, 10)}${pull ? `, #${pull} at ${head?.slice(0, 10)}` : ''})`),
  ...report.dropped.map(({ id, reason }) => `Dropped ${id}: ${reason}`)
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

report.base = base
report.source = sha
saveReport()
output({ source: sha, patched, base })
