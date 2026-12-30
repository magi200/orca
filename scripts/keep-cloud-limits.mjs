// The gate switches upstream's file length rule off for our patches, but upstream's own size check of cloud/ counts
// with that rule. This keeps the rule, with upstream's limits, for the files under cloud/, which no patch touches.
import { readFileSync, writeFileSync } from 'node:fs'

const WIDTH = 100
const [file] = process.argv.slice(2)
const text = readFileSync(file, 'utf8')
const off = [...text.matchAll(/\{\s*"files": (\[[^\]]*\]),\s*"rules": \{\s*"max-lines": (\[\s*"off",\s*\{[^}]*\}\s*\])\s*\}\s*\}/g)]
if (off.length === 0) throw new Error(`${file} has no file length rule that was switched off`)
// Laid out like the original, one pattern a line where the formatter would break it, because the format is checked too.
const kept = off.map(([, files, rule]) => {
  const patterns = JSON.parse(files).map((pattern) => JSON.stringify(`cloud/${pattern}`))
  const line = `      "files": [${patterns.join(', ')}],`
  const list = line.length <= WIDTH ? line : `      "files": [\n${patterns.map((pattern) => `        ${pattern}`).join(',\n')}\n      ],`
  return `    {\n${list}\n      "rules": {\n        "max-lines": ${rule.replace('"off"', '"error"')}\n      }\n    }`
})
const end = off.at(-1).index + off.at(-1)[0].length
writeFileSync(file, `${text.slice(0, end)},\n${kept.join(',\n')}${text.slice(end)}`)
