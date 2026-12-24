import { UserRound } from 'lucide-react-native'
import { Linking } from 'react-native'
import { useRouter } from 'expo-router'
import SettingsMenuScreen from '../../settings/settings-menu-screen'
import { appSession } from '../app-session'
import { webAppCopy } from '../web-app-copy'

export default function BrowserSettingsRoute() {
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
    />
  )
}
