import { describe, expect, it } from 'vitest'
import { addressOf, hrefOfAddress } from './launch-address'

describe('launch address', () => {
  it('carries any screen through an address the server answers and back', () => {
    for (const href of [
      '/',
      '/settings',
      '/mobile-onboarding?steps=session-view%2Cnotifications',
      '/h/web-1/session/repo%3A%3AE%3A%2Fdemo?name=Tr%E1%BB%A3%20l%C3%BD&standalone=1'
    ]) {
      const address = addressOf(href)
      expect(address).toMatch(/^\/(?:mobile-web(?:\?|$)|h\/)/)
      expect(hrefOfAddress(address)).toBe(href)
    }
  })

  it('never takes another site from a crafted link', () => {
    for (const named of [
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      'javascript:1',
      ''
    ]) {
      expect(hrefOfAddress(`/mobile-web?at=${encodeURIComponent(named)}`)).toBe('/')
    }
  })
})
