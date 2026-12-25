import { getRuntimePathBasename } from '../../../../src/shared/file-access/cross-platform-path'
import { attachmentBase64Ranges } from '../../../../src/shared/agent-session/agent-session-attachment-paged-read'
import {
  createMobileChatAttachmentReader,
  TEXT_ATTACHMENT_HOST_UPDATE_ERROR
} from '../../files/attachments/mobile-chat-attachment-read'
import { mobileFileMediaMime, PDF_MIME_TYPE } from '../../files/media/mobile-file-media'
import {
  downloadMobileFileMedia,
  MOBILE_MEDIA_MAX_BYTES,
  MobileMediaHostOutdatedError,
  MobileMediaTooLargeError
} from '../../files/media/mobile-file-media-download'
import { decodeCanonicalBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { scopeRpcClientToExecutionHost } from '../../worktree/execution-hosts/execution-host-scoped-rpc-client'
import {
  documentViewParamsSchema,
  fileShareParamsSchema,
  pdfViewParamsSchema
} from '../bridge/native-capabilities/bridge-native-verbs'
import { BridgeNativeVerbRefusedError } from '../host-bridge/bridge-host-errors'
import { browserShellCopy } from './browser-shell-copy'
import { button, openPanel } from './browser-shell-panel'
import { webLoginCopy } from './browser-shell-web-login-copy'

type FileRequest = ({ worktreeId: string; relativePath: string } | { attachmentPath: string }) & {
  executionHost?: `runtime:${string}`
}

const pathOf = (request: FileRequest) =>
  'attachmentPath' in request ? request.attachmentPath : request.relativePath

async function downloadParts(
  client: RpcClient,
  request: FileRequest,
  signal: AbortSignal
): Promise<Uint8Array<ArrayBuffer>[]> {
  const parts: Uint8Array<ArrayBuffer>[] = []
  if ('attachmentPath' in request) {
    const read = createMobileChatAttachmentReader(client)
    for await (const { base64 } of attachmentBase64Ranges(
      (range) => read(range, signal),
      request.attachmentPath,
      MOBILE_MEDIA_MAX_BYTES
    )) {
      parts.push(new Uint8Array(decodeCanonicalBase64Bytes(base64) ?? []))
    }
    return parts
  }
  await downloadMobileFileMedia(
    client,
    { worktreeId: request.worktreeId, relativePath: request.relativePath },
    {
      append: (bytes) => {
        parts.push(new Uint8Array(bytes))
      },
      finish: () => '',
      dispose: () => {
        parts.length = 0
      }
    },
    signal,
    () => {},
    { allowEmpty: true }
  )
  return parts
}

/** Browsers open or share a file only on a tap, and the download outlives the one that asked. */
function showFilePanel(file: File): void {
  const url = URL.createObjectURL(file)
  const panel = openPanel(webLoginCopy('fileReady', file.name))
  const link = (label: string, setUp: (anchor: HTMLAnchorElement) => void) => {
    const anchor = document.createElement('a')
    anchor.className = 'button'
    anchor.href = url
    anchor.textContent = label
    setUp(anchor)
    panel.body.append(anchor)
  }
  if (file.type === PDF_MIME_TYPE) {
    link(webLoginCopy('fileOpen'), (anchor) => {
      anchor.target = '_blank'
      anchor.rel = 'noopener'
    })
  }
  if (navigator.canShare?.({ files: [file] })) {
    button(panel, webLoginCopy('fileShare'), file.type !== PDF_MIME_TYPE, () => {
      navigator.share({ files: [file] }).catch(() => {
        // Closing the share sheet rejects too.
      })
    })
  } else {
    link(webLoginCopy('fileDownload'), (anchor) => {
      anchor.download = file.name
    })
  }
  button(panel, browserShellCopy('close'), false, () => {
    panel.close()
    // A tab that just opened the file may still be reading it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  })
}

export function createBrowserHostFileVerbs(readClient: () => RpcClient | null) {
  const createViewer = (outdated: 'native_pdf_host_outdated' | 'native_file_host_outdated') => {
    let current: AbortController | null = null
    return async (
      request: ({ action: 'open' } & FileRequest) | { action: 'cancel' }
    ): Promise<Record<string, never>> => {
      current?.abort()
      if (request.action === 'cancel') {
        return {}
      }
      const client = readClient()
      if (client === null) {
        throw new Error('no connection to download the file from')
      }
      const controller = new AbortController()
      current = controller
      const scoped = request.executionHost
        ? scopeRpcClientToExecutionHost(client, request.executionHost)
        : client
      const parts = await downloadParts(scoped, request, controller.signal).catch(
        (error: unknown) => {
          if (
            error instanceof MobileMediaHostOutdatedError ||
            (error instanceof Error && error.message === TEXT_ATTACHMENT_HOST_UPDATE_ERROR)
          ) {
            throw new BridgeNativeVerbRefusedError(outdated, error.message)
          }
          throw error instanceof MobileMediaTooLargeError
            ? new BridgeNativeVerbRefusedError('native_media_too_large', error.message)
            : error
        }
      )
      if (controller.signal.aborted) {
        throw new Error('the file open was cancelled')
      }
      const name = getRuntimePathBasename(pathOf(request)) || 'file'
      showFilePanel(
        new File(parts, name, { type: mobileFileMediaMime(name) ?? 'application/octet-stream' })
      )
      return {}
    }
  }
  const pdf = createViewer('native_pdf_host_outdated')
  const other = createViewer('native_file_host_outdated')
  const share = createViewer('native_file_host_outdated')
  return {
    viewPdf: (params: unknown) => pdf(pdfViewParamsSchema.parse(params)),
    viewDocument: (params: unknown) => other(documentViewParamsSchema.parse(params)),
    share: (params: unknown) => share(fileShareParamsSchema.parse(params))
  }
}
