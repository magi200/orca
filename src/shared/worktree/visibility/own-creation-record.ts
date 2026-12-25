import { relativePathInsideRoot } from '../../file-access/cross-platform-path'
import {
  getOfficialOrcaWorkspaceDir,
  isInOfficialOrcaWorkspaces,
  isSeparateFromOfficialOrca
} from '../../orca-profiles/official-orca'
import type { WorktreeMeta } from '../meta-types'

type CreationRecord = Partial<
  Pick<
    WorktreeMeta,
    | 'orcaCreatedAt'
    | 'orcaCreationSource'
    | 'orcaCreationWorkspaceLayout'
    | 'createdAt'
    | 'createdWithAgent'
  >
>

/** Written only when this app creates a workspace. A push target is not proof: any pushed one gets it. */
export function hasOwnCreationRecord(record: CreationRecord | null | undefined): boolean {
  return Boolean(
    record?.orcaCreatedAt ||
    record?.orcaCreationSource ||
    record?.orcaCreationWorkspaceLayout ||
    record?.createdAt ||
    record?.createdWithAgent
  )
}

/** Official OrcaVIP can share a project with this app and keep its workspaces anywhere, so removal is only
 *  suggested for a workspace this app has on record as its own. */
export function maySuggestRemoval(record: CreationRecord | null | undefined): boolean {
  return !isSeparateFromOfficialOrca() || hasOwnCreationRecord(record)
}

/** In official OrcaVIP's folder and not on record here: never this app's to delete, even when asked. */
export function belongsToOfficialOrca(
  path: string,
  record: CreationRecord | null | undefined
): boolean {
  return (
    isSeparateFromOfficialOrca() &&
    isInOfficialOrcaWorkspaces(path) &&
    !hasOwnCreationRecord(record)
  )
}

/** `homeDir` covers a home folder in an unusual place, which the path alone does not show. */
export function assertNotOfficialOrcaWorkspace(
  path: string,
  record: CreationRecord | null | undefined,
  homeDir: string
): void {
  const folder = getOfficialOrcaWorkspaceDir(homeDir)
  const inThisHome =
    isSeparateFromOfficialOrca() &&
    !hasOwnCreationRecord(record) &&
    relativePathInsideRoot(folder, path) !== null
  if (inThisHome || belongsToOfficialOrca(path, record)) {
    throw new Error(
      `OrcaVIP did not create the workspace at ${path}, so it left it in place. Delete it in the app that made it, or run: git worktree remove "${path}"`
    )
  }
}
