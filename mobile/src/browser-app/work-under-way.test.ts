// @vitest-environment happy-dom
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { RpcMethodName } from '../../../src/shared/rpc-contract/rpc-params-catalog.generated'
import { followRequest, pickedOnThisScreen, uploadOrDictationRuns } from './work-under-way'

// Typed, so a method renamed upstream fails the type check here instead of losing a file to a reload.
const CUT_OFF_BY_RELOAD: RpcMethodName[] = [
  'agentSessionAttachment.uploadStart',
  'agentSessionAttachment.uploadAppend',
  'agentSessionAttachment.uploadCommit',
  'clipboard.startImageUpload',
  'clipboard.appendImageUploadChunk',
  'clipboard.commitImageUpload',
  'clipboard.saveImageAsTempFile',
  'speech.dictation.start',
  'speech.dictation.chunk',
  'speech.dictation.finish'
]

const HANDS_A_PICK_OVER: RpcMethodName[] = [
  'agentSessionAttachment.uploadCommit',
  'clipboard.commitImageUpload',
  'clipboard.saveImageAsTempFile',
  'files.uploadCommit',
  'bots.avatar.upload',
  'google.client.import'
]

beforeAll(() => vi.useFakeTimers())
afterAll(() => vi.useRealTimers())

it.each([...CUT_OFF_BY_RELOAD, 'native.audio.read', 'native.media.pick'])(
  'holds a reload back during %s and between its parts',
  async (method) => {
    await vi.advanceTimersByTimeAsync(10_000)
    expect(uploadOrDictationRuns()).toBe(false)
    const answer = Promise.withResolvers<void>()
    const followed = followRequest(method, answer.promise)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(uploadOrDictationRuns()).toBe(true)
    answer.resolve()
    await followed
    await vi.advanceTimersByTimeAsync(1_000)
    expect(uploadOrDictationRuns()).toBe(true)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(uploadOrDictationRuns()).toBe(false)
  }
)

const answered = (method: string, reply: unknown) => followRequest(method, Promise.resolve(reply))
const RELEASE = 'native.media.release'

it('counts no pick when the picker was cancelled', async () => {
  await answered('native.media.pick', { items: [] })
  expect(pickedOnThisScreen()).toBe(false)
})

it.each(HANDS_A_PICK_OVER)('holds a picked file until %s is answered', async (method) => {
  await answered('native.media.pick', { items: [{ handle: 'a' }] })
  await answered(RELEASE, { released: true })
  expect(pickedOnThisScreen()).toBe(true)
  await answered(method, { ok: false, error: { code: 'x', message: 'refused' } })
  expect(pickedOnThisScreen()).toBe(true)
  await answered(method, { ok: true, result: {} })
  expect(pickedOnThisScreen()).toBe(false)
})

it('holds a pick of two files until the second was read', async () => {
  await answered('native.media.pick', { items: [{ handle: 'a' }, { handle: 'b' }] })
  await answered(RELEASE, { released: true })
  await answered('files.uploadCommit', { ok: true, result: {} })
  expect(pickedOnThisScreen()).toBe(true)
  await answered(RELEASE, { released: true })
  expect(pickedOnThisScreen()).toBe(false)
})
