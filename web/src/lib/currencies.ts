import { useQuery } from '@tanstack/react-query'
import { client, unwrap } from './api'
import { qk } from './queryKeys'

const names = new Intl.DisplayNames(['en'], { type: 'currency' })
export const currencyName = (code: string): string => names.of(code) ?? code

export function filterCurrencies(codes: string[], query: string): string[] {
  const q = query.trim().toLowerCase()
  return q ? codes.filter((c) => c.toLowerCase().includes(q) || currencyName(c).toLowerCase().includes(q)) : codes
}

export function useCurrencies(groupId?: number) {
  return useQuery({
    queryKey: qk.currencies(groupId),
    staleTime: 60 * 60_000, // the server caches rates for an hour
    queryFn: () => unwrap(client.GET('/api/currencies', { params: { query: groupId ? { group_id: groupId } : {} } })),
  })
}
