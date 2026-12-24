import { serveDeviceStoreVerb } from '../native-capabilities/device-store-verb-server'
import {
  clipboardWriteParamsSchema,
  linkOpenParamsSchema,
  storageReadParamsSchema,
  type BridgeNativeVerb
} from '../bridge/native-capabilities/bridge-native-verbs'
import {
  BRIDGE_MAX_EXTERNAL_LINK_CHARS,
  readBridgeExternalLinkUrl
} from '../bridge/protocol/bridge-caps'
import { createNativeAudioCapture } from '../../platform/audio-capture/native-audio'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { copyInBrowser } from './browser-shell-clipboard'
import { createBrowserShellDeviceStore } from './browser-shell-device-store'
import { createBrowserShellMedia } from './browser-shell-media'
import { createBrowserHostFileVerbs } from './browser-shell-host-files'
import { browserMicrophoneEngine, hasBrowserMicrophone } from './browser-shell-microphone'
import { documentHostId } from './browser-shell-pairing'

// What a browser tab can do; every other grant a route declares is withheld so the page's own
// missing-grant fallbacks take over (no shared agents or key rail here).
const BROWSER_SHELL_GRANTS = [
  'navigate',
  'storage',
  'externalLink',
  'haptics',
  'screencastBinary',
  'native.storage.read',
  'native.store.rows',
  'native.clipboard.write',
  'native.link.open',
  'native.media.pick',
  'native.media.read',
  'native.media.release',
  'native.media.name',
  'native.pdf.view',
  'native.document.view',
  'native.file.share'
]
const PASTE_GRANTS = ['native.clipboard.read']
const MICROPHONE_GRANTS = ['native.audio.start', 'native.audio.read', 'native.audio.stop']

export function browserGrantFilter(): (grants: readonly string[]) => string[] {
  // Browsers let only HTTPS and localhost pages read the clipboard.
  const canPaste = window.isSecureContext && navigator.clipboard?.readText !== undefined
  const held: ReadonlySet<string> = new Set([
    ...BROWSER_SHELL_GRANTS,
    ...(canPaste ? PASTE_GRANTS : []),
    ...(hasBrowserMicrophone() ? MICROPHONE_GRANTS : [])
  ])
  return (grants) => grants.filter((grant) => held.has(grant))
}

export function openInNewTab(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer')
}

export function createBrowserNativeVerbs(
  readStorage: (key: string) => string | null,
  readClient: () => RpcClient | null
): (verb: BridgeNativeVerb, params: unknown) => Promise<unknown> {
  const serveMedia = createBrowserShellMedia()
  const deviceStore = createBrowserShellDeviceStore()
  const audio = createNativeAudioCapture(browserMicrophoneEngine)
  const hostFiles = createBrowserHostFileVerbs(readClient)
  // The rest are never granted here, so the page takes its missing-grant path before asking.
  const served: Partial<Record<BridgeNativeVerb, (params: unknown) => unknown>> = {
    'native.clipboard.write': async (params) => ({
      written: await copyInBrowser(clipboardWriteParamsSchema.parse(params).value)
    }),
    'native.clipboard.read': async () => ({ value: await navigator.clipboard.readText() }),
    'native.storage.read': (params) => ({
      value: readStorage(storageReadParamsSchema.parse(params).key)
    }),
    'native.store.rows': (params) => serveDeviceStoreVerb(deviceStore, documentHostId(), params),
    'native.link.open': (params) => {
      const target = readBridgeExternalLinkUrl(
        linkOpenParamsSchema.parse(params).url,
        BRIDGE_MAX_EXTERNAL_LINK_CHARS
      )
      if (target !== null) {
        openInNewTab(target)
      }
      return { opened: target !== null }
    },
    'native.media.pick': (params) => serveMedia('native.media.pick', params),
    'native.media.read': (params) => serveMedia('native.media.read', params),
    'native.media.release': (params) => serveMedia('native.media.release', params),
    'native.media.name': (params) => serveMedia('native.media.name', params),
    'native.audio.start': (params) => audio.serve('native.audio.start', params),
    'native.audio.read': (params) => audio.serve('native.audio.read', params),
    'native.audio.stop': (params) => audio.serve('native.audio.stop', params),
    'native.pdf.view': hostFiles.viewPdf,
    'native.document.view': hostFiles.viewDocument,
    'native.file.share': hostFiles.share
  }
  return async (verb, params) => {
    const serve = served[verb]
    if (serve === undefined) {
      throw new Error(`${verb} is not available in a browser`)
    }
    return serve(params)
  }
}
