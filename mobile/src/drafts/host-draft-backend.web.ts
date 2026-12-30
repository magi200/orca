import { hostRowKey } from '../mobile-web-shell/bridge/page-storage/page-device-store'
import { pageDraftRowBackend, type DurableDraftRowBackend } from './durable-draft-rows'

export function hostDraftBackend(hostId: string, key: string): DurableDraftRowBackend {
  return pageDraftRowBackend(hostRowKey(hostId, key))
}
