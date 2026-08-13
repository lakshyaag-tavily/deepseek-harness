/**
 * Wire types for the Tavily search (`POST /search`) and extract (`POST /extract`) APIs.
 * Types only — no runtime code.
 *
 * @module @deepseek-ai/dsh-web-search-tavily/types
 */

/** Retrieval depth sent as Tavily's `search_depth`. */
export type TavilySearchDepth = 'ultra-fast' | 'fast' | 'basic' | 'advanced'

/** Request body sent to Tavily's search endpoint. */
export interface TavilySearchRequest {
  query: string
  /** Retrieval depth; omitted fields keep Tavily's API defaults. */
  search_depth: TavilySearchDepth
  /** Tavily's result-count control; the seam still enforces the bound on return. */
  max_results?: number
}

/** One entry of Tavily's flat `results[]`. */
export interface TavilyResult {
  url: string
  title?: string | null
  content?: string | null
  published_date?: string | null
}

/** Tavily's search response envelope. */
export interface TavilySearchResponse {
  results?: TavilyResult[]
}

/** Retrieval depth sent as Tavily's `extract_depth`. */
export type TavilyExtractDepth = 'basic' | 'advanced'

/** Request body sent to Tavily's extract endpoint. */
export interface TavilyExtractRequest {
  urls: string[]
  extract_depth: TavilyExtractDepth
  format: 'markdown'
}

/** One successful entry of Tavily extract `results[]`. */
export interface TavilyExtractResult {
  url?: string | null
  raw_content?: string | null
}

/** One entry of Tavily extract `failed_results[]`. */
export interface TavilyFailedExtract {
  url?: string | null
  error?: string | null
}

/** Tavily's extract response envelope. */
export interface TavilyExtractResponse {
  results?: TavilyExtractResult[]
  failed_results?: TavilyFailedExtract[]
}

/**
 * Tavily's error response envelope (best-effort; FastAPI-style `detail` varies
 * between a string, an `{ error | message }` object, and a validation-error array).
 */
export interface TavilyError {
  detail?: string | { error?: string; message?: string } | Array<{ msg?: string }> | null
  error?: string
  message?: string
}
