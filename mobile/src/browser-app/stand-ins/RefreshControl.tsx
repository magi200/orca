import { useEffect, useRef, type ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import { attachPullToRefresh, type PullToRefresh } from '../pull-to-refresh'

/** react-native-web's own is an empty box around the list; this one pulls as UIRefreshControl does. */
export default function RefreshControl({
  refreshing,
  onRefresh,
  enabled = true,
  tintColor,
  style,
  children
}: {
  refreshing: boolean
  onRefresh?: () => void
  enabled?: boolean
  tintColor?: string
  style?: StyleProp<ViewStyle>
  children?: ReactNode
}) {
  const box = useRef<unknown>(null)
  const pull = useRef<PullToRefresh | null>(null)
  const latest = useRef({ onRefresh, enabled })
  useEffect(() => {
    latest.current = { onRefresh, enabled }
  })
  const { textSecondary } = useMobileColors()
  const color = tintColor ?? textSecondary
  useEffect(() => {
    const node = box.current
    const list = node instanceof HTMLElement ? node.lastElementChild : null
    if (!(node instanceof HTMLElement) || !(list instanceof HTMLElement)) {
      return
    }
    pull.current = attachPullToRefresh(node, list, color, () => {
      const { enabled: on, onRefresh: refresh } = latest.current
      return on && refresh ? refresh : null
    })
    return () => {
      pull.current?.detach()
      pull.current = null
    }
  }, [color])
  useEffect(() => {
    pull.current?.setRefreshing(refreshing)
  }, [refreshing, color])
  return (
    <View
      ref={(view: unknown) => {
        box.current = view
      }}
      style={[style, { overflow: 'hidden' }]}
    >
      {children}
    </View>
  )
}
