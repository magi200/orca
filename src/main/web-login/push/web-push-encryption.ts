// RFC 8291 message encryption and RFC 8292 sender identity, on Node's own crypto.
import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign
} from 'node:crypto'

const RECORD_SIZE = 4096
const VAPID_TTL_SECONDS = 12 * 60 * 60

export type VapidKeys = { publicKey: string; privateKey: string }
export type WebPushKeys = { p256dh: string; auth: string }

export function createVapidKeys(): VapidKeys {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = privateKey.export({ format: 'jwk' })
  const point = Buffer.concat([
    Buffer.of(4),
    Buffer.from(jwk.x!, 'base64url'),
    Buffer.from(jwk.y!, 'base64url')
  ])
  return { publicKey: point.toString('base64url'), privateKey: jwk.d! }
}

const derive = (key: Uint8Array, salt: Uint8Array, info: string | Buffer, bytes: number): Buffer =>
  Buffer.from(hkdfSync('sha256', key, salt, info, bytes))

export function encryptWebPush(
  plaintext: Buffer,
  keys: WebPushKeys,
  // Fixed only by the RFC's test vector.
  fixed?: { salt: Buffer; privateKey: Buffer }
): Buffer {
  const receiver = Buffer.from(keys.p256dh, 'base64url')
  const ecdh = createECDH('prime256v1')
  if (fixed) {
    ecdh.setPrivateKey(fixed.privateKey)
  } else {
    ecdh.generateKeys()
  }
  const sender = ecdh.getPublicKey()
  const salt = fixed?.salt ?? randomBytes(16)
  const material = derive(
    ecdh.computeSecret(receiver),
    Buffer.from(keys.auth, 'base64url'),
    Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]),
    32
  )
  const key = derive(material, salt, 'Content-Encoding: aes128gcm\0', 16)
  const nonce = derive(material, salt, 'Content-Encoding: nonce\0', 12)
  const cipher = createCipheriv('aes-128-gcm', key, nonce)
  const sealed = Buffer.concat([
    // 2 marks the last record.
    cipher.update(Buffer.concat([plaintext, Buffer.of(2)])),
    cipher.final(),
    cipher.getAuthTag()
  ])
  const size = Buffer.alloc(4)
  size.writeUInt32BE(RECORD_SIZE)
  return Buffer.concat([salt, size, Buffer.of(sender.length), sender, sealed])
}

export function vapidAuthorization(
  endpoint: string,
  subject: string,
  keys: VapidKeys,
  now = Date.now()
): string {
  const point = Buffer.from(keys.publicKey, 'base64url')
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const claims = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now / 1000) + VAPID_TTL_SECONDS,
    sub: subject
  })}`
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
      d: keys.privateKey
    }
  })
  const signature = sign('sha256', Buffer.from(claims), { key, dsaEncoding: 'ieee-p1363' })
  return `vapid t=${claims}.${signature.toString('base64url')}, k=${keys.publicKey}`
}
