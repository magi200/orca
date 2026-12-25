import { useCallback } from 'react'
import { useFocusEffect } from 'expo-router'
import { sessionTabPaneKey } from '../../../../src/shared/remote-runtime/session-graph/session-tab-pane-key'
import { useMarkViewedAgentRead as useMarkRead } from '../../session/tabs/use-mark-viewed-agent-read'
import { showChat } from '../chat-on-screen'

/** The phone's own hook, which alone knows the tab in view, plus telling the PC of it. */
export function useMarkViewedAgentRead(...args: Parameters<typeof useMarkRead>): void {
  useMarkRead(...args)
  const paneKey = sessionTabPaneKey(args[2])
  useFocusEffect(useCallback(() => (paneKey ? showChat(paneKey) : undefined), [paneKey]))
}
