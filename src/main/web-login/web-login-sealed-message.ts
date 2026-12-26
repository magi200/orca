// Seals sign-in traffic to the PC's own key, so whoever carries the TLS stream cannot read it in passing.
import nacl from 'tweetnacl'
import { z } from 'zod'
import type { WebLoginSealedReply } from '../../shared/web-login/web-login-contract'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'

const Envelope = lazyZodSchema(() =>
  z.object({ key: z.string().max(64), nonce: z.string().max(64), box: z.string().max(12_000) })
)

export type OpenedMessage = { value: unknown; reply: (value: unknown) => WebLoginSealedReply }

const bytes = (value: string) => new Uint8Array(Buffer.from(value, 'base64'))
const base64 = (value: Uint8Array) => Buffer.from(value).toString('base64')

export function openSealedMessage(body: string, secretKey: Uint8Array): OpenedMessage | null {
  try {
    const envelope = Envelope.parse(JSON.parse(body))
    const shared = nacl.box.before(bytes(envelope.key), secretKey)
    const opened = nacl.box.open.after(bytes(envelope.box), bytes(envelope.nonce), shared)
    if (!opened) {
      return null
    }
    return {
      value: JSON.parse(Buffer.from(opened).toString('utf8')),
      reply: (value) => {
        const nonce = nacl.randomBytes(nacl.box.nonceLength)
        const plain = new Uint8Array(Buffer.from(JSON.stringify(value)))
        return { nonce: base64(nonce), box: base64(nacl.box.after(plain, nonce, shared)) }
      }
    }
  } catch {
    return null
  }
}
