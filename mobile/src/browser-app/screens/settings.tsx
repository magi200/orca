import { UserRound } from 'lucide-react-native'
import { Linking } from 'react-native'
import { useRouter } from 'expo-router'
import SettingsMenuScreen from '../../settings/settings-menu-screen'
import { appSession } from '../app-session'
import { ComputerUpdatesSection } from '../updates/computer-updates-section'
import { useWebAppCopy } from '../web-app-copy'

export default function BrowserSettingsRoute() {
  const webAppCopy = useWebAppCopy()
  const router = useRouter()
  const { login } = appSession()
  return (
    <SettingsMenuScreen
      push={(route) => router.push(route)}
      accountItem={
        login
          ? {
              id: 'account',
              label: webAppCopy('signedInAs'),
              icon: UserRound,
              value: login.deviceName,
              onPress: () => router.push('/account')
            }
          : undefined
      }
      openExternal={(url) => Linking.openURL(url)}
    >
      <ComputerUpdatesSection />
    </SettingsMenuScreen>
  )
}
