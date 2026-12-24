// The other PCs this one is already paired with, reached only through that saved pairing.
import WebSocket from 'ws'
import { z } from 'zod'
import { toRuntimeExecutionHostId } from '../../shared/execution-host/execution-host'
import {
  getPreferredPairedRuntimeConnection,
  type KnownRuntimeEnvironment
} from '../../shared/remote-runtime/host-catalog/runtime-environments'
import { REMOTE_RUNTIME_MAX_INBOUND_FRAME_BYTES } from '../../shared/remote-runtime/remote-runtime-memory-limits'
import {
  PAIRED_DESKTOP_CREATE_MOBILE_OFFER_METHOD,
  PAIRED_DESKTOP_REVOKE_MOBILE_METHOD,
  type PairedDesktopMobileOfferResult
} from '../../shared/remote-runtime/pairing/paired-desktop-mobile-offer-contract'
import { parsePairingCode } from '../../shared/remote-runtime/pairing/pairing'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { WebLoginGrant } from '../../shared/web-login/web-login-contract'
import {
  findRelayableEnvironment,
  listRelayableEnvironments
} from '../ipc/runtime-environments/mobile-relay/relayable-runtime-environments'
import {
  callRuntimeEnvironment,
  subscribeRuntimeEnvironment
} from '../ipc/runtime-environments/requests/runtime-environment-transport-routing'

const CONNECT_TIMEOUT_MS = 10_000
const MAX_QUEUED_BYTES = 4 * 1024 * 1024
const RevokeReply = lazyZodSchema(() =>
  z.object({ status: z.enum(['revoked', 'not_found', 'cleanup_failed']) })
)

export type WebLoginComputers = {
  /** Every server this PC could relay to. Only a `direct` one can be opened from the switcher. */
  list(): Promise<{ id: string; name: string; direct: boolean }[]>
  /** A single-use code for one phone-scope device on that PC, which that PC can list and remove. */
  createDevice(id: string): Promise<WebLoginGrant & { deviceId: string }>
  /** 'unpaired': this PC's pairing with it is gone, so it can no longer be told. */
  removeDevice(id: string, deviceId: string): Promise<'removed' | 'later' | 'unpaired'>
  isPaired(id: string): Promise<boolean>
  openSocket(id: string): Promise<WebSocket>
  watchNotifications(
    id: string,
    onEvent: (event: unknown) => void,
    onClose: () => void
  ): Promise<{ close: () => void }>
  executionHostOf(id: string): string
}

// A shared, tunnelled or WSL host is not one of the owner's own PCs on the network.
function directEndpoint(environment: KnownRuntimeEnvironment): string | null {
  const { endpoint } = getPreferredPairedRuntimeConnection(environment)
  return /^wss?:\/\//.test(endpoint) ? endpoint : null
}

export function createWebLoginComputers(userDataPath: string): WebLoginComputers {
  const find = async (id: string) => {
    const entry = await findRelayableEnvironment(userDataPath, id)
    const endpoint = entry && entry.reach === null ? directEndpoint(entry.environment) : null
    if (!entry || endpoint === null) {
      throw new Error('That computer is not paired here')
    }
    return { environment: entry.environment, endpoint }
  }
  const call = async (id: string, method: string, params: unknown): Promise<unknown> => {
    const response = await callRuntimeEnvironment(userDataPath, id, method, params)
    if (!response.ok) {
      throw new Error(response.error.code)
    }
    return response.result
  }
  return {
    list: async () =>
      (await listRelayableEnvironments(userDataPath)).map(({ environment, reach }) => ({
        id: environment.id,
        name: environment.name,
        direct: reach === null && directEndpoint(environment) !== null
      })),
    isPaired: async (id) => (await findRelayableEnvironment(userDataPath, id)) !== undefined,
    createDevice: async (id) => {
      const { environment } = await find(id)
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the paired host's own contract; every field used is checked below
      const offer = (await call(id, PAIRED_DESKTOP_CREATE_MOBILE_OFFER_METHOD, {
        connectionMode: 'local-only',
        rotate: true
      })) as PairedDesktopMobileOfferResult
      const parsed = offer.available ? parsePairingCode(offer.pairingUrl) : null
      if (
        !offer.available ||
        !parsed ||
        parsed.scope === 'runtime' ||
        parsed.publicKeyB64 !== getPreferredPairedRuntimeConnection(environment).hostPublicKeyB64
      ) {
        throw new Error('That computer did not offer a phone pairing')
      }
      return {
        deviceId: offer.deviceId,
        deviceToken: parsed.deviceToken,
        publicKeyB64: parsed.publicKeyB64
      }
    },
    removeDevice: async (id, deviceId) => {
      const entry = await findRelayableEnvironment(userDataPath, id)
      if (!entry) {
        return 'unpaired'
      }
      const reply = RevokeReply.parse(
        await call(id, PAIRED_DESKTOP_REVOKE_MOBILE_METHOD, { deviceId })
      )
      return reply.status === 'cleanup_failed' ? 'later' : 'removed'
    },
    openSocket: async (id) => {
      const { endpoint } = await find(id)
      const socket = new WebSocket(endpoint, {
        autoPong: false,
        followRedirects: false,
        handshakeTimeout: CONNECT_TIMEOUT_MS,
        maxPayload: REMOTE_RUNTIME_MAX_INBOUND_FRAME_BYTES,
        perMessageDeflate: false
      })
      return socket
    },
    watchNotifications: (id, onEvent, onClose) =>
      subscribeRuntimeEnvironment(
        userDataPath,
        id,
        'notifications.subscribe',
        {},
        CONNECT_TIMEOUT_MS,
        {
          onEvent: (payload) => {
            if (payload.type === 'response' && payload.response.ok) {
              onEvent(payload.response.result)
            }
          },
          onClose
        },
        undefined,
        undefined,
        { background: true }
      ),
    executionHostOf: toRuntimeExecutionHostId
  }
}

/** Carries frames both ways unread: the browser and the other PC encrypt to each other. */
export function joinSockets(browser: WebSocket, computer: WebSocket): void {
  browser.pause()
  computer.once('open', () => browser.resume())
  const carry = (from: WebSocket, to: WebSocket) => {
    from.on('message', (data, isBinary) => {
      if (to.readyState !== WebSocket.OPEN || from.readyState !== WebSocket.OPEN) {
        return
      }
      to.send(data, { binary: isBinary }, () => {
        if (from.isPaused && to.bufferedAmount < MAX_QUEUED_BYTES) {
          from.resume()
        }
      })
      if (to.bufferedAmount >= MAX_QUEUED_BYTES) {
        from.pause()
      }
    })
    from.on('close', (code, reason) => {
      if (to.readyState === WebSocket.OPEN && code >= 3000) {
        to.close(code, reason)
      } else {
        to.terminate()
      }
    })
    from.on('error', () => to.terminate())
  }
  carry(browser, computer)
  carry(computer, browser)
  // The other PC's liveness check has to reach the phone, not stop here.
  computer.on('ping', (data) => browser.readyState === WebSocket.OPEN && browser.ping(data))
  browser.on('pong', (data) => computer.readyState === WebSocket.OPEN && computer.pong(data))
}
