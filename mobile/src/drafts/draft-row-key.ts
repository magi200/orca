// The store refuses keys past 512 characters; a long worktree path or id is hashed instead.
const MAX_KEY_LENGTH = 512

function fnv1a(text: string, seed: number): string {
  let hash = seed
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** A 64-bit fingerprint of `text`, for keys and for telling whether text a draft was typed against changed. */
export function draftTextHash(text: string): string {
  return `${fnv1a(text, 0x811c9dc5)}${fnv1a(text, 0x01000193)}`
}

/** `draft:<namespace>:<worktree or ''>:<id>` */
export function bareDraftRowKey(namespace: string, worktreeId: string, id: string): string {
  const key = `draft:${namespace}:${worktreeId}:${id}`
  if (key.length <= MAX_KEY_LENGTH) {
    return key
  }
  const rest = `${worktreeId}:${id}`
  return `draft:${namespace}:#${draftTextHash(rest)}`
}
