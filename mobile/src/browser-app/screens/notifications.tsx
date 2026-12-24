import { useRouter } from 'expo-router'
import NotificationsScreen from '../../settings/notification-settings-screen'
import type { NotificationSettingsOperations } from '../../settings/notification-settings-operations'
import { SettingsNote, SettingsScreen } from '../../settings/settings-screen-frame'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { setRemotePushEnabled } from '../stand-ins/push-registration'
import { useWebAppCopy } from '../web-app-copy'
import { askForPush, isPushOn, pushMissing, pushPermission } from '../web-push-settings'

const operations: NotificationSettingsOperations = {
  permission: (request) => (request ? askForPush() : Promise.resolve(pushPermission())),
  preference: async (enabled) => {
    if (enabled !== undefined) {
      await setRemotePushEnabled(enabled)
    }
    return { enabled: isPushOn() }
  },
  openSettings: () => Promise.resolve()
}

export default function BrowserNotificationsRoute() {
  const webAppCopy = useWebAppCopy()
  const t = useMobileTranslation()
  const router = useRouter()
  const missing = pushMissing()
  if (missing !== null) {
    return (
      <SettingsScreen
        title={t('settings.notificationSettingsScreen.title', 'Notifications')}
        onBack={() => router.back()}
      >
        <SettingsNote>
          {webAppCopy(missing === 'sign-in' ? 'pushNeedsSignIn' : 'pushNeedsHome')}
        </SettingsNote>
      </SettingsScreen>
    )
  }
  return (
    <NotificationsScreen
      operations={operations}
      onBack={() => router.back()}
      description={webAppCopy(
        Notification.permission === 'denied' ? 'pushBlocked' : 'pushDescription'
      )}
    />
  )
}
