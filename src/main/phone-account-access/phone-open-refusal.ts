import type { ComputerRefusal } from '#shared/connectors/connector-computer-contract'
import type { ConnectorRuntimeKind } from '../connector-cloud/connector-machine'

/** Whether this phone may open this computer: null, or why not. Every rule on that belongs here. */
export function phoneOpenRefusal(facts: {
  /** As its pass proves them, never as OrcaVIP Cloud passed them on. */
  phone: { accountId: string; sessionId: string }
  /** The OrcaVIP account signed in here right now. */
  account: string | null
  /** The ended phone sign-ins, as OrcaVIP Cloud last listed them. */
  removedSessionIds: readonly string[]
  kind: ConnectorRuntimeKind
  /** A company turned OrcaVIP Relay off. */
  relayBlocked: boolean
}): ComputerRefusal | null {
  if (facts.phone.accountId !== facts.account) {
    return 'not_this_account'
  }
  if (facts.removedSessionIds.includes(facts.phone.sessionId)) {
    return 'phone_removed'
  }
  if (facts.kind !== 'desktop') {
    return 'failed'
  }
  return facts.relayBlocked ? 'company_rule' : null
}
