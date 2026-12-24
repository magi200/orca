// Runs every type check of the source in the current folder, also after one fails, and keeps the output in a file.
import { spawnSync } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'

const [file] = process.argv.slice(2)
writeFileSync(file, '')
let failed = false
for (const args of [['tc:node'], ['tc:web'], ['tc:cli'], ['--dir', 'mobile', 'typecheck']]) {
  const { status, stdout, stderr } = spawnSync('pnpm', args, { encoding: 'utf8', maxBuffer: 1 << 28 })
  const text = `${stdout ?? ''}${stderr ?? ''}`
  process.stdout.write(text)
  appendFileSync(file, text)
  failed ||= status !== 0
}
process.exit(failed ? 1 : 0)
