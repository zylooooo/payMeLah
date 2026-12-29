import { useEffect } from 'react'
import { useLocation } from 'wouter'
import { OfflineBanner } from './components/OfflineBanner'
import { BottomBarStandIn, getStartParam } from './lib/telegram'
import { startParamToPath } from './lib/startParam'
import { AppRoutes } from './routes'

export default function App() {
  const [location, navigate] = useLocation()
  useEffect(() => {
    const target = startParamToPath(getStartParam())
    if (target !== '/' && location === '/') navigate(target, { replace: true })
    // Boot-time only: start_param is fixed for the whole launch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <>
      <OfflineBanner />
      <AppRoutes />
      <BottomBarStandIn />
    </>
  )
}
