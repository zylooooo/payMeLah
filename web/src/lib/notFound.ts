import { ApiError } from './api'

export const isNotFound = (err: unknown): boolean => err instanceof ApiError && err.status === 404

/** A 404 won't change on retry; anything else gets one retry (Render cold starts). */
export const retryUnlessNotFound = (count: number, err: unknown): boolean => !isNotFound(err) && count < 1
