import { ChevronLeft } from 'lucide-react-native'
import { Alert } from 'react-native'
import type { MobileArtifact } from '../../artifacts/artifact-list'
import { MobileStateView } from '../../components/feedback/MobileStateView'
import { NavBar } from '../../components/nav-bar/NavBar'
import { NavBarButton } from '../../components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { openExternalLink } from '../../platform/external-links/external-link'

// This page may not show other sites inside itself, so an artifact opens in the browser.
export function ArtifactViewer({ item, onBack }: { item: MobileArtifact; onBack: () => void }) {
  const t = useMobileTranslation()
  const open = async () => {
    if (!(await openExternalLink(item.shareUrl))) {
      Alert.alert(t('artifacts.openError', 'Couldn’t open the link'))
    }
  }
  return (
    <>
      <NavBar
        title={item.title}
        subtitle={new URL(item.shareUrl).hostname}
        leading={
          <NavBarButton
            icon={ChevronLeft}
            accessibilityLabel={t('artifacts.back', 'Back to artifacts')}
            onPress={onBack}
          />
        }
      />
      <MobileStateView
        title={item.title}
        action={{ label: t('artifacts.browser', 'Open in browser'), onPress: open }}
      />
    </>
  )
}
