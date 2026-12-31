// What a reload would cut off: a file on its way to the computer, the microphone, an open file picker.
const CUT_OFF_BY_RELOAD =
  /upload|saveImageAsTempFile|^speech\.dictation\.|^native\.(media|audio)\.|^files\.write|^markdown\.save/i
// The computer has the picked file once one of these is answered; what a draft still holds is saved-work's to tell.
const PICK_HANDED_OVER: ReadonlySet<string> = new Set([
  'agentSessionAttachment.uploadCommit',
  'clipboard.commitImageUpload',
  'clipboard.saveImageAsTempFile',
  'files.uploadCommit',
  'bots.avatar.upload',
  'google.client.import'
])
// An upload goes in parts, with a moment between them when nothing is asked.
const BETWEEN_PARTS_MS = 2_000

const underWay = new Set<Promise<unknown>>()
let running = 0
let lastEndedAt = -Infinity
let pickedAt: string | null = null
let unread = 0
let handedOver = false

const pickedCount = (reply: unknown): number =>
  typeof reply === 'object' && reply !== null && 'items' in reply && Array.isArray(reply.items)
    ? reply.items.length
    : 0

const refused = (reply: unknown): boolean =>
  typeof reply === 'object' && reply !== null && 'ok' in reply && reply.ok === false

function followPick(method: string, reply: unknown): void {
  if (method === 'native.media.pick') {
    const count = pickedCount(reply)
    if (count > 0) {
      unread = pickedAt === null ? count : unread + count
      pickedAt = window.location.pathname
      handedOver = false
    }
    return
  }
  if (method === 'native.media.release') {
    unread = Math.max(0, unread - 1)
  } else if (PICK_HANDED_OVER.has(method) && !refused(reply)) {
    handedOver = true
  } else {
    return
  }
  if (handedOver && unread === 0) {
    pickedAt = null
  }
}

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
  reply.then(
    (answer) => followPick(method, answer),
    () => {}
  )
  return reply
}

export const uploadOrDictationRuns = (): boolean =>
  running > 0 || Date.now() - lastEndedAt < BETWEEN_PARTS_MS

/** A photo or file was picked on the screen still open and has not reached the computer. */
export const pickedOnThisScreen = (): boolean => pickedAt === window.location.pathname

/** Waits for requests already sent, such as a message on its way, but never long. */
export async function sentRequestsSettle(timeoutMs: number): Promise<void> {
  await Promise.race([
    Promise.allSettled(underWay),
    new Promise((resolve) => setTimeout(resolve, timeoutMs))
  ])
}
