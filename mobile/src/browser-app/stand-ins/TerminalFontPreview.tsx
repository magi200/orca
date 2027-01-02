import { useEffect, useMemo, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import {
  terminalFontPreviewHtml,
  terminalFontPreviewLook
} from '../../terminal/preferences/settings/terminal-font-preview-html'
import type { TerminalFontStyle } from '../../terminal/preferences/terminal-font-style'
import { DEFAULT_TERMINAL_THEME } from '../../terminal/terminal-webview-html/theme'
import { radii, spacing } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'

type Props = {
  textScale: number
  fontStyle: TerminalFontStyle
  columnsWidth: number
  height: number
}

// The page may not run scripts in a frame, so it sizes the sample from outside, by the frame's own rule.
async function applyLook(
  sample: Document,
  look: ReturnType<typeof terminalFontPreviewLook>
): Promise<number | null> {
  const root = sample.documentElement.style
  root.setProperty('--f', look.family)
  root.setProperty('--s', `${String(look.px)}px`)
  root.setProperty('--w', String(look.weight))
  root.setProperty('--bw', String(look.bold))
  const font = `${String(look.px)}px ${look.family}`
  await sample.fonts.load(`${String(look.weight)} ${font}`).catch(() => undefined)
  const context = sample.createElement('canvas').getContext('2d')
  const pre = sample.getElementById('t')
  if (!context || !pre) {
    return null
  }
  context.font = font
  const metrics = context.measureText('W')
  const height = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent || look.px * 1.2
  const ratio = window.devicePixelRatio || 1
  pre.style.lineHeight = `${String(Math.floor(Math.ceil(height * ratio) * look.lineHeight) / ratio)}px`
  return Math.floor(metrics.width * ratio) / ratio || null
}

export function TerminalFontPreview({ textScale, fontStyle, columnsWidth, height }: Props) {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const frame = useRef<HTMLIFrameElement>(null)
  const [loaded, setLoaded] = useState(0)
  const [cellWidth, setCellWidth] = useState<number | null>(null)
  const look = terminalFontPreviewLook(textScale, fontStyle, true)
  const lookJson = JSON.stringify(look)
  const html = useMemo(
    () => terminalFontPreviewHtml(fontStyle.font, look).replace(/<script>[\s\S]*<\/script>/, ''),
    [fontStyle.font]
  )
  useEffect(() => {
    const sample = frame.current?.contentDocument
    if (!sample || loaded === 0) {
      return
    }
    let stale = false
    void applyLook(sample, JSON.parse(lookJson)).then((width) => {
      if (!stale) {
        setCellWidth(width)
      }
    })
    return () => {
      stale = true
    }
  }, [loaded, lookJson])
  const columns = cellWidth && columnsWidth > 0 ? Math.floor(columnsWidth / cellWidth) : null
  const label =
    columns === null
      ? ' '
      : columns === 1
        ? t('app.terminalSettings.previewColumns_one', '{{count}} column', { count: columns })
        : t('app.terminalSettings.previewColumns_other', '{{count}} columns', { count: columns })
  return (
    <View
      style={styles.frame}
      accessible
      accessibilityLabel={t('app.terminalSettings.previewLabel', 'Terminal preview')}
    >
      <iframe
        ref={frame}
        title={t('app.terminalSettings.previewLabel', 'Terminal preview')}
        aria-hidden
        tabIndex={-1}
        sandbox="allow-same-origin"
        srcDoc={html}
        onLoad={() => setLoaded((count) => count + 1)}
        style={{ height, border: 0, width: '100%', pointerEvents: 'none' }}
      />
      <Text style={styles.columns}>{label}</Text>
    </View>
  )
}

const stylesSheet = themedStyleSheet(() => ({
  frame: {
    borderRadius: radii.surface,
    overflow: 'hidden',
    backgroundColor: DEFAULT_TERMINAL_THEME.background
  },
  columns: {
    alignSelf: 'flex-end',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    fontSize: 11,
    color: DEFAULT_TERMINAL_THEME.white,
    opacity: 0.7
  }
}))
