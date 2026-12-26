import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const runProcess = vi.hoisted(() => vi.fn())
vi.mock('@orca/process-host', () => ({ runProcess }))
vi.mock('../../shared/app-lifecycle/app-environment', () => ({
  getAppEnvironment: () => ({ isPackaged: () => false, getAppPath: () => 'C:\\orca' })
}))

const answer = (stdout: string) => ({ code: 0, timedOut: false, stdout })

beforeEach(() => {
  vi.resetModules()
  runProcess.mockReset()
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
})
afterEach(() => {
  vi.restoreAllMocks()
})

it.each([
  ['timed out', async () => ({ code: null, timedOut: true, stdout: '' })],
  [
    'failed',
    async () => {
      throw new Error('busy')
    }
  ],
  ['made no sense', async () => answer('')]
])(
  'asks again after a question that %s, and keeps the first real answer',
  async (_, unanswered) => {
    const { getWindowsAdministratorStatus } = await import('./windows-administrator-status')
    runProcess.mockImplementationOnce(unanswered).mockResolvedValue(answer('true\r\n'))
    expect(await getWindowsAdministratorStatus()).toBeNull()
    expect(await getWindowsAdministratorStatus()).toBe(true)
    expect(await getWindowsAdministratorStatus()).toBe(true)
    expect(runProcess).toHaveBeenCalledTimes(2)
  }
)

it('asks once for callers that wait together, and keeps "no"', async () => {
  const { getWindowsAdministratorStatus } = await import('./windows-administrator-status')
  runProcess.mockResolvedValue(answer('false'))
  expect(
    await Promise.all([getWindowsAdministratorStatus(), getWindowsAdministratorStatus()])
  ).toEqual([false, false])
  expect(await getWindowsAdministratorStatus()).toBe(false)
  expect(runProcess).toHaveBeenCalledTimes(1)
})
