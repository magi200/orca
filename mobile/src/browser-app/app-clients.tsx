import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { QueryClientProvider, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  RpcClientContext,
  useOptionalRpcClientContext,
  type RpcClientContextValue
} from '../transport/connection/rpc-client-context-contract'

type AppClients = { clients: RpcClientContextValue | null; queries: QueryClient }
const AppClientsContext = createContext<AppClients | null>(null)

/** Keeps the app's own connections in reach beneath one computer's screens. */
export function RememberAppClients({ children }: { children: ReactNode }) {
  const clients = useOptionalRpcClientContext()
  const queries = useQueryClient()
  const value = useMemo(() => ({ clients, queries }), [clients, queries])
  return <AppClientsContext.Provider value={value}>{children}</AppClientsContext.Provider>
}

/** For a computer's screen that the iOS app draws itself, such as Edit computer. */
export function UseAppClients({ children }: { children: ReactNode }) {
  const app = useContext(AppClientsContext)
  return app ? (
    <QueryClientProvider client={app.queries}>
      <RpcClientContext.Provider value={app.clients}>{children}</RpcClientContext.Provider>
    </QueryClientProvider>
  ) : (
    children
  )
}
