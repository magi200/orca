type Budget = { capacity: number; refillMs: number }
type Bucket = { tokens: number; at: number }

const PER_SOURCE: Budget = { capacity: 5, refillMs: 3 * 60_000 }
const OVERALL: Budget = { capacity: 40, refillMs: 60_000 }
// A browser that signed in before keeps its own budget, so strangers cannot use up its tries.
const PER_KNOWN_DEVICE: Budget = { capacity: 10, refillMs: 60_000 }
const MAX_SOURCES = 5_000

export type AttemptTicket = { refund: () => void }
export type AttemptVerdict = AttemptTicket | { retryAfterMs: number }

/** Budgets refill with time and are never closed for good. */
export class WebLoginAttemptLimiter {
  private readonly sources = new Map<string, Bucket>()
  private overall: Bucket | null = null

  constructor(private readonly now: () => number = Date.now) {}

  take(source: string, knownDevice: string | null): AttemptVerdict {
    if (knownDevice !== null) {
      const bucket = this.bucket(`known:${knownDevice}`, PER_KNOWN_DEVICE)
      return this.spend([[bucket, PER_KNOWN_DEVICE]])
    }
    this.overall = this.refilled(this.overall, OVERALL)
    return this.spend([
      [this.bucket(`from:${source}`, PER_SOURCE), PER_SOURCE],
      [this.overall, OVERALL]
    ])
  }

  clear(): void {
    this.sources.clear()
    this.overall = null
  }

  private spend(buckets: [Bucket, Budget][]): AttemptVerdict {
    const waits = buckets.map(([bucket, budget]) =>
      bucket.tokens >= 1 ? 0 : Math.ceil((1 - bucket.tokens) * budget.refillMs)
    )
    const retryAfterMs = Math.max(...waits)
    if (retryAfterMs > 0) {
      return { retryAfterMs }
    }
    for (const [bucket] of buckets) {
      bucket.tokens -= 1
    }
    return {
      refund: () => {
        for (const [bucket, budget] of buckets) {
          bucket.tokens = Math.min(budget.capacity, bucket.tokens + 1)
        }
      }
    }
  }

  private bucket(key: string, budget: Budget): Bucket {
    const bucket = this.refilled(this.sources.get(key) ?? null, budget)
    // Re-insert so the map stays ordered by last use; the overall budget bounds what eviction forgives.
    this.sources.delete(key)
    this.sources.set(key, bucket)
    if (this.sources.size > MAX_SOURCES) {
      this.sources.delete(this.sources.keys().next().value!)
    }
    return bucket
  }

  private refilled(bucket: Bucket | null, budget: Budget): Bucket {
    const at = this.now()
    if (!bucket) {
      return { tokens: budget.capacity, at }
    }
    bucket.tokens = Math.min(budget.capacity, bucket.tokens + (at - bucket.at) / budget.refillMs)
    bucket.at = at
    return bucket
  }
}
