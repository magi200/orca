import { durableDraftRowKey } from '../../drafts/durable-draft-rows'
import { useDurableDraftField } from '../../drafts/durable-draft-fields'
import { taskItemIdentity } from './github-task-identity'
import type { ActionableTaskItem } from '../mobile-tasks-project-workspace-types'

// Tasks rows are host-scoped (`''` worktree part).
function taskCommentDraftKey(hostId: string, id: string): string {
  return durableDraftRowKey(hostId, 'taskComment', '', id)
}

/** The open item's comment box, kept per item. */
export function useTaskCommentDraft(hostId: string | undefined, item: ActionableTaskItem | null) {
  return useDurableDraftField(
    hostId && item ? taskCommentDraftKey(hostId, taskItemIdentity(item)) : null,
    'text'
  )
}

/** The New issue sheet's title and body, kept until a create succeeds and read only once the sheet opens. */
export function useTaskCreateDraft(hostId: string, open: boolean) {
  const key = open ? durableDraftRowKey(hostId, 'taskCreate', '', '') : null
  const [createTitle, setCreateTitle] = useDurableDraftField(key, 'title')
  const [createBody, setCreateBody] = useDurableDraftField(key, 'body')
  return { createTitle, setCreateTitle, createBody, setCreateBody }
}
