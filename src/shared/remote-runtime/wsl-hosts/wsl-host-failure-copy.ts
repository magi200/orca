import { wslSetVersion2Command } from './wsl-set-version-command'
import { quotePowerShellLiteral } from '../../shell/launch/powershell-native-argument'

export { wslSetVersion2Command }

// One English table for WSL host refusals and status details: main builds the English wire text, the renderer translates by code.
export const WSL_HOST_ADD_REFUSAL_COPY = {
  turnedOff: 'WSL hosts are turned off in Settings → Remote OrcaVIP servers.',
  newWorkPaused:
    'Adding WSL hosts and moving projects onto them is paused in this build. Your saved WSL hosts keep working.',
  serverFilesMissing: 'This build of OrcaVIP can’t run WSL hosts (server files missing).',
  alreadyAdded: '{{distro}} is already a host.',
  distroStopped: '{{distro}} stopped since the list was read. Choose Start and add to start it.',
  distroStoppedInSetUp:
    '{{distro}} stopped while OrcaVIP was setting it up. Add it again to start it.',
  distroUnverifiable:
    'WSL didn’t answer whether {{distro}} is running. Refresh the list, or add it from the dialog, which starts it if needed.',
  setUpCommandFailed: 'OrcaVIP couldn’t finish setting up {{distro}}. Try again.',
  setUpCommandUnanswered:
    '{{distro}} didn’t answer in time while OrcaVIP was setting it up. Try again.',
  distroListUnavailable:
    'Windows didn’t give OrcaVIP its list of installed WSL distros. Try again in a moment.',
  wsl1: '{{distro}} runs WSL 1, which OrcaVIP no longer supports. Convert it to WSL 2 in a Windows terminal with: {{command}}',
  notRegistered:
    '{{distro}} is not an installed WSL distro. Run {{command}} in a Windows terminal to see the installed ones, or reinstall it and try again.',
  serverManagedOverSsh:
    'OrcaVIP can’t set up a WSL host in {{distro}} while its OrcaVIP server is saved as “{{server}}”, which this computer manages over SSH. You can find that server in Settings → Remote OrcaVIP Servers. To use a WSL host instead, save your open files on that server and close its terminals and chat tabs. Then choose Stop… for it and add {{distro}} again. Its projects and chats stay in the distro. Tabs and unsaved editor text saved on this computer for that server are lost.',
  serverPairedByLink:
    'OrcaVIP can’t set up a WSL host in {{distro}} while its OrcaVIP server is saved as “{{server}}”, which you paired with this computer. You can find that server in Settings → Remote OrcaVIP Servers.',
  serverSavedHere:
    'OrcaVIP can’t set up a WSL host in {{distro}} while its OrcaVIP server is saved on this computer as “{{server}}”.',
  nodeDownload:
    'OrcaVIP couldn’t download Node.js for the {{distro}} host. Check your network or proxy, or set a Node.js download mirror.',
  nodeDownloadMirrorTried:
    'OrcaVIP couldn’t download Node.js for the {{distro}} host, including from your Node.js download mirror. Check your network or proxy, and the mirror setting.',
  nodeDownloadNoMirror:
    'OrcaVIP couldn’t download Node.js for the {{distro}} host. Check your network or proxy, then try again.',
  diskFull:
    '{{distro}} doesn’t have enough free disk space for OrcaVIP’s server. Free up space in {{distro}}, then try again.'
} as const

export type WslHostAddRefusalCode = keyof typeof WSL_HOST_ADD_REFUSAL_COPY

