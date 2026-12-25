// @vitest-environment happy-dom
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import type { RpcMethodName } from '../../../src/shared/rpc-contract/rpc-params-catalog.generated'
import { followRequest, uploadOrDictationRuns } from './work-under-way'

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
