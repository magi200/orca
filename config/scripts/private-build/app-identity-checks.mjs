// What the rename decides about one file; apply-app-identity.mjs does the reading and writing.
import { OFFICIAL_FOLDER_EXCEPTIONS } from './app-identity-rules.mjs'

// Also upstream's agent benchmarks: they never run in the app.
const NOT_SHIPPED =
  /\.test\.|__fixtures__|\/fixtures\/|\.fixture\.|test-(?:fixtures?|harness|support)\.|-eval\//

/** A place in the text where official Orca's data folder is still used, or -1.
 *  The name alone means many things (the command, a chat's author), so only a folder's surroundings count. */
export function findOfficialFolder(text) {
  const base = String.raw`(?:share|state|\.config|\.cache|\.local|Application Support|Roaming|Local|AppData|Programs)`
  const owner = String.raw`(?:appData|APPDATA|XDG_\w+_HOME|(?:config|data|cache|state|user)(?:Home|Dir|Root|Path)|\bhome\w*|tmpdir)`
  const places = [
    // join(home, '.config', 'orca'), or the same parts in a list
    new RegExp(String.raw`(['"\x60])${base}\1\)?\s*,\s*(['"\x60])orca\2`),
    // join(appData, 'orca')
    new RegExp(String.raw`${owner}[^,\n]{0,30},\s*(['"\x60])orca\1`, 'i'),
    // join(anything, 'orca', 'more')
    /\bjoin\((?:[^()'"`]|\([^()]*\)){0,200}(['"`])orca\1\s*,/,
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
