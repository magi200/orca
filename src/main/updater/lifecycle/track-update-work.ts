import { observeUpdateWork } from '../../update-quiet/activity'
import { onceDueAt, onceStartRetryState } from '#shared/automation-once'
import {
  isFinalAutomationRunStatus,
  type ReadonlyAutomationRun
} from '#shared/automations/history/automation-run'
import type { Automation } from '#shared/automations/automation-definition'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import { hasWorkingUpdateAgents } from './update-agent-activity'
import { scheduledStartRetryDue } from '#shared/automations/scheduling/automation-start-retry'

export function trackUpdateWork(
  runtime: OrcaRuntimeService,
  store: {
    listAutomations(): readonly Automation[]
    listAutomationRuns(id?: string): readonly ReadonlyAutomationRun[]
  }
): void {
  observeUpdateWork((until) => {
    const agents = runtime.parts.host.getAgentStatusSnapshotFn?.()
    return (
      !agents ||
      hasWorkingUpdateAgents(agents) ||
      store.listAutomations().some((a) => {
        const due = onceDueAt(a) ?? a.nextRunAt
        if (!a.enabled) {
          return false
        }
        if (!Number.isFinite(due) || due <= until) {
          return true
        }
        const runs = store.listAutomationRuns(a.id)
        return a.once
          ? onceStartRetryState(runs, until).kind === 'retry'
          : scheduledStartRetryDue(runs, until) !== null
      }) ||
      store.listAutomationRuns().some((run) => !isFinalAutomationRunStatus(run.status))
    )
  })
}
