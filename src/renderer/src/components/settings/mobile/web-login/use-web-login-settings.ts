import { useEffect, useState } from 'react'
import type {
  WebLoginSettingsProblem,
  WebLoginSettingsResult,
  WebLoginSettingsView
} from '../../../../../../shared/web-login/web-login-contract'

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

  useEffect(() => {
    let current = true
    const load = () => {
      api.get().then(
        (next) => current && setView(next),
        (error: unknown) => console.warn('Could not read the web sign-in', error)
      )
    }
    load()
    const stop = api.onChanged(load)
    return () => {
      current = false
      stop()
    }
  }, [api])

  return {
    view,
    change: async (work) => {
      const result = await work.catch((): WebLoginSettingsResult => ({
        ok: false,
        problem: 'storage'
      }))
      if (result.ok) {
        setView(result.view)
      }
      return result.ok ? null : result.problem
    },
    signOut: async (id) => {
      setView(await api.signOut(id))
    }
  }
}
