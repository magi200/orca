import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { brotliDecompressSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

const read = path => readFileSync(join(process.argv[2], path))
const manifest = JSON.parse(read('manifest.json'))
const originals = new Map(manifest.catalogs.map(({locale, path}) => [locale, JSON.parse(read(path))]))
const chunks = manifest.assets.filter(asset => asset.kind === 'catalog')
assert.equal(originals.size, 11)
assert.equal(chunks.length, originals.size)
assert.equal(originals.get('vi').bots.items.ask.answeredCount, 'Đã trả lời {{count}}/{{total}}')
let bytes = 0
for (const asset of chunks) {
  const compressed = asset.brotliByteLength !== undefined
  const stored = read(compressed ? asset.path + '.br' : asset.path)
  if (compressed) assert.equal(stored.length, asset.brotliByteLength)
  const source = compressed ? brotliDecompressSync(stored) : stored
  assert.equal(createHash('sha256').update(source).digest('hex'), asset.sha256)
  assert.equal(source.length, asset.byteLength)
  assert.ok(source.includes('DecompressionStream') && source.includes('gzip'))
  bytes += source.length
  const url = 'data:text/javascript;base64,' + source.toString('base64')
  const { default: decoded } = await import(url)
  const language = [...originals].find(([, catalog]) => isDeepStrictEqual(decoded, catalog))
  assert.ok(language, asset.path)
  assert.deepStrictEqual(decoded, language[1])
  originals.delete(language[0])
  console.log(language[0], asset.path, asset.byteLength)
}
assert.equal(originals.size, 0)
console.log('All 11 lazy gzip language modules match their host JSON, total bytes', bytes)
