import type { Bot } from '../../../../shared/bot-types'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { ProjectGroup } from '../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../shared/repository/repo-types'
import { getRepoIdFromWorktreeId } from '../../../../shared/worktree/id'
import {
  folderWorkspaceKey,
  parseWorkspaceKey
} from '../../../../shared/workspace/identity/workspace-scope'
import { listLocalBotGroupsForOwnership } from '../../../bots/groups/bot-group-runtime'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { MobileNotificationEvent } from './runtime-mobile-notification-controller'

type NamedHome = Pick<Bot, 'name' | 'folderWorkspaceId'>

export type NotificationPlaceSource = {
  bots: readonly NamedHome[]
  botGroups: readonly NamedHome[]
  store: {
    getRepo: (id: string) => Pick<Repo, 'displayName'> | undefined
    getFolderWorkspaces?: () => readonly Pick<FolderWorkspace, 'id' | 'projectGroupId'>[]
    getProjectGroups?: () => readonly Pick<ProjectGroup, 'id' | 'name'>[]
  }
}

/** Names the bot or project an alert is about. Never the workspace: Orca can name one after its first prompt. */
export function withNotificationPlace(
  runtime: OrcaRuntimeService,
  event: MobileNotificationEvent
): MobileNotificationEvent {
  if (event.type !== 'notification' || !event.worktreeId || event.executionHost) {
    return event
  }
  try {
    const placeName = notificationPlaceName(
      {
        bots: runtime.bots.list(),
        botGroups: listLocalBotGroupsForOwnership(runtime),
        store: runtime.requireStore()
      },
      event.worktreeId
    )
    return placeName ? { ...event, placeName } : event
  } catch {
    // The alert still goes out, only without a name.
    return event
  }
}

export function notificationPlaceName(
  { bots, botGroups, store }: NotificationPlaceSource,
  workspaceId: string
): string | undefined {
  const home = [...bots, ...botGroups].find(
    ({ folderWorkspaceId }) => folderWorkspaceKey(folderWorkspaceId) === workspaceId
  )
  if (home) {
    return home.name
  }
  const scope = parseWorkspaceKey(workspaceId)
  if (scope?.type === 'folder') {
    const folder = store.getFolderWorkspaces?.().find(({ id }) => id === scope.folderWorkspaceId)
    return store.getProjectGroups?.().find(({ id }) => id === folder?.projectGroupId)?.name
  }
  const worktreeId = scope?.type === 'worktree' ? scope.worktreeId : workspaceId
  return store.getRepo(getRepoIdFromWorktreeId(worktreeId))?.displayName
}
