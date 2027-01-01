import { createUndialableDirectClient } from '../transport/connection/undialable-direct-endpoint'
import { appNavigator } from './app-navigation'
import { openInProcessPage, type InProcessPage } from './in-process-page'

/** Home's files share the browser's clipboard, pickers and links with the computer screens, which reach
 *  them over a bridge; this one leads to no computer. */
export function openHomePage(): InProcessPage {
  return openInProcessPage({
    rpc: createUndialableDirectClient(),
    host: { id: 'home', name: 'OrcaVIP', endpoint: window.location.origin, lastConnected: 0 },
    pathname: '/h/home',
    servesHostRoutes: false,
    readHostStatus: () => null,
    readClientIdentity: () => null,
    navigate: (href, replace) => appNavigator()?.open(href, replace),
    back: () => appNavigator()?.back() ?? false
  })
}
