import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { OpenInTelegram } from './components/OpenInTelegram'
import { ApiError } from './lib/api'
import { initTelegram, onActivated } from './lib/telegram'

const env = initTelegram()
// 401 (stale initData) and 404 (not a member) won't change on retry.
const retry = (n: number, e: Error) => n < 1 && !(e instanceof ApiError && [401, 404].includes(e.status))
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry } } })
onActivated(() => void queryClient.invalidateQueries())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {env === 'outside' ? (
      <OpenInTelegram />
    ) : (
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </ErrorBoundary>
    )}
  </StrictMode>,
)
