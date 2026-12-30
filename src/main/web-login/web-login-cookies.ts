import type { IncomingMessage, ServerResponse } from 'node:http'

// __Host-: the browser itself insists on Secure, this exact host and the whole site.
export const SESSION_COOKIE = '__Host-orca-web'
export const KNOWN_BROWSER_COOKIE = '__Host-orca-web-known'
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60

export function readCookie(request: IncomingMessage, name: string): string | null {
  for (const part of (request.headers.cookie ?? '').split(';')) {
    const [key, value] = part.trim().split('=', 2)
    if (key === name && value) {
      return value
    }
  }
  return null
}

export function setCookies(
  response: ServerResponse,
  values: Partial<Record<string, string | null>>
): void {
  response.setHeader(
    'Set-Cookie',
    Object.entries(values).map(
      ([name, value]) =>
        `${name}=${value ?? ''}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${value ? MAX_AGE_SECONDS : 0}`
    )
  )
}
