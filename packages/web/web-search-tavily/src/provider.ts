/**
 * `TavilySearchProvider`: a `WebSearchProvider` backed by the Tavily search API
 * (`POST /search`). It maps `content` to `snippet`, maps `published_date` to
 * `publishedAt`, drops entries without a URL, and omits `content` on the seam
 * result because this provider does not request Tavily's generated `answer`.
 * @module @deepseek-ai/dsh-web-search-tavily/provider
 */

import type {
  WebSearchProvider,
  WebSearchRequest,
  WebSearchResult,
  WebSearchSource,
} from '@deepseek-ai/dsh-web'
import {
  isPositiveInteger,
  isValidBaseUrl,
  rethrowTavilyMapping,
  tavilyPostJson,
  TAVILY_PROVIDER_ID,
} from './http.ts'
import type { TavilyResult, TavilySearchDepth, TavilySearchResponse } from './types.ts'

export { TAVILY_DEFAULT_BASE_URL, TAVILY_PROVIDER_ID } from './http.ts'

/** Default retrieval depth sent as Tavily's `search_depth`. */
export const TAVILY_DEFAULT_SEARCH_DEPTH: TavilySearchDepth = 'basic'

/** Resolved provider options (the plugin's `apply` supplies env-var and constant defaults). */
export interface TavilySearchProviderOptions {
  /** Tavily API key. Empty/absent makes the provider unavailable. */
  apiKey: string
  /** Endpoint base; `/search` is appended. */
  baseURL: string
  /** Retrieval depth sent as Tavily's `search_depth`. */
  searchDepth: TavilySearchDepth
  /** Default result count when a request carries no `maxResults`. */
  numResults?: number
}

/**
 * Map one Tavily result to a normalized source, or `undefined` when it carries
 * no URL (the seam requires one, and inventing a URL would lie).
 *
 * @param result - one entry of Tavily's `results[]`.
 * @returns the normalized source, or `undefined` when `url` is missing or blank.
 */
export function mapTavilyResult(result: TavilyResult): WebSearchSource | undefined {
  if (typeof result.url !== 'string' || result.url.length === 0) return undefined
  return {
    url: result.url,
    ...result.title != null && result.title.length > 0 ? { title: result.title } : {},
    ...result.content != null && result.content.length > 0 ? { snippet: result.content } : {},
    ...result.published_date != null && result.published_date.length > 0 ? { publishedAt: result.published_date } : {},
  }
}

/**
 * Map a Tavily response envelope to a normalized search result.
 *
 * @param response - the parsed `POST /search` response body.
 * @returns the normalized result; URL-less entries are dropped
 *   ({@link mapTavilyResult}).
 */
export function mapTavilyResponse(response: TavilySearchResponse): WebSearchResult {
  const sources = (response.results ?? [])
    .map(mapTavilyResult)
    .filter((source): source is WebSearchSource => source !== undefined)
  // This provider does not request Tavily's generated `answer`, so seam `content`
  // is omitted. The web service owns the final `maxResults` truncation, so this
  // provider reports `truncated: false`.
  return { sources, truncated: false }
}

/** The Tavily-backed search provider; HTTP redirects fail as `WEB_PROVIDER_ERROR`. */
export class TavilySearchProvider implements WebSearchProvider {
  readonly id = TAVILY_PROVIDER_ID

  constructor(private readonly options: TavilySearchProviderOptions) {}

  available(): boolean {
    return this.options.apiKey.length > 0
      && isValidBaseUrl(this.options.baseURL)
      && (this.options.numResults === undefined || isPositiveInteger(this.options.numResults))
  }

  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    // A per-request bound wins over the configured default; either may be absent.
    const maxResults = request.maxResults ?? this.options.numResults
    const payload = await tavilyPostJson<TavilySearchResponse>({
      baseURL: this.options.baseURL,
      apiKey: this.options.apiKey,
      path: '/search',
      body: {
        query: request.query,
        search_depth: this.options.searchDepth,
        ...maxResults !== undefined ? { max_results: maxResults } : {},
      },
      ...signal !== undefined ? { signal } : {},
      operation: 'search',
    })
    try {
      return mapTavilyResponse(payload)
    } catch (error: unknown) {
      rethrowTavilyMapping(error)
    }
  }
}
