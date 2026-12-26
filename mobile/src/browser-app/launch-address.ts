import { MOBILE_WEB_BROWSER_PATH } from '../../../src/shared/mobile-web-bundle/mobile-web-browser-path'

// The server answers only /mobile-web and /h/…, so every other screen rides in a query of the first.
const SCREEN_PARAM = 'at'

/** The address bar's form of a screen. */
export function addressOf(href: string): string {
  if (href.startsWith('/h/')) {
    return href
  }
  return href === '/' || href === ''
    ? MOBILE_WEB_BROWSER_PATH
    : `${MOBILE_WEB_BROWSER_PATH}?${new URLSearchParams({ [SCREEN_PARAM]: href }).toString()}`
}

/** The screen an address names; Home for the bare entry or anything that is not one of ours. */
export function hrefOfAddress(address: string): string {
  const url = new URL(address, 'https://orca.invalid')
  if (url.pathname.startsWith('/h/')) {
    return url.pathname + url.search
  }
  const named = url.searchParams.get(SCREEN_PARAM)
  return named !== null && /^\/(?![/\\])/.test(named) ? named : '/'
}

let launch: string | null = null

export function setLaunchHref(href: string | null): void {
  launch = href
}

/** The screen this launch was asked for, or null when it opened at the front door. */
export function launchHref(): string | null {
  return launch
}
