import { durableDraftRowKey } from '../../drafts/durable-draft-rows'
import { flushDurableDraftFields, useDurableDraftField } from '../../drafts/durable-draft-fields'
import { taskItemIdentity } from './github-task-identity'
import type { ActionableTaskItem } from '../mobile-tasks-project-workspace-types'
import type { GitHubProjectRow } from '../mobile-tasks-view-state-types'

// Tasks rows are host-scoped (`''` worktree part).
function taskCommentDraftKey(hostId: string, id: string): string {
  return durableDraftRowKey(hostId, 'taskComment', '', id)
}

/** The open item's comment box, kept per item. */
export function useTaskCommentDraft(hostId: string, item: ActionableTaskItem | null) {
  return useDurableDraftField(item && taskCommentDraftKey(hostId, taskItemIdentity(item)), 'text')
}

const projectCommentKey = (hostId: string, row: GitHubProjectRow) =>
  taskCommentDraftKey(hostId, `githubProject:${row.id}`)

export function flushProjectRowCommentDraft(hostId: string, row: GitHubProjectRow) {
  return flushDurableDraftFields(projectCommentKey(hostId, row))
}

/** A GitHub project row's comment box, kept per row. */
export function useProjectRowCommentDraft(
  hostId: string,
  row: GitHubProjectRow | null,
  field: 'text' | `posting:${string}` = 'text'
) {
  return useDurableDraftField(row && projectCommentKey(hostId, row), field)
}

/** The New issue sheet's title and body, kept until a create succeeds and read only once the sheet opens. */
export function useTaskCreateDraft(hostId: string, open: boolean) {
  const key = open ? durableDraftRowKey(hostId, 'taskCreate', '', '') : null
  const [createTitle, setCreateTitle] = useDurableDraftField(key, 'title')
  const [createBody, setCreateBody] = useDurableDraftField(key, 'body')
  return { createTitle, setCreateTitle, createBody, setCreateBody }
}

/** Deletes a keyed draft only if it still holds the trimmed text that was sent. */
export function deleteDraftIfUnchanged(
  current: Record<string, string>,
  key: string,
  sentTrimmedBody: string
): Record<string, string> {
  if ((current[key] ?? '').trim() !== sentTrimmedBody) {
    return current
  }
  const next = { ...current }
  delete next[key]
  return next
}
