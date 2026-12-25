import { Pressable, StyleSheet, Text } from 'react-native'
import { pressedStyle, spacing } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'

/** A quiet text action, drawn as the bots screens draw theirs; `accent` for the main one. */
export function TextButton(props: {
  label: string
  onPress: () => void
  accessibilityLabel?: string
  accent?: boolean
}) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <Pressable
      style={({ pressed }) => [place.button, pressed && pressedStyle]}
      onPress={props.onPress}
      hitSlop={{ top: 8, bottom: 8 }}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
    >
      <Text style={[styles.label, props.accent && styles.accent]}>{props.label}</Text>
    </Pressable>
  )
}

const place = StyleSheet.create({
  button: { minHeight: 32, justifyContent: 'center', paddingHorizontal: spacing.xs }
})

const stylesSheet = themedStyleSheet((colors) => ({
  label: { fontSize: 13, color: colors.textSecondary },
  accent: { fontWeight: '500', color: colors.accentBlue }
}))
