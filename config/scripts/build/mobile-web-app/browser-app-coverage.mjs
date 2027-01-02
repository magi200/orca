// What the web app does for each part of the iOS app a browser can't run. The build reads this list and
// stops on anything native it doesn't name, so nothing upstream adds can turn into a dead button.

/** Screens with their own browser version; every other file under mobile/app ships as it is. */
export const BROWSER_ROUTES = {
  './_layout.tsx': { module: 'screens/root-layout' },
  './h/_layout.tsx': { module: 'screens/host-layout' },
  './settings.tsx': { module: 'screens/settings' },
  './host-settings.tsx': { module: 'screens/host-settings' },
  './notifications.tsx': { module: 'screens/notifications' },
  './account.tsx': { module: 'screens/account' },
  './about.tsx': { module: 'screens/about' },
  './h/[hostId]/edit.tsx': { module: 'screens/edit-computer' },
  // A browser joins a computer by signing in or with a pairing link, not with the camera.
  './pair-scan.tsx': { module: 'screens/add-computer' },
  './pair.tsx': { module: 'screens/add-computer' },
  './pair-confirm.tsx': { module: 'screens/add-computer' }
}

/** Packages with iOS code. `standIn` replaces the package, `why` says why its own web build is enough, and
 *  `nativeOnly` why no browser screen reaches it, which the build checks. */
export const NATIVE_PACKAGES = {
  '@orca/expo-two-way-audio': { nativeOnly: 'the web files use the browser microphone instead' },
  '@react-native-async-storage/async-storage': { standIn: 'async-storage' },
  expo: { why: 'only its JavaScript is used' },
  'expo-build-properties': { nativeOnly: 'only configures the native build' },
  'expo-camera': {
    nativeOnly: 'only pair-scan uses it, and the browser has its own version of that screen'
  },
  'expo-clipboard': { standIn: 'expo-clipboard' },
  'expo-constants': { why: 'has a web build' },
  'expo-crypto': { why: 'has a web build over Web Crypto' },
  'expo-dev-client': { nativeOnly: 'development builds only' },
  'expo-document-picker': { nativeOnly: 'the web files use a file field' },
  'expo-file-system': { standIn: 'expo-file-system' },
  'expo-haptics': {
    nativeOnly: 'the web files send haptics to the browser, which has them on Android only'
  },
  'expo-image-picker': { nativeOnly: 'the web files use a file field' },
  'expo-keep-awake': { why: 'has a web build over the screen wake lock' },
  'expo-linking': { standIn: 'expo-linking' },
  'expo-localization': { why: 'has a web build' },
  'expo-modules-core': { why: 'has a web build' },
  'expo-network': { why: 'has a web build' },
  'expo-notifications': { standIn: 'expo-notifications' },
  'expo-router': { why: 'has a web build' },
  'expo-secure-store': { standIn: 'expo-secure-store' },
  'expo-splash-screen': { nativeOnly: 'only the native root layout uses it' },
  'expo-status-bar': { nativeOnly: 'only the native root layout uses it' },
  'expo-task-manager': { nativeOnly: 'only native background pushes use it' },
  'expo-web-browser': { standIn: 'expo-web-browser' },
  'react-native': { why: 'react-native-web' },
  'react-native-gesture-handler': { why: 'has a web build' },
  'react-native-libsodium': { nativeOnly: 'the web files use tweetnacl' },
  'react-native-reanimated': { why: 'has a web build' },
  'react-native-safe-area-context': { why: 'has a web build' },
  'react-native-screens': { nativeOnly: 'the browser stack draws screens instead' },
  'react-native-svg': { why: 'has a web build' },
  'react-native-webview': {
    nativeOnly: 'previews have browser versions built on a sandboxed frame'
  },
  'react-native-worklets': { why: 'has a web build' }
}

/** Repository modules replaced for the browser, by path under mobile/. */
export const STAND_IN_MODULES = {
  'modules/orca-crash-capture/src/index': 'orca-native-modules',
  'modules/orca-crash-capture/src': 'orca-native-modules',
  'modules/orca-gzip-utf8-codec/src/index': 'orca-native-modules',
  'modules/orca-mobile-web-shell/src/spare-document': 'orca-native-modules',
  'modules/orca-mobile-web-shell/src/index': 'orca-native-modules',
  'modules/orca-play-store-presence/src': 'orca-native-modules',
  'modules/orca-reserved-regions/src': 'orca-native-modules',
  'src/device-store/device-store': 'device-store',
  'src/home/use-home-spare-page': 'use-home-spare-page',
  'src/home/HomeRoute': 'app-pages',
  'src/mobile-web-shell/app-page/AppPageRoute': 'app-pages',
  'src/new-workspace/NewWorkspaceOverlay': 'NewWorkspaceOverlay',
  'src/navigation/use-open-host-stack-route': 'use-open-host-stack-route',
  'src/navigation/host-stack': 'host-stack',
  'src/mobile-web-shell/generations/process-generation-store': 'process-generation-store',
  'src/transport/connection/mobile-connection-path-label': 'connection-path-label',
  'src/settings/voice-transcribe-on-section': 'voice-transcribe-on-section',
  'src/artifacts/ArtifactViewer': 'ArtifactViewer',
  'src/terminal/preferences/settings/TerminalFontPreview': 'TerminalFontPreview',
  'src/notifications/delivery-policy/notification-permissions': 'notification-permissions',
  'src/notifications/delivery-policy/notification-opt-in-gate': 'notification-opt-in-gate',
  'src/notifications/push-registration': 'push-registration',
  'src/session/tabs/use-mark-viewed-agent-read': 'use-mark-viewed-agent-read'
}

/** Files where the browser app needs the phone's own version, not the one for a page inside the phone app.
 *  A list names every place upstream has kept the file; the first one there is used. */
export const PHONE_MODULES = [
  'src/i18n/ui-language-preference',
  'src/theme/mobile-appearance',
  'src/host-credentials/host-credential-cleanup',
  'src/home/use-home-sent-workspaces',
  'src/home/bots/home-shared-agents',
  'src/pairing/open-pairing-with-code',
  'src/navigation/use-app-screen-focus',
  'src/query/native-query-persistence',
  'src/navigation/restore/launch-place-session',
  'src/host-catalog/host-store',
  'src/host-catalog/host-connection-history',
  'src/host-catalog/host-removal-lifecycle',
  'src/host-credentials/host-device-key-store',
  'src/host-credentials/host-device-token-store',
  'src/host-descriptors/host-app-version-store',
  'src/host-descriptors/host-descriptor-persistence',
  ['src/bots/kept-server-bot-store', 'src/bots/hosts/kept-server-bot-store']
]

/** Files whose `Platform.OS === 'web'` stands for "a page inside the phone app", which is wrong here. */
export const PHONE_PLATFORM_MODULES = [
  // A page has no storage of its own there.
  'src/query/native-query-persistence',
  // A page hears of the keyboard once it has landed; browser-keyboard tells it as the keyboard starts.
  'src/session/MobileSessionCommandDock'
]

/** Files whose one lazy import is loaded with the file instead. The script of such a lazy module would import the
 *  start-up script, which names it back, and no script in a circle can be named by its content. When the build
 *  says "is in an output cycle", the new lazy import belongs here. */
export const LOADED_AT_START = {
  'src/files/explorer/mobile-file-explorer-row-actions-sheet': {
    promise: './mobile-file-explorer-name-sheet'
  },
  'src/host-catalog/host-metadata-store': '../account/phone-account',
  'src/bots/hosts/kept-server-bot-store': '../../device-store/device-store'
}
