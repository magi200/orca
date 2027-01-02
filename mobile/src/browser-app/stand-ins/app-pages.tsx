import type { ComponentType } from 'react'

// The browser already runs the bundled screens, without a native WebView inside it.
export { MobileHomeScreen as HomeRoute } from '../../home/MobileHomeScreen'

export function AppPageRoute({ builtIn: BuiltIn }: { builtIn: ComponentType }) {
  return <BuiltIn />
}
