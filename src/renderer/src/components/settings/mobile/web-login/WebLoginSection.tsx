import { useState } from 'react'
import { Languages } from 'lucide-react'
import type {
  WebLoginSettingsProblem,
  WebLoginSettingsView
} from '../../../../../../shared/web-login/web-login-contract'
import { Button } from '../../../ui/button'
import { SettingsSwitchRow } from '../../form-controls/SettingsFormControls'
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
