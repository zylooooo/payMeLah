import { Screen } from './Screen'

/** Skeleton shaped like Home's cards; aria-busy for screen readers. */
export function LoadingView() {
  return (
    <Screen>
      <div role="status" aria-busy="true" aria-label="Loading" className="animate-pulse space-y-3 motion-reduce:animate-none">
        <div className="h-8 w-40 rounded-lg bg-sunken" />
        <div className="h-8 w-56 rounded-lg bg-sunken" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 rounded-[18px] bg-section" />
        ))}
      </div>
    </Screen>
  )
}
