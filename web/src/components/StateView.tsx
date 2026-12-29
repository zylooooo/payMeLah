import type { ReactNode } from 'react'
import { Screen } from './Screen'

/** Full-screen state: first-run, empty, error, all-settled. */
export function StateView({
  image,
  title,
  body,
  footnote,
  children,
}: {
  image: string
  title: string
  body?: ReactNode
  footnote?: ReactNode
  children?: ReactNode
}) {
  return (
    <Screen>
      <div className="flex flex-col items-center pt-10 text-center">
        <img src={`/emoji/${image}.png`} alt="" width={160} height={160} className="size-40" />
        <h1 className="mt-4 font-display text-h1">{title}</h1>
        {body && <p className="mt-2 max-w-full text-body wrap-anywhere text-subtitle">{body}</p>}
        {children}
        {footnote && <p className="mt-6 text-footnote text-hint">{footnote}</p>}
      </div>
    </Screen>
  )
}
