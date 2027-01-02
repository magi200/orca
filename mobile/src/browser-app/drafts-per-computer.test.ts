// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import {
  automationEditorDraftKey,
  readAutomationEditorDraft,
  saveAutomationEditorDraft
} from '../automations/automation-editor-draft-row'
import { decodeDeviceStoreValue } from '../device-store/device-store-value-codec'
import type { DeviceStore } from '../device-store/device-store-contract'
import {
  publishPageDeviceStore,
  type PageDeviceStore
} from '../mobile-web-shell/bridge/page-storage/page-device-store'
import { createComputersStore } from './computers-store'

it('saves text typed for one computer under it, also with another on screen', async () => {
  const saved = new Map<string, unknown>()
  const rows: Pick<DeviceStore, 'read' | 'write'> = {
    read: async (_host, _table, keys) => ({ status: 'ok', values: keys.map(() => null) }),
    write: async (host, table, ops) => {
      for (const { key, value } of ops) {
        const row = [host, table, key].join(' ')
        if (value === null) {
          saved.delete(row)
        } else {
          saved.set(row, decodeDeviceStoreValue(value))
        }
      }
      return { written: true }
    }
  }
  const show = (host: string) => {
    const onScreen: PageDeviceStore = {
      available: () => true,
      read: (table, keys) => rows.read(host, table, keys),
      write: (table, ops) => rows.write(host, table, ops)
    }
    publishPageDeviceStore(createComputersStore(rows, onScreen))
  }

  show('web')
  saveAutomationEditorDraft(automationEditorDraftKey('web'), { name: 'for the desk' })
  show('web-spare')
  expect(readAutomationEditorDraft(automationEditorDraftKey('web-spare'))).toBeNull()
  saveAutomationEditorDraft(automationEditorDraftKey('web-spare'), { name: 'for the spare' })

  await vi.waitFor(() => expect(saved.size).toBe(2))
  // The keys are the ones already on people's phones.
  expect(Object.fromEntries(saved)).toEqual({
    'web draft draft:automation::paired:new': { name: 'for the desk' },
    'web-spare draft draft:automation::paired:new': { name: 'for the spare' }
  })
})
