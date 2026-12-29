import { fileURLToPath } from 'node:url'

// Builds out/mobile-browser, the phone app for a plain browser. Fails, naming the file and what to do,
// when the phone app gained native code or a screen the browser has no answer for.
process.env.ORCA_BROWSER_APP_BUILD = '1'
const { buildMobileWebAppBundle } = await import('./build-mobile-web-app-bundle.mjs')
const outDir = fileURLToPath(new URL('../../../../out/mobile-browser', import.meta.url))

try {
  const { manifest, routeKeys, entryStaticBytes } = await buildMobileWebAppBundle({
    outDir,
    brotli: true
  })
  console.log(
    `[browser-app] OK — ${String(routeKeys.length)} screens, ${String(manifest.assets.length)} files, ` +
      `${String(entryStaticBytes)} bytes before the first screen, buildId ${manifest.buildId}`
  )
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
