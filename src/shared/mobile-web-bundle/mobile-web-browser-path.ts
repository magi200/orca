/** Where the runtime serves the phone page to a plain browser; its hashed assets stay at /assets/. */
export const MOBILE_WEB_BROWSER_PATH = '/mobile-web'
export const MOBILE_WEB_BROWSER_MANIFEST_PATH = `${MOBILE_WEB_BROWSER_PATH}/manifest.json`
/** The meta tag that tells a served page which build it is. */
export const MOBILE_WEB_BUILD_META = 'orca-build'

/** The page's assets sit at the origin root, so a proxy path prefix is dropped. The code rides in the
 *  fragment, which browsers never send. */
export function createMobileWebUrl(endpoint: string, pairingUrl: string): string {
  const url = new URL(endpoint)
  const origin = `${url.protocol === 'wss:' ? 'https:' : 'http:'}//${url.host}`
  return `${origin}${MOBILE_WEB_BROWSER_PATH}#pairing=${encodeURIComponent(pairingUrl)}`
}
