import { useState } from 'react'
import { useRouter } from 'expo-router'
import type { WebAlertChoices } from '../../../../src/shared/web-login/web-login-contract'
import { ListRow } from '../../components/list/ListGroup'
import { MobileSwitch } from '../../components/controls/MobileSwitch'
import NotificationsScreen from '../../settings/notification-settings-screen'
import type { NotificationSettingsOperations } from '../../settings/notification-settings-operations'
import { SettingsNote, SettingsScreen, SettingsSection } from '../../settings/settings-screen-frame'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { appSession } from '../app-session'
import { setRemotePushEnabled } from '../stand-ins/push-registration'
import { useWebAppCopy, type WebAppCopyKey } from '../web-app-copy'
import {
  askForPush,
  isPushOn,
  pushMissing,
  pushPermission,
  saveAlerts,
  sendTest
} from '../web-push-settings'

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

const TEST_RESULTS: Record<Awaited<ReturnType<typeof sendTest>>, WebAppCopyKey> = {
  sent: 'pushTestSent',
  off: 'pushTestOff',
  gone: 'pushTestGone',
  wait: 'pushTestWait',
  failed: 'pushTestFailed',
  blocked: 'pushBlocked',
  'home-screen': 'pushNeedsHome'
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
        {missing === 'home-screen' ? <TestSection /> : null}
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
    >
      {(enabled) => (
        <>
          <ChoicesSection disabled={!enabled} />
          <TestSection />
        </>
      )}
    </NotificationsScreen>
  )
}

function ChoicesSection({ disabled }: { disabled: boolean }) {
  const webAppCopy = useWebAppCopy()
  const t = useMobileTranslation()
  const [choices, setChoices] = useState<WebAlertChoices | null>(
    () => appSession().login?.alerts ?? null
  )
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  if (choices === null) {
    return null
  }
  const choose = async (next: WebAlertChoices) => {
    setChoices(next)
    setSaving(true)
    const saved = await saveAlerts(next)
    setSaving(false)
    setFailed(!saved)
    if (!saved) {
      setChoices(choices)
    }
  }
  const row = (key: keyof WebAlertChoices, title: string, subtitle: string) => (
    <ListRow
      key={key}
      title={title}
      subtitle={subtitle}
      accessory={
        <MobileSwitch
          accessibilityLabel={title}
          testID={`notification-${key}`}
          value={choices[key]}
          disabled={disabled || saving}
          onValueChange={(on) => void choose({ ...choices, [key]: on })}
        />
      }
    />
  )
  return (
    <>
      <SettingsSection footer={webAppCopy('alertsNote')}>
        {row(
          'onlyWhenDesktopAway',
          t(
            'notifications.notificationDeliverySection.onlyWhenAwayFromComputer',
            'Only when I’m away'
          ),
          t('notifications.notificationDeliverySection.awayHint', 'Idle for 3 minutes or locked')
        )}
        {row(
          'onlyWhenAgentNeedsInput',
          t(
            'notifications.notificationDeliverySection.onlyWhenAgentNeedsInput',
            'Only when an agent needs me'
          ),
          t(
            'notifications.notificationDeliverySection.needsMeHint',
            'Permissions and questions only'
          )
        )}
      </SettingsSection>
      {failed ? <SettingsNote error>{webAppCopy('alertsNotSaved')}</SettingsNote> : null}
    </>
  )
}

function TestSection() {
  const webAppCopy = useWebAppCopy()
  const [result, setResult] = useState<WebAppCopyKey | 'pushTestSending'>('pushTestNote')
  const send = async () => {
    setResult('pushTestSending')
    setResult(TEST_RESULTS[await sendTest()])
  }
  const said = !['pushTestNote', 'pushTestSending'].includes(result)
  return (
    <SettingsSection
      footer={
        <SettingsNote alert={said} error={said && result !== 'pushTestSent'}>
          {webAppCopy(result)}
        </SettingsNote>
      }
    >
      <ListRow
        title={webAppCopy('pushTest')}
        testID="notification-test"
        disabled={result === 'pushTestSending'}
        onPress={() => void send()}
      />
    </SettingsSection>
  )
}
