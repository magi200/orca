import { openInNewTab } from '../../mobile-web-shell/browser-shell/browser-shell-native-verbs'
import { launchHref } from '../launch-address'

/** Null when the app opened at its front door, so the last screen may reopen. */
export const getInitialURL = () => {
  const href = launchHref()
  return Promise.resolve(href === null ? null : `orca:/${href}`)
}

export const openURL = (url: string) => {
  openInNewTab(url)
  return Promise.resolve(true)
}

// A web app is never handed a link while it runs.
export const addEventListener = () => ({ remove: () => {} })
