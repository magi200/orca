// Turns the patched source into OrcaVIP. Stops when upstream moved something a rule relies on.
import { execFileSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  COPIES,
  EDITS,
  FORBIDDEN,
  ICONS,
  isRenamed,
  RULES,
  WEB_ICONS
} from './app-identity-rules.mjs'

const root = path.resolve(process.argv[2] ?? '.')
const problems = []
const contents = new Map()
const named = execFileSync(
  'git',
  ['grep', '-lziI', '-e', 'orca', '-e', '6768', '-e', 'agent-hooks', '--', '.'],
  { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
)
const edited = EDITS.map(({ file }) => file)
for (const file of new Set([
  ...named.split('\0').filter((name) => name && isRenamed(name)),
  ...edited
])) {
  const before = readFileSync(path.join(root, file), 'utf8')
  const windows = before.includes('\r\n')
  contents.set(file, { before, windows, text: windows ? before.replaceAll('\r\n', '\n') : before })
}

for (const { name, files, skip, find, to, min } of RULES) {
  let count = 0
  for (const [file, entry] of contents) {
    if (!files.test(file) || skip?.test(file)) {
      continue
    }
    entry.text = entry.text.replace(find, (match) => {
      count += 1
      return typeof to === 'function' ? to(match) : to
    })
  }
  console.log(`${name}: ${count}`)
  if (count < min) {
    problems.push(`rule "${name}" matched ${count} times, expected at least ${min}`)
  }
}

for (const { file, find, to, count } of EDITS) {
  const entry = contents.get(file)
  const found = entry ? entry.text.split(find).length - 1 : 0
  if (found !== count) {
    problems.push(`${file}: found ${found} of ${count}: ${find.split('\n')[0]}`)
  } else {
    entry.text = entry.text.split(find).join(to)
  }
}

for (const { name, files, find, allow } of FORBIDDEN) {
  for (const [file, { text }] of contents) {
    if (!files.test(file) || allow?.test(file) || /\.test\.|__fixtures__|\/fixtures\//.test(file)) {
      continue
    }
    const line = text.split('\n').findIndex((value) => find.test(value))
    if (line !== -1) {
      problems.push(`${name} is back: ${file}:${line + 1}`)
    }
  }
}

if (problems.length) {
  for (const problem of problems) {
    console.error(`::error::${problem}`)
  }
  process.exit(1)
}
let changed = 0
for (const [file, { before, windows, text }] of contents) {
  const after = windows ? text.replaceAll('\n', '\r\n') : text
  if (after === before) {
    continue
  }
  writeFileSync(path.join(root, file), after)
  changed += 1
}
for (const { from, to, replace } of COPIES) {
  writeFileSync(
    path.join(root, to),
    readFileSync(path.join(root, from), 'utf8').replace(...replace)
  )
}
const icons = path.join(import.meta.dirname, 'icons')
for (const [from, to] of Object.entries(ICONS)) {
  copyFileSync(path.join(icons, from), path.join(root, to))
}
const webIcons = path.join(root, WEB_ICONS.file)
writeFileSync(
  webIcons,
  WEB_ICONS.sizes.reduce(
    (text, size) => {
      const icon = readFileSync(path.join(icons, `web-${size}.png`)).toString('base64')
      const next = text.replace(new RegExp(`('${size}':\\s*)'[A-Za-z0-9+/=]+'`), `$1'${icon}'`)
      if (next === text) {
        throw new Error(`${WEB_ICONS.file} has no ${size} icon`)
      }
      return next
    },
    readFileSync(webIcons, 'utf8')
  )
)
console.log(`Renamed ${changed} files`)
