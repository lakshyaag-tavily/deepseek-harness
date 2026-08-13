/**
 * `TavilyFetchProvider`: a `WebFetchProvider` backed by Tavily extract
 * (`POST /extract`). It sends one URL, maps `raw_content` to `{ kind: 'text' }`,
 * reports `statusCode: 200` on success (Tavily does not return an origin HTTP
 * status), and throws `WEB_PROVIDER_ERROR` when extract fails.
 * @module @deepseek-ai/dsh-web-search-tavily/fetch
 */

import { WebError } from '@deepseek-ai/dsh-web'
import type { WebFetchProvider, WebFetchRequest, WebFetchResult } from '@deepseek-ai/dsh-web'
import {
  isPositiveInteger,
  isValidBaseUrl,
  rethrowTavilyMapping,
  tavilyPostJson,
  TAVILY_PROVIDER_ID,
} from './http.ts'
import type { TavilyExtractDepth, TavilyExtractRequest, TavilyExtractResponse, TavilyFailedExtract } from './types.ts'

/** Default extract depth sent as Tavily's `extract_depth`. */
export const TAVILY_DEFAULT_EXTRACT_DEPTH: TavilyExtractDepth = 'basic'

/** Default cap on mapped `raw_content` characters. */
export const TAVILY_DEFAULT_MAX_BODY_CHARS = 100_000

/** Inclusive upper bound on the request URL length (http-fetch's default). */
const TAVILY_MAX_URL_LENGTH = 2048

/** Resolved fetch-provider options (the plugin's `apply` supplies defaults). */
export interface TavilyFetchProviderOptions {
  /** Tavily API key. Empty/absent makes the provider unavailable. */
  apiKey: string
  /** Endpoint base; `/extract` is appended. */
  baseURL: string
  /** Retrieval depth sent as Tavily's `extract_depth`. */
  extractDepth: TavilyExtractDepth
  /** Cap on mapped `raw_content`; longer bodies set `truncated`. */
  maxBodyChars: number
}

/**
 * Map a Tavily extract envelope to a fetch result, or throw when extract failed.
 *
 * @param response - the parsed `POST /extract` response body.
 * @param requestUrl - the URL sent in the request; used when the result omits `url`.
 * @param maxBodyChars - inclusive cap on `raw_content`.
 * @returns the mapped fetch result with `statusCode: 200` and `{ kind: 'text' }`.
 * @throws {WebError} `WEB_PROVIDER_ERROR` when `failed_results` is the only
 *   outcome, when no result is present, or when `results` is the wrong type.
 */
export function mapTavilyExtractResponse(
  response: TavilyExtractResponse,
  requestUrl: string,
  maxBodyChars: number,
): WebFetchResult {
  if (response.results !== undefined && !Array.isArray(response.results)) {
    throw new TypeError('results is not an array')
  }
  const results = response.results ?? []
  const result = results[0]
  if (result === undefined) {
    const failed = firstFailedExtract(response.failed_results)
    const detail = failed !== undefined && typeof failed.error === 'string' && failed.error.length > 0
      ? failed.error
      : 'Tavily extract returned no result'
    throw new WebError(detail, 'WEB_PROVIDER_ERROR')
  }
  const url = typeof result.url === 'string' && result.url.length > 0 ? result.url : requestUrl
  const raw = typeof result.raw_content === 'string' ? result.raw_content : ''
  const truncated = raw.length > maxBodyChars
  return {
    url,
    statusCode: 200,
    body: { kind: 'text', content: truncated ? raw.slice(0, maxBodyChars) : raw },
    truncated,
  }
}

/** The Tavily-backed fetch provider; HTTP redirects fail as `WEB_PROVIDER_ERROR`. */
export class TavilyFetchProvider implements WebFetchProvider {
  readonly id = TAVILY_PROVIDER_ID

  constructor(private readonly options: TavilyFetchProviderOptions) {}

  available(): boolean {
    return this.options.apiKey.length > 0
      && isValidBaseUrl(this.options.baseURL)
      && isPositiveInteger(this.options.maxBodyChars)
  }

  async fetch(request: WebFetchRequest, signal?: AbortSignal): Promise<WebFetchResult> {
    const url = validateExtractUrl(request.url)
    const body: TavilyExtractRequest = {
      urls: [url.toString()],
      extract_depth: this.options.extractDepth,
      format: 'markdown',
    }
    const payload = await tavilyPostJson<TavilyExtractResponse>({
      baseURL: this.options.baseURL,
      apiKey: this.options.apiKey,
      path: '/extract',
      body,
      ...signal !== undefined ? { signal } : {},
      operation: 'extract',
    })
    try {
      return mapTavilyExtractResponse(payload, url.toString(), this.options.maxBodyChars)
    } catch (error: unknown) {
      rethrowTavilyMapping(error)
    }
  }
}

/**
 * Validate the fetch URL before sending it to Tavily: http(s) only, no
 * embedded credentials, bounded length.
 *
 * @param input - the raw URL string from the fetch request.
 * @returns the parsed `URL`.
 * @throws {WebError} `WEB_INVALID_URL` or `WEB_BLOCKED_URL`.
 */
function validateExtractUrl(input: string): URL {
  if (input.length > TAVILY_MAX_URL_LENGTH) {
    throw new WebError(`URL exceeds the maximum length of ${TAVILY_MAX_URL_LENGTH}`, 'WEB_INVALID_URL')
  }
  let url: URL
  try {
    url = new URL(input)
  } catch (error: unknown) {
    throw new WebError(`invalid URL: ${input}`, 'WEB_INVALID_URL', { cause: error })
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new WebError(`unsupported URL scheme "${url.protocol}" (only http and https are allowed)`, 'WEB_INVALID_URL')
  }
  if (url.username.length > 0 || url.password.length > 0) {
    throw new WebError('credentials in URLs are not allowed', 'WEB_BLOCKED_URL')
  }
  return url
}

/**
 * First `failed_results` entry, or `undefined` when the field is missing or empty.
 *
 * @param failed - Tavily's `failed_results` array, if present.
 * @returns the first failure, or `undefined`.
 */
function firstFailedExtract(failed: TavilyFailedExtract[] | undefined): TavilyFailedExtract | undefined {
  return Array.isArray(failed) && failed.length > 0 ? failed[0] : undefined
}
