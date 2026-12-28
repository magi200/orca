import { useEffect, useState, useSyncExternalStore } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { NAV_BAR_HEIGHT } from '../components/nav-bar/NavBar'
import { unsavedDraftRows } from '../drafts/unsaved-draft-rows'
import { splitHostRowKey } from '../mobile-web-shell/bridge/page-storage/page-device-store'
import { browserShellDeviceRowsErased } from '../mobile-web-shell/browser-shell/browser-shell-device-store'
import { radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import {
  loadNewBuildIfSafe,
  loadNewBuild,
  newBuildOffer,
  type LoadNewBuildAnswer
} from './newer-build'
import { appSession, checkSession } from './app-session'
import { watchComputer } from './restart-watch'
import { TextButton } from './text-button'
import { useWebAppCopy, type WebAppCopyKey } from './web-app-copy'

const SAYS: Record<LoadNewBuildAnswer, WebAppCopyKey> = {
  loading: 'newBuildSaving',
  busy: 'newBuildBusy',
  unsaved: 'newBuildUnsaved',
  unreachable: 'newBuildUnreachable'
}

/** Small bars under the title: a draft that could not be saved, and the page's newer version. */
export function NewBuildNotice() {
  const styles = useThemedStyles(stylesSheet)
  const { top } = useSafeAreaInsets()
  const copy = useWebAppCopy()
  const [notice, show] = useState<'updatingHost' | 'disconnected' | null>(null)
  useEffect(() => {
    if (!appSession().login) {
      return
    }
    return watchComputer(show, () => {
      void checkSession(true)
      void loadNewBuildIfSafe()
    })
  }, [])
  const offered = useSyncExternalStore(newBuildOffer.subscribe, newBuildOffer.read)
  const unsaved = useSyncExternalStore(unsavedDraftRows.subscribe, hasUnsavedDraft)
  return (
    <View
      style={[styles.place, { top: top + NAV_BAR_HEIGHT + spacing.sm }]}
      pointerEvents="box-none"
    >
      {notice ? (
        <View style={[styles.bar, styles.message]} accessibilityRole="alert">
          <Text style={styles.text}>{copy(notice)}</Text>
        </View>
      ) : null}
      {unsaved ? <UnsavedDraft /> : null}
      {offered === null ? null : <Offer key={offered} />}
    </View>
  )
}

// A removed computer's drafts are meant to go, so nothing is said about them.
const hasUnsavedDraft = () =>
  unsavedDraftRows
    .read()
    .some((key) => !browserShellDeviceRowsErased(splitHostRowKey(key).hostId ?? ''))

function UnsavedDraft() {
  const copy = useWebAppCopy()
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={[styles.bar, styles.message]} accessibilityRole="alert">
      <Text style={styles.text}>{copy('draftUnsaved')}</Text>
    </View>
  )
}

function Offer() {
  const copy = useWebAppCopy()
  const styles = useThemedStyles(stylesSheet)
  const [answer, setAnswer] = useState<LoadNewBuildAnswer | null>(null)
  const load = (anyway: boolean) => {
    setAnswer('loading')
    void loadNewBuild(anyway).then(setAnswer)
  }
  return (
    <View style={styles.bar} accessibilityRole="alert">
      <Text style={styles.text}>{copy(answer ? SAYS[answer] : 'newBuild')}</Text>
      {answer === 'loading' ? null : (
        <View style={styles.actions}>
          <TextButton label={copy('later')} onPress={newBuildOffer.putOff} />
          <TextButton
            accent
            label={copy(answer === 'unsaved' ? 'updateAnyway' : 'update')}
            onPress={() => load(answer === 'unsaved')}
          />
        </View>
      )}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  place: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  message: { paddingRight: spacing.lg, paddingVertical: spacing.sm },
  text: { ...type.footnote, flexShrink: 1, color: colors.textPrimary },
  actions: { flexDirection: 'row', gap: spacing.md }
}))
