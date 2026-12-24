import { useId, useState } from 'react'
import {
  WEB_LOGIN_FRONTS,
  type WebLoginSettingsUpdate,
  type WebLoginSettingsView
} from '../../../../../../shared/web-login/web-login-contract'
import { Button } from '../../../ui/button'
import { useFieldError } from '../../../ui/field-error'
import { Input } from '../../../ui/input'
import { Label } from '../../../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select'
import type { WebLoginText } from './web-login-copy'

const FRONT_TEXT = {
  cloudflare: 'frontCloudflare',
  'proxy-protocol': 'frontProxy',
  none: 'frontNone'
} as const

export function WebLoginAddressForm({
  view,
  text,
  save
}: {
  view: WebLoginSettingsView
  text: WebLoginText
  save: (update: WebLoginSettingsUpdate) => Promise<string | null>
}): React.JSX.Element {
  const id = useId()
  const [publicUrl, setPublicUrl] = useState(view.publicUrl)
  const [ownerName, setOwnerName] = useState(view.ownerName)
  const [port, setPort] = useState(String(view.port))
  const [front, setFront] = useState(view.front)
  const [problem, setProblem] = useState<string | null>(null)
  const error = useFieldError(problem)
  const unchanged =
    publicUrl === view.publicUrl &&
    ownerName === view.ownerName &&
    port === String(view.port) &&
    front === view.front

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save({ publicUrl, ownerName, port: Number(port), front }).then(setProblem)
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-url`}>{text('address')}</Label>
        <Input
          id={`${id}-url`}
          type="url"
          placeholder="https://orca.example.com"
          value={publicUrl}
          onChange={(event) => setPublicUrl(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">{text('addressHint')}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-front`}>{text('front')}</Label>
        <Select
          value={front}
          onValueChange={(value) =>
            setFront(WEB_LOGIN_FRONTS.find((entry) => entry === value) ?? front)
          }
        >
          <SelectTrigger id={`${id}-front`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(['cloudflare', 'proxy-protocol', 'none'] as const).map((entry) => (
              <SelectItem key={entry} value={entry}>
                {text(FRONT_TEXT[entry])}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">{text('frontHint')}</p>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-name`}>{text('name')}</Label>
        <Input
          id={`${id}-name`}
          autoComplete="off"
          value={ownerName}
          onChange={(event) => setOwnerName(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-port`}>{text('port')}</Label>
        <Input
          id={`${id}-port`}
          inputMode="numeric"
          value={port}
          onChange={(event) => setPort(event.target.value)}
        />
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <Button type="submit" variant="outline" size="sm" disabled={unchanged}>
          {text('save')}
        </Button>
        {error.hint}
      </div>
    </form>
  )
}
