import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { closeTestStores, createStore, testState } from '../../persistence/persistence-test-harness'
import { shouldWaitForQuiet } from '../../update-quiet/activity'
import { trackUpdateWork } from './track-update-work'

afterEach(async () => {
  await closeTestStores()
  vi.useRealTimers()
  rmSync(testState.dir, { recursive: true, force: true })
})

it('admits quiet gaps between frequent checks but protects real work, retries and deadlines', () => {
  testState.dir = mkdtempSync(join(tmpdir(), 'quiet-update-'))
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 5, 4, 56))
  const store = createStore()
  store.addRepo({ id: 'r1', path: '/repo', displayName: 'test', badgeColor: '#fff', addedAt: 1 })
  const schedule = store.createAutomation({
    name: 'Check',
    prompt: 'Check',
    agentId: 'claude',
    projectId: 'r1',
    workspaceMode: 'existing',
    workspaceId: 'r1::wt1',
    timezone: 'UTC',
    rrule: '2-59/5 * * * *',
    dtstart: Date.now() - 3_600_000
  })
  const run = store.parts.automations.createAutomationRun(
    schedule,
    schedule.nextRunAt - 300_000,
    'scheduled'
  )
  const observe = (status: typeof run.status, overrides: Partial<typeof schedule> = {}) => {
    trackUpdateWork(
      { parts: { host: { getAgentStatusSnapshotFn: () => [] } } },
      {
        parts: store.parts,
        listAutomations: () => [{ ...schedule, ...overrides }],
        listAutomationRuns: () => [
          { ...run, status, retryableStartFailure: status === 'dispatch_failed' ? true : undefined }
        ]
      }
    )
    return shouldWaitForQuiet(() => false)
  }
  expect(observe('skipped_precheck')).toBe(false)
  expect(observe('pending')).toBe(true)
  expect(observe('dispatching')).toBe(true)
  expect(observe('dispatched')).toBe(true)
  expect(observe('dispatch_failed')).toBe(true)
  expect(observe('completed', { nextRunAt: Date.now() })).toBe(true)
  const near = Date.now() + 240_000
  expect(observe('completed', { once: { by: near } })).toBe(true)
  expect(observe('completed', { rrule: 'FREQ=HOURLY;BYMINUTE=0', nextRunAt: near })).toBe(true)
  expect(observe('completed', { rrule: '0 5 * * *', nextRunAt: near })).toBe(true)
})
