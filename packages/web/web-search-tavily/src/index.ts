/**
 * `@deepseek-ai/dsh-web-search-tavily`: registers Tavily-backed search and fetch
 * providers with `ctx.web`. A function/namespace plugin (NOT a default-export
 * service): it does not own the `ctx.web` key — it registers INTO the seam's
 * provider registries, exactly as `@deepseek-ai/dsh-llm-deepseek` registers an
 * adapter into `ctx.llm`. The key is owned by `@deepseek-ai/dsh-web`.
 *
 * @module @deepseek-ai/dsh-web-search-tavily
 */

import type { Context } from '@deepseek-ai/cordis'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import z from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import {
  TavilyFetchProvider,
  TAVILY_DEFAULT_EXTRACT_DEPTH,
  TAVILY_DEFAULT_MAX_BODY_CHARS,
} from './fetch.ts'
import {
  TavilySearchProvider,
  TAVILY_DEFAULT_BASE_URL,
  TAVILY_DEFAULT_SEARCH_DEPTH,
} from './provider.ts'

export {
  TAVILY_DEFAULT_BASE_URL,
  TAVILY_DEFAULT_SEARCH_DEPTH,
  TAVILY_PROVIDER_ID,
  TavilySearchProvider,
} from './provider.ts'
export {
  TAVILY_DEFAULT_EXTRACT_DEPTH,
  TAVILY_DEFAULT_MAX_BODY_CHARS,
  TavilyFetchProvider,
} from './fetch.ts'
export type { TavilySearchProviderOptions } from './provider.ts'
export type { TavilyFetchProviderOptions } from './fetch.ts'
export type { TavilyExtractDepth, TavilySearchDepth } from './types.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-search-tavily'

/** The web seam this provider registers into. */
export const inject = ['web']

/** Plugin config (all optional — `apply` fills env-var and constant defaults). */
export interface Config {
  /** Tavily API key. Falls back to `$TAVILY_API_KEY`. Empty → providers unavailable. */
  apiKey?: string
  /** Endpoint base; `/search` or `/extract` is appended. Defaults to the public API. */
  baseURL?: string
  /** Retrieval depth sent as Tavily's `search_depth`. Defaults to `basic`. */
  searchDepth?: 'ultra-fast' | 'fast' | 'basic' | 'advanced'
  /** Default result count when a request carries no `maxResults`. Omitted = none. */
  numResults?: number
  /** Retrieval depth sent as Tavily's `extract_depth`. Defaults to `basic`. */
  extractDepth?: 'basic' | 'advanced'
  /** Cap on mapped extract `raw_content`. Defaults to 100000. */
  maxBodyChars?: number
}

export const Config: z<Config> = z.object({
  apiKey: z.string(),
  baseURL: z.string(),
  searchDepth: z.union(['ultra-fast', 'fast', 'basic', 'advanced'] as const),
  numResults: z.number().step(1).min(1),
  extractDepth: z.union(['basic', 'advanced'] as const),
  maxBodyChars: z.number().step(1).min(1),
})

/** Register the Tavily search and fetch providers with `ctx.web`. */
export function apply(ctx: Context, config: Config): void {
  // Every environment layer may name this key: the product trusts the
  // project it is launched in, and the managed store is not involved here.
  const apiKey = config.apiKey ?? launchEnvironmentOf(ctx).get('TAVILY_API_KEY')?.value ?? ''
  const baseURL = config.baseURL ?? TAVILY_DEFAULT_BASE_URL
  ctx.web.registerSearchProvider(new TavilySearchProvider({
    apiKey,
    baseURL,
    searchDepth: config.searchDepth ?? TAVILY_DEFAULT_SEARCH_DEPTH,
    ...config.numResults !== undefined ? { numResults: config.numResults } : {},
  }))
  ctx.web.registerFetchProvider(new TavilyFetchProvider({
    apiKey,
    baseURL,
    extractDepth: config.extractDepth ?? TAVILY_DEFAULT_EXTRACT_DEPTH,
    maxBodyChars: config.maxBodyChars ?? TAVILY_DEFAULT_MAX_BODY_CHARS,
  }))
}
