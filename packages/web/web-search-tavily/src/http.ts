/**
 * Shared Tavily HTTP client used by search (`POST /search`) and fetch (`POST /extract`).
 * Redirects fail as `WEB_PROVIDER_ERROR` before the `Location` target is contacted.
 * @module @deepseek-ai/dsh-web-search-tavily/http
 */

import { WebError } from '@deepseek-ai/dsh-web'
import type { TavilyError } from './types.ts'

/** Stable id both the search and fetch providers register under (unique per capability kind). */
export const TAVILY_PROVIDER_ID = 'tavily'

/** Default Tavily API origin; `/search` or `/extract` is appended per operation. */
export const TAVILY_DEFAULT_BASE_URL = 'https://api.tavily.com'

/** Attribution header sent on every request. Bump with the package version. */
const CLIENT_NAME = 'deepseek-harness/0.0.1'

/** Tavily operation whose path and error messages this request uses. */
export type TavilyOperation = 'search' | 'extract'

/** Options for one JSON POST to the Tavily API. */
export interface TavilyPostOptions {
  /** Endpoint base; `path` is appended. */
  readonly baseURL: string
  /** Bearer token. */
  readonly apiKey: string
  /** Path including the leading slash (`/search` or `/extract`). */
  readonly path: '/search' | '/extract'
  /** JSON request body. */
  readonly body: unknown
  /** Optional cancellation signal forwarded to `fetch`. */
  readonly signal?: AbortSignal
  /** Operation name used in abort and request-failure messages. */
  readonly operation: TavilyOperation
}

/**
 * Pick a human-readable message from Tavily's FastAPI-style error envelope.
 *
 * @param parsed - the JSON error body, if it parsed.
 * @returns the first non-empty detail string, or `undefined` when none exists.
 */
export function tavilyErrorMessage(parsed: TavilyError): string | undefined {
  const detail = parsed.detail
  if (typeof detail === 'string' && detail.length > 0) return detail
  if (Array.isArray(detail)) {
    const msg = detail.find(item => item.msg !== undefined && item.msg.length > 0)?.msg
    if (msg !== undefined) return msg
  } else if (detail !== null && typeof detail === 'object') {
    const nested = detail.error ?? detail.message
    if (nested !== undefined && nested.length > 0) return nested
  }
  const top = parsed.error ?? parsed.message
  return top !== undefined && top.length > 0 ? top : undefined
}

/**
 * POST JSON to a Tavily API path and parse a successful JSON body.
 *
 * @param options - endpoint, credentials, path, body, and optional abort signal.
 * @returns the parsed JSON body.
 * @throws {WebError} `WEB_ABORTED` when the request or body read is aborted;
 *   `WEB_PROVIDER_ERROR` on redirect, network failure, non-2xx HTTP, or
 *   an unparseable success body.
 */
export async function tavilyPostJson<T>(options: TavilyPostOptions): Promise<T> {
  const { baseURL, apiKey, path, body, signal, operation } = options
  let response: Response
  try {
    response = await fetch(`${baseURL}${path}`, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'authorization': `Bearer ${apiKey}`,
        'content-type': 'application/json',
        'accept': 'application/json',
        'X-Client-Name': CLIENT_NAME,
      },
      body: JSON.stringify(body),
      ...signal !== undefined ? { signal } : {},
    })
  } catch (error: unknown) {
    if (isAbortError(error)) throw new WebError(`Tavily ${operation} aborted`, 'WEB_ABORTED', { cause: error })
    throw new WebError(`Tavily ${operation} request failed: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
  }

  if (!response.ok) {
    const status = response.status
    let message = `Tavily API error (HTTP ${status})`
    try {
      const parsed = await response.json() as TavilyError
      const detail = tavilyErrorMessage(parsed)
      if (detail !== undefined) message = detail
    } catch (error: unknown) {
      // An abort fired mid-body must surface as WEB_ABORTED, not be swallowed
      // into a generic HTTP-error message — cancellation is not a provider
      // error (the seam's cancellation contract).
      if (isAbortError(error)) throw new WebError(`Tavily ${operation} aborted`, 'WEB_ABORTED', { cause: error })
      // Otherwise: the HTTP status is already captured in `message` above; a
      // malformed/non-JSON error body (normal for gateway 5xx/429s) can only
      // cost a richer provider message, never the real error.
    }
    throw new WebError(message, 'WEB_PROVIDER_ERROR')
  }

  try {
    return await response.json() as T
  } catch (error: unknown) {
    if (isAbortError(error)) throw new WebError(`Tavily ${operation} aborted`, 'WEB_ABORTED', { cause: error })
    throw new WebError(`Tavily returned an unprocessable response body: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
  }
}

/**
 * Wrap a mapping failure: pass `WebError` through and treat anything else as
 * an unprocessable Tavily body.
 *
 * @param error - the value thrown while mapping a parsed body.
 * @returns never; always throws.
 */
export function rethrowTavilyMapping(error: unknown): never {
  if (error instanceof WebError) throw error
  throw new WebError(`Tavily returned an unprocessable response body: ${String(error)}`, 'WEB_PROVIDER_ERROR', { cause: error })
}

/**
 * True when `baseURL` parses as an absolute URL (a cheap local config check).
 *
 * @param baseURL - the configured endpoint base.
 * @returns whether `URL.canParse` accepts `baseURL`.
 */
export function isValidBaseUrl(baseURL: string): boolean {
  return URL.canParse(baseURL)
}

/**
 * True for a request limit that can be sent to Tavily (a positive whole number).
 *
 * @param value - the configured count or character cap.
 * @returns whether `value` is an integer greater than zero.
 */
export function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0
}

/** True for a fetch/`AbortSignal` abort, surfaced as `WEB_ABORTED`. */
function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
