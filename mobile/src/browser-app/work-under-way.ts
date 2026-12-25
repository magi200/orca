// What a reload would cut off: a file on its way to the computer, the microphone, an open file picker.
const CUT_OFF_BY_RELOAD =
  /upload|saveImageAsTempFile|^speech\.dictation\.|^native\.(media|audio)\.|^files\.write|^markdown\.save/i
// An upload goes in parts, with a moment between them when nothing is asked.
const BETWEEN_PARTS_MS = 2_000

const underWay = new Set<Promise<unknown>>()
let running = 0
let lastEndedAt = -Infinity
let pickedAt: string | null = null

/** Notes a request a page sent, until it is answered. */
export function followRequest<Reply>(method: string, reply: Promise<Reply>): Promise<Reply> {
  const cutOff = CUT_OFF_BY_RELOAD.test(method)
  running += cutOff ? 1 : 0
  underWay.add(reply)
  const ended = () => {
    underWay.delete(reply)
    if (cutOff) {
      running -= 1
      lastEndedAt = Date.now()
    }
  }
  reply.then(ended, ended)
  if (method === 'native.media.pick') {
    reply.then(
      () => {
        pickedAt = window.location.pathname
      },
      () => {}
    )
  }
  return reply
}

export const uploadOrDictationRuns = (): boolean =>
  running > 0 || Date.now() - lastEndedAt < BETWEEN_PARTS_MS

/** A photo or file was picked on the screen still open, which may keep it nowhere else. */
export const pickedOnThisScreen = (): boolean => pickedAt === window.location.pathname

/** Waits for requests already sent, such as a message on its way, but never long. */
export async function sentRequestsSettle(timeoutMs: number): Promise<void> {
  await Promise.race([
    Promise.allSettled(underWay),
    new Promise((resolve) => setTimeout(resolve, timeoutMs))
  ])
}
