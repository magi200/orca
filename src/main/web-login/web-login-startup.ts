import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type { WebLoginSettingsUpdate } from '../../shared/web-login/web-login-contract'
import type { OrcaRuntimeRpcServer } from '../runtime/rpc/server/runtime-rpc'
import { mainProcessState as state } from '../startup/main-process-state'
import { sendToAllFullWindows } from '../window/app-window-routing'
import type { WebLoginService } from './web-login-service'

let service: Promise<WebLoginService> | null = null
let started: WebLoginService | null = null

/** Loads and starts the web sign-in; it opens nothing until the owner turned it on. */
export function startWebLogin(runtimeRpc: OrcaRuntimeRpcServer): void {
  const { runtime } = state.core
  if (!runtime || service) {
    return
  }
  const userDataPath = app.getPath('userData')
  service = Promise.all([import('./web-login-service'), import('./web-login-computers')]).then(
    async ([{ WebLoginService }, { createWebLoginComputers }]) => {
      const created = await WebLoginService.open({
        runtime,
        runtimeRpc,
        userDataPath,
        computers: createWebLoginComputers(userDataPath),
        onChanged: () => sendToAllFullWindows('webLogin:changed')
      })
      started = created
      return created
    }
  )
  service.catch((error: unknown) => console.error('[web-login] could not start:', error))
  registerHandlers(service)
}

export function noteWebLoginDevicesChanged(): void {
  // After the registry has settled, since a removal is what triggered this.
  queueMicrotask(() => started?.reconcile())
}

function registerHandlers(ready: Promise<WebLoginService>): void {
  const handle = <Args extends unknown[]>(
    name: string,
    answer: (web: WebLoginService, ...args: Args) => unknown
  ) =>
    ipcMain.handle(`webLogin:${name}`, async (event: IpcMainInvokeEvent, ...args: Args) => {
      if (event.sender.isDestroyed() || event.sender.getType() !== 'window') {
        throw new Error('Only the app window may change the web sign-in')
      }
      return answer(await ready, ...args)
    })
  handle('get', (web) => web.view())
  handle('configure', (web, update: WebLoginSettingsUpdate) => web.settings.configure(update))
  handle('setPassword', (web, password: string) => web.settings.setPassword(password))
  handle('beginAuthenticator', (web) => web.settings.beginAuthenticator())
  handle('confirmAuthenticator', (web, code: string) => web.settings.confirmAuthenticator(code))
  handle('setEnabled', (web, enabled: boolean) => web.settings.setEnabled(enabled))
  handle('turnOffAndSignOutAll', (web) => web.turnOffAndSignOutAll())
  handle('resetTries', (web) => web.resetTries())
  handle('forgetLeftovers', (web) => web.settings.forgetLeftovers())
  handle('signOut', (web, id: string | null) => web.signOut(id))
}
