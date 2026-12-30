import { useState } from 'react'
import { useProjectRowCommentDraft } from '../item-detail/task-draft-rows'
import type { GitHubProjectRow } from '../mobile-tasks-view-state-types'

/** What changing the open board row holds: the typed comment, and one busy mark. */
export function useProjectRowEditorState(hostId: string, row: GitHubProjectRow | null) {
  const [projectCommentDraft, setProjectCommentDraft] = useProjectRowCommentDraft(hostId, row)
  const [projectMutating, setProjectMutating] = useState(false)
  return { projectCommentDraft, setProjectCommentDraft, projectMutating, setProjectMutating }
}

export type ProjectRowEditorState = ReturnType<typeof useProjectRowEditorState>
