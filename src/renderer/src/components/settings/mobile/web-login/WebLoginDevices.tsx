import type { WebLoginSessionSummary } from '../../../../../../shared/web-login/web-login-contract'
import { Button } from '../../../ui/button'
import { SettingsGroupScrollRows } from '../../section-layout/SettingsGroup'
import type { WebLoginText } from './web-login-copy'

export function WebLoginDevices({
  sessions,
  text,
  locale,
  signOut
}: {
  sessions: readonly WebLoginSessionSummary[]
  text: WebLoginText
  locale: string
  signOut: (id: string | null) => void
}): React.JSX.Element {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const describe = (session: WebLoginSessionSummary) =>
    [
      session.connected
        ? text('connected')
        : text('lastUsed', format.format(new Date(session.lastUsedAt))),
      text('signedIn', format.format(new Date(session.createdAt))),
      ...(session.pushOn ? [text('pushOn')] : []),
      ...session.computers
    ].join(' · ')
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <h4 className="text-sm font-medium">{text('devices')}</h4>
        {sessions.length > 0 ? (
          <Button type="button" variant="ghost-destructive" size="sm" onClick={() => signOut(null)}>
            {text('signOutAll')}
          </Button>
        ) : null}
      </div>
      {sessions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{text('noDevices')}</p>
      ) : (
        <SettingsGroupScrollRows
          rowCount={sessions.length}
          label={text('devices')}
          inset
          rowsClassName="space-y-2"
        >
          {sessions.map((session) => (
            <div
              key={session.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium">{session.name}</div>
                <div className="text-xs text-muted-foreground">{describe(session)}</div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label={text('signOutDevice', session.name)}
                onClick={() => signOut(session.id)}
              >
                {text('signOut')}
              </Button>
            </div>
          ))}
        </SettingsGroupScrollRows>
      )}
    </div>
  )
}
