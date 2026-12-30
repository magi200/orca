// How many requests strangers may hold open, so signed-in browsers always find a free connection.
import type { ServerResponse } from 'node:http'

type Room = { held: number; perVisitor: number; waiting: number; waitingPerVisitor: number }

// A sign-in body is tiny and due within seconds; a page load is many small files at once, so those wait in line.
const SIGN_IN: Room = { held: 24, perVisitor: 6, waiting: 0, waitingPerVisitor: 0 }
const PAGE: Room = { held: 40, perVisitor: 24, waiting: 160, waitingPerVisitor: 120 }
/** Everything strangers can hold at once, across both rooms. */
export const MAX_STRANGER_REQUESTS = SIGN_IN.held + PAGE.held + PAGE.waiting
const MAX_REQUESTS_PER_KNOWN_BROWSER = 128
const MAX_WAIT_MS = 5_000
const STALLED_MS = 10_000
const MAX_HELD_MS = 60_000

type Waiting = { visitor: string; enter: () => void }

class StrangerRoom {
  private readonly held = new Map<string, number>()
  private total = 0
  private line: Waiting[] = []

  constructor(private readonly room: Room) {}

  /** Runs `work` now, or once there is space; false when there is no space in line either. */
  admit(visitor: string, response: ServerResponse, work: () => void): boolean {
    if (this.hasSpace(visitor)) {
      this.hold(visitor, response, work)
      return true
    }
    const inLine = this.line.filter((entry) => entry.visitor === visitor).length
    if (this.line.length >= this.room.waiting || inLine >= this.room.waitingPerVisitor) {
      return false
    }
    const leave = () => {
      clearTimeout(timer)
      this.line = this.line.filter((entry) => entry !== waiting)
      response.off('close', leave)
    }
    const waiting: Waiting = {
      visitor,
      enter: () => {
        leave()
        this.hold(visitor, response, work)
      }
    }
    const timer = setTimeout(() => {
      leave()
      refuseForNow(response)
    }, MAX_WAIT_MS)
    this.line.push(waiting)
    response.once('close', leave)
    return true
  }

  private hasSpace(visitor: string): boolean {
    return this.total < this.room.held && (this.held.get(visitor) ?? 0) < this.room.perVisitor
  }

  private hold(visitor: string, response: ServerResponse, work: () => void): void {
    this.total += 1
    this.held.set(visitor, (this.held.get(visitor) ?? 0) + 1)
    // An answer nobody reads holds its connection just as an unfinished request does.
    response.setTimeout(STALLED_MS, () => response.destroy())
    const longest = setTimeout(() => response.destroy(), MAX_HELD_MS)
    response.once('close', () => {
      clearTimeout(longest)
      this.total -= 1
      const left = (this.held.get(visitor) ?? 1) - 1
      if (left > 0) {
        this.held.set(visitor, left)
      } else {
        this.held.delete(visitor)
      }
      this.line.find((entry) => this.hasSpace(entry.visitor))?.enter()
    })
    work()
  }
}

export class WebLoginVisitorRoom {
  private readonly signIns = new StrangerRoom(SIGN_IN)
  private readonly pages = new StrangerRoom(PAGE)
  private readonly known = new Map<string, number>()

  /** `browser` names one that signed in here before; its requests never compete with strangers'. */
  admit(
    visitor: { source: string; browser: string | null; signIn: boolean },
    response: ServerResponse,
    work: () => void
  ): void {
    const { browser } = visitor
    if (browser === null) {
      const room = visitor.signIn ? this.signIns : this.pages
      if (!room.admit(visitor.source, response, work)) {
        refuseForNow(response)
      }
      return
    }
    const held = this.known.get(browser) ?? 0
    if (held >= MAX_REQUESTS_PER_KNOWN_BROWSER) {
      refuseForNow(response)
      return
    }
    this.known.set(browser, held + 1)
    response.once('close', () => {
      const left = (this.known.get(browser) ?? 1) - 1
      if (left > 0) {
        this.known.set(browser, left)
      } else {
        this.known.delete(browser)
      }
    })
    work()
  }
}

function refuseForNow(response: ServerResponse): void {
  response.writeHead(503, { Connection: 'close', 'Retry-After': '5' }).end()
}
