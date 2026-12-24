import type { NativeAudioEngine } from '../../platform/audio-capture/native-audio'
import { createMicrophoneScreenLock } from '../../platform/audio-capture/microphone-screen-lock'
import type { BridgeAudioInterruption } from '../bridge/native-capabilities/bridge-audio-verbs'

const FRAMES_PER_BLOCK = 2_048

type OpenMicrophone = { stream: MediaStream; context: AudioContext; stop: () => void }

const dataHandlers = new Set<(bytes: Uint8Array) => void>()
const interruptionHandlers = new Set<(kind: BridgeAudioInterruption) => void>()
let stream: MediaStream | null = null
let open: OpenMicrophone | null = null
let wakeLock: Promise<{ release: () => Promise<void> }> | null = null

/** Browsers give only HTTPS and localhost pages a microphone. */
export function hasBrowserMicrophone(): boolean {
  return (
    window.isSecureContext &&
    navigator.mediaDevices?.getUserMedia !== undefined &&
    'AudioContext' in window
  )
}

function subscribe<Handler>(handlers: Set<Handler>, handler: Handler) {
  handlers.add(handler)
  return { remove: () => handlers.delete(handler) }
}

function interrupt(): void {
  for (const handler of interruptionHandlers) {
    handler('began')
  }
}

function toPcm16(samples: Float32Array): Uint8Array {
  const view = new DataView(new ArrayBuffer(samples.length * 2))
  samples.forEach((sample, index) => {
    view.setInt16(index * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true)
  })
  return new Uint8Array(view.buffer)
}

function closeMicrophone(): void {
  open?.stop()
  open = null
  for (const track of stream?.getTracks() ?? []) {
    track.stop()
  }
  stream = null
}

/** The browser's microphone in the shape the app's own capture has, so dictation runs unchanged. */
export const browserMicrophoneEngine: NativeAudioEngine = {
  requestPermission: async () => {
    closeMicrophone()
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
      })
      return 'granted'
    } catch (error) {
      // A missing or busy microphone is not a refusal, so `open` reports it instead.
      return error instanceof DOMException && error.name === 'NotAllowedError'
        ? 'denied'
        : 'granted'
    }
  },
  open: async (sampleRate) => {
    if (stream === null) {
      return { opened: false, sampleRate }
    }
    const context = new AudioContext({ sampleRate })
    // An AudioWorklet would need another script file; this node still runs in every browser.
    const tap = context.createScriptProcessor(FRAMES_PER_BLOCK, 1, 1)
    context.createMediaStreamSource(stream).connect(tap)
    tap.connect(context.destination)
    tap.onaudioprocess = (event) => {
      const bytes = toPcm16(event.inputBuffer.getChannelData(0))
      for (const handler of dataHandlers) {
        handler(bytes)
      }
    }
    const onHidden = () => {
      if (document.visibilityState === 'hidden') {
        interrupt()
      }
    }
    document.addEventListener('visibilitychange', onHidden)
    stream.getAudioTracks()[0]?.addEventListener('ended', interrupt)
    open = {
      stream,
      context,
      stop: () => {
        document.removeEventListener('visibilitychange', onHidden)
        tap.onaudioprocess = null
        void context.close()
      }
    }
    await context.resume()
    if (context.sampleRate !== sampleRate) {
      closeMicrophone()
      return { opened: false, sampleRate }
    }
    return { opened: true, sampleRate }
  },
  begin: () => open !== null,
  end: closeMicrophone,
  screenLock: createMicrophoneScreenLock(
    {
      activate: async () => {
        wakeLock = navigator.wakeLock?.request('screen') ?? null
        await wakeLock
      },
      deactivate: async () => {
        await (await wakeLock)?.release()
        wakeLock = null
      }
    },
    'orca-microphone'
  ),
  onMicrophoneData: (handler) => subscribe(dataHandlers, handler),
  feedSpeech: () => {},
  onInterruption: (handler) => subscribe(interruptionHandlers, handler)
}
