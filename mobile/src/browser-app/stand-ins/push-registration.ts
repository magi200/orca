import { savePushNotificationsEnabled } from '../../storage/preferences'
import { setPushOn } from '../web-push-settings'

export async function setRemotePushEnabled(enabled: boolean): Promise<void> {
  await setPushOn(enabled)
  await savePushNotificationsEnabled(enabled)
}

// The computer that serves the app sends web pushes itself, so no other one keeps a token of this browser.
export const attachPushRegistration = () => () => {}
export const unregisterPushForRemovedHost = () => Promise.resolve(() => {})
export const startPushTokenSync = () => () => {}
export const setNotificationDeliveryPreferences = () => Promise.resolve()
export const getHostPushSupported = () => false
export const getHostPushSupportCompletion = () => null
