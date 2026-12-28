import fs from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'

const resources = process.argv[2]
const archive = path.join(resources, 'app.asar')
const bytes = fs.readFileSync(archive)
const header = JSON.parse(bytes.toString('utf8', 16, 16 + bytes.readUInt32LE(12)))
const offset = 8 + bytes.readUInt32LE(4)
const key = '9a4049c2'
const dir = path.join(resources, 'node-compile-cache')
const seed = crc32(Buffer.from([0]))
for (const tag of fs.readdirSync(dir, {withFileTypes: true}).filter(x => x.isDirectory())) {
  const root = path.join(dir, tag.name)
  const file = path.join(root, key)
  const cache = fs.existsSync(file) && fs.readFileSync(file)
  let scanned = 0
  const matches = []
  function visit(files, prefix) {
    for (const [name, item] of Object.entries(files)) {
      const module = path.join(prefix, name)
      if (item.files) {
        visit(item.files, module)
      } else if (/\.[cm]?js$/i.test(module)) {
        scanned++
        const relative = path.relative(root, module)
        const keyMatch = crc32(relative, seed).toString(16) === key
        const size = cache && cache.readUInt32LE(4)
        if (!keyMatch && item.size !== size) continue
        const start = offset + Number(item.offset)
        const code = item.unpacked ? fs.readFileSync(module.replace('app.asar', 'app.asar.unpacked')) : bytes.subarray(start, start + item.size)
        const codeHash = crc32(code)
        const contentMatch = !!cache && item.size === size && codeHash === cache.readUInt32LE(12)
        if (keyMatch || contentMatch) matches.push({ relative, keyMatch, contentMatch, size:item.size, codeHash })
      }
    }
  }
  visit(header.files, archive)
  console.log(JSON.stringify({key, tag:tag.name, scanned, matches, cache:cache && [0,4,8,12,16].map(i=>cache.readUInt32LE(i))}))
}
