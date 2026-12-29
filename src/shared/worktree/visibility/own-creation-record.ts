import { relativePathInsideRoot } from '../../file-access/cross-platform-path'
import {
  getOfficialOrcaName,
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

/** The last check before files go. `homeDir` covers a home folder in an unusual place, which the path alone
 *  does not show. `confirmed`: a person was told that this app did not make it, and still wants it gone. */
export function assertMayDeleteWithRecord(
  path: string,
  record: CreationRecord | null | undefined,
  homeDir: string,
  confirmed = false
): void {
  if (!isSeparateFromOfficialOrca() || hasOwnCreationRecord(record)) {
    return
  }
  const folder = getOfficialOrcaWorkspaceDir(homeDir)
  if (relativePathInsideRoot(folder, path) !== null || belongsToOfficialOrca(path, record)) {
    throw new Error(
      `OrcaVIP did not create the workspace at ${path}, so it left it in place. Only a person may decide to delete it: in the app that made it, or with: git worktree remove "${path}"`
    )
  }
  if (!confirmed) {
    throw new Error(
      `OrcaVIP did not create the workspace at ${path}, so it left it in place. ${getOfficialOrcaName()} may still be using it. Only a person can delete it: in the OrcaVIP window, web app or phone app, which ask first.`
    )
  }
}
