import * as z from 'zod'
import { APP_RELEASE_REPO } from '../../../src/shared/updater/app-release-repo'
import type { AppUpdateCheckResult, AppUpdateSource } from './app-update-source'
import { isNewerReleaseVersion } from './app-update-source'

export const FORK_RELEASES_URL = `https://github.com/${APP_RELEASE_REPO}/releases/latest`
const LATEST_RELEASE_API = `https://api.github.com/repos/${APP_RELEASE_REPO}/releases/latest`

const releaseSchema = z.looseObject({
  tag_name: z.string(),
  html_url: z.string(),
  assets: z.array(z.looseObject({ name: z.string() }))
})

/** This build is sideloaded, so its updates are the IPAs on the repository's own releases. */
export const forkReleaseUpdateSource: AppUpdateSource = {
  async check(installedVersion, signal): Promise<AppUpdateCheckResult> {
    const reply = await fetch(LATEST_RELEASE_API, { signal })
    if (!reply.ok) {
      throw new Error(`release HTTP ${reply.status}`)
    }
    const release = releaseSchema.parse(await reply.json())
    const version = release.tag_name.replace(/^v/, '')
    return release.assets.some((asset) => asset.name.endsWith('.ipa')) &&
      isNewerReleaseVersion(version, installedVersion)
      ? { kind: 'available', version, url: release.html_url }
      : { kind: 'current' }
  }
}
