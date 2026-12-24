import { loadHostCatalog, removeHost, savePairedHost } from '../host-catalog/host-store'
import type { PairingOffer } from '../../../src/shared/remote-runtime/pairing/mobile-relay-pairing-offer'
import {
  browserHostIdOf,
  offerFromGrant,
  readBrowserShellPairing
} from '../mobile-web-shell/browser-shell/browser-shell-pairing'
import { randomSecureBytes } from '../platform/random-secure-bytes'
import { encodeBase64Bytes } from '../transport/encryption/base64-byte-codec'
import { appSession, reachComputer } from './app-session'
import { browserStorage } from './stand-ins/async-storage'

const LISTED_KEY = 'browser-app:listed-computers'
const RETRY_LINK_MS = 30_000
const NO_KEY_TOKEN = 'not-linked-yet'

type Computer = { hostId: string; computer: string | null; name: string }

/** The computers this browser may use: the one that serves the page, then those its owner added. */
export function offeredComputers(): Computer[] {
  const { home, login } = appSession()
  const name = login?.computerName ?? new URL(home.endpoint).hostname
  return [
    { hostId: browserHostIdOf(null), computer: null, name },
    ...(login?.computers ?? []).map(({ id, name: other }) => ({
      hostId: browserHostIdOf(id),
      computer: id,
      name: other
    }))
  ]
}

function readListed(): Set<string> {
  try {
    const stored: unknown = JSON.parse(browserStorage.read(LISTED_KEY) ?? '[]')
    return new Set(
      Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
    )
  } catch {
    return new Set()
  }
}

const writeListed = (ids: ReadonlySet<string>) =>
  browserStorage.write(LISTED_KEY, JSON.stringify([...ids]))

function save({ hostId, name }: Computer, offer: PairingOffer): Promise<void> {
  return savePairedHost({
    id: hostId,
    name,
    endpoint: offer.endpoint,
    deviceToken: offer.deviceToken,
    publicKeyB64: offer.publicKeyB64,
    lastConnected: 0
  })
}

// A computer that is off can't hand out its key yet. It is listed with one nobody answers to, so it
// shows as offline like any other until the link lands.
const unlinkedOffer = (computer: string) =>
  offerFromGrant(
    { deviceToken: NO_KEY_TOKEN, publicKeyB64: encodeBase64Bytes(randomSecureBytes(32)) },
    computer
  )

/** Brings the phone app's own list of computers in line with what this browser may use. */
export async function syncComputers(): Promise<void> {
  const offered = offeredComputers()
  const listed = readListed()
  const catalog = await loadHostCatalog()
  for (const host of catalog) {
    if (!offered.some(({ hostId }) => hostId === host.id)) {
      await removeHost(host.id)
      listed.delete(host.id)
    }
  }
  for (const entry of offered) {
    const host = catalog.find(({ id }) => id === entry.hostId)
    // Once listed and gone again, the person removed it here; Add computer brings it back.
    if (!host && listed.has(entry.hostId)) {
      continue
    }
    const offer =
      entry.computer === null ? appSession().home : readBrowserShellPairing(entry.computer)
    if (offer === null) {
      if (!host && entry.computer !== null) {
        await save(entry, unlinkedOffer(entry.computer))
      }
    } else if (
      !host ||
      host.endpoint !== offer.endpoint ||
      host.publicKeyB64 !== offer.publicKeyB64 ||
      host.profile?.deviceToken !== offer.deviceToken
    ) {
      await save(entry, offer)
    }
    listed.add(entry.hostId)
  }
  writeListed(listed)
}

/** Computers offered here that the person took off the list. */
export async function removedComputers(): Promise<Computer[]> {
  const present = new Set((await loadHostCatalog()).map(({ id }) => id))
  return offeredComputers().filter(({ hostId }) => !present.has(hostId))
}

export async function listAgain(hostId: string): Promise<void> {
  const listed = readListed()
  listed.delete(hostId)
  writeListed(listed)
  await syncComputers()
}

const linking = new Set<string>()
const renewedAt = new Map<string, number>()

async function link(entry: Computer, renew: boolean, linked: (hostId: string) => void) {
  if (entry.computer === null || linking.has(entry.hostId)) {
    return
  }
  linking.add(entry.hostId)
  try {
    if ((await reachComputer(entry.computer, renew)) !== null) {
      await syncComputers()
      linked(entry.hostId)
    }
  } finally {
    linking.delete(entry.hostId)
  }
}

/** Keeps asking for the keys still missing, since a computer may be switched on later. */
export function keepLinking(linked: (hostId: string) => void): () => void {
  const pass = () => {
    if (document.visibilityState !== 'visible') {
      return
    }
    for (const entry of offeredComputers()) {
      if (entry.computer !== null && readBrowserShellPairing(entry.computer) === null) {
        void link(entry, false, linked)
      }
    }
  }
  pass()
  const timer = setInterval(pass, RETRY_LINK_MS)
  document.addEventListener('visibilitychange', pass)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', pass)
  }
}

/** A computer that no longer takes this browser's key is asked for a new one, not more than once a minute. */
export function renewLink(hostId: string, linked: (hostId: string) => void): void {
  const entry = offeredComputers().find((candidate) => candidate.hostId === hostId)
  if (entry && Date.now() - (renewedAt.get(hostId) ?? 0) > 60_000) {
    renewedAt.set(hostId, Date.now())
    void link(entry, true, linked)
  }
}
