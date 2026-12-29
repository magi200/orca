import { memo } from 'react'
import { Navigator } from 'expo-router'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import { ITEM_ONLY_PARAM } from '../../navigation/host-stack-navigation'
import { HOST_STACK_SCREENS, type HostStackAnimation } from '../../navigation/host-stack-screens'
import { ScreenStack } from '../screen-stack'

type Route = ReturnType<typeof Navigator.useContext>['state']['routes'][number]

const NEW_WORKSPACE_ROUTE = '[hostId]/new-workspace'

const kindOf = (route: Route) => (route.name === NEW_WORKSPACE_ROUTE ? 'overlay' : 'push')

// A page opened only for its item replaces its bot's loading screen in place rather than sliding over it.
function opensAtOnce(top: Route, previous: readonly Route[]): boolean {
  const params: Record<string, unknown> = { ...top.params }
  return params[ITEM_ONLY_PARAM] === '1' && !previous.some((route) => route.key === top.key)
}

export const HostStack = memo(function HostStack({ animation }: { animation: HostStackAnimation }) {
  const t = useMobileTranslation()
  return (
    <Navigator>
      {HOST_STACK_SCREENS.map(({ name, title }) => (
        <Navigator.Screen key={name} name={name} options={{ title: title(t) }} />
      ))}
      <ScreenStack
        depth={2}
        animated={animation !== 'none'}
        kindOf={kindOf}
        opensAtOnce={opensAtOnce}
      />
    </Navigator>
  )
})
