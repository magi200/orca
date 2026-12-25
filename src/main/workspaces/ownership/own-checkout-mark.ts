import { lstat, readFile, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseWslUncPath, toWindowsWslPath } from '../../../shared/file-access/wsl-paths'
import { parseGitdirMarkerPayload } from '../../../shared/git/metadata/gitdir-marker-payload'

/** Lies in the checkout's own folder inside `.git/worktrees`, so Git deletes it with the checkout and a
 *  new one at the same path starts without it. */
const MARK = 'orcavip-created'

export type LinkedCheckout = {
  gitDir: string
  /** When Git wrote the checkout's `.git` file. */
  writtenAt: number
  /** Of that file; a multi-repo workspace saves it for each of its checkouts. */
  inode: number
  /** When this app made the checkout; absent without a mark. */
  markedAt?: number
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/** Null when there is no readable linked checkout, so nothing can be said about who made it. */
export async function readLinkedCheckout(
  worktreePath: string,
  wslDistro?: string
): Promise<LinkedCheckout | null> {
  try {
    const gitFile = join(worktreePath, '.git')
    const entry = await lstat(gitFile)
    const named = entry.isFile() ? parseGitdirMarkerPayload(await readFile(gitFile, 'utf8')) : null
    if (!named) {
      return null
    }
    const distro = parseWslUncPath(worktreePath)?.distro ?? wslDistro
    const gitDir =
      distro && named.startsWith('/')
        ? toWindowsWslPath(named, distro)
        : resolve(worktreePath, named)
    if (!(await stat(join(gitDir, 'gitdir'))).isFile()) {
      return null
    }
    const mark = await readFile(join(gitDir, MARK), 'utf8').catch((error: unknown) => {
      if (isMissing(error)) {
        return null
      }
      throw error
    })
    return {
      gitDir,
      writtenAt: entry.mtimeMs,
      inode: entry.ino,
      ...(mark === null ? {} : { markedAt: Number(mark) || entry.mtimeMs })
    }
  } catch {
    return null
  }
}

export async function markOwnCheckout(gitDir: string, createdAt: number): Promise<void> {
  await writeFile(join(gitDir, MARK), `${createdAt}\n`, { flag: 'wx' }).catch((error: unknown) => {
    console.warn('Could not mark a workspace as made by this app', error)
  })
}
