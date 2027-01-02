/** A second OrcaVIP build of the same upstream release. Its version, `1.4.323-vip.1` for the first one on 1.4.322,
 *  ranks above that release and below the next. Its tag, `v1.4.322+vip.1`, names the release it is built from and
 *  is not a prerelease to builds that do not know revisions. */
const REVISION_VERSION = /^v?(\d+)\.(\d+)\.([1-9]\d*)-vip\.([1-9]\d*)$/i
const REVISION_TAG = /^v?(\d+)\.(\d+)\.(\d+)\+vip\.([1-9]\d*)$/i

export function isPrivateRevision(version: string): boolean {
  return REVISION_VERSION.test(version.trim())
}

/** The upstream release a build is made from; any other version is returned as it is. */
export function upstreamVersionOf(version: string): string {
  const [, major, minor, patch] = REVISION_VERSION.exec(version.trim()) ?? []
  return patch ? `${major}.${minor}.${Number(patch) - 1}` : version
}

export function versionFromReleaseTag(tag: string): string {
  const [, major, minor, patch, revision] = REVISION_TAG.exec(tag) ?? []
  return revision
    ? `${major}.${minor}.${Number(patch) + 1}-vip.${revision}`
    : tag.replace(/^v/i, '')
}

export function releaseTagForVersion(version: string): string {
  const revision = REVISION_VERSION.exec(version.trim())?.[4]
  return revision
    ? `v${upstreamVersionOf(version)}+vip.${revision}`
    : `v${version.replace(/^v/i, '')}`
}
