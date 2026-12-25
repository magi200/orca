import {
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

export function assertNotOfficialOrcaWorkspace(
  path: string,
  record: CreationRecord | null | undefined
): void {
  if (belongsToOfficialOrca(path, record)) {
    throw new Error(
      `OrcaVIP did not create the workspace at ${path}, so it left it in place. Delete it in the app that made it.`
    )
  }
}
