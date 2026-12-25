import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, request as httpRequest, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliCompressSync, gunzipSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { computeMobileWebBundleId } from '../../../../../shared/mobile-web-bundle/manifest-contract'
import { createMobileWebPageHandler } from './mobile-web-page-handler'

const INDEX =
  '<!doctype html><head><meta name="viewport" content="width=device-width" /></head><div id="root"></div>'
const SCRIPT = `console.log(${JSON.stringify('orca '.repeat(400))})`

describe('phone page served to browsers', () => {
  let root: string
  let server: Server
  let port: number

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'orca-mobile-web-'))
    const bundleRoot = join(root, 'mobile-web')
    mkdirSync(join(bundleRoot, 'assets'), { recursive: true })
    writeFileSync(join(bundleRoot, 'index.html'), INDEX)
    // Shipped builds keep only the brotli copy.
    const packed = brotliCompressSync(SCRIPT)
    writeFileSync(join(bundleRoot, 'assets', 'aaaaaaaaaaaaaaaa.js.br'), packed)
    writeFileSync(join(bundleRoot, 'assets', 'unlisted.js'), 'secret')
    writeFileSync(join(root, 'outside.txt'), 'outside')
    const assets = [
      {
        path: 'assets/aaaaaaaaaaaaaaaa.js',
        sha256: '0'.repeat(64),
        byteLength: SCRIPT.length,
        brotliByteLength: packed.byteLength,
        contentType: 'text/javascript; charset=utf-8'
      },
      {
        path: 'index.html',
        sha256: '1'.repeat(64),
        byteLength: INDEX.length,
        contentType: 'text/html; charset=utf-8'
      }
    ]
    const manifest = {
      schemaVersion: 1 as const,
      buildId: computeMobileWebBundleId(assets),
      desktopVersion: '0.0.0',
      minCompatibleRuntimeProtocolVersion: 0,
      runtimeProtocolVersion: 0,
      entrypoint: 'index.html' as const,
      totalBytes: SCRIPT.length + INDEX.length,
      assets,
      routes: []
    }
    server = createServer(
      createMobileWebPageHandler(
        async () => ({ root: bundleRoot, manifest }),
        (_request, response) => {
          response.statusCode = 404
          response.end('next')
        }
      )
    )
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') {
      throw new Error('expected a TCP listener')
    }
    port = address.port
  })

  afterAll(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    rmSync(root, { recursive: true, force: true })
  })

  // Raw requests: fetch would normalize the traversal away and inflate the body.
  const get = (path: string, encoding = 'identity', host = 'pc.local:6868') =>
    new Promise<{ status: number; encoding: string | undefined; policy: string; body: Buffer }>(
      (resolve, reject) => {
        httpRequest(
          { host: '127.0.0.1', port, path, headers: { Host: host, 'Accept-Encoding': encoding } },
          (response) => {
            const chunks: Buffer[] = []
            response.on('data', (chunk: Buffer) => chunks.push(chunk))
            response.on('end', () =>
              resolve({
                status: response.statusCode ?? 0,
                encoding: response.headers['content-encoding'],
                policy: String(response.headers['content-security-policy']),
                body: Buffer.concat(chunks)
              })
            )
          }
        )
          .on('error', reject)
          .end()
      }
    )

  it('serves the entry, the manifests and listed assets, and passes everything else on', async () => {
    for (const path of ['/mobile-web', '/h/web/session/wt-1']) {
      const reply = await get(path)
      expect(reply.status).toBe(200)
      expect(reply.body.toString()).toContain('<div id="root"></div>')
    }
    expect((await get('/mobile-web/manifest.json')).status).toBe(200)
    expect((await get('/mobile-web/app.webmanifest')).status).toBe(200)

    for (const path of [
      '/assets/unlisted.js',
      '/assets/aaaaaaaaaaaaaaaa.js.br',
      '/assets/../../outside.txt',
      '/assets/..%2F..%2Foutside.txt',
      '/mobile-web/../outside.txt',
      '/index.html',
      '/web-index.html'
    ]) {
      expect((await get(path)).body.toString(), path).toBe('next')
    }
  })

  it('keeps the address an icon already on a Home Screen opens', async () => {
    const manifest: unknown = JSON.parse((await get('/mobile-web/app.webmanifest')).body.toString())
    expect(manifest).toMatchObject({ id: '/mobile-web', start_url: '/mobile-web', scope: '/' })
    expect((await get('/mobile-web')).status).toBe(200)
  })

  it('tells the page the same build id its manifest has', async () => {
    const page = (await get('/mobile-web')).body.toString()
    const manifest = (await get('/mobile-web/manifest.json')).body.toString()
    const tagged = /<meta name="orca-build" content="([0-9a-f]{64})"/.exec(page)?.[1]
    expect(tagged).toBeDefined()
    expect(JSON.parse(manifest).buildId).toBe(tagged)
  })

  it('lets the page run only its own scripts and reach only this computer', async () => {
    for (const path of ['/mobile-web', '/h/web/session/wt-1']) {
      const directives = (await get(path)).policy.split('; ')
      expect(directives).toContain("default-src 'none'")
      expect(directives).toContain("script-src 'self'")
      expect(directives).toContain("connect-src 'self' ws://pc.local:6868 wss://pc.local:6868")
      expect(directives).toContain("frame-ancestors 'none'")
    }
    const forged = await get('/mobile-web', 'identity', "x; script-src 'unsafe-inline'")
    expect(forged.policy).toContain("connect-src 'self'; ")
    expect(forged.policy).not.toContain("script-src 'unsafe-inline'")
  })

  it('returns the original script to a browser with and without brotli', async () => {
    const url = '/assets/aaaaaaaaaaaaaaaa.js'
    expect((await get(url)).body.toString()).toBe(SCRIPT)
    const gzip = await get(url, 'gzip, deflate')
    expect(gzip.encoding).toBe('gzip')
    expect(gunzipSync(gzip.body).toString()).toBe(SCRIPT)
    expect((await get(url, 'gzip, deflate, br')).encoding).toBe('br')
  })
})
