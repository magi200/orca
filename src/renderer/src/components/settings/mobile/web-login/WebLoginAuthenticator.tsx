import { useId, useState } from 'react'
import { Button } from '../../../ui/button'
import { useFieldError } from '../../../ui/field-error'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { SettingsRow } from '../../form-controls/SettingsFormControls'
import type { WebLoginText } from './web-login-copy'

type Setup = { secret: string; qrDataUrl: string }

export function WebLoginAuthenticator({
  ready,
  text,
  begin,
  confirm
}: {
  ready: boolean
  text: WebLoginText
  begin: () => Promise<Setup>
  confirm: (code: string) => Promise<string | null>
}): React.JSX.Element {
  const id = useId()
  const [setup, setSetup] = useState<Setup | null>(null)
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const error = useFieldError(problem)

  function close(): void {
    setSetup(null)
    setCode('')
    setProblem(null)
  }

  return (
    <div>
      <SettingsRow
        label={text('authenticator')}
        description={text(ready ? 'authenticatorSet' : 'authenticatorHint')}
        control={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => (setup ? close() : void begin().then(setSetup))}
          >
            {text(setup ? 'cancel' : ready ? 'authenticatorReplace' : 'authenticatorStart')}
          </Button>
        }
      />
      {setup ? (
        <form
          className="flex flex-wrap items-start gap-4 rounded-lg border border-border/60 p-4"
          onSubmit={(event) => {
            event.preventDefault()
            void confirm(code).then((reason) => (reason === null ? close() : setProblem(reason)))
          }}
        >
          <img
            src={setup.qrDataUrl}
            alt={text('authenticatorQr')}
            className="size-44 rounded-lg border border-border/60 bg-white"
          />
          <div className="min-w-48 flex-1 space-y-2">
            <p className="text-xs text-muted-foreground">{text('authenticatorScan')}</p>
            <p className="select-text break-all font-mono text-xs">{setup.secret}</p>
            <Label htmlFor={id}>{text('code')}</Label>
            <div className="flex gap-2">
              <Input
                id={id}
                inputMode="numeric"
                autoComplete="off"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                {...error.props}
              />
              <Button type="submit">{text('confirm')}</Button>
            </div>
            {error.hint}
          </div>
        </form>
      ) : null}
    </div>
  )
}
