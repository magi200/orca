// Shares an origin with the desktop web client, so keep a key of its own.
export const BROWSER_SHELL_PAIRING_STORAGE_KEY = 'orca.mobileWeb.pairing'
export const BROWSER_SHELL_PAIRING_HASH_PARAM = 'pairing'

/** Cheap enough for the entry: false in the phone app, whose WebView serves the page from its own scheme and root. */
export function isBrowserShellDocument(): boolean {
  return (
    /^https?:$/.test(window.location.protocol) &&
    /^\/(?:mobile-web\/?$|h\/)/.test(window.location.pathname)
  )
}
