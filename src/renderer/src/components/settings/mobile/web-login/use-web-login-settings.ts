import { useCallback, useEffect, useState } from 'react'
import type {
  WebLoginSettingsProblem,
  WebLoginSettingsResult,
  WebLoginSettingsView
} from '../../../../../../shared/web-login/web-login-contract'
import { useMountedRef } from '@/hooks/useMountedRef'

export type WebLoginSettings = {
  view: WebLoginSettingsView | null
  /** Runs one change; answers what was wrong with it, or null. */
  change: (work: Promise<WebLoginSettingsResult>) => Promise<WebLoginSettingsProblem | null>
  signOut: (id: string | null) => Promise<void>
}

export function useWebLoginSettings(
  api: NonNullable<typeof window.api.webLogin>
): WebLoginSettings {
  const [view, setView] = useState<WebLoginSettingsView | null>(null)
  const mounted = useMountedRef()

  const refresh = useCallback(async () => {
    const next = await api.get()
    if (mounted.current) {
      setView(next)
    }
  }, [api, mounted])

  useEffect(() => {
    const load = () => {
      refresh().catch((error: unknown) => console.warn('Could not read the web sign-in', error))
    }
    load()
    return api.onChanged(load)
  }, [api, refresh])

  return {
    view,
    change: async (work) => {
      const result = await work.catch((): WebLoginSettingsResult => ({
        ok: false,
        problem: 'storage'
      }))
      if (result.ok && mounted.current) {
        setView(result.view)
      }
      return result.ok ? null : result.problem
    },
    signOut: async (id) => {
      const next = await api.signOut(id)
      if (mounted.current) {
        setView(next)
      }
    }
  }
}
