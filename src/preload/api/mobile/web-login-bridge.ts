import { ipcRenderer } from 'electron'
import type {
  WebLoginSettingsResult,
  WebLoginSettingsUpdate,
  WebLoginSettingsView
} from '../../../shared/web-login/web-login-contract'
import { subscribeToIpc } from '../subscribe-to-ipc'

export const webLoginApi = {
  get: (): Promise<WebLoginSettingsView> => ipcRenderer.invoke('webLogin:get'),
  configure: (update: WebLoginSettingsUpdate): Promise<WebLoginSettingsResult> =>
    ipcRenderer.invoke('webLogin:configure', update),
  setPassword: (password: string): Promise<WebLoginSettingsResult> =>
    ipcRenderer.invoke('webLogin:setPassword', password),
  beginAuthenticator: (): Promise<{ secret: string; qrDataUrl: string }> =>
    ipcRenderer.invoke('webLogin:beginAuthenticator'),
  confirmAuthenticator: (code: string): Promise<WebLoginSettingsResult> =>
    ipcRenderer.invoke('webLogin:confirmAuthenticator', code),
  setEnabled: (enabled: boolean): Promise<WebLoginSettingsResult> =>
    ipcRenderer.invoke('webLogin:setEnabled', enabled),
  turnOffAndSignOutAll: (): Promise<WebLoginSettingsResult> =>
    ipcRenderer.invoke('webLogin:turnOffAndSignOutAll'),
  resetTries: (): Promise<void> => ipcRenderer.invoke('webLogin:resetTries'),
  forgetLeftovers: (): Promise<WebLoginSettingsResult> =>
    ipcRenderer.invoke('webLogin:forgetLeftovers'),
  signOut: (id: string | null): Promise<WebLoginSettingsView> =>
    ipcRenderer.invoke('webLogin:signOut', id),
  onChanged: (callback: () => void): (() => void) => subscribeToIpc('webLogin:changed', callback)
}

export type WebLoginApi = typeof webLoginApi
