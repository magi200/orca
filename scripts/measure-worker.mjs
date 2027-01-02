import { readFileSync, writeFileSync } from 'node:fs'

const path = 'config/build-plugins/main-chunk-budget-guard.ts'
const text = readFileSync(path, 'utf8')
const mark = "      if (options.minify !== 'dce-only') {"
if (text.split(mark).length !== 2 || !text.includes("'warp-theme-parser-worker': 512 * 1024")) {
  throw new Error('Unexpected worker guard')
}
const readout = String.raw`      const warp = entryByName.get('warp-theme-parser-worker')
      if (warp) {
        const relative = (id) => id.replaceAll('\\', '/').replace(process.cwd().replaceAll('\\', '/') + '/', '')
        const graph = Array.from(collectChunkClosure(warp, byFileName, false), (chunk) => {
          const bytes = Buffer.byteLength(chunk.code, 'utf8')
          console.log('Warp chunk', chunk.fileName, bytes, JSON.stringify(chunk.imports))
          return {
            name: chunk.name, file: chunk.fileName, bytes, imports: chunk.imports,
            modules: Object.keys(chunk.modules).map((id) => {
              const info = this.getModuleInfo(id)
              let size
              try { size = chunk.modules[id].renderedLength } catch {}
              return { id: relative(id), size, imports: info?.importedIds.map(relative) }
            })
          }
        })
        const total = graph.reduce((sum, chunk) => sum + chunk.bytes, 0)
        console.log('Warp static closure', total, 'bytes, budget', SESSION_SCANNER_CLOSURE_BUDGETS['warp-theme-parser-worker'])
        writeFileSync(join(process.env.RUNNER_TEMP, 'worker-closure.json'), JSON.stringify({ total, graph }))
      }
`
writeFileSync(path, "import { writeFileSync } from 'node:fs'\nimport { join } from 'node:path'\n" + text.replace(mark, readout + mark))
