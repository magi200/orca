import { browserShellCopy } from './browser-shell-copy'
import { getMobilePalette } from '../../theme/mobile-theme'
import { copyInBrowser } from './browser-shell-clipboard'

// The app's own colours (mobile-theme.ts), in the scheme it is set to.
function palette(): string {
  const colors = getMobilePalette()
  return Object.entries({
    '--bg': colors.groupedPage,
    '--group': colors.sheetGroup,
    '--line': colors.separator,
    '--text': colors.textPrimary,
    '--muted': colors.textMuted,
    '--bad': colors.statusRed
  })
    .map(([name, value]) => `${name}:${value}`)
    .join(';')
}

const STYLE = `
.orca-shell-panel{position:fixed;inset:0;z-index:2147483647;overflow:auto;overscroll-behavior:none;background:var(--bg);color:var(--text);
font:16px/22px -apple-system,system-ui,sans-serif;display:flex;justify-content:center;
padding:calc(env(safe-area-inset-top) + 32px) calc(env(safe-area-inset-right) + 16px) calc(env(safe-area-inset-bottom) + 24px) calc(env(safe-area-inset-left) + 16px)}
.orca-shell-panel>div{width:100%;max-width:420px;margin:auto;display:flex;flex-direction:column;gap:12px}
.orca-shell-panel>div>img{width:72px;height:72px;border-radius:16px;align-self:center}
.orca-shell-panel h1{font-size:24px;line-height:30px;font-weight:700;text-align:center;margin:4px 0 12px}
.orca-shell-panel p{margin:0;padding:0 16px;font-size:14px;line-height:20px;color:var(--muted)}
.orca-shell-panel p:empty{display:none}
.orca-shell-panel [role=alert]{color:var(--bad)}
.orca-shell-panel form{display:flex;flex-direction:column;gap:12px;margin:0}
.orca-shell-panel fieldset{margin:0;padding:0;border:0;min-width:0;border-radius:16px;overflow:hidden;background:var(--group)}
.orca-shell-panel label{display:block;padding:9px 16px 0;font-size:12px;line-height:16px;color:var(--muted)}
.orca-shell-panel label+label{box-shadow:inset 16px 0 var(--group),inset 0 1px var(--line)}
.orca-shell-panel input,.orca-shell-panel textarea{font:inherit;font-size:16px;line-height:22px;color:var(--text);box-sizing:border-box;width:100%;border:0;border-radius:0;outline:none;background:none;-webkit-appearance:none}
.orca-shell-panel input{display:block;padding:2px 0 10px}
.orca-shell-panel textarea{background:var(--group);border-radius:16px;padding:12px 16px;resize:none;height:96px}
.orca-shell-panel button,.orca-shell-panel a.button{font:inherit;font-weight:600;text-align:center;text-decoration:none;display:block;box-sizing:border-box;width:100%;min-height:50px;padding:14px 16px;border:0;border-radius:14px;background:var(--group);color:var(--text);-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:manipulation;cursor:pointer}
.orca-shell-panel button.primary,.orca-shell-panel a.button{background:var(--text);color:var(--bg)}
.orca-shell-panel button:active{opacity:.7}
.orca-shell-panel button:disabled{opacity:.5}
.orca-shell-panel button:focus-visible{outline:2px solid var(--text);outline-offset:2px}
`

export type Panel = { body: HTMLElement; close: () => void }

// Plain DOM: these show before a connection exists, when React's page cannot mount.
export function openPanel(title: string): Panel {
  document.querySelector('.orca-shell-panel')?.remove()
  const root = document.createElement('div')
  root.className = 'orca-shell-panel'
  root.style.cssText = palette()
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-modal', 'true')
  root.setAttribute('aria-label', title)
  const style = document.createElement('style')
  style.textContent = STYLE
  const body = document.createElement('div')
  root.append(style, body)
  document.body.append(root)
  const icon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.href
  if (icon) {
    const picture = document.createElement('img')
    picture.src = icon
    picture.alt = ''
    body.append(picture)
  }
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

export function showStoppedPanel(reason: string): void {
  const panel = openPanel(reason)
  button(panel, browserShellCopy('reload'), true, () => window.location.reload())
}
