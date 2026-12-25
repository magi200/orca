import { publishConnectorReturnReach } from '../bots/connectors/connector-return-link'
import { FEED_PREVIEW_LAYOUT_KEY, seedFeedPreviewLayout } from '../home/feed-preview-layout'
import { HOME_TAB_ORDER_KEY, seedHomeTabOrder } from '../home/tabs/home-tab-order'
import { subscribeMobileUiLanguage } from '../i18n/mobile-i18n'
import { getUiIntlLocale } from '../i18n/ui-intl-locale'
import { startMobileUiLanguage, UI_LANGUAGE_STORAGE_KEY } from '../i18n/ui-language-preference'
import { syncSettledKeyboardInset } from '../mobile-web-shell/bridge/page-geometry/bridge-chat-dismiss-zone'
import {
  iosTooOldCopy,
  renderIosTooOldPanel,
  webKitRunsThePage
} from '../mobile-web-shell/bridge/page-lifecycle/page-ios-too-old'
import { setBrowserShellLanguage } from '../mobile-web-shell/browser-shell/browser-shell-copy'
import { openInNewTab } from '../mobile-web-shell/browser-shell/browser-shell-native-verbs'
import { takeNotificationHref } from '../mobile-web-shell/browser-shell/browser-shell-push'
import { publishExternalLinkOpener } from '../platform/external-links/external-link.web'
import { publishHapticsNotifier } from '../platform/haptics/haptics.web'
import { startBlurringOnKeyboardClose } from '../platform/keyboard/keyboard-close-blur.web'
import { publishShellKeyboardSource } from '../platform/keyboard/keyboard-occlusion.web'
import { startKeepingArrowKeysInTextFields } from '../platform/keyboard/text-field-arrow-keys.web'
import { APPEARANCE_STORAGE_KEY, startMobileAppearance } from '../theme/mobile-appearance'
import {
  getMobileColorScheme,
  getMobilePalette,
  subscribeMobileColorScheme
} from '../theme/mobile-theme'
import { UI_LANGUAGE_SYSTEM } from '../../../src/shared/i18n/ui-language'
import { enterApp } from './app-session'
import { browserKeyboard, startBrowserKeyboard } from './browser-keyboard'
import { syncComputers } from './computer-list'
import { publishToPages } from './computer-pages'
import { hrefOfAddress, setLaunchHref } from './launch-address'
import { uncoverApp } from './launch-cover'
import { startFollowingNewBuilds } from './newer-build'
import { browserStorage } from './stand-ins/async-storage'

const LINK_MAX_CHARS = 8192

function paintDocument(): void {
  const colors = getMobilePalette()
  const root = document.documentElement
  root.style.setProperty('--muted-foreground', colors.textMuted)
  root.style.setProperty('--foreground', colors.textPrimary)
  root.style.colorScheme = getMobileColorScheme()
  root.style.backgroundColor = colors.bgBase
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colors.bgBase)
}

const stored = (key: string) => Promise.resolve(browserStorage.read(key))

/** Everything the phone app has ready before its first frame. False when this browser can't run it. */
export async function startBrowserApp(container: HTMLElement): Promise<boolean> {
  const appearance = startMobileAppearance(stored(APPEARANCE_STORAGE_KEY))
  const language = startMobileUiLanguage(stored(UI_LANGUAGE_STORAGE_KEY))
  const chosen = browserStorage.read(UI_LANGUAGE_STORAGE_KEY)
  setBrowserShellLanguage(chosen === UI_LANGUAGE_SYSTEM ? null : chosen)
  await appearance
  paintDocument()
  subscribeMobileColorScheme(paintDocument)
  subscribeMobileColorScheme(() =>
    publishToPages((page) => page.publishColorScheme(getMobileColorScheme()))
  )
  subscribeMobileUiLanguage(() => {
    document.documentElement.lang = getUiIntlLocale()
    setBrowserShellLanguage(getUiIntlLocale())
  })
  if (!webKitRunsThePage()) {
    await language
    renderIosTooOldPanel(container, iosTooOldCopy(navigator.userAgent))
    uncoverApp()
    return false
  }
  const { pathname, search } = window.location
  const href = takeNotificationHref() ?? hrefOfAddress(pathname + search)
  setLaunchHref(href === '/' ? null : href)
  seedFeedPreviewLayout(stored(FEED_PREVIEW_LAYOUT_KEY))
  seedHomeTabOrder(stored(HOME_TAB_ORDER_KEY))

  publishExternalLinkOpener((url) => {
    openInNewTab(url)
    return true
  }, LINK_MAX_CHARS)
  publishHapticsNotifier(() => {
    navigator.vibrate?.(10)
    return true
  })
  publishConnectorReturnReach(false)
  startBrowserKeyboard()
  publishShellKeyboardSource(browserKeyboard)
  syncSettledKeyboardInset(browserKeyboard.read())
  browserKeyboard.subscribe((height) => syncSettledKeyboardInset(height, true))
  startBlurringOnKeyboardClose()
  startKeepingArrowKeysInTextFields()

  await Promise.all([enterApp().then(syncComputers), language])
  startFollowingNewBuilds()
  return true
}
