import { useState } from 'react'
import { Languages } from 'lucide-react'
import type {
  WebLoginSettingsProblem,
  WebLoginSettingsView
} from '../../../../../../shared/web-login/web-login-contract'
import { Button } from '../../../ui/button'
import { SettingsRow, SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
import { useWebLoginSettings } from './use-web-login-settings'
import { WebLoginAccountFields } from './WebLoginAccountFields'
import { WebLoginAddressForm } from './WebLoginAddressForm'
import { WebLoginAuthenticator } from './WebLoginAuthenticator'
import { WebLoginComputers } from './WebLoginComputers'
import { WebLoginDevices } from './WebLoginDevices'
import { webLoginText, type WebLoginText } from './web-login-copy'

const PROBLEM_TEXT = {
  url: 'problemUrl',
  port: 'problemPort',
  name: 'problemName',
  password: 'problemPassword',
  code: 'problemCode',
  incomplete: 'problemIncomplete',
  storage: 'problemStorage'
} as const

export function WebLoginSection({
  api
}: {
  api: NonNullable<typeof window.api.webLogin>
}): React.JSX.Element | null {
  const [triesReset, setTriesReset] = useState(false)
  const { view, change, signOut } = useWebLoginSettings(api)
  const [vietnamese, setVietnamese] = useState(() => /^vi\b/i.test(navigator.language))
  const [switchProblem, setSwitchProblem] = useState<WebLoginSettingsProblem | null>(null)
  const text = webLoginText(vietnamese)
  const explain = (problem: WebLoginSettingsProblem | null) =>
    problem === null ? null : text(PROBLEM_TEXT[problem])

  if (view === null) {
    return null
  }

  return (
    <div data-settings-row="" className="space-y-4 py-4" lang={vietnamese ? 'vi' : 'en'}>
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-sm font-medium">{text('heading')}</h3>
          <p className="text-xs text-muted-foreground">{text('intro')}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setVietnamese((current) => !current)}
        >
          <Languages />
          {text('otherLanguage')}
        </Button>
      </div>
      <WebLoginAddressForm
        view={view}
        text={text}
        save={async (update) => explain(await change(api.configure(update)))}
      />
      <WebLoginAccountFields
        hasPassword={view.hasPassword}
        text={text}
        save={async (password) => explain(await change(api.setPassword(password)))}
      />
      {view.secretsProtected ? null : (
        <p role="alert" className="text-xs text-destructive">
          {text('unprotected')}
        </p>
      )}
      <WebLoginAuthenticator
        ready={view.hasAuthenticator}
        text={text}
        begin={api.beginAuthenticator}
        confirm={async (code) => explain(await change(api.confirmAuthenticator(code)))}
      />
      <WebLoginComputers
        computers={view.computers}
        text={text}
        offer={(offeredComputers) => void change(api.configure({ offeredComputers }))}
      />
      <SettingsSwitchRow
        label={text('enable')}
        description={text('enableHint')}
        checked={view.enabled}
        onChange={() =>
          void change(api.setEnabled(!view.enabled)).then((problem) => setSwitchProblem(problem))
        }
        note={<WebLoginStatus view={view} problem={explain(switchProblem)} text={text} />}
      />
      {view.enabled ? (
        <SettingsRow
          label={text('offAndOutLabel')}
          description={text('offAndOutHint')}
          control={
            <Button
              type="button"
              variant="ghost-destructive"
              size="sm"
              onClick={() => void change(api.turnOffAndSignOutAll()).then(setSwitchProblem)}
            >
              {text('offAndOut')}
            </Button>
          }
        />
      ) : null}
      {view.enabled ? (
        <SettingsRow
          label={text('tries')}
          description={text(triesReset ? 'triesDone' : 'triesHint')}
          control={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void api.resetTries().then(() => setTriesReset(true))}
            >
              {text('triesReset')}
            </Button>
          }
        />
      ) : null}
      {view.leftoversOn.length > 0 ? (
        <div role="status" className="flex items-start justify-between gap-4">
          <p className="text-xs text-foreground">
            {text('leftovers', view.leftoversOn.join(', '))}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void change(api.forgetLeftovers())}
          >
            {text('leftoversDone')}
          </Button>
        </div>
      ) : null}
      <WebLoginDevices
        sessions={view.sessions}
        text={text}
        locale={vietnamese ? 'vi' : 'en'}
        signOut={(id) => void signOut(id)}
      />
    </div>
  )
}

function WebLoginStatus({
  view,
  problem,
  text
}: {
  view: WebLoginSettingsView
  problem: string | null
  text: WebLoginText
}): React.JSX.Element | null {
  const trouble =
    problem ??
    (view.problem === null
      ? null
      : text(view.problem === 'port-in-use' ? 'portInUse' : 'failed', String(view.port)))
  if (trouble !== null) {
    return (
      <p role="alert" className="text-xs text-destructive">
        {trouble}
      </p>
    )
  }
  return view.running ? (
    <p role="status" className="text-xs text-foreground">
      {text('running', String(view.port))}
    </p>
  ) : null
}
