// Lists what an upstream sync left for the Vietnamese catalog; it reports and never fails.
//   node mobile/scripts/report-vi-translation-gaps.mjs            list new, changed and removed keys
//   node mobile/scripts/report-vi-translation-gaps.mjs --record   after translating: remember the English
// `--record key ...` records only those keys, leaving other changed ones listed.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url))
const SOURCE_PATH = path('./vi-english-source.json')

function flatten(node, prefix = '', entries = new Map()) {
  for (const [key, value] of Object.entries(node)) {
    const full = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') {
      entries.set(full, value)
    } else {
      flatten(value, full, entries)
    }
  }
  return entries
}

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const english = flatten(read(path('../src/i18n/locales/en.json')))
const vietnamese = flatten(read(path('../src/i18n/locales/vi.json')))
let source = {}
try {
  source = read(SOURCE_PATH)
} catch (error) {
  if (error.code !== 'ENOENT') {
    throw error
  }
}
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 12)

const [flag, ...only] = process.argv.slice(2)
if (flag === '--record') {
  const next = {}
  for (const [key, text] of english) {
    if (!vietnamese.has(key)) {
      continue
    }
    const value = only.length === 0 || only.includes(key) ? hash(text) : source[key]
    if (value) {
      next[key] = value
    }
  }
  writeFileSync(SOURCE_PATH, `${JSON.stringify(next, null, 2)}\n`)
  console.log(`Recorded the English of ${Object.keys(next).length} translated keys.`)
} else {
  const missing = [...english.keys()].filter((key) => !vietnamese.has(key))
  const changed = [...english].filter(
    ([key, text]) => vietnamese.has(key) && source[key] !== hash(text)
  )
  const removed = [...vietnamese.keys()].filter((key) => !english.has(key))
  const list = (heading, lines) => {
    console.log(`${heading}: ${lines.length}`)
    for (const line of lines) {
      console.log(`  ${line}`)
    }
  }
  list(
    'New in English (shown in English until translated)',
    missing.map((key) => `${key} = ${JSON.stringify(english.get(key))}`)
  )
  list(
    'English changed since translation (check the Vietnamese)',
    changed.map(([key, text]) => `${key} = ${JSON.stringify(text)}`)
  )
  list('Gone from English (delete from vi.json)', removed)
}
