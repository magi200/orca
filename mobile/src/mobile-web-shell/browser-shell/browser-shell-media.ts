import { CLIPBOARD_IMAGE_MAX_SOURCE_BYTES } from '../../../../src/shared/clipboard/clipboard-image'
import { encodeBase64Bytes } from '../../transport/encryption/base64-byte-codec'
import {
  BRIDGE_MEDIA_MAX_LIVE_HANDLES,
  BRIDGE_MEDIA_NAME_MAX_CHARS,
  mediaNameParamsSchema,
  mediaPickParamsSchema,
  mediaReadParamsSchema,
  mediaReleaseParamsSchema
} from '../bridge/native-capabilities/bridge-media-verbs'
import { BridgeNativeVerbRefusedError } from '../host-bridge/bridge-host-errors'
import { MediaHandleRegistry } from '../native-capabilities/media-handle-registry'

type MediaVerb =
  | 'native.media.pick'
  | 'native.media.read'
  | 'native.media.release'
  | 'native.media.name'

function chooseFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.style.display = 'none'
    const settle = () => {
      input.remove()
      resolve([...(input.files ?? [])])
    }
    input.addEventListener('change', settle, { once: true })
    input.addEventListener('cancel', settle, { once: true })
    // Safari drops the change event of an input that is not in the document.
    document.body.append(input)
    input.click()
  })
}

/** Photos and files through the browser's own picker, behind the same handles the app hands the page. */
export function createBrowserShellMedia(): (verb: MediaVerb, params: unknown) => Promise<unknown> {
  const files = new Map<string, File>()
  let staged = 0
  const registry = new MediaHandleRegistry({
    now: () => Date.now(),
    discard: (uri) => files.delete(uri)
  })
  const stage = (file: File) => {
    staged += 1
    const uri = `file-${String(staged)}`
    files.set(uri, file)
    return {
      uri,
      mime: file.type || 'application/octet-stream',
      byteLength: file.size,
      name: file.name.slice(-BRIDGE_MEDIA_NAME_MAX_CHARS)
    }
  }
  return async (verb, params) => {
    if (verb === 'native.media.pick') {
      const { source, multiple } = mediaPickParamsSchema.parse(params)
      if (source === 'clipboard') {
        return { items: [] }
      }
      const picked = await chooseFiles(source === 'library' ? 'image/*' : '', multiple)
      if (picked.some((file) => file.size > CLIPBOARD_IMAGE_MAX_SOURCE_BYTES)) {
        throw new BridgeNativeVerbRefusedError(
          'native_media_too_large',
          'a picked file is too large'
        )
      }
      return {
        items: registry.mint(picked.slice(0, BRIDGE_MEDIA_MAX_LIVE_HANDLES).map(stage))
      }
    }
    if (verb === 'native.media.read') {
      const { handle, offset, length } = mediaReadParamsSchema.parse(params)
      const range = registry.read(handle, offset, length)
      const chunk = files.get(range.uri)!.slice(range.start, range.end)
      return {
        base64: encodeBase64Bytes(new Uint8Array(await chunk.arrayBuffer())),
        eof: range.eof
      }
    }
    if (verb === 'native.media.name') {
      return { name: registry.name(mediaNameParamsSchema.parse(params).handle) }
    }
    return { released: registry.release(mediaReleaseParamsSchema.parse(params).handle) }
  }
}
