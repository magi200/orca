import { describe, expect, it } from 'vitest'
import { getReleaseNotesUrlForVersion, getVersionChannel } from '../../updater/release-channel'
import { isRemoteServerOlderThanClientVersion } from '../../remote-runtime/host-updates/remote-server-version-skew'
import { compareAppVersions, isPrereleaseAppVersion } from './app-version'
import { releaseTagForVersion, upstreamVersionOf, versionFromReleaseTag } from './private-revision'

describe('private revisions', () => {
  it('rank above their release and below the next one', () => {
    const ordered = ['1.4.321', '1.4.322', '1.4.323-vip.1', '1.4.323-vip.2', '1.4.323-vip.10']
    ordered.push('1.4.323', '1.4.324-vip.1', '1.5.0', '1.5.1-vip.1', '2.0.0')
    expect(ordered.toReversed().sort(compareAppVersions)).toEqual(ordered)
  })

  it('keep one tag per version, both ways', () => {
    expect(releaseTagForVersion('1.4.323-vip.2')).toBe('v1.4.322+vip.2')
    expect(versionFromReleaseTag('v1.4.322+vip.2')).toBe('1.4.323-vip.2')
    expect(releaseTagForVersion('1.4.322')).toBe('v1.4.322')
    expect(versionFromReleaseTag('v1.4.322')).toBe('1.4.322')
    expect(getReleaseNotesUrlForVersion('1.4.323-vip.2')).toMatch(
      /\/releases\/tag\/v1\.4\.322%2Bvip\.2$/
    )
  })

  it('are stable builds, unlike upstream prereleases', () => {
    expect(getVersionChannel('1.4.323-vip.1')).toBe('stable')
    expect(isPrereleaseAppVersion('1.4.323-vip.1')).toBe(false)
    expect(getVersionChannel('1.4.323-rc.1')).toBe('rc')
    expect(isPrereleaseAppVersion('1.4.323-rc.1')).toBe(true)
  })

  it('do not make a paired computer on the same release look outdated', () => {
    expect(upstreamVersionOf('1.4.323-vip.1')).toBe('1.4.322')
    expect(isRemoteServerOlderThanClientVersion('1.4.322', '1.4.323-vip.1')).toBe(false)
    expect(isRemoteServerOlderThanClientVersion('1.4.321', '1.4.323-vip.1')).toBe(true)
  })
})
