import { ApiError } from './api'

export const isNotFound = (err: unknown): boolean => err instanceof ApiError && err.status === 404

const isUnauthorized = (err: unknown): boolean => err instanceof ApiError && err.status === 401

const isRateLimited = (err: unknown): boolean => err instanceof ApiError && err.status === 429

/** 404 and 401 won't change on retry, and a 429 needs a longer wait; anything else gets one retry (Render cold starts). */
export const retryUnlessNotFound = (count: number, err: unknown): boolean =>
  !isNotFound(err) && !isUnauthorized(err) && !isRateLimited(err) && count < 1

/**
 * The error worth a full-page error screen, or null. A failed background refresh of data already on
 * screen is not one, except a 401: the login is dead, so nothing else will load.
 */
export const loadError = (...queries: { data: unknown; error: unknown }[]): unknown =>
  queries.find((q) => q.error && (q.data === undefined || isUnauthorized(q.error)))?.error ?? null
