import { Screen } from './Screen'

/** Skeleton shaped like Home's cards; aria-busy for screen readers. */
export function LoadingView() {
  return (
    <Screen>
      <div role="status" aria-busy="true" aria-label="Loading" className="space-y-3">
        <div className="skeleton h-8 w-40 rounded-lg bg-sunken" />
        <div className="skeleton h-8 w-56 rounded-lg bg-sunken" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="skeleton h-20 rounded-[18px] bg-section" />
        ))}
      </div>
    </Screen>
  )
}
