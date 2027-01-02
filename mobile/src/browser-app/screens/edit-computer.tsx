import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Check } from 'lucide-react-native'
import { groupFieldStylesSheet } from '../../components/composer-input/composer-input-styles'
import { TextField } from '../../components/composer-input/TextField'
import { TransientToast, useTransientToast } from '../../components/feedback/TransientToast'
import { ListRow } from '../../components/list/ListGroup'
import { NavBarButton } from '../../components/nav-bar/NavBarButton'
import { ConfirmModal } from '../../components/sheets/ConfirmModal'
import type { HostProfile } from '../../host-catalog/host-profile'
import { removeHostAndCloseClient } from '../../host-catalog/host-removal-lifecycle'
import { loadHosts, updateHostNameAndEndpoint } from '../../host-catalog/host-store'
import { useHostDisplay } from '../../host-descriptors/use-host-display'
import { HostUpdatesSection } from '../../host-screen/identity/updates/HostUpdatesSection'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import {
  SettingsNavBar,
  SettingsNote,
  SettingsSection,
  settingsScreenStylesSheet
} from '../../settings/settings-screen-frame'
import { spacing } from '../../theme/mobile-theme'
import { useThemedStyles } from '../../theme/themed-styles'
import {
  useForgetHostClient,
  useHostClient,
  usePrimeHosts
} from '../../transport/connection/host-client-hooks'
import { UseAppClients } from '../app-clients'
import { computerRenamed } from '../computer-pages'

export default function EditComputerRoute() {
  return (
    <UseAppClients>
      <EditComputer />
    </UseAppClients>
  )
}

/** The iOS screen without its Address field: a browser reaches every computer through this web address. */
function EditComputer() {
  const t = useMobileTranslation()
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const styles = useThemedStyles(settingsScreenStylesSheet)
  const fieldStyles = useThemedStyles(groupFieldStylesSheet)
  const queryClient = useQueryClient()
  const primeHosts = usePrimeHosts()
  const forgetHostClient = useForgetHostClient()
  const { hostId, update } = useLocalSearchParams<{ hostId: string; update?: string }>()
  const connection = useHostClient(hostId)
  const { message: toast, showToast } = useTransientToast()
  const [host, setHost] = useState<HostProfile | null>(null)
  const [name, setName] = useState('')
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState(false)
  const { title } = useHostDisplay(host)

  useEffect(() => {
    let stale = false
    void loadHosts().then((hosts) => {
      const found = hosts.find(({ id }) => id === hostId)
      if (!stale && found) {
        setHost(found)
        setName(found.personalName ?? '')
      }
    })
    return () => {
      stale = true
    }
  }, [hostId])

  const goHome = useCallback(() => router.dismissTo('/'), [router])
  const save = async () => {
    setSaving(true)
    setFailed(false)
    try {
      await updateHostNameAndEndpoint(hostId, { personalName: name.trim() || null })
      primeHosts(await loadHosts())
      computerRenamed()
      router.back()
    } catch {
      setFailed(true)
      setSaving(false)
    }
  }
  const remove = async () => {
    setAsking(false)
    try {
      await removeHostAndCloseClient(hostId, forgetHostClient, queryClient)
    } catch {
      Alert.alert(t('home.screen.removeComputerFailed', 'Couldn’t remove computer'))
      return
    }
    goHome()
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <SettingsNavBar
        onBack={() => router.back()}
        title={t('host.edit.editComputer', 'Edit computer')}
        trailing={
          <NavBarButton
            icon={Check}
            onPress={() => void save()}
            disabled={!host || saving || name.trim() === (host.personalName ?? '')}
            accessibilityLabel={t('host.edit.save', 'Save')}
          />
        }
      />
      {host ? (
        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: insets.bottom + spacing.xl }
          ]}
          keyboardShouldPersistTaps="handled"
        >
          <SettingsSection
            first
            footer={
              failed ? (
                <SettingsNote error>
                  {t('host.edit.couldNotSave', 'Couldn’t save this computer.')}
                </SettingsNote>
              ) : undefined
            }
          >
            <TextField
              label={t('host.edit.name', 'Name')}
              value={name}
              onChangeText={setName}
              placeholder={host.lastKnownMachineName ?? t('host.edit.name', 'Name')}
              autoCapitalize="words"
              autoCorrect={false}
              returnKeyType="done"
              style={fieldStyles.line}
            />
          </SettingsSection>
          <HostUpdatesSection
            hostId={host.id}
            hostName={title}
            client={connection.client}
            online={connection.state === 'connected'}
            showToast={showToast}
            openUpdate={update === 'orca'}
          />
          <SettingsSection>
            <ListRow
              title={t('host.edit.removeComputer', 'Remove computer')}
              destructive
              disabled={saving}
              onPress={() => setAsking(true)}
            />
          </SettingsSection>
        </ScrollView>
      ) : null}
      <TransientToast message={toast} bottomInset={insets.bottom} />
      <ConfirmModal
        visible={asking}
        title={t('home.screen.removeComputerTitle', 'Remove computer')}
        message={t(
          'home.screen.removeComputerMessage',
          'Remove “{{name}}”? You can pair it again later.',
          { name: title }
        )}
        confirmLabel={t('common.remove', 'Remove')}
        destructive
        onConfirm={() => void remove()}
        onCancel={() => setAsking(false)}
      />
    </View>
  )
}
