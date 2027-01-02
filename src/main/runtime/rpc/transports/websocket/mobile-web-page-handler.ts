/** Serves the phone page to a plain browser, and makes it installable to a phone's Home Screen.
 *  Only public build output: the page still has to pair before the socket tells it anything. */
import { createReadStream } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createBrotliDecompress, createGzip } from 'node:zlib'
import {
  MOBILE_WEB_BUNDLE_ENTRYPOINT,
  mobileWebBundleBrotliPath,
  type MobileWebBundleAsset
} from '../../../../../shared/mobile-web-bundle/manifest-contract'
import {
  MOBILE_WEB_BROWSER_MANIFEST_PATH,
  MOBILE_WEB_BROWSER_PATH,
  MOBILE_WEB_BUILD_META
} from '../../../../../shared/mobile-web-bundle/mobile-web-browser-path'
import { loadBrowserAppBundle } from '../../methods/mobile-delivery/browser-app-bundle'
import type { BundledMobileWebBundle } from '../../methods/mobile-delivery/bundled-mobile-web-bundle'
import { MOBILE_WEB_APP_ICONS_BASE64 } from './mobile-web-app-icons'

const APP_NAME = 'My Orca'
const APP_BACKGROUND = '#0a0a0a'
const APP_MANIFEST_PATH = `${MOBILE_WEB_BROWSER_PATH}/app.webmanifest`
const ICON_PATHS = new Map([
  [`${MOBILE_WEB_BROWSER_PATH}/icon-180.png`, MOBILE_WEB_APP_ICONS_BASE64['180']],
  [`${MOBILE_WEB_BROWSER_PATH}/icon-512.png`, MOBILE_WEB_APP_ICONS_BASE64['512']]
])
// The page writes its route into the address bar, so a reload asks for it by that route.
const PAGE_ROUTE_PREFIX = '/h/'

// iOS reads this once, as the icon is added, so `id`, `start_url` and `scope` must never change.
// start_url names no pairing, so neither the icon nor a synced bookmark carries a credential.
const APP_MANIFEST = JSON.stringify({
  id: MOBILE_WEB_BROWSER_PATH,
  name: APP_NAME,
  short_name: APP_NAME,
  start_url: MOBILE_WEB_BROWSER_PATH,
  scope: '/',
  display: 'standalone',
  background_color: APP_BACKGROUND,
  theme_color: APP_BACKGROUND,
  icons: [180, 512].map((size) => ({
    src: `${MOBILE_WEB_BROWSER_PATH}/icon-${String(size)}.png`,
    sizes: `${String(size)}x${String(size)}`,
    type: 'image/png'
  }))
})

// Written at serve time, so the bytes the phone app downloads and hashes stay as built.
const HEAD_TAGS = [
  `<link rel="manifest" href="${APP_MANIFEST_PATH}" />`,
  `<link rel="apple-touch-icon" href="${MOBILE_WEB_BROWSER_PATH}/icon-180.png" />`,
  `<meta name="apple-mobile-web-app-capable" content="yes" />`,
  `<meta name="apple-mobile-web-app-title" content="${APP_NAME}" />`,
  `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />`,
  `<meta name="theme-color" content="${APP_BACKGROUND}" />`
].join('\n')
// maximum-scale stops iOS zooming into a focused field; pinch zoom still works there.
const VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover'

/** The app's own page policy (MobileWebShellCsp), plus the socket and manifest a browser loads itself.
 *  File and chat previews inherit it, so an agent's HTML can neither run scripts nor call out. */
function contentSecurityPolicy(host: string | undefined, serviceWorker: boolean): string {
  // Safari before 15.4 does not match ws: to 'self'.
  const sockets = /^[\w.:[\]-]+$/.test(host ?? '') ? ` ws://${host} wss://${host}` : ''
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    `connect-src 'self'${sockets}`,
    'media-src blob:',
    "manifest-src 'self'",
    "object-src 'none'",
    "frame-src 'self'",
    "child-src 'none'",
    `worker-src ${serviceWorker ? "'self'" : "'none'"}`,
    'base-uri about:',
    "form-action 'none'",
    "frame-ancestors 'none'"
  ].join('; ')
}

export type LoadMobileWebBundle = () => Promise<BundledMobileWebBundle | null>

/** Answers the phone page's paths and hands every other request to `next`. */
export function createMobileWebPageHandler(
  loadBundle: LoadMobileWebBundle,
  next: RequestListener,
  options: { serviceWorker: boolean } = { serviceWorker: false }
): RequestListener {
  return (request, response) => {
    void answer(loadBundle, request, response, options.serviceWorker).then(
      (answered) => {
        if (!answered) {
          next(request, response)
        }
      },
      () => {
        if (response.headersSent) {
          response.destroy()
        } else {
          end(request, response, 500, 'text/plain; charset=utf-8', 'Internal Server Error')
        }
      }
    )
  }
}

