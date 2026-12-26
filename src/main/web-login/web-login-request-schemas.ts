// What a browser may send in a sealed request.
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { WEB_LOGIN_MAX_PASSWORD_CHARS } from '../../shared/web-login/web-login-contract'
import { isPushServiceEndpoint } from './push/web-push-sender'

export const SignIn = lazyZodSchema(() =>
  z.object({
    name: z.string().max(200),
    password: z.string().max(WEB_LOGIN_MAX_PASSWORD_CHARS),
    code: z.string().max(20),
    deviceName: z.string().max(200)
  })
)
const proof = () => ({ deviceToken: z.string().min(1).max(200) })
export const Proof = lazyZodSchema(() => z.object(proof()))
export const LinkComputer = lazyZodSchema(() =>
  z.object({ ...proof(), computer: z.string().min(1).max(200) })
)
export const Push = lazyZodSchema(() =>
  z.object({
    ...proof(),
    subscription: z
      .object({
        endpoint: z.string().max(2_000).refine(isPushServiceEndpoint),
        // An uncompressed P-256 point and 16 random bytes, in base64url.
        p256dh: z.string().regex(/^B[\w-]{86}$/),
        auth: z.string().regex(/^[\w-]{22}$/),
        language: z
          .string()
          .regex(/^[A-Za-z\d-]{2,35}$/)
          .optional()
      })
      .nullable()
  })
)
export const Alerts = lazyZodSchema(() =>
  z.object({
    ...proof(),
    alerts: z.object({ onlyWhenDesktopAway: z.boolean(), onlyWhenAgentNeedsInput: z.boolean() })
  })
)
export const Viewing = lazyZodSchema(() =>
  z.object({
    ...proof(),
    paneKey: z.string().min(1).max(1_000).nullable(),
    sentAt: z.number()
  })
)
