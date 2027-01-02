import { describe, expect, it } from 'vitest'
import { officialFolderLine } from './app-identity-checks.mjs'
import { OFFICIAL_FOLDER_EXCEPTIONS } from './app-identity-rules.mjs'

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
      expect(line(code.join('\n'))).toBe(1)
    }
  })
})
