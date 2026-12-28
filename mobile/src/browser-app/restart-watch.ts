type Notice = 'updatingHost' | 'disconnected' | null

export function watchComputer(show: (notice: Notice) => void, recovered: () => void): () => void {
  let last = -Infinity
  const input = () => {
    if (document.hidden || performance.now() - last < 15_000) {
      return
    }
    last = performance.now()
    void fetch('/mobile-web', {
      method: 'HEAD',
      cache: 'no-store',
      headers: { 'X-Orca-Input': '1' }
    }).catch(() => {})
  }
  const events = ['pointerdown', 'keydown', 'input', 'wheel', 'touchstart', 'visibilitychange']
  for (const name of events) {
    document.addEventListener(name, input, { passive: true, capture: true })
  }
  input()

  let notice: Notice = null
  let stopped = false
  let timer: ReturnType<typeof setTimeout>
  const poll = async () => {
    let delay = 2000
    try {
      const response = await fetch('/web-login/restart', {
        cache: 'no-store',
        signal: AbortSignal.timeout(12_000)
      })
      if (stopped) {
        return
      }
      if (response.status === 401 || response.status === 404) {
        show(null)
        recovered()
        return
      }
      const value = response.ok ? await response.text() : ''
      if (stopped) {
        return
      }
      if (value === 'updating') {
        notice = 'updatingHost'
      } else if (value === 'ready') {
        if (notice) {
          recovered()
        }
        notice = null
        delay = 250
      } else {
        notice ??= 'disconnected'
      }
    } catch {
      notice ??= 'disconnected'
    }
    if (!stopped) {
      show(notice)
      timer = setTimeout(() => void poll(), delay)
    }
  }
  void poll()
  return () => {
    stopped = true
    clearTimeout(timer)
    for (const name of events) {
      document.removeEventListener(name, input, true)
    }
  }
}
