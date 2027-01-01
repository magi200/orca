// @vitest-environment happy-dom
// @vitest-environment-options {"url":"https://orca.test/mobile-web"}
import { beforeEach, expect, it, vi } from 'vitest'
import { memoryIndexedDb } from '../test-support/memory-indexed-db'

vi.mock('react-native', () => ({ Platform: { OS: 'web' } }))
vi.mock('@react-native-async-storage/async-storage', () => import('./stand-ins/async-storage'))
vi.mock('expo-secure-store', () => import('./stand-ins/expo-secure-store'))
vi.mock('../transport/relay/mobile-relay-orphan-cleanup', () => ({
  scheduleOrphanedMobileRelayCleanup: async () => {}
}))

const KEY = btoa('k'.repeat(32))
const PAIRING = 'orca.mobileWeb.pairing'
const rows = new Map<string, unknown>()
const row = (table: string, host: string, key: string) => JSON.stringify([table, host, key])

type Computers = { id: string; name: string; linked: boolean }[]
const SPARE = { id: 'spare', name: 'Spare', linked: true }
const OTHER = { id: 'other', name: 'Other', linked: true }

function pcAnswers(computers: Computers | null): void {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      publicKeyB64: KEY,
      session: computers && {
        deviceName: 'iPhone',
        computerName: 'Desk',
        computers,
        vapidPublicKey: '',
        pushOn: false
      }
    })
  )
}

/** A browser that used the desk PC and two more, `spare` and `other`, then was closed. */
async function openedAgain() {
  vi.resetModules()
  const pairing = await import('../mobile-web-shell/browser-shell/browser-shell-pairing')
  for (const computer of [null, 'spare', 'other']) {
    const grant = {
      deviceToken: `token of ${computer ?? 'desk'}`,
      publicKeyB64: computer === null ? KEY : btoa(computer[0]!.repeat(32))
    }
    pairing.writeBrowserShellPairing(pairing.offerFromGrant(grant, computer), computer)
  }
  localStorage.setItem('orca.mobileWeb.page.orca:pins:web-spare', 'a chat')
  pcAnswers([SPARE, OTHER])
  await (await import('./app-session')).enterApp()
  await (await import('./computer-list')).syncComputers()
  for (const host of ['web', 'web-spare', 'web-other']) {
    rows.set(row('draft', host, 'draft:chat:1'), `typed for ${host}`)
    rows.set(row('cache', host, 'transcript:1'), `said on ${host}`)
  }
  vi.resetModules()
  return {
    session: await import('./app-session'),
    list: await import('./computer-list'),
    store: await import('./stand-ins/device-store'),
    hosts: await import('../host-catalog/host-store')
  }
}

beforeEach(() => {
  rows.clear()
  localStorage.clear()
  document.body.replaceChildren()
  vi.stubGlobal('indexedDB', memoryIndexedDb(rows))
  vi.stubGlobal('IDBKeyRange', { bound: (from: unknown) => from })
})

it('keeps nothing once it asks to sign in after being signed out while closed', async () => {
  const { session } = await openedAgain()
  pcAnswers(null)
  void session.enterApp()
  await vi.waitFor(() => expect(document.querySelector('input[type=password]')).not.toBeNull())
  // The computers' public keys, which are no secret, keep an older protocol from being used with them.
  expect(Object.keys(localStorage)).toEqual(['orca.mobileWeb.page.orca:e2ee-v2-hosts'])
  expect([...rows]).toEqual([])
})

it('asks for a new key after a computer was unticked and ticked again', async () => {
  const { session } = await openedAgain()
  pcAnswers([{ ...SPARE, linked: false }, OTHER])
  await session.enterApp()
  expect(localStorage.getItem(`${PAIRING}.spare`)).toBeNull()
  expect(localStorage.getItem(`${PAIRING}.other`)).toContain('token of other')
})

it('lists a computer again when it is ticked while the app stays open', async () => {
  const { session, list, hosts } = await openedAgain()
  pcAnswers([OTHER])
  await session.enterApp()
  await list.syncComputers()
  const stop = list.keepLinking(() => {})
  pcAnswers([SPARE, OTHER])
  await session.checkSession(true)
  await vi.waitFor(async () =>
    expect((await hosts.loadHostCatalog()).map(({ id }) => id)).toContain('web-spare')
  )
  stop()
})

it('erases a computer unticked while closed, and lets nothing of it be saved again', async () => {
  const { session, list, store, hosts } = await openedAgain()
  pcAnswers([OTHER])
  await session.enterApp()
  await list.syncComputers()
  expect((await hosts.loadHostCatalog()).map(({ id }) => id)).toEqual(['web', 'web-other'])
  await store
    .processDeviceStore()
    .write('web-spare', 'draft', [{ key: 'draft:chat:2', value: 'late' }])
  // What another computer saved from it can repeat its chats, so saved screens go too; typed text stays.
  expect([...rows.keys()]).toEqual([
    row('draft', 'web', 'draft:chat:1'),
    row('draft', 'web-other', 'draft:chat:1')
  ])
  expect(JSON.stringify(localStorage)).not.toContain('spare')
})
