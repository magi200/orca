// What the rename decides about one file; apply-app-identity.mjs does the reading and writing.
import { OFFICIAL_FOLDER_EXCEPTIONS } from './app-identity-rules.mjs'

// Also upstream's agent benchmarks: they never run in the app.
const NOT_SHIPPED =
  /\.test\.|__fixtures__|\/fixtures\/|\.fixture\.|test-(?:fixtures?|harness|support)\.|-eval\//

const APP_FILES =
  /^(?:src|native|resources|mobile\/(?:src|app|web-entry|modules|locales)|config\/nsis)\/|^(?:config\/electron-builder\.config\.cjs|electron\.vite\.config\.ts)$/
const TEST_FOLDERS = /(?:^|\/)(?:tests?|__tests__|component-fixtures)\//i

/** Whether a file is part of the app a person installs, not a test, a build script or a sample. */
export const isShipped = (file) =>
  APP_FILES.test(file) && !NOT_SHIPPED.test(file) && !TEST_FOLDERS.test(file)

/** Applies one rule to every file, and says so when too few places in the app itself were found. */
export function applyRule({ name, files, skip, find, to, min, testsOnly = false }, contents) {
  let shipped = 0
  let others = 0
  for (const [file, entry] of contents) {
    if (!files.test(file) || skip?.test(file)) {
      continue
    }
    let count = 0
    entry.text = entry.text.replace(find, (match) => {
      count += 1
      return typeof to === 'function' ? to(match) : to
    })
    if (isShipped(file)) {
      shipped += count
    } else {
      others += count
    }
  }
  const counted = testsOnly ? others : shipped
  return {
    shipped,
    others,
    problem:
      counted < min
        ? `rule "${name}" matched ${counted} times in ${testsOnly ? 'tests' : 'the app'}, expected at least ${min}`
        : null
  }
}

/** A place in the text where official Orca's data folder is still used, or -1.
 *  The name alone means many things (the command, a chat's author), so only a folder's surroundings count. */
export function findOfficialFolder(source) {
  // const NAME = 'orca' ... join(appData, NAME) reads like join(appData, 'orca'); lines stay the same.
  const constants = [...source.matchAll(/\bconst (\w+)(?::[^=\n]+)? = (['"`])orca\2/g)]
  const text = constants.reduce(
    (left, [, name]) =>
      left.replace(new RegExp(String.raw`(?<!const |[\w.$])${name}\b`, 'g'), `'orca'`),
    source
  )
  const base = String.raw`(?:share|state|\.config|\.cache|\.local|Application Support|Roaming|Local|AppData|Programs)`
  const owner = String.raw`(?:appData|APPDATA|XDG_\w+_HOME|(?:config|data|cache|state|user)(?:Home|Dir|Root|Path)|\bhome\w*|tmpdir)`
  const places = [
    // join(home, '.config', 'orca'), or the same parts in a list
    new RegExp(String.raw`(['"\x60])${base}\1\){0,3}\s*,\s*(['"\x60])orca\2`),
    // join(appData, 'orca')
    new RegExp(String.raw`${owner}[^,\n]{0,30},\s*(['"\x60])orca\1`, 'i'),
    // join(anything, 'orca', 'more') and join(anything, 'orca/more'), also with resolve
    /\b(?:join|resolve)\((?:[^()'"`]|\([^()]*\)){1,200}(['"`])orca(?:\1\s*,|[\\/])/,
    // [homeDir, 'orca', 'more'], joined later; a command list starts with its command instead
    /\[\s*(?:\.\.\.)?[\w.]*(?:home|dir|root|path|folder)\w*(?:\([^()]*\))?\s*,\s*(['"`])orca\1/i,
    // const CACHE_SEGMENTS = ['orca', 'more']
    /\b\w*(?:SEGMENTS?|PARTS|DIRS?|FOLDERS?|PATHS?)\w*(?::[^=\n]+)?\s*=\s*\[(?:[^\]'"`]|(['"`])[\w. -]+\1){0,20}(['"`])orca\2/i,
    // 'orca', 'workspaces' in any list or call: words that name a folder and no command
    /(['"`])orca\1\s*,\s*(['"`])(?:workspaces|projects|appimage|cache|logs|data|state)(?:\2|[\\/])/,
    // ~/.config/orca, %APPDATA%\orca, ${XDG_DATA_HOME:-$HOME/.local/share}/orca
    /(?:\.local[\\/]+(?:share|state)|\.cache|\.config|Application Support|APPDATA%?|AppData[\\/]+\w+|Roaming|XDG_\w+_HOME[^\s"'`]{0,24})[})"']*[\\/]+orca(?=[\\/'"`}\s]|$)/m,
    // `${appData}/orca`, appData + '/orca'
    new RegExp(
      String.raw`${owner}\w*(?:\([^()]*\))?(?:\}|\s*\+\s*['"\x60])[\\/]+orca(?![\w.-])`,
      'i'
    ),
    // ~/orca/more
    /(?:~|\$HOME|\$\{HOME\}|%USERPROFILE%)[\\/]+orca[\\/]/,
    // base.join("orca") in Rust
    /\.(?:join|push)\("orca"\)/
  ]
  const found = places.map((place) => text.search(place)).filter((index) => index !== -1)
  return found.length ? Math.min(...found) : -1
}

/** The line that still uses official Orca's data folder, or null. */
export function officialFolderLine(file, text) {
  if (!/^(?:src|native|config\/nsis|resources\/win32)\//.test(file) || NOT_SHIPPED.test(file)) {
    return null
  }
  const known = OFFICIAL_FOLDER_EXCEPTIONS.filter((entry) => file.endsWith(`/${entry.file}`))
  // Blanked, not skipped: another use in the same file still counts.
  const rest = known
    .flatMap(({ code }) => code)
    .reduce((left, code) => left.replaceAll(code, (match) => match.replace(/[^\n]/g, ' ')), text)
  const index = findOfficialFolder(rest)
  return index === -1 ? null : rest.slice(0, index).split('\n').length
}

/** The line of a file that ships where a forbidden name is back, or null. */
export function forbiddenLine({ files, find, allow }, file, text) {
  if (!files.test(file) || allow?.test(file) || /\.test\.|__fixtures__|\/fixtures\//.test(file)) {
    return null
  }
  const line = text.split('\n').findIndex((value) => find.test(value))
  return line === -1 ? null : line + 1
}

/** Finds a file by the end of its path. Upstream sorts files into other folders often, so one that kept
 *  only its name still counts, as long as no other file has that name. */
export function locateFile(tracked, file) {
  const ending = tracked.filter((name) => name === file || name.endsWith(`/${file}`))
  if (ending.length === 1) {
    return { path: ending[0] }
  }
  if (ending.length > 1) {
    return {
      problem: `${ending.length} files end in ${file}: ${ending.join(', ')}; add a folder to its name in app-identity-rules.mjs`
    }
  }
  const name = file.slice(file.lastIndexOf('/') + 1)
  const named = tracked.filter((path) => path === name || path.endsWith(`/${name}`))
  if (named.length === 1) {
    return { path: named[0], moved: true }
  }
  return {
    problem: named.length
      ? `${file} is gone, and ${named.length} other files are called ${name}: ${named.join(', ')}`
      : `${file} is gone, and no other file is called ${name}`
  }
}

/** Replaces one place, or says that the file no longer holds what the rule expects. */
export function editText(text, { file, find, to, count }) {
  const parts = text.split(find)
  return parts.length - 1 === count
    ? { text: parts.join(to) }
    : {
        text,
        problem: `${file}: found ${parts.length - 1} of ${count}: ${find.split('\n')[0]}`
      }
}
