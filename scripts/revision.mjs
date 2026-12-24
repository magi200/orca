// A private revision is a second build of the same upstream release, started by hand in revision.json.
// The app's src/shared/app-lifecycle/identity/private-revision.ts holds the same rules.
import { readFileSync } from 'node:fs'

const RELEASE = /^v?(\d+)\.(\d+)\.(\d+)(?:\+vip\.([1-9]\d*))?$/

const parse = (tag) => {
  const parts = RELEASE.exec(tag)?.slice(1).map((part) => Number(part ?? 0))
  if (!parts) throw new Error(`${tag} is not a release of this fork`)
  return parts
}

export function compareReleases(a, b) {
  const [x, y] = [parse(a), parse(b)]
  return x.map((part, index) => part - y[index]).find((difference) => difference !== 0) ?? 0
}

/** `1.4.323-vip.1` for `v1.4.322+vip.1`: above 1.4.322, below 1.4.323. */
export function versionOf(releaseTag) {
  const [major, minor, patch, revision] = parse(releaseTag)
  return revision ? `${major}.${minor}.${patch + 1}-vip.${revision}` : `${major}.${minor}.${patch}`
}

export function releaseOf(version) {
  const [, major, minor, patch, revision] = /^(\d+)\.(\d+)\.(\d+)(?:-vip\.(\d+))?$/.exec(version) ?? []
  if (!major) throw new Error(`${version} is not a version of this fork`)
  return revision ? `v${major}.${minor}.${patch - 1}+vip.${revision}` : `v${version}`
}

export const titleOf = (releaseTag) => releaseTag.replace(/\+vip\.(\d+)$/, ', revision $1')

/** The release to make from an upstream tag. A revision counts only for the upstream release it was started for. */
export function releaseFor(upstreamTag, { upstream, revision }) {
  if (!Number.isSafeInteger(revision) || revision < 0) throw new Error(`revision.json: "${revision}" is not a revision number`)
  if (!/^v\d+\.\d+\.\d+$/.test(upstream)) throw new Error(`revision.json: "${upstream}" is not an upstream release like v1.4.322`)
  return revision > 0 && upstream === upstreamTag ? `${upstreamTag}+vip.${revision}` : upstreamTag
}

export const readRevision = () => JSON.parse(readFileSync(new URL('../revision.json', import.meta.url), 'utf8'))
