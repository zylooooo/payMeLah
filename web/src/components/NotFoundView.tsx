import { StateView } from './StateView'

const COPY = {
  group: { title: 'Can’t find this group', body: 'It may have been deleted, or you’re not a member.' },
  expense: { title: 'Can’t find this expense', body: 'It may have been deleted.' },
} as const

/** 404 from a crafted or stale link. No MainButton: Telegram's Back button is the way out. */
export function NotFoundView({ subject }: { subject: keyof typeof COPY }) {
  return <StateView image="see_no_evil_monkey" title={COPY[subject].title} body={COPY[subject].body} />
}
