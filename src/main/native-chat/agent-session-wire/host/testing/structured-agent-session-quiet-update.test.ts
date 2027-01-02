import { expect, it } from 'vitest'
import { codexProviderHandle } from '#shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { activeProviderContext } from '#shared/agent-session/conversation-context/agent-session-provider-context'
import {
  assessAutomaticInstallChats,
  hasAutomaticInstallBlockingWork
} from '../../../../updater/lifecycle/automatic-install-blocking-work'
import { setStructuredAgentSessionHost } from '../structured-agent-session-registry'
import {
  HOST_TEST_SESSION,
  HOST_TEST_THREAD,
  hostTestAttachParams,
  hostTestOperationId
} from './structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from './structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from './structured-agent-session-queued-message-rig-provider.test-fixture'

it('keeps three idle live bot chats resumable across an automatic update', async () => {
  const rig = await createQueuedMessageTestRig({
    restartable: true,
    hostDeps: { isBotHome: () => true },
    wrapAdapter: (adapter) => ({
      ...adapter,
      acquire: async (input) => {
        const result = await adapter.acquire(input)
        const id = input.identity.sessionId
        return result.link && result.link.origin === 'created' && id !== HOST_TEST_SESSION
          ? { ...result, link: { ...result.link, handle: codexProviderHandle(id) } }
          : result
      },
      confirmIdle: async () => 'idle' as const
    })
  })
  try {
    const { host } = rig
    setStructuredAgentSessionHost(host)
    const ids = [HOST_TEST_SESSION, 'second-bot', 'third-bot']
    for (const sessionId of ids.slice(1)) {
      const params = hostTestAttachParams(null, {
        envelope: {
          sessionId,
          clientOperationId: hostTestOperationId(),
          expectedRuntimeFence: null,
          payloadFingerprint: ''
        },
        providerHandle: { kind: 'codex', threadId: sessionId }
      })
      expect(await host.attach(QUEUED_RIG_CALLER, params)).toMatchObject({ ok: true })
    }
    for (const id of ids) {
      await host.flushStreamedEvents(id)
      await host.collaboratorsForTests().conversationDelivery.loop.wake(id)
    }
    expect(host.reads.agentsStoppedByQuit()).toHaveLength(3)
    expect(hasAutomaticInstallBlockingWork()).toBe(false)
    await eventually(async () => expect((await assessAutomaticInstallChats())()).toBe(true))
    const current = await assessAutomaticInstallChats()
    const heads = () => ids.map((id) => activeProviderContext(rig.store.getRecord(id)!).head)
    const threads = () => heads().map((head) => head?.handle.nativeId)
    expect(threads()).toEqual([HOST_TEST_THREAD, 'second-bot', 'third-bot'])
    await host.flushAllStreamedEvents({ trigger: 'update' })
    await rig.crashRestartHostFromDisk()
    setStructuredAgentSessionHost(rig.host)
    expect(current()).toBe(false)
    expect(threads()).toEqual([HOST_TEST_THREAD, 'second-bot', 'third-bot'])
    for (const sessionId of ids) {
      await rig.workingSend({
        sessionId,
        fence: rig.store.getConversation(sessionId)!.currentFence
      })
    }
    expect(threads()).toEqual([HOST_TEST_THREAD, 'second-bot', 'third-bot'])
    expect(heads().map((head) => head?.origin)).toEqual(['resumed', 'resumed', 'resumed'])
    expect((await assessAutomaticInstallChats())()).toBe(false)
  } finally {
    setStructuredAgentSessionHost(null)
    await rig.dispose()
  }
})
