import { useId, useState } from 'react'
import { Button } from '../../../ui/button'
import { useFieldError } from '../../../ui/field-error'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import type { WebLoginText } from './web-login-copy'

export function WebLoginAccountFields({
  hasPassword,
  text,
  save
}: {
  hasPassword: boolean
  text: WebLoginText
  save: (password: string) => Promise<string | null>
}): React.JSX.Element {
  const id = useId()
  const [password, setPassword] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const error = useFieldError(problem)
  return (
    <form
      className="space-y-1.5"
      onSubmit={(event) => {
        event.preventDefault()
        void save(password).then((reason) => {
          setProblem(reason)
          if (reason === null) {
            setPassword('')
          }
        })
      }}
    >
      <Label htmlFor={id}>{text('password')}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          {...error.props}
        />
        <Button type="submit" variant="outline" disabled={password === ''}>
          {text('passwordSave')}
        </Button>
      </div>
      {error.hint ?? (
        <p className="text-xs text-muted-foreground">
          {text(hasPassword ? 'passwordSet' : 'passwordHint')}
        </p>
      )}
    </form>
  )
}