export const WSL_HOST_STATUS_DETAIL_COPY = {
  runningListUnavailable: 'Windows didn’t report whether the distro is running.',
  guestUnanswered: 'The distro is running but didn’t answer OrcaVIP’s check.',
  orcadUnanswered: 'OrcaVIP’s server in the distro didn’t answer.',
  restartGaveUp: {
    one: 'Could not restart the OrcaVIP server in {{distro}} after {{count}} attempt',
    other: 'Could not restart the OrcaVIP server in {{distro}} after {{count}} attempts'
  },
  serviceUnconfirmed: 'The WSL service did not confirm whether the distro runs.',
  distroStoppedMeanwhile:
    '{{distro}} stopped before OrcaVIP was done. OrcaVIP starts it again only when you ask it to.',
  removeCommandFailed: 'OrcaVIP couldn’t confirm that its server in {{distro}} stopped.',
  removeCommandUnanswered: '{{distro}} didn’t answer in time while OrcaVIP was stopping its server.',
  peerCheckFailed:
    'OrcaVIP couldn’t ask the WSL host whether another OrcaVIP on this computer still uses it: {{detail}}',
  restartChatsRunning: {
    one: 'Nothing was ended: this host still has {{count}} running chat. Close it first, then try again. Closed chats stay in history. A bot’s chat keeps running when its tab is closed; it stops when idle, as set in “Stop idle agents after”. If that is set to Never, change it first.',
    other:
      'Nothing was ended: this host still has {{count}} running chats. Close them first, then try again. Closed chats stay in history. A bot’s chat keeps running when its tab is closed; it stops when idle, as set in “Stop idle agents after”. If that is set to Never, change it first.'
  },
  restartCountUnanswered:
    'Nothing was ended: OrcaVIP’s server didn’t say what runs on this host. Try again in a moment.',
  removeChatsRunning: {
    one: 'OrcaVIP didn’t remove the host and ended nothing: it still has {{count}} running chat. Close the chat, then remove it again. If the host is disconnected, connect it first. Closed chats stay in history. A bot’s chat keeps running when its tab is closed; it stops when idle, as set in “Stop idle agents after”. If that is set to Never, change it first.',
    other:
      'OrcaVIP didn’t remove the host and ended nothing: it still has {{count}} running chats. Close the chats, then remove it again. If the host is disconnected, connect it first. Closed chats stay in history. A bot’s chat keeps running when its tab is closed; it stops when idle, as set in “Stop idle agents after”. If that is set to Never, change it first.'
  },
  removalUnrecorded: 'OrcaVIP couldn’t record what this Remove left running: {{detail}}',
  serverIdentityReset:
    'It runs a reset or reinstalled server, not the one this desktop paired with. Add the host again to pair with it.',
  runsAsOtherUser: 'Runs as {{user}}. To use {{defaultUser}}, remove the host and add it again.',
  installLockWait: {
    one: 'Waiting for another OrcaVIP install in this distro to finish. If it doesn’t, OrcaVIP takes over in about {{count}} minute.',
    other:
      'Waiting for another OrcaVIP install in this distro to finish. If it doesn’t, OrcaVIP takes over in about {{count}} minutes.'
  },
  installLockWaitGivesUp: {
    one: 'Waiting for another OrcaVIP install in this distro to finish. If it doesn’t, OrcaVIP stops waiting in about {{count}} minute.',
    other:
      'Waiting for another OrcaVIP install in this distro to finish. If it doesn’t, OrcaVIP stops waiting in about {{count}} minutes.'
  },
  installLockWaitHolderGone:
    'The other OrcaVIP install in this distro stopped. OrcaVIP takes over in a few seconds.',
  downloadingNode:
    'Downloading Node.js, which the OrcaVIP server needs. This can take several minutes on a slow connection.',
  downloadingNodeSized:
    'Downloading Node.js ({{mb}} MB), which the OrcaVIP server needs. This can take several minutes on a slow connection.',
  setAsideServerRunning:
    'An OrcaVIP server is still running in {{distro}} (process {{pid}}). Close OrcaVIP anywhere else it’s connected to {{distro}}. If the server keeps running, stop it with `kill {{pid}}` in {{distro}}. That also ends its open terminals and agents. Then try again.',
  setAsidePortHere: 'A program in {{distro}} is using port {{port}}. Close it, then try again.',
  setAsidePortOtherDistro:
    'A program in another WSL distro is using port {{port}}. Close it, then try again.',
  setAsidePortInUse:
    'A program in {{distro}} or another WSL distro is using port {{port}}. Close it, then try again.',
  setAsideHolderUnproven:
    'OrcaVIP can’t confirm that the last server using this data has stopped. Close OrcaVIP anywhere else it’s connected to {{distro}}, then try again.',
  setAsideOtherDisk:
    'OrcaVIP’s data for {{distro}} is on a separate disk that another distro may be using. Move {{folder}} to the distro’s own disk, then try again.',
  setAsideNoNetworkList:
    'OrcaVIP couldn’t check {{distro}}: its network connections couldn’t be read. Nothing was changed. If this keeps happening, try `wsl --shutdown` in Windows, then connect again. That also stops every other distro and Docker Desktop.',
  setAsideNoProcessList:
    'OrcaVIP couldn’t check {{distro}}: its running programs couldn’t be read. Nothing was changed. If this keeps happening, try `wsl --shutdown` in Windows, then connect again. That also stops every other distro and Docker Desktop.',
  setAsideContainer:
    'OrcaVIP couldn’t check {{distro}}: OrcaVIP is also running in a container there. Nothing was changed. Close it in the container, then try again.',
  setAsideUnanswered:
    'OrcaVIP couldn’t check {{distro}}: the earlier server didn’t give a clear answer. Nothing was changed. Close OrcaVIP anywhere else it’s connected to {{distro}}, then try again. If this keeps happening, run `wsl --shutdown` in Windows and connect again. That also stops every other distro and Docker Desktop.',
  setAsideMoveFailed:
    'OrcaVIP couldn’t check {{distro}}: the old files couldn’t be moved. Nothing was changed. Make sure its disk isn’t full or read-only, then try again.',
  setAsideUnfinished:
    'OrcaVIP couldn’t check {{distro}}: something changed during the check. Nothing was changed. Try again.',
  unrecordedServer:
    'Another OrcaVIP server is running in {{distro}}, and OrcaVIP can’t confirm it’s safe to use. If OrcaVIP is connected to {{distro}} from somewhere else, close it there and try again. If that doesn’t help, save your work in {{distro}}, run `{{command}}` in PowerShell, then try again. This ends everything running in {{distro}}.',
  unrecordedServerBusy:
    'The OrcaVIP server in {{distro}} was changing while OrcaVIP tried to connect. Wait a moment, then try again.'
} as const

