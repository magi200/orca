// Stands in for the fork's release page on a throwaway runner, offering an installer nobody has published.
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:https'
import { releaseOf } from './revision.mjs'

const [repo, version, installer, assetName, pfx, passphrase] = process.argv.slice(2)
const tag = releaseOf(version)
const page = `https://github.com/${repo}/releases/tag/`
const bytes = readFileSync(installer)
const manifest = `version: ${version}
files:
  - url: ${assetName}
    sha512: ${createHash('sha512').update(bytes).digest('base64')}
    size: ${bytes.length}
path: ${assetName}
sha512: ${createHash('sha512').update(bytes).digest('base64')}
releaseDate: '${new Date().toISOString()}'
`
const atom = `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><id>${tag}</id><updated>${new Date().toISOString()}</updated><link rel="alternate" type="text/html" href="${page}${encodeURIComponent(tag)}"/><title>${tag}</title></entry></feed>`

createServer({ pfx: readFileSync(pfx), passphrase }, (request, response) => {
  const path = decodeURIComponent(request.url.split('?')[0])
  const send = (status, type, body = '') => {
    console.log(request.method, path, status)
    response.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body) })
    response.end(request.method === 'HEAD' ? undefined : body)
  }
  const base = `/${repo}/releases`
  if (path === `${base}.atom`) return send(200, 'application/atom+xml', atom)
  if (path === `${base}/latest`) {
    console.log(request.method, path, 302)
    response.writeHead(302, { location: `${page}${tag}`, 'content-length': 0 })
    return response.end()
  }
  if (!path.startsWith(`${base}/download/${tag}/`)) return send(404, 'text/plain')
  const name = path.split('/').at(-1)
  if (/^(latest|stable)\.yml$/.test(name)) return send(200, 'text/yaml', manifest)
  if (name !== assetName) return send(404, 'text/plain')
  console.log(request.method, path, 200)
  response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': statSync(installer).size })
  if (request.method === 'HEAD') response.end()
  else createReadStream(installer).pipe(response)
}).listen(443, '127.0.0.1', () => console.log('listening'))
