// Decides which patches go on a release and puts them there. Never resolves or forces a conflict.
import { existsSync } from 'node:fs'
import path from 'node:path'
import { run, tryRun } from './lib.mjs'

/** Without one of these a release could replace official Orca, update from elsewhere, or weaken the sign-in. */
export const NEVER_OPTIONAL = ['orcavip-identity', 'fork-updates', 'phone-web-app', 'web-login']

/** Everything not named "optional" in stack.json is required. */
export function optionalPatches(rules = {}) {
  for (const [id, rule] of Object.entries(rules)) {
    if (!['required', 'optional'].includes(rule)) throw new Error(`stack.json: patch "${id}" is "${rule}", not required or optional`)
    if (rule === 'optional' && NEVER_OPTIONAL.includes(id)) throw new Error(`stack.json: patch "${id}" can never be optional`)
  }
  return new Set(Object.keys(rules).filter((id) => rules[id] === 'optional'))
}

export const trailer = (repo, commit, key) =>
  run('git', ['log', '-1', `--format=%(trailers:key=${key},valueonly,separator=%x2C)`, commit], { cwd: repo })
    .split(',').map((value) => value.trim()).filter(Boolean)

/** Starts the subject of the one commit of ours that may lie below the patches: it holds files they change. */
export const OWN_BASE = 'Refresh the alternate patch base'

/**
 * The patch commits of a branch, oldest first: everything above the upstream commit it stands on. Anything else
 * without a Private-Patch trailer is an error, because the patches below it would be left out without a word.
 */
export function readStack({ repo, ref, name = ref, depth, isUpstream, ownBase = false }) {
  const git = (...args) => run('git', args, { cwd: repo })
  const history = git('rev-list', '--first-parent', `--max-count=${depth}`, ref).split('\n')
  const commits = []
  for (const [index, commit] of history.entries()) {
    const [id] = trailer(repo, commit, 'Private-Patch')
    if (id) {
      commits.unshift({ commit, id })
      continue
    }
    const subject = git('log', '-1', '--format=%s', commit)
    const base = ownBase && subject.startsWith(OWN_BASE) ? history[index + 1] : commit
    if (!base || !isUpstream(base)) {
      const below = history.slice(index + 1).filter((older) => trailer(repo, older, 'Private-Patch').length > 0).length
      throw new Error(`${name}: commit ${commit.slice(0, 10)} "${subject}" has no Private-Patch trailer and is not an upstream commit${
        below ? `; ${below} patch commits below it would be left out` : ''}. Add the trailer, or put the patches on an upstream release`)
    }
    if (commits.length === 0) throw new Error(`${name} has no commit with a Private-Patch trailer`)
    return commits
  }
  throw new Error(`${name} does not reach an upstream commit within ${depth} commits; raise STACK_DEPTH`)
}

/** A patch may have a second version for another upstream layout; it is used when the release has the files it names. */
export function chooseVersions(repo, base, patches, others) {
  const has = (file) => tryRun('git', ['cat-file', '-e', `${base}:${file}`], { cwd: repo }).status === 0
  const fitting = new Map()
  for (const other of others) {
    const needs = trailer(repo, other.commit, 'Only-With')
    if (needs.length === 0) throw new Error(`${other.commit} is another version of "${other.id}" but has no Only-With trailer`)
    if (needs.every(has)) fitting.set(other.id, [...(fitting.get(other.id) ?? []), { ...other, version: needs.join(', ') }])
  }
  const placed = new Set()
  return patches.flatMap((patch) => {
    if (!fitting.has(patch.id)) return [patch]
    if (placed.has(patch.id)) return []
    placed.add(patch.id)
    return fitting.get(patch.id)
  })
}

/**
 * Applies `patches` to `base` in `repo`. A conflict in an optional patch leaves that whole patch out and starts
 * over; one in a required patch ends the run, unless `tryAll` asks to hear about every conflict.
 * `shipped(pull)` says whether an upstream pull request is part of the release.
 */
export function applyPatches({ repo, base, tag, patches, optional, shipped, tryAll = false }) {
  const git = (...args) => run('git', args, { cwd: repo })
  const skipped = new Map()
  const conflicts = []
  const describe = ({ commit, id, version }) => {
    const [pull] = [...trailer(repo, commit, 'Upstream-PR'), ...trailer(repo, commit, 'Based-On-PR')]
    const [head] = trailer(repo, commit, 'Upstream-PR-Head')
    return { id, commit, subject: git('log', '-1', '--format=%s', commit), pull, head, version }
  }

  function attempt() {
    const applied = []
    const dropped = []
    const result = (extra) => ({ applied, dropped, skipped: [...skipped.values()], conflicts, conflict: null, ...extra })
    /** True when the caller must start over without the patch. */
    const refuse = (conflict) => {
      if (!optional.has(conflict.id) && !tryAll) return false
      if (tryAll) conflicts.push({ ...conflict, optional: optional.has(conflict.id) })
      skipped.set(conflict.id, conflict)
      return true
    }
    git('checkout', '-q', '--force', '--detach', base)
    for (const patch of patches) {
      if (skipped.has(patch.id)) continue
      const entry = describe(patch)
      const merged = [...trailer(repo, patch.commit, 'Upstream-PR'), ...trailer(repo, patch.commit, 'Also-Merged-By')].find(shipped)
      if (merged) {
        dropped.push({ ...entry, reason: `upstream #${merged} is in ${tag}` })
        continue
      }
      // It grew out of a pull request but holds more, so a person has to fit the two together.
      const partly = trailer(repo, patch.commit, 'Based-On-PR').find(shipped)
      if (partly) {
        const conflict = { ...entry, files: [], shipped: partly }
        if (refuse(conflict)) return null
        return result({ conflict })
      }
      const pick = tryRun('git', ['cherry-pick', patch.commit], { cwd: repo })
      if (pick.status === 0) {
        applied.push(entry)
        continue
      }
      // Without this file git gave up before it compared anything, so there is no conflict to name or skip.
      if (!existsSync(path.join(repo, '.git/CHERRY_PICK_HEAD'))) {
        const reason = (pick.stderr || pick.stdout || String(pick.error ?? '')).trim()
        return result({ gitFailure: { ...entry, reason: reason.slice(-2000) } })
      }
      const files = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean)
      if (files.length === 0 && tryRun('git', ['diff', '--quiet', 'HEAD'], { cwd: repo }).status === 0) {
        git('cherry-pick', '--skip')
        dropped.push({ ...entry, reason: `${tag} already contains the same change` })
        continue
      }
      console.error(pick.stdout, pick.stderr)
      git('cherry-pick', '--abort')
      const conflict = { ...entry, files }
      if (refuse(conflict)) return null
      return result({ conflict })
    }
    return result({})
  }

  for (;;) {
    const result = attempt()
    if (result) return result
  }
}