export type WslHostStatusDetailCode = keyof typeof WSL_HOST_STATUS_DETAIL_COPY

export type WslHostCopyParams = Record<string, string | number>

/** A coded English sentence: `text` for older readers, `code`/`params` for translation. */
export type WslHostCodedText = { text: string; code: string; params?: WslHostCopyParams }

export const WSL_LIST_DISTROS_COMMAND = 'wsl --list --verbose'

// One pass, so a distro name containing "{{detail}}" stays verbatim.
function fillWslHostCopy(template: string, values: WslHostCopyParams): string {
  return template.replace(/\{\{(\w+)\}\}/g, (slot, name: string) =>
    Object.hasOwn(values, name) ? String(values[name]) : slot
  )
}

/** Commands stay out of translation; they derive from the distro on both sides. */
function wslHostAddRefusalValues(
  code: WslHostAddRefusalCode,
  params: WslHostCopyParams
): WslHostCopyParams {
  if (code === 'wsl1' && typeof params.distro === 'string') {
    return { ...params, command: wslSetVersion2Command(params.distro) }
  }
  return code === 'notRegistered' ? { ...params, command: WSL_LIST_DISTROS_COMMAND } : params
}

export function wslHostAddRefusalText(
  code: WslHostAddRefusalCode,
  params: WslHostCopyParams = {}
): WslHostCodedText {
  const text = fillWslHostCopy(
    WSL_HOST_ADD_REFUSAL_COPY[code],
    wslHostAddRefusalValues(code, params)
  )
  return { text, code, ...(Object.keys(params).length > 0 ? { params } : {}) }
}

export function wslHostStatusDetailText(
  code: WslHostStatusDetailCode,
  params: WslHostCopyParams = {}
): WslHostCodedText {
  const entry = WSL_HOST_STATUS_DETAIL_COPY[code]
  const template = typeof entry === 'string' ? entry : params.count === 1 ? entry.one : entry.other
  const text = fillWslHostCopy(template, params)
  return { text, code, ...(Object.keys(params).length > 0 ? { params } : {}) }
}

export function wslHostUnrecordedServerText(distro: string, passing: boolean): WslHostCodedText {
  const name = /^[\w.-]+$/.test(distro) ? distro : quotePowerShellLiteral(distro)
  return passing
    ? wslHostStatusDetailText('unrecordedServerBusy', { distro })
    : wslHostStatusDetailText('unrecordedServer', { distro, command: `wsl --terminate ${name}` })
}

/** What a connect waits for while another install holds the server's install lock. */
export function wslHostInstallLockWaitText(wait: {
  takeoverInMs: number | null
  givesUpInMs: number
  holderGone?: boolean
}): WslHostCodedText {
  const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000))
  if (wait.holderGone && wait.takeoverInMs !== null) {
    return wslHostStatusDetailText('installLockWaitHolderGone')
  }
  return wait.takeoverInMs === null
    ? wslHostStatusDetailText('installLockWaitGivesUp', { count: minutes(wait.givesUpInMs) })
    : wslHostStatusDetailText('installLockWait', { count: minutes(wait.takeoverInMs) })
}

export function wslHostNodeDownloadText(totalBytes: number | null): WslHostCodedText {
  return totalBytes === null
    ? wslHostStatusDetailText('downloadingNode')
    : wslHostStatusDetailText('downloadingNodeSized', {
        mb: Math.max(1, Math.round(totalBytes / 1_000_000))
      })
}

/** A coded Remove stop reason: English `reason` for older readers, code and params to translate it. */
export function wslHostServerStopReason(
  code: WslHostStatusDetailCode,
  params?: WslHostCopyParams
): { reason: string; reasonCode: string; reasonParams?: WslHostCopyParams } {
  const { text, params: reasonParams } = wslHostStatusDetailText(code, params)
  return { reason: text, reasonCode: code, ...(reasonParams ? { reasonParams } : {}) }
}
