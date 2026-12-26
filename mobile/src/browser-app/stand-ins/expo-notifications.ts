// Web push goes through the service worker (browser-shell-push); nothing arrives through this API.
export const DEFAULT_ACTION_IDENTIFIER = 'expo.modules.notifications.actions.DEFAULT'
export const AndroidImportance = { DEFAULT: 3, HIGH: 4, MAX: 5 }

const subscription = { remove: () => {} }
const refused = { granted: false, status: 'undetermined', canAskAgain: false, expires: 'never' }

export const getLastNotificationResponse = () => null
export const clearLastNotificationResponse = () => {}
export const addNotificationResponseReceivedListener = () => subscription
export const addNotificationReceivedListener = () => subscription
export const addPushTokenListener = () => subscription
export const setNotificationHandler = () => {}
export const getPresentedNotificationsAsync = () => Promise.resolve([])
export const dismissNotificationAsync = () => Promise.resolve()
export const setNotificationChannelAsync = () => Promise.resolve(null)
export const registerTaskAsync = () => Promise.resolve(null)
export const getPermissionsAsync = () => Promise.resolve(refused)
export const requestPermissionsAsync = () => Promise.resolve(refused)
export const getDevicePushTokenAsync = () =>
  Promise.reject(new Error('no device token in a browser'))
export const scheduleNotificationAsync = () =>
  Promise.reject(new Error('not available in a browser'))
export const setBadgeCountAsync = () => Promise.resolve(false)
