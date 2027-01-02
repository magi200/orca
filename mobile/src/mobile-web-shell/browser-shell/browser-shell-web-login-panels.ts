import type { WebLoginErrorCode } from '../../../../src/shared/web-login/web-login-contract'
import { button, openPanel, text, type Panel } from './browser-shell-panel'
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
  const fields = document.createElement('fieldset')
  form.append(fields)
  panel.body.append(form)
  const name = field(fields, webLoginCopy('name'), (input) => {
    input.name = 'username'
    input.autocomplete = 'username'
  })
  const password = field(fields, webLoginCopy('password'), (input) => {
    input.type = 'password'
    input.name = 'password'
    input.autocomplete = 'current-password'
  })
  const code = field(fields, webLoginCopy('code'), (input) => {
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
