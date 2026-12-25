import { useState, useSyncExternalStore } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MobileBotTextButton } from '../bots/MobileBotTextButton'
import { NAV_BAR_HEIGHT } from '../components/nav-bar/NavBar'
import { radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { loadNewBuild, newBuildOffer, type LoadNewBuildAnswer } from './newer-build'
import { useWebAppCopy, type WebAppCopyKey } from './web-app-copy'

const SAYS: Record<LoadNewBuildAnswer, WebAppCopyKey> = {
  loading: 'newBuildSaving',
  busy: 'newBuildBusy',
  unsaved: 'newBuildUnsaved',
  unreachable: 'newBuildUnreachable'
}

/** A small bar under the title that offers the page's newer version. */
export function NewBuildNotice() {
  const offered = useSyncExternalStore(newBuildOffer.subscribe, newBuildOffer.read)
  return offered === null ? null : <Offer key={offered} />
}

function Offer() {
  const copy = useWebAppCopy()
  const styles = useThemedStyles(stylesSheet)
  const { top } = useSafeAreaInsets()
  const [answer, setAnswer] = useState<LoadNewBuildAnswer | null>(null)
  const load = (anyway: boolean) => {
    setAnswer('loading')
    void loadNewBuild(anyway).then(setAnswer)
  }
  return (
    <View
      style={[styles.place, { top: top + NAV_BAR_HEIGHT + spacing.sm }]}
      pointerEvents="box-none"
    >
      <View style={styles.bar} accessibilityRole="alert">
        <Text style={styles.text}>{copy(answer ? SAYS[answer] : 'newBuild')}</Text>
        {answer === 'loading' ? null : (
          <View style={styles.actions}>
            <MobileBotTextButton label={copy('later')} onPress={newBuildOffer.putOff} />
            <MobileBotTextButton
              accent
              label={copy(answer === 'unsaved' ? 'updateAnyway' : 'update')}
              onPress={() => load(answer === 'unsaved')}
            />
          </View>
        )}
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  place: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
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
  text: { ...type.footnote, flexShrink: 1, color: colors.textPrimary },
  actions: { flexDirection: 'row', gap: spacing.md }
}))