async function answer(
  loadBundle: LoadMobileWebBundle,
  request: IncomingMessage,
  response: ServerResponse,
  serviceWorker: boolean
): Promise<boolean> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return false
  }
  // Exact, undecoded match: anything encoded or relative falls through to the strict static handler.
  const pathname = (request.url ?? '').split(/[?#]/, 1)[0] ?? ''
  const isPage =
    pathname === MOBILE_WEB_BROWSER_PATH ||
    pathname === `${MOBILE_WEB_BROWSER_PATH}/` ||
    pathname.startsWith(PAGE_ROUTE_PREFIX)
  if (
    !isPage &&
    !pathname.startsWith('/assets/') &&
    !pathname.startsWith(MOBILE_WEB_BROWSER_PATH)
  ) {
    return false
  }
  const bundle = await loadBundle()
  if (!bundle) {
    return false
  }
  if (isPage) {
    const html = await readFile(join(bundle.root, MOBILE_WEB_BUNDLE_ENTRYPOINT), 'utf8')
    response.setHeader(
      'Content-Security-Policy',
      contentSecurityPolicy(request.headers.host, serviceWorker)
    )
    response.setHeader('X-Frame-Options', 'DENY')
    response.setHeader('Referrer-Policy', 'no-referrer')
    end(
      request,
      response,
      200,
      'text/html; charset=utf-8',
      installableEntry(html, bundle.manifest.buildId)
    )
    return true
  }
  if (pathname === MOBILE_WEB_BROWSER_MANIFEST_PATH) {
    end(request, response, 200, 'application/json', JSON.stringify(bundle.manifest))
    return true
  }
  if (pathname === APP_MANIFEST_PATH) {
    end(request, response, 200, 'application/manifest+json', APP_MANIFEST)
    return true
  }
  const icon = ICON_PATHS.get(pathname)
  if (icon !== undefined) {
    end(request, response, 200, 'image/png', Buffer.from(icon, 'base64'))
    return true
  }
  // Exact manifest members only; content-hashed names cannot collide with the desktop client's.
  const asset = bundle.manifest.assets.find((candidate) => `/${candidate.path}` === pathname)
  if (!asset || !pathname.startsWith('/assets/')) {
    return false
  }
  await sendAsset(bundle.root, asset, request, response)
  return true
}

function installableEntry(html: string, buildId: string): string {
  const build = `<meta name="${MOBILE_WEB_BUILD_META}" content="${buildId}" />`
  return html
    .replace(/(<meta name="viewport" content=")[^"]*/, `$1${VIEWPORT}`)
    .replace('</head>', `${HEAD_TAGS}\n${build}\n</head>`)
}

function end(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string | Buffer
): void {
  const bytes = Buffer.from(body)
  response.statusCode = status
  response.setHeader('Content-Type', contentType)
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Content-Length', bytes.byteLength)
  response.setHeader('Cache-Control', 'no-cache')
  response.end(request.method === 'HEAD' ? undefined : bytes)
}

async function sendAsset(
  root: string,
  asset: MobileWebBundleAsset,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const packed = asset.brotliByteLength !== undefined
  // Browsers offer br only on HTTPS and localhost, so plain HTTP needs the copy inflated.
  const sendPacked = packed && acceptsContentEncoding(request, 'br')
  const isText = /^(?:text\/|application\/json|image\/svg)/.test(asset.contentType)
  const useGzip = !sendPacked && isText && acceptsContentEncoding(request, 'gzip')
  response.setHeader('Content-Type', asset.contentType)
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
  response.setHeader('Vary', 'Accept-Encoding')
  if (sendPacked || useGzip) {
    response.setHeader('Content-Encoding', sendPacked ? 'br' : 'gzip')
  }
  if (!useGzip) {
    response.setHeader('Content-Length', sendPacked ? asset.brotliByteLength! : asset.byteLength)
  }
  if (request.method === 'HEAD') {
    response.end()
    return
  }
  const file = createReadStream(
    join(root, packed ? mobileWebBundleBrotliPath(asset.path) : asset.path)
  )
  const stages = [
    ...(packed && !sendPacked ? [createBrotliDecompress()] : []),
    ...(useGzip ? [createGzip()] : [])
  ]
  await pipeline([file, ...stages, response])
}

function acceptsContentEncoding(request: IncomingMessage, coding: 'br' | 'gzip'): boolean {
  return String(request.headers['accept-encoding'] ?? '')
    .toLowerCase()
    .split(',')
    .some((item) => {
      const [name, ...params] = item.split(';').map((part) => part.trim())
      return name === coding && !params.some((param) => /^q=0(?:\.0*)?$/.test(param))
    })
}

/** The phone page rides along only where a browser client is served, so a listener without one stays 404. */
export function withMobileWebPage(webClient: RequestListener): RequestListener {
  return createMobileWebPageHandler(loadBrowserAppBundle, webClient)
}
