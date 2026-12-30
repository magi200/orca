// An installed copy may have saved the default from before this app had its own workspaces folder.
import {
  closeTestStores,
  createStore,
  testState,
  writeDataFile
} from '../../persistence-test-harness'
import { homedir, tmpdir } from 'node:os'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  getDefaultPersistedState,
  getDefaultWorkspaceDir
} from '../../../../shared/orca-profiles/constants'
import { getOfficialOrcaWorkspaceDir } from '../../../../shared/orca-profiles/official-orca'
import {
  defaultProjectsDirectory,
  getDefaultCreateProjectParent
} from '../../../runtime/repositories/default-create-project-parent'

vi.mock('electron', () => ({
  app: { getPath: () => testState.dir },
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (plaintext: string) => Buffer.from(plaintext, 'utf-8'),
    decryptString: (ciphertext: Buffer) => ciphertext.toString('utf-8')
  }
}))
vi.mock('../../../telemetry/client', () => ({ track: vi.fn() }))
// Under upstream's own name both folders are one; the rule is judged as the separate app.
vi.mock('../../../../shared/orca-profiles/official-orca', async (original) => ({
  ...(await original<object>()),
  isSeparateFromOfficialOrca: () => true
}))

const oldDefault = getOfficialOrcaWorkspaceDir(homedir())
const ownDefault = getDefaultWorkspaceDir(homedir())

beforeEach(() => {
  testState.dir = mkdtempSync(join(tmpdir(), 'orca-own-workspaces-'))
})
afterEach(async () => {
  await closeTestStores()
  rmSync(testState.dir, { recursive: true, force: true })
})

async function load(settings: Record<string, unknown>) {
  const defaults = getDefaultPersistedState(homedir())
  writeDataFile({ ...defaults, settings: { ...defaults.settings, ...settings } })
  return (await createStore()).getSettings()
}

it.each([oldDefault, `${oldDefault}/`, oldDefault.replace(homedir(), '~')])(
  'takes the saved old default %s as untouched and never claims that folder',
  async (workspaceDir) => {
    const settings = await load({ workspaceDir })
    expect(settings.workspaceDir).toBe(ownDefault)
    expect(settings.workspaceDirHistory).toEqual([])
    expect(getDefaultCreateProjectParent(settings)).toBe(defaultProjectsDirectory(homedir()))
  }
)

it('keeps a custom folder, and suggests new projects there', async () => {
  const workspaceDir = join(testState.dir, 'my-workspaces')
  const settings = await load({ workspaceDir })
  expect(settings.workspaceDir).toBe(workspaceDir)
  expect(getDefaultCreateProjectParent(settings)).toBe(workspaceDir)
})

it('suggests no project inside the old default before the setting is saved again', () => {
  expect(getDefaultCreateProjectParent({ workspaceDir: oldDefault })).toBe(
    defaultProjectsDirectory(homedir())
  )
})
