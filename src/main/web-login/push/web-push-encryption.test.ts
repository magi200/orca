import { createPublicKey, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createVapidKeys, encryptWebPush, vapidAuthorization } from './web-push-encryption'
import { isPushServiceEndpoint } from './web-push-sender'

describe('web push', () => {
  it('encrypts the RFC 8291 appendix A example byte for byte', () => {
    const sealed = encryptWebPush(
      Buffer.from('When I grow up, I want to be a watermelon'),
      {
        p256dh:
          'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg'
      },
      {
        salt: Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'),
        privateKey: Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url')
      }
    )
    expect(sealed.toString('base64url')).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN'
    )
  })

  it('signs the sender identity for the push service alone', () => {
    const keys = createVapidKeys()
    const header = vapidAuthorization(
      'https://web.push.apple.com/abc',
      'https://orca.example',
      keys,
      1_000_000
    )
    const [, claims, signature, key] = /^vapid t=(.+)\.([\w-]+), k=([\w-]+)$/.exec(header)!
    expect(key).toBe(keys.publicKey)
    expect(JSON.parse(Buffer.from(claims!.split('.')[1]!, 'base64url').toString())).toEqual({
      aud: 'https://web.push.apple.com',
      exp: 44_200,
      sub: 'https://orca.example'
    })
    const point = Buffer.from(keys.publicKey, 'base64url')
    const publicKey = createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url')
      }
    })
    expect(
      verify(
        'sha256',
        Buffer.from(claims!),
        { key: publicKey, dsaEncoding: 'ieee-p1363' },
        Buffer.from(signature!, 'base64url')
      )
    ).toBe(true)
  })

  it('never lets a browser point this PC at anything but a push service', () => {
    expect(isPushServiceEndpoint('https://web.push.apple.com/x')).toBe(true)
    for (const endpoint of [
      'http://web.push.apple.com/x',
      'https://web.push.apple.com:8443/x',
      'https://web.push.apple.com.evil.example/x',
      'https://user@web.push.apple.com/x',
      'https://127.0.0.1/x',
      'https://evil.example/web.push.apple.com'
    ]) {
      expect(isPushServiceEndpoint(endpoint)).toBe(false)
    }
  })
})
