import { observeUpdateWork } from '../../update-quiet/activity'
import { onceDueAt, onceStartRetryState } from '#shared/automation-once'
import {
  isFinalAutomationRunStatus,
  type ReadonlyAutomationRun
} from '#shared/automations/history/automation-run'
import type { Automation } from '#shared/automations/automation-definition'
import type { RuntimeHostPart } from '../../runtime/construction/runtime-host-part'
import { hasWorkingUpdateAgents } from './update-agent-activity'
import { scheduledStartRetryDue } from '#shared/automations/scheduling/automation-start-retry'
import { recordUpdaterLifecycle } from '../updater-lifecycle-diagnostics'

export function trackUpdateWork(
  runtime: { parts: { host: Pick<RuntimeHostPart, 'getAgentStatusSnapshotFn'> } },
  store: {
    parts: {
      automations: { getLatestAutomationOccurrence(a: Automation, now: number): number | null }
    }
    listAutomations(): readonly Automation[]
    listAutomationRuns(id?: string): readonly ReadonlyAutomationRun[]
  }
): void {
  observeUpdateWork(
    (until) => {
      const agents = runtime.parts.host.getAgentStatusSnapshotFn?.()
      if (!agents) {
        return 'agents-unavailable'
      }
      if (hasWorkingUpdateAgents(agents)) {
        return 'agent'
      }
      if (store.listAutomationRuns().some((run) => !isFinalAutomationRunStatus(run.status))) {
        return 'automation-running'
      }
      for (const a of store.listAutomations()) {
        if (!a.enabled) {
          continue
        }
        const due = onceDueAt(a) ?? a.nextRunAt
        if (!Number.isFinite(due) || due <= Date.now()) {
          return 'automation-due'
        }
        const runs = store.listAutomationRuns(a.id)
        const retry = a.once
          ? onceStartRetryState(a, runs, until).kind === 'retry'
          : scheduledStartRetryDue(runs, until) !== null
        if (retry) {
          return 'automation-retry'
        }
        if (due > until) {
          continue
        }
        if (a.once) {
          return 'automation-deadline'
        }
        // Allow one scheduler tick and one restart poll beyond the five-minute look-ahead.
        const following = store.parts.automations.getLatestAutomationOccurrence(a, due + 7 * 60_000)
        if (following === null || following <= due) {
          return 'automation-scheduled'
        }
      }
      return false
    },
    (reason) => recordUpdaterLifecycle('quiet_deferred', { reason })
  )
}
