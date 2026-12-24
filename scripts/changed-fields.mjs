// Lists the fields that differ between two JSON files. Values can be keys, so only plain ones are shown.
import { readFileSync } from 'node:fs'

const [before, after] = process.argv.slice(2).map((file) => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')))
const flat = (value, at = '', into = new Map()) => {
  if (value && typeof value === 'object') for (const [key, inner] of Object.entries(value)) flat(inner, `${at}.${key}`, into)
  else into.set(at, value)
  return into
}
// The time of the question itself, and what a paired computer renews whenever it is reached or restarts.
const MOVING = /^\.needsYouAt$|^\.environments\.\d+\.(updatedAt|lastUsedAt|runtimeId)$/
const plain = (value) => (typeof value !== 'string' || /^[a-z -]{1,20}$/i.test(value) ? String(value) : `text of ${value.length}`)
const [old, now] = [flat(before), flat(after)]
for (const at of new Set([...old.keys(), ...now.keys()])) {
  if (old.get(at) !== now.get(at) && !MOVING.test(at)) console.log(`${at}: ${plain(old.get(at))} -> ${plain(now.get(at))}`)
}
