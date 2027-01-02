import { readPushNotificationsPreference } from '../../storage/preferences'
import { isPushOn, pushMissing } from '../web-push-settings'

export async function shouldPresentNotificationOptIn(): Promise<boolean> {
  if (pushMissing() !== null || isPushOn()) {
    return false
  }
  const preference = await readPushNotificationsPreference()
  return preference.loaded && preference.value === null
}
