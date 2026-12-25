import { lstat, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseWslUncPath, toWindowsWslPath } from '../../../shared/file-access/wsl-paths'
import { parseGitdirMarkerPayload } from '../../../shared/git/metadata/gitdir-marker-payload'
import { isMissingPathError } from '../../ipc/worktrees/stat-worker/worktree-stat-missing-backoff'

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

/** 'absent' when nothing is at the path. Null when what is there cannot be read, or has a mark that this app
 *  did not finish writing: then nothing says that it is this app's. */
export async function readLinkedCheckout(
  worktreePath: string,
  wslDistro?: string
): Promise<LinkedCheckout | 'absent' | null> {
  try {
    if (await isAbsent(worktreePath)) {
      return 'absent'
    }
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
    const names = await readdir(gitDir)
    if (!names.includes('gitdir')) {
      return null
    }
    const markedAt = names.includes(MARK)
      ? Number(await readFile(join(gitDir, MARK), 'utf8'))
      : undefined
    if (markedAt !== undefined && !(markedAt > 0)) {
      return null
    }
    return {
      gitDir,
      writtenAt: entry.mtimeMs,
      inode: entry.ino,
      ...(markedAt === undefined ? {} : { markedAt })
    }
  } catch {
    return null
  }
}

async function isAbsent(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return false
  } catch (error) {
    return isMissingPathError(error)
  }
}

export async function markOwnCheckout(gitDir: string, createdAt: number): Promise<void> {
  await writeFile(join(gitDir, MARK), `${createdAt}\n`, { flag: 'wx' }).catch((error: unknown) => {
    console.warn('Could not mark a workspace as made by this app', error)
  })
}
