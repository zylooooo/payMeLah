import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { polyfillCountryFlagEmojis } from 'country-flag-emoji-polyfill'
import flagFontUrl from 'country-flag-emoji-polyfill/dist/TwemojiCountryFlags.woff2?url'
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

// Windows has no flag emoji (shows "CN"); self-hosted font because the CSP is font-src 'self'.
polyfillCountryFlagEmojis('Twemoji Country Flags', flagFontUrl)
// iOS WebKit only applies :active (the tap feedback) once the page has a touch listener.
document.addEventListener('touchstart', () => {}, { passive: true })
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
          <Router hook={useTransitionLocation}>
            <App />
          </Router>
        </QueryClientProvider>
      </ErrorBoundary>
    )}
  </StrictMode>,
)
