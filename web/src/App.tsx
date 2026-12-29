import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect } from 'react'
import { useLocation } from 'wouter'
import { SNOW_ENABLED } from './lib/features'
import { OfflineBanner } from './components/OfflineBanner'
import { BottomBarStandIn, getStartParam } from './lib/telegram'
import { startParamToPath } from './lib/startParam'
import { AppRoutes } from './routes'
import { expenseFormQuery } from './screens/expense/expenseFormRoutes'

// Its own file, so it doesn't slow the first load. Only decoration: if it can't load, there is no snow.
const Snow = lazy(() =>
  import('./components/Snow').then(
    (m) => ({ default: m.Snow }),
    () => ({ default: () => <></> }),
  ),
)

export default function App() {
  const [location, navigate] = useLocation()
  const queryClient = useQueryClient()
  useEffect(() => {
    void queryClient.prefetchQuery(expenseFormQuery) // so Add expense opens at once; a failure is silent here
    const target = startParamToPath(getStartParam())
    if (target !== '/' && location === '/') navigate(target, { replace: true })
    // Boot-time only: start_param is fixed for the whole launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <>
      {SNOW_ENABLED && (
        <Suspense fallback={null}>
          <Snow />
        </Suspense>
      )}
      <OfflineBanner />
      <AppRoutes />
      <BottomBarStandIn />
    </>
  )
}
