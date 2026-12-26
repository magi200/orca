import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  getAppEnvironment,
  hasAppEnvironment
} from '../../../../../shared/app-lifecycle/app-environment'
import { InstalledMobileWebBundleManifestSchema } from '../../../../../shared/mobile-web-bundle/manifest-contract'
import type { BundledMobileWebBundle } from './bundled-mobile-web-bundle'

let cached: { path: string; raw: Buffer; bundle: BundledMobileWebBundle | null } | undefined

/** The phone app built for a browser, beside the page bundle phones download (bundled-mobile-web-bundle.ts). */
export async function loadBrowserAppBundle(): Promise<BundledMobileWebBundle | null> {
  if (!hasAppEnvironment()) {
    return null
  }
  const appPath = getAppEnvironment().getAppPath()
  const files = appPath.endsWith('.asar') ? `${appPath}.unpacked` : appPath
  // Unpacked electron-vite sets appPath to out/main.
  for (const root of [join(files, 'out', 'mobile-browser'), join(files, '..', 'mobile-browser')]) {
    const path = join(root, 'manifest.json')
    // Read each time: an in-place update swaps the files under a running app.
    const raw = await readFile(path).catch(() => null)
    if (raw === null) {
      continue
    }
    if (cached?.path !== path || !cached.raw.equals(raw)) {
      cached = { path, raw, bundle: parseManifest(root, raw) }
    }
    return cached.bundle
  }
  return null
}

function parseManifest(root: string, raw: Buffer): BundledMobileWebBundle | null {
  try {
    return {
      root,
      manifest: InstalledMobileWebBundleManifestSchema.parse(JSON.parse(raw.toString('utf8')))
    }
  } catch (error) {
    console.warn(`[browser-app] ${root} has no readable manifest:`, error)
    return null
  }
}
