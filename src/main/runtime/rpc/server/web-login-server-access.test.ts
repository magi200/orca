import { expect, it } from 'vitest'
import type { DeviceEntry } from './pairing/device-entry'
import { WebLoginServerAccess } from './web-login-server-access'

const row = (deviceId: string, fields: Partial<DeviceEntry> = {}): DeviceEntry => ({
  deviceId,
  name: deviceId,
  scope: 'mobile',
  pairedAt: 1,
  lastSeenAt: 1,
  ...fields
})
const rows = [
  row('signed-in', { createdByDeviceId: 'web-login' }),
  row('signed-in-key', { forkedFrom: 'signed-in' }),
  row('desk', { scope: 'runtime' }),
  row('through-desk', { createdByDeviceId: 'desk' }),
  row('relayed', { parentDeviceId: 'desk' }),
  row('made-by-relayed', { createdByDeviceId: 'relayed' }),
  row('relayed-moved-key', { forkedFrom: 'relayed' }),
  row('scanned'),
  row('made-by-scanned', { createdByDeviceId: 'scanned' }),
  row('orphan', { createdByDeviceId: 'gone' })
]
const access = new WebLoginServerAccess(
  (id) => rows.find(({ deviceId }) => deviceId === id) ?? null,
  () => {}
)
const call = (deviceId: string, method: string, params?: unknown) =>
  access.phoneUpdateCall(
    rows.find((device) => device.deviceId === deviceId)!,
    {
      id: '1',
      authToken: '',
      method,
      params
    }
  )

it('lets only a signed-in browser start an update', () => {
  for (const method of ['updater.check', 'updater.download', 'updater.install']) {
    for (const deviceId of ['signed-in', 'signed-in-key', 'through-desk']) {
      expect(call(deviceId, method), `${deviceId} ${method}`).not.toBeNull()
    }
    for (const deviceId of [
      'scanned',
      'made-by-scanned',
      'orphan',
      'relayed',
      'made-by-relayed',
      'relayed-moved-key'
    ]) {
      expect(call(deviceId, method), `${deviceId} ${method}`).toBeNull()
    }
  }
  expect(call('scanned', 'updater.getStatus')).not.toBeNull()
})

it('advertises manual updates to exactly the phones denied an install', () => {
  for (const device of rows) {
    expect(access.manualUpdateOnly(device), device.deviceId).toBe(
      !['desk', 'signed-in', 'signed-in-key', 'through-desk'].includes(device.deviceId)
    )
  }
})

it('drops every version and channel a browser names', () => {
  const named = {
    targetTag: 'v1.0.0',
    includePrerelease: true,
    includePerfPrerelease: true,
    ignoreUpdateDelay: true
  }
  expect(call('signed-in', 'updater.check', named)?.params).toEqual({})
  expect(call('through-desk', 'updater.check', named)?.params).toEqual({})
})
