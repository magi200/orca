import { describe, expect, it } from 'vitest'
import { editText, locateFile, officialFolderLine } from './app-identity-checks.mjs'
import { EDITS, OFFICIAL_FOLDER_EXCEPTIONS } from './app-identity-rules.mjs'

describe("official Orca's data folder", () => {
  const line = (code, name = 'main/brand-new-file.ts') => officialFolderLine(`src/${name}`, code)

  it.each([
    `join(appData, 'orca')`,
    `join(app.getPath('appData'), 'orca', 'state.json')`,
    `join(process.env.APPDATA, "orca")`,
    `join(process.env.XDG_DATA_HOME ?? fallback, 'orca')`,
    `join(homedir(), '.local', 'share', 'orca', 'codex-index-pending')`,
    `join(home, '.config', 'orca')`,
    `join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'orca')`,
    `const ROOT = [\n  '.local',\n  'share',\n  'orca',\n  'accounts'\n]`,
    `join(root, 'orca', 'accounts')`,
    `join(home, 'orca', 'projects')`,
    `join(home, 'orca/projects')`,
    `resolve(root, 'orca', 'accounts')`,
    `return [trimmedHomeDir, 'orca', 'workspaces'].join(separator)`,
    `return [root,\n  'orca'\n].join('/')`,
    `const CACHE_DIR_SEGMENTS = ['orca', 'appimage'] as const`,
    `const parts = ['orca', 'workspaces']`,
    `join(resolveXdgDir(env.XDG_DATA_HOME, join(home, '.local', 'share')), 'orca')`,
    `const NAME = 'orca'\nconst dir = join(appData, NAME)`,
    `const dir = '~/.config/orca/theme.toml'`,
    'const dir = `${home}/.local/share/orca/accounts`',
    `'"\${XDG_CONFIG_HOME:-$HOME/.config}/orca"'`,
    String.raw`'set "DIR=%APPDATA%\\orca\\hooks"'`,
    'const dir = `${appData}/orca`',
    `const dir = appData + '/orca'`
  ])('stops a new file with %s', (code) => {
    expect(line(`// first line\n${code}`)).toBeGreaterThanOrEqual(2)
  })

  it('stops native code too', () => {
    expect(officialFolderLine('native/tool/src/main.rs', 'let dir = base.join("orca");')).toBe(1)
  })

  it.each([
    `join(appData, 'orcavip')`,
    `join(home, '.local', 'bin', 'orca')`,
    `join(shimDir, 'orca')`,
    `join(resourcesPath, 'bin', 'orca')`,
    `const command = ['orca', 'automations', 'runs']`,
    `run(['orca', ...args])`,
    `const names = linux ? ['orca', 'orca-ide'] : ['orca']`,
    `types: ['orca', 'node']`,
    `const BOT_OWNER_NAMES = [\n  'orca',\n  'codex'\n]`,
    `const COMMAND = 'orca'\nspawn(COMMAND, ['status'])\njoin(binDir, COMMAND)`,
    `import { test } from 'orca/testing'`,
    `{ provider: 'orca', clientMessageId }`,
    `repo: 'stablyai/orca'`,
    `'/opt/orca/resources'`,
    `'~/.local/share/orca-relay'`,
    '// Run `orca status` in ~/.config or elsewhere'
  ])('lets %s pass', (code) => {
    expect(line(code)).toBeNull()
  })

  it.each(['main/a.test.ts', 'cli/bot-eval/host.ts'])('ignores %s, which never ships', (name) => {
    expect(line(`join(appData, 'orca')`, name)).toBeNull()
  })

  it('excuses only the listed code, each with a reason', () => {
    for (const { file, code, reason } of OFFICIAL_FOLDER_EXCEPTIONS) {
      expect(reason).toMatch(/\w{3,}/)
      const path = `main/somewhere/${file}`
      expect(line(code.join('\n'), path)).toBeNull()
      expect(line(`${code.join('\n')}\njoin(appData, 'orca')`, path)).toBe(code.length + 1)
      expect(line(code.join('\n'))).not.toBeNull()
    }
  })
})

describe('the files the rename edits', () => {
  const real = 'app/cli/profile/metadata.ts'
  const links = 'app/main/deep-link-state.ts'

  it('finds each by the end of its path and says nothing', () => {
    expect(locateFile([real, links], 'profile/metadata.ts')).toEqual({ path: real })
    expect(locateFile([real, links], 'deep-link-state.ts')).toEqual({ path: links })
    expect(locateFile(['config/a.cjs'], 'config/a.cjs')).toEqual({ path: 'config/a.cjs' })
  })

  it('is not disturbed by another file of that name, wherever it is', () => {
    const others = ['metadata.ts', 'app/bots/metadata.ts', 'app/user-profile/metadata.ts']
    expect(locateFile([...others, real], 'profile/metadata.ts')).toEqual({ path: real })
  })

  it('reports a file that moved to another folder', () => {
    const now = 'app/cli/identity/metadata.ts'
    expect(locateFile([now], 'profile/metadata.ts')).toEqual({ path: now, moved: true })
  })

  it('stops when a file is gone', () => {
    expect(locateFile([real], 'deep-link-state.ts')).toEqual({
      problem: 'deep-link-state.ts is gone, and no other file is called deep-link-state.ts'
    })
  })

  it('stops when it cannot tell which file is meant', () => {
    expect(locateFile([links, 'deep-link-state.ts'], 'deep-link-state.ts').problem).toMatch(
      /^2 files end in deep-link-state\.ts: /
    )
    expect(locateFile(['a/metadata.ts', 'b/metadata.ts'], 'profile/metadata.ts').problem).toMatch(
      /^profile\/metadata\.ts is gone, and 2 other files are called metadata\.ts: /
    )
  })

  it('stops when an unrelated file took the name', () => {
    const edit = EDITS.find(({ file }) => file === 'profile/metadata.ts')
    const original = `${edit.find}\n`.repeat(edit.count)
    expect(editText(original, edit)).toEqual({ text: `${edit.to}\n`.repeat(edit.count) })
    for (const text of ['export const title = 1\n', original + edit.find]) {
      expect(editText(text, edit)).toMatchObject({
        text,
        problem: expect.stringMatching(/^profile\/metadata\.ts: found \d of 3: /)
      })
    }
  })
})
