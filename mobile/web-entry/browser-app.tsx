// The phone app itself in a browser: Home, settings and every computer screen in one page, built by
// ORCA_BROWSER_APP_BUILD=1. What stands in for native code is listed in browser-app-coverage.mjs.
// Must stay the first import: later modules use built-ins older WebViews lack.
import './install-older-webview-polyfills'
import '../src/browser-app/react-native-gaps'
import { createRoot } from 'react-dom/client'
import { ExpoRoot } from 'expo-router'
import { startBrowserApp } from '../src/browser-app/start-browser-app'
import { PageFaultBoundary } from '../src/mobile-web-shell/bridge/page-lifecycle/page-fault-boundary'
import { reloadOrShowStopped } from '../src/browser-app/newer-build'
// Body replaced at build time: esbuild has no require.context, so the builder synthesizes one.
import routeContext from './route-manifest'

const container = document.getElementById('root')
if (!container) {
  throw new Error('[browser-app] #root missing')
}

void startBrowserApp(container)
  .then((started) => {
    if (started) {
      createRoot(container).render(
        <PageFaultBoundary
          onFault={(error, componentStack) => {
            console.error('[browser-app] fault', error, componentStack)
            void reloadOrShowStopped()
          }}
        >
          {/* Always starts on Home; the screen the address named is then pushed over it, so Back leads there. */}
          <ExpoRoot context={routeContext} location={new URL('/', window.location.origin)} />
        </PageFaultBoundary>
      )
    }
  })
  .catch((error: unknown) => {
    console.error('[browser-app] failed to start', error)
    void reloadOrShowStopped()
  })
