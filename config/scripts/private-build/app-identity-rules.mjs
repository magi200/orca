// Everything that lets this build live beside official Orca, in one place. Order matters.
export const IDENTITY = {
  product: 'OrcaVIP',
  slug: 'orcavip',
  appId: 'io.github.magi200.orcavip',
  port: 6868
}
const { product, slug, appId, port } = IDENTITY

const CODE =
  /^(src|native|tests|config|mobile\/(src|app|scripts|web-entry|modules)|resources\/(win32|linux|darwin))\/|^electron\.vite\.config\.ts$/
const TEXT =
  /^(src|native|tests|mobile\/(src|app|web-entry|locales|modules)|resources\/win32|config\/(nsis|scripts\/desktop-distribution|scripts\/native-build))\/|^config\/electron-builder\.config\.cjs$/

// Skill files in shared folders must stay byte-identical, or each app would keep rewriting the other's.
const NEVER = [
  /^config\/scripts\/private-build\//,
  /^src\/main\/skills\/bundled-skill-install\/bundled-skill-sources\.ts$/,
  /^config\/(patches|scripts\/(release|locale-catalog|diagnostics|macos))\//,
  /^config\/reliability-gates\.jsonc$/,
  /\.(podspec|png|ico|icns|jpg|webp|wasm|gz|zip|exe|node|ttf|woff2?)$/
]
export const isRenamed = (file) =>
  (CODE.test(file) || TEXT.test(file)) && !NEVER.some((skip) => skip.test(file))

const MANAGED_NAMES = [
  'opencode-status',
  'opencode2-status',
  'agent-status',
  'prefill',
  'titlebar-spinner',
  'agent-view',
  'agent-hooks',
  'agent-hook-form',
  'managed-kimi-hooks',
  'managed-dsh-hooks',
  'managed-pi-extension',
  'managed-hooks',
  'windows-setup',
  'terminal-daemon',
  'cookie-import-diag',
  'daemon-host-terminals'
].join('|')

/** `min` is the fewest places the text must be found in the files that ship, so an upstream move of one stops
 *  the build. Tests are renamed too but never counted: upstream adds and removes thousands at a time, and enough
 *  of them would hide a rename that no longer reaches the app. A `testsOnly` rule has nothing to rename there. */
