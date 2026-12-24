import { browserShellCopy } from './browser-shell-copy'
import { copyInBrowser } from './browser-shell-clipboard'

const STYLE = `
.orca-shell-panel{position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#0a0a0a;color:#fafafa;
font:16px/1.45 system-ui,-apple-system,sans-serif;display:flex;justify-content:center;
padding:calc(env(safe-area-inset-top) + 32px) calc(env(safe-area-inset-right) + 20px) calc(env(safe-area-inset-bottom) + 24px) calc(env(safe-area-inset-left) + 20px)}
.orca-shell-panel>div{width:100%;max-width:420px;margin:auto;display:flex;flex-direction:column;gap:14px}
.orca-shell-panel h1{font-size:22px;line-height:1.25;margin:0}
.orca-shell-panel p{margin:0;color:#a1a1a1}
.orca-shell-panel [role=alert]{color:#ff8080}
.orca-shell-panel textarea,.orca-shell-panel button{font:inherit;border-radius:10px;padding:12px 14px;min-height:46px;width:100%;box-sizing:border-box}
.orca-shell-panel form{display:flex;flex-direction:column;gap:14px;margin:0}
.orca-shell-panel label{display:flex;flex-direction:column;gap:6px;font-size:14px}
.orca-shell-panel input{font:inherit;font-size:16px;border-radius:10px;padding:12px 14px;min-height:46px;width:100%;box-sizing:border-box;background:#171717;color:#fafafa;border:1px solid #737373}
.orca-shell-panel h2{font-size:14px;font-weight:600;margin:10px 0 0;color:#a1a1a1}
.orca-shell-panel a.button{display:block;box-sizing:border-box;text-align:center;text-decoration:none;border-radius:10px;padding:12px 14px;background:#fafafa;color:#0a0a0a;font-weight:600}
.orca-shell-panel button[aria-current]{border-color:currentColor;font-weight:600}
.orca-shell-panel textarea{background:#171717;color:#fafafa;border:1px solid #737373;resize:none;height:88px}
.orca-shell-panel button{border:1px solid transparent;background:#262626;color:#fafafa;cursor:pointer}
.orca-shell-panel button.primary{background:#fafafa;color:#0a0a0a;font-weight:600}
.orca-shell-panel button:disabled{opacity:.5}
.orca-shell-panel :focus-visible{outline:2px solid #8ab4f8;outline-offset:2px}
@media (prefers-color-scheme:light){.orca-shell-panel{background:#fff;color:#0a0a0a}.orca-shell-panel p{color:#525252}
.orca-shell-panel [role=alert]{color:#b91c1c}.orca-shell-panel form{display:flex;flex-direction:column;gap:14px;margin:0}
.orca-shell-panel label{display:flex;flex-direction:column;gap:6px;font-size:14px}
.orca-shell-panel input{font:inherit;font-size:16px;border-radius:10px;padding:12px 14px;min-height:46px;width:100%;box-sizing:border-box;background:#171717;color:#fafafa;border:1px solid #737373}
.orca-shell-panel h2{font-size:14px;font-weight:600;margin:10px 0 0;color:#a1a1a1}
.orca-shell-panel a.button{display:block;box-sizing:border-box;text-align:center;text-decoration:none;border-radius:10px;padding:12px 14px;background:#fafafa;color:#0a0a0a;font-weight:600}
.orca-shell-panel button[aria-current]{border-color:currentColor;font-weight:600}
.orca-shell-panel textarea{background:#fff;color:#0a0a0a}
.orca-shell-panel input{background:#fff;color:#0a0a0a}.orca-shell-panel h2{color:#525252}.orca-shell-panel a.button{background:#171717;color:#fff}
.orca-shell-panel button{background:#f0f0f0;color:#0a0a0a}.orca-shell-panel button.primary{background:#171717;color:#fff}}
`

export type Panel = { body: HTMLElement; close: () => void }

// Plain DOM: these show before a connection exists, when React's page cannot mount.
export function openPanel(title: string): Panel {
  document.querySelector('.orca-shell-panel')?.remove()
  const root = document.createElement('div')
  root.className = 'orca-shell-panel'
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', title)
  const style = document.createElement('style')
  style.textContent = STYLE
  const body = document.createElement('div')
  root.append(style, body)
  document.body.append(root)
  const heading = document.createElement('h1')
  heading.textContent = title
  body.append(heading)
  return { body, close: () => root.remove() }
}

export function text(panel: Panel, value: string): HTMLElement {
  const line = document.createElement('p')
  line.textContent = value
  panel.body.append(line)
  return line
}

export function button(panel: Panel, label: string, primary: boolean, press: () => void) {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = label
  element.className = primary ? 'primary' : ''
  element.addEventListener('click', press)
  panel.body.append(element)
  return element
}

/** Asks for a pairing link until `pair` accepts one; it answers with the reason to show otherwise. */
export function showPairPanel(pair: (link: string) => Promise<string | null>, notice?: string) {
  const panel = openPanel(browserShellCopy('pairTitle'))
  text(panel, browserShellCopy('pairBody'))
  const field = document.createElement('textarea')
  field.setAttribute('aria-label', browserShellCopy('pairField'))
  field.placeholder = browserShellCopy('pairField')
  field.autocapitalize = 'off'
  field.autocomplete = 'off'
  field.spellcheck = false
  panel.body.append(field)
  const problem = text(panel, notice ?? '')
  problem.setAttribute('role', 'alert')
  const action = button(panel, browserShellCopy('pairAction'), true, () => {
    action.disabled = true
    action.textContent = browserShellCopy('pairing')
    problem.textContent = ''
    void pair(field.value).then((reason) => {
      if (reason === null) {
        panel.close()
        return
      }
      problem.textContent = reason
      action.disabled = false
      action.textContent = browserShellCopy('pairAction')
    })
  })
}

/** iOS keeps a Home Screen app's storage apart from Safari's, so the link must be used there, not here. */
export function showInstallPanel(link: string, useHere: () => void): void {
  const panel = openPanel(browserShellCopy('installTitle'))
  const copy = button(panel, browserShellCopy('installCopy'), true, () => {
    void copyInBrowser(link).then((copied) => {
      if (copied) {
        copy.textContent = `${browserShellCopy('installCopy')} — ${browserShellCopy('copied')}`
      }
    })
  })
  text(panel, browserShellCopy('installShare'))
  text(panel, browserShellCopy('installOpen'))
  button(panel, browserShellCopy('useHere'), false, () => {
    panel.close()
    useHere()
  })
}

export function showSettingsPanel(forget: () => void): void {
  const panel = openPanel(browserShellCopy('settingsTitle'))
  text(panel, browserShellCopy('settingsBody'))
  button(panel, browserShellCopy('reload'), true, () => window.location.reload())
  button(panel, browserShellCopy('unpair'), false, forget)
  text(panel, browserShellCopy('unpairBody'))
  button(panel, browserShellCopy('close'), false, panel.close)
}

export function showStoppedPanel(reason: string): void {
  const panel = openPanel(reason)
  button(panel, browserShellCopy('reload'), true, () => window.location.reload())
}
