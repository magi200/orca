import { Linking } from 'react-native'
import Constants from 'expo-constants'
import { useRouter } from 'expo-router'
import AboutScreen from '../../settings/about-screen'

export default function BrowserAboutRoute() {
  const router = useRouter()
  return (
    <AboutScreen
      onBack={() => router.back()}
      openExternal={(url) => Linking.openURL(url)}
      versionLabel={`v${Constants.expoConfig?.version ?? process.env.ORCA_DESKTOP_VERSION ?? ''}`}
    />
  )
}