export const RULES = [
  { name: 'own name', files: TEXT, find: /\bMy Orca\b/g, to: product, min: 16 },
  {
    name: 'product name',
    files: TEXT,
    // Kept: request headers, the cloud bot's @handle, macOS helper apps, the terminal name agents know, a test's PC name.
    skip: /^src\/main\/orca-profiles\/managed-policy\//,
    find: /(?<!X-|@|TERM_PROGRAM: '|TERM_PROGRAM: "|"name": ")\bOrca\b(?!\\{0,2}\.app\b| Computer Use| Menu Bar|-Desktop')/g,
    to: product,
    min: 40000
  },
  { name: 'app id', files: CODE, find: /\bcom\.stablyai\.orca\b/g, to: appId, min: 24 },
  {
    name: 'home folder',
    files: CODE,
    find: /(?<![\w)\]}$?.])\.orca(?=-(?:remote|relay|wsl)\b|(?![\w-]))/g,
    to: `.${slug}`,
    min: 300
  },
  // Official Orca claims and deletes any hook whose script sits in a folder called agent-hooks.
  {
    name: 'hook folder',
    files: /^(src|native|tests)\//,
    find: /(?<![\w[-]|(?:main|ipc|api|components|methods|wsl-guest|relay|shared|src|agent-hooks|\.|\.\.)\/)agent-hooks(?![\w\]-])(?!\/(?:installation|server|identity|observations|wsl-relay|transport|first-work|tool-events)\b)/g,
    to: `${slug}-hooks`,
    min: 75
  },
  {
    name: 'environment',
    files: CODE,
    find: /\bORCA_(?=AGENT_HOOK_|USER_DATA\b|USER_DATA_PATH\b|PANE_KEY\b)/g,
    to: `${slug.toUpperCase()}_`,
    min: 560
  },
  {
    name: 'managed files',
    files: CODE,
    find: new RegExp(`(?<![\\w-])orca-(?=(?:${MANAGED_NAMES})(?!\\w))`, 'g'),
    to: `${slug}-`,
    min: 56
  },
  {
    name: 'SSH sockets',
    files: CODE,
    find: /(?<=\/tmp\/|\\\/tmp\\\/)orca-ssh-/g,
    to: `${slug}-ssh-`,
    min: 4
  },
  {
    name: 'status plugin',
    files: /^(src|tests)\//,
    find: /(?<=['"`\s/])orca-status(?=\.json|['"`/\s])/g,
    to: `${slug}-status`,
    min: 11
  },
  {
    name: 'status block',
    files: CODE,
    find: /\bORCA (?=AGENT STATUS HOOKS|MCP SERVERS)/g,
    to: `${slug.toUpperCase()} `,
    min: 6
  },
  {
    name: 'theme and hook file',
    files: /^src\/main\/(claude|copilot)\//,
    find: /\borca\.json\b|(?<=custom:)orca\b/g,
    to: (match) => match.replace('orca', slug),
    min: 6
  },
  {
    name: 'shortcut owner',
    files: /^src\//,
    find: /\bstablyai\/orca\/claude-agent-view\b/g,
    to: `${slug}/claude-agent-view`,
    min: 1
  },
  {
    name: 'git refs',
    files: /^(src|native|tests)\//,
    find: /\brefs\/orca\//g,
    to: `refs/${slug}/`,
    min: 5
  },
  {
    name: 'git ref folder',
    files: /^src\//,
    find: /\brefs\/orca(?=['"`])/g,
    to: `refs/${slug}`,
    min: 0
  },
  {
    name: 'Linux folders',
    files: CODE,
    find: /(?<=\.local\/share\/|\.cache\/|\.config[}]?\/|Application Support\/|XDG_(?:DATA|CACHE|CONFIG)_HOME[^\s"'`]{0,24}\/)orca(?=[/'"`}\s]|\.$|$)/gm,
    to: slug,
    min: 23
  },
  {
    name: 'Linux folders in parts',
    files: /^src\//,
    skip: /\.test\.|test-(?:fixtures?|harness|support)\./,
    find: /(?<='share',\s*)'orca'/g,
    to: `'${slug}'`,
    min: 4
  },
  {
    name: 'Windows folders',
    files: CODE,
    find: /(?<=(?:%APPDATA%|Roaming|Programs)(?:\\\\|\\|\/))orca(?=[\\/"'`])/g,
    to: slug,
    min: 1
  },
  {
    name: 'folders in tests',
    files: /\.test\.|test-(?:fixtures?|harness|support)\./,
    find: /(?<=(?:'Application Support'|'share'|'Roaming'|'\.config'|'\.cache'|[aA]ppData(?:Path)?|xdg-?\w*'?|'Programs'),\s*)'orca'|(?<=(?:xdg-data|xdg-config|app-?data|Application Support)\/)orca(?=[/'"`])/gi,
    to: (match) => match.replace('orca', slug),
    testsOnly: true,
    min: 1
  },
  {
    name: 'workspaces and projects folders',
    files: /^(src|mobile\/src)\//,
    find: /(?<=[~}/\\]|\/)orca(?=[/\\]+(?:workspaces|projects)\b)/g,
    to: slug,
    min: 7
  },
  {
    name: 'workspaces and projects folders in parts',
    files: /^src\//,
    find: /'orca'(?=,\s*'(?:workspaces|projects)\b)/g,
    to: `'${slug}'`,
    min: 3
  },
  {
    name: 'default port',
    files: CODE,
    find: /\b6768\b/g,
    to: String(port),
    skip: /shard-timings|\.svg$/,
    min: 10
  }
]

const at = (file, find, to, count = 1) => ({ file, find, to, count })
const APP_DATA = `'orca')`
/** Single places a general rule cannot tell apart. Each must match exactly `count` times.
 *  A file is found by the end of its path, and must be the only one; common names need their folder. */
export const EDITS = [
  at('profile-state-root.ts', `join(paths.appData, ${APP_DATA}`, `join(paths.appData, '${slug}')`),
  at('codex-home-path-resolution.ts', APP_DATA, `'${slug}')`, 3),
  at('profile/metadata.ts', APP_DATA, `'${slug}')`, 3),
  at('serve-bundle-coordination.ts', APP_DATA, `'${slug}')`),
  at('managed-wsl-codex-home-registry.ts', `segment === 'orca'`, `segment === '${slug}'`),
  at('create-project-defaults.ts', `(trimmedHomeDir, 'orca')`, `(trimmedHomeDir, '${slug}')`),
  at('create-project-defaults.ts', `[\\\\/]orca[\\\\/]projects$`, `[\\\\/]${slug}[\\\\/]projects$`),
  at('appimage-extracted-root.ts', `['orca', 'appimage']`, `['${slug}', 'appimage']`),
  at('onboarding-agent-surface-cohort.test.ts', `join(home, 'orca')`, `join(home, '${slug}')`),
  at('orca-root-trace-read.ts', `['orca', `, `['${slug}', `),
  at('windows-update-install-directory.ts', `'orca.exe'`, `'${slug}.exe'`),
  at('native/windows-cli-launcher/src/main.rs', 'base.join("orca")', `base.join("${slug}")`),
  at('orca-protocol-registration.ts', `ProtocolClient('orca')`, `ProtocolClient('${slug}')`, 2),
  at('config/electron-builder.config.cjs', `schemes: ['orca']`, `schemes: ['${slug}']`),
  // Links arrive under this app's own scheme; everything behind this line keeps upstream's.
  at(
    'deep-link-state.ts',
    'function deepLinkOf(value: string): DeepLink | null {\n',
    `function deepLinkOf(raw: string): DeepLink | null {\n  const value = raw.replace(/^${slug}:/i, 'orca:')\n`
  ),

  // `orca` on the PC's PATH stays official Orca's; only this app's own terminals resolve it here.
  at(
    'bundled-cli-launcher-path.ts',
    `return join(resourcesPath, 'bin', 'orca.exe')\n  }\n  return null\n}\n`,
    `return join(resourcesPath, 'agent-bin', 'orca.exe')
  }
  return null
}

/** The command a person types, on the user's PATH. */
export function getRegisteredLauncherPath(
  platform: NodeJS.Platform,
  resourcesPath: string
): string | null {
  return platform === 'win32'
    ? join(resourcesPath, 'bin', '${slug}.exe')
    : getBundledLauncherPath(platform, resourcesPath)
}
`
  ),
  // The path to register and the launcher it is compared with: renaming only one would end registration.
  at('cli-install-location.ts', 'getBundledLauncherPath', 'getRegisteredLauncherPath', 2),
  at('cli-launcher-path.ts', 'getBundledLauncherPath', 'getRegisteredLauncherPath', 2),
  at(
    'cli-install-environment.ts',
    `platform === 'linux' ? LINUX_CLI_COMMAND_NAME : 'orca'`,
    `platform === 'linux' ? LINUX_CLI_COMMAND_NAME : platform === 'win32' ? '${slug}' : 'orca'`
  ),
  at(
    'serve-pairing-readiness.ts',
    `process.platform === 'linux' ? LINUX_CLI_COMMAND_NAME : 'orca'`,
    `process.platform === 'linux' ? LINUX_CLI_COMMAND_NAME : process.platform === 'win32' ? '${slug}' : 'orca'`
  ),
  at(
    'cli-path-registration.ts',
    `stat(join(directory, 'orca.exe'))`,
    `stat(join(directory, '${slug}.exe'))`
  ),
  at('cli-path-registration.test.ts', `'orca.exe'), 'stub'`, `'${slug}.exe'), 'stub'`, 3),
  at(
    'orca-cli-child-path.ts',
    `const bundledCliBin = join(opts.resourcesPath, 'bin')`,
    `const bundledCliBin = join(opts.resourcesPath, platform === 'win32' ? 'agent-bin' : 'bin')`
  ),
  at('wsl-managed-cli.ts', `? LINUX_CLI_COMMAND_NAME :`, `? '${slug}' :`),
  at(
    'wsl-managed-cli.ts',
    `import {\n  getBundledLauncherPath,\n  LINUX_CLI_COMMAND_NAME\n} from`,
    'import { getBundledLauncherPath } from'
  ),
  at('wsl-cli-status.ts', `WSL_COMMAND_NAME = 'orca-ide'`, `WSL_COMMAND_NAME = '${slug}'`),
  at('wsl-cli-scripts.ts', '(?:orca|orca-ide)$', `(?:orca|orca-ide|${slug})$`),
  at(
    'runtime-compatibility.ts',
    `export function resolveInvokedCliCommand(): string {\n`,
    `export function resolveInvokedCliCommand(): string {\n  if (process.env.ORCAVIP_CLI_NAME === '${slug}') {\n    return '${slug}'\n  }\n`
  ),
  at(
    'native/windows-cli-launcher/src/main.rs',
    '    env::set_var("ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER", "1");\n',
    `    env::set_var("ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER", "1");
    if launcher.file_stem() == Some(OsStr::new("${slug}")) {
        env::set_var("ORCAVIP_CLI_NAME", "${slug}");
    } else {
        env::remove_var("ORCAVIP_CLI_NAME");
    }
`
  ),
  at(
    'config/scripts/desktop-distribution/runtime-verification/smoke-packaged-cli.mjs',
    `'resources', 'bin', 'orca.exe'`,
    `'resources', 'agent-bin', 'orca.exe'`
  ),
  at(
    'config/scripts/runtime-verification/skills-cli/verify-skills-cli-runtime.cjs',
    `'# Orca CLI'`,
    `'# ${product} CLI'`
  ),
  at(
    'config/scripts/build/mobile-web-app/build-mobile-web-app-bundle.mjs',
    '<title>Orca</title>',
    `<title>${product}</title>`
  ),

  // Started from official Orca's terminal, this app must not pass on that terminal's identity.
  at(
    'inherited-orca-identity-env.ts',
    `readonly string[] = [\n  'ORCA_TERMINAL_HANDLE',\n`,
    `readonly string[] = [
  'ORCA_TERMINAL_HANDLE',
  'ORCA_PANE_KEY',
  'ORCA_AGENT_HOOK_PORT',
  'ORCA_AGENT_HOOK_TOKEN',
  'ORCA_AGENT_HOOK_ENDPOINT',
  'ORCA_AGENT_HOOK_ENV',
  'ORCA_AGENT_HOOK_VERSION',
  'ORCA_AGENT_HOOK_ROOT',
  'ORCA_USER_DATA_PATH',
`
  ),

  // No Mac builds or tests the darwin server for this app, so a Mac SSH host is told it is unsupported.
  at(
    'node-runtime-pin.ts',
    'ORCAD_TEMPLATE_TARGETS: readonly ServerTarget[] = SERVER_TARGETS\n',
    `ORCAD_TEMPLATE_TARGETS: readonly ServerTarget[] = SERVER_TARGETS.filter(
  (target) => !target.startsWith('darwin-')
)\n`
  ),

  // The fork's v1.4.321 release still installs over official Orca, so no path may offer it.
  at(
    'updater-daemon-protocol-hold.ts',
    `import type { UpdaterCodedMessage } from`,
    'import { updaterCodedMessage, type UpdaterCodedMessage } from'
  ),
  at(
    'updater-daemon-protocol-hold.ts',
    `(info: {
  version: string
}): UpdaterCodedMessage | null {
`,
    `(info: {
  version: string
  files?: { url?: string }[]
}): UpdaterCodedMessage | null {
  // The fork's v1.4.321 release installs over official Orca, so no path may offer it.
  if (info.files?.some(({ url }) => /(?:^|\\/)orca-windows-setup/.test(url ?? ''))) {
    return updaterCodedMessage('releaseNotReady')
  }
`
  )
]

/** New files, made from existing ones so they follow upstream. */
export const COPIES = [
  {
    from: 'resources/win32/bin/orca.cmd',
    to: `resources/win32/bin/${slug}.cmd`,
    replace: [/\borca\.(exe|cmd)\b/g, `${slug}.$1`]
  }
]

/** Badged icons; overwritten here, not patched, so an upstream redesign never causes a conflict. */
export const ICONS = {
  'app.ico': 'resources/build/icon.ico',
  'app.png': 'resources/build/icon.png',
  'window.png': 'resources/icon.png'
}
export const WEB_ICONS = {
  file: 'src/main/runtime/rpc/transports/websocket/mobile-web-app-icons.ts',
  sizes: ['180', '512']
}

/** Files that want the launcher of this app's own terminals or processes, not the command on the user's PATH. */
const OWN_LAUNCHER_FILES = [
  'bundled-cli-launcher-path',
  'linux-bare-orca-dispatcher',
  'linux-terminal-orca-cli-shim',
  'orca-cli-child-path',
  'wsl-managed-cli',
  'codex-shell-launch-preflight',
  'claude-agent-teams-shim-env',
  'windows-administrator-restart',
  'windows-administrator-status'
].join('|')

/** Shared names that must not survive in shipped code. */
export const FORBIDDEN = [
  // A new file must be renamed above or listed as an own launcher: missed, `orcavip` would leave the PATH.
  {
    name: 'official command launcher',
    files: /^src\//,
    find: /\bgetBundledLauncherPath\b/,
    allow: new RegExp(`/(?:${OWN_LAUNCHER_FILES})\\.ts$`)
  },
  {
    name: 'official command name',
    files: /^src\//,
    find: /\bLINUX_CLI_COMMAND_NAME\s*:\s*['"`]orca['"`]|['"`]bin['"`],\s*['"`]orca\.exe['"`]/
  },
  {
    name: 'official app id',
    files: /^(src|native|config\/(nsis|electron-builder))/,
    find: /com\.stablyai\.orca/
  },
  {
    name: 'official home folder',
    files: /^(src|native|config\/nsis)\//,
    find: /(?<![\w)\]}$?.])\.orca(?=[/\\'"`])/
  },
  {
    name: 'official hook variables',
    files: /^(src|native)\//,
    find: /\bORCA_(?:AGENT_HOOK_(?!S_SEGMENT)|PANE_KEY)/,
    allow: /inherited-orca-identity-env\.ts$/
  },
  {
    name: 'official local folder',
    files: /^(src|config\/nsis)\//,
    find: /LOCALAPPDATA[^\n]{0,20}[\\/]Orca\b|LOCAL_HOST_ROOT_NAME = 'Orca'/
  },
  {
    name: 'official background service',
    files: /^config\/nsis\//,
    find: /"orca-terminal-daemon|"Orca\./
  },
  { name: 'official port', files: /^src\/main\//, find: /DEFAULT_WS_PORT = 6768/ },
  { name: 'official links', files: /^src\/main\//, find: /ProtocolClient\('orca'\)/ }
]

/** Code that may name official Orca's data folder, each with its reason. Everything else stops the build. */
export const OFFICIAL_FOLDER_EXCEPTIONS = [
  {
    file: 'external-palette-watcher.ts',
    code: [`join(configHome, 'orca', 'theme.toml')`],
    reason: 'A theme the user writes by hand; it is only read, so both apps may show it.'
  },
  {
    file: 'official-orca.ts',
    code: [`const OFFICIAL_NAME = 'orca'`, `OFFICIAL_NAME, 'workspaces'`],
    reason: "Tells official Orca's workspaces apart from this app's own, so they are left alone."
  },
  {
    file: 'settings-file-path.ts',
    code: [
      `join(home, 'Library', 'Application Support', 'orca')`,
      `join(process.env.APPDATA, 'orca')`,
      `join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'orca')`
    ],
    reason:
      'Only compared with, never opened. Renaming it would move the settings file of installed copies.'
  }
]
