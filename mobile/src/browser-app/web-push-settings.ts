import type {
  WebAlertChoices,
  WebPushTestResult
} from '../../../src/shared/web-login/web-login-contract'
import {
  canPush,
  testPush,
  turnPushOff,
  turnPushOn
} from '../mobile-web-shell/browser-shell/browser-shell-push'
import { saveAlertChoices } from '../mobile-web-shell/browser-shell/browser-shell-web-login'
import type { NotificationPermissionState } from '../notifications/delivery-policy/notification-permissions'
import { appSession } from './app-session'

/** Why this browser can't be sent notifications, or null when it can. */
export function pushMissing(): 'sign-in' | 'home-screen' | null {
  if (!appSession().login) {
    return 'sign-in'
  }
  return canPush() ? null : 'home-screen'
}

export function pushPermission(): NotificationPermissionState {
  const permission = pushMissing() === null ? Notification.permission : 'default'
  return {
    granted: permission === 'granted',
    // A web app can't open the system's settings, so a refusal is explained instead of shown as a button.
    status: permission === 'granted' ? 'granted' : 'undetermined',
    canAskAgain: permission === 'default',
    authorizationReflectsUserChoice: permission !== 'default'
  }
}

/** Call from a tap: iOS shows its question only then. */
export async function askForPush(): Promise<NotificationPermissionState> {
  if (pushMissing() === null && Notification.permission === 'default') {
    await Notification.requestPermission()
  }
  return pushPermission()
}

export function isPushOn(): boolean {
  return appSession().login?.pushOn ?? false
}

export async function setPushOn(enabled: boolean): Promise<void> {
  const { home, login } = appSession()
  if (!login || enabled === login.pushOn) {
    return
  }
  const done = enabled ? (await turnPushOn(home, login)) === 'on' : await turnPushOff(home)
  if (!done) {
    throw new Error('notifications could not be changed')
  }
  login.pushOn = enabled
}

export async function saveAlerts(alerts: WebAlertChoices): Promise<boolean> {
  const { home, login } = appSession()
  if (!login || 'failed' in (await saveAlertChoices(home, alerts))) {
    return false
  }
  login.alerts = alerts
  return true
}

/** Why a test could not be shown here, or what the push service answered. */
export async function sendTest(): Promise<WebPushTestResult | 'home-screen' | 'blocked'> {
  const { home, login } = appSession()
  if (!login || pushMissing() !== null) {
    return 'home-screen'
  }
  if (Notification.permission === 'denied') {
    return 'blocked'
  }
  return login.pushOn && Notification.permission === 'granted' ? testPush(home, login) : 'off'
}
