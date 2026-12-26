import { useId } from 'react'
import type { WebLoginSettingsView } from '../../../../../../shared/web-login/web-login-contract'
import { Checkbox } from '../../../ui/checkbox'
import { Label } from '../../../ui/label'
import type { WebLoginText } from './web-login-copy'

export function WebLoginComputers({
  computers,
  text,
  offer
}: {
  computers: WebLoginSettingsView['computers']
  text: WebLoginText
  offer: (ids: string[]) => void
}): React.JSX.Element | null {
  const id = useId()
  if (computers.length === 0) {
    return null
  }
  const offered = computers.filter((entry) => entry.offered).map((entry) => entry.id)
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">{text('computers')}</legend>
      <p className="text-xs text-muted-foreground">{text('computersHint')}</p>
      {computers.map((computer) => (
        <div key={computer.id} className="flex items-center gap-2">
          <Checkbox
            id={`${id}-${computer.id}`}
            checked={computer.offered}
            onCheckedChange={(checked) =>
              offer(
                checked === true
                  ? [...offered, computer.id]
                  : offered.filter((entry) => entry !== computer.id)
              )
            }
          />
          <Label htmlFor={`${id}-${computer.id}`}>{computer.name}</Label>
        </div>
      ))}
    </fieldset>
  )
}
