import type {
  WebLoginErrorCode,
  WebLoginPublicState
} from '../../../../src/shared/web-login/web-login-contract'
import { browserShellCopy } from './browser-shell-copy'
import { button, openPanel, text, type Panel } from './browser-shell-panel'
import type { PushOutcome } from './browser-shell-push'
import { webLoginCopy } from './browser-shell-web-login-copy'

export type SignInFields = { name: string; password: string; code: string }

export function signInProblem(error: WebLoginErrorCode): string {
  return webLoginCopy(error === 'invalid' || error === 'wait' ? error : 'unreachable')
}

/** iOS keeps a Home Screen app's storage apart from Safari's, so signing in here would not carry over. */
export function showAddToHomePanel(signInHere: () => void): void {
  const panel = openPanel(webLoginCopy('installTitle'))
  text(panel, webLoginCopy('installShare'))
  text(panel, webLoginCopy('installOpen'))
  button(panel, webLoginCopy('signInHere'), false, () => {
    panel.close()
    signInHere()
  })
}

function field(form: HTMLElement, label: string, setUp: (input: HTMLInputElement) => void) {
  const wrapper = document.createElement('label')
  const input = document.createElement('input')
  input.required = true
  input.autocapitalize = 'off'
  input.spellcheck = false
  setUp(input)
  wrapper.append(label, input)
  form.append(wrapper)
  return input
}

/** Asks until `signIn` accepts; it answers with the reason to show otherwise. */
export function showSignInPanel(
  signIn: (fields: SignInFields) => Promise<string | null>,
  notice?: string
): void {
  const panel = openPanel(webLoginCopy('signInTitle'))
  const form = document.createElement('form')
  panel.body.append(form)
  const name = field(form, webLoginCopy('name'), (input) => {
    input.name = 'username'
    input.autocomplete = 'username'
  })
  const password = field(form, webLoginCopy('password'), (input) => {
    input.type = 'password'
    input.name = 'password'
    input.autocomplete = 'current-password'
  })
  const code = field(form, webLoginCopy('code'), (input) => {
    input.name = 'code'
    input.inputMode = 'numeric'
    input.autocomplete = 'one-time-code'
    input.maxLength = 10
  })
  const inner: Panel = { body: form, close: panel.close }
  const problem = text(inner, notice ?? '')
  problem.setAttribute('role', 'alert')
  const action = button(inner, webLoginCopy('signIn'), true, () => {})
  action.type = 'submit'
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    action.disabled = true
    action.textContent = webLoginCopy('signingIn')
    problem.textContent = ''
    void signIn({ name: name.value, password: password.value, code: code.value }).then((reason) => {
      if (reason === null) {
        panel.close()
        return
      }
      problem.textContent = reason
      code.value = ''
      action.disabled = false
      action.textContent = webLoginCopy('signIn')
    })
  })
}

export function showChoicePanel(
  title: string,
  choices: readonly { label: string; press: () => void }[]
): Panel {
  const panel = openPanel(title)
  for (const [index, choice] of choices.entries()) {
    button(panel, choice.label, index === 0, () => {
      panel.close()
      choice.press()
    })
  }
  return panel
}

export type ComputersPanelOptions = {
  session: NonNullable<WebLoginPublicState['session']>
  /** The PC on screen; null for the one that serves the page. */
  current: string | null
  open: (computer: string | null) => void
  pushAvailable: boolean
  turnPushOn: () => Promise<PushOutcome>
  turnPushOff: () => Promise<boolean>
  signOut: () => Promise<boolean>
}

/** The web app's front room: which PC to use, notifications, and signing out. */
export function showComputersPanel(options: ComputersPanelOptions): void {
  const { session, current } = options
  const panel = openPanel('My Orca')
  section(panel, webLoginCopy('computers'))
  for (const { id, name } of [{ id: null, name: session.computerName }, ...session.computers]) {
    const isCurrent = id === current
    const entry = button(
      panel,
      isCurrent ? `${name} — ${webLoginCopy('thisComputer')}` : name,
      false,
      () => (isCurrent ? panel.close() : options.open(id))
    )
    if (isCurrent) {
      entry.setAttribute('aria-current', 'true')
    }
  }
  section(panel, webLoginCopy('notifications'))
  if (options.pushAvailable) {
    pushControl(panel, session.pushOn, options)
  } else {
    text(panel, webLoginCopy('pushNeedsHome'))
  }
  section(panel, webLoginCopy('thisDevice'))
  text(panel, session.deviceName)
  button(panel, browserShellCopy('reload'), false, () => window.location.reload())
  const problem = text(panel, '')
  problem.setAttribute('role', 'alert')
  const leave = button(panel, webLoginCopy('signOut'), false, () => {
    leave.disabled = true
    void options.signOut().then((done) => {
      if (!done) {
        problem.textContent = webLoginCopy('signOutFailed')
        leave.disabled = false
      }
    })
  })
  button(panel, browserShellCopy('close'), true, panel.close)
}

function section(panel: Panel, title: string): void {
  const heading = document.createElement('h2')
  heading.textContent = title
  panel.body.append(heading)
}

function pushControl(panel: Panel, initiallyOn: boolean, options: ComputersPanelOptions): void {
  let on = initiallyOn
  const status = text(panel, on ? webLoginCopy('pushIsOn') : '')
  status.setAttribute('role', 'status')
  const label = () => webLoginCopy(on ? 'pushOff' : 'pushOn')
  const toggle = button(panel, label(), false, () => {
    toggle.disabled = true
    const change = on
      ? options.turnPushOff().then((done): PushOutcome | 'off' => (done ? 'off' : 'failed'))
      : options.turnPushOn()
    void change.then((outcome) => {
      if (outcome === 'on' || outcome === 'off') {
        on = outcome === 'on'
        options.session.pushOn = on
      }
      status.textContent =
        outcome === 'off'
          ? ''
          : webLoginCopy(
              outcome === 'on' ? 'pushIsOn' : outcome === 'blocked' ? 'pushBlocked' : 'pushFailed'
            )
      toggle.textContent = label()
      toggle.disabled = false
    })
  })
}
