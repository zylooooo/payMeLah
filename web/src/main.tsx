import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Router } from 'wouter'
import './styles/tokens.css'
import App from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import { OpenInTelegram } from './components/OpenInTelegram'
import { ApiError } from './lib/api'
import { useTransitionLocation } from './lib/motion'
import { initTelegram, onActivated } from './lib/telegram'

// iOS WebKit only applies :active (the tap feedback) once the page has a touch listener.
document.addEventListener('touchstart', () => {}, { passive: true })
const env = initTelegram()
// 401 (stale initData) and 404 (not a member) won't change on retry; retrying a 429 only makes it worse.
const retry = (n: number, e: Error) => n < 1 && !(e instanceof ApiError && [401, 404, 429].includes(e.status))
// gcTime: keep lists for an hour so Back has one to scroll to; stale data still refetches.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, gcTime: 60 * 60_000, retry },
    // Run even offline, so a save fails at once: paused, TanStack would send it later.
    mutations: { networkMode: 'always' },
  },
})
onActivated(() => void queryClient.invalidateQueries())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {env === 'outside' ? (
      <OpenInTelegram />
    ) : (
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <Router hook={useTransitionLocation}>
            <App />
          </Router>
        </QueryClientProvider>
      </ErrorBoundary>
    )}
  </StrictMode>,
)
