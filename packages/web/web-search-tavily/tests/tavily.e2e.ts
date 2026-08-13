import { describe, expect, it } from 'vitest'
import { TavilyFetchProvider, TavilySearchProvider, TAVILY_DEFAULT_BASE_URL, TAVILY_DEFAULT_EXTRACT_DEPTH, TAVILY_DEFAULT_MAX_BODY_CHARS, TAVILY_DEFAULT_SEARCH_DEPTH } from '@deepseek-ai/dsh-web-search-tavily'

/**
 * Real-API smoke for the Tavily search and fetch providers. Self-skips without
 * `$TAVILY_API_KEY` (CI has no secrets), per the with-key e2e policy in docs/testing.md.
 */
const apiKey = process.env.TAVILY_API_KEY
const maybe = apiKey !== undefined && apiKey.length > 0 ? describe : describe.skip

maybe('Tavily providers real API', () => {
  it('returns sources for a live query', async () => {
    const provider = new TavilySearchProvider({
      apiKey: apiKey!,
      baseURL: process.env.TAVILY_BASE_URL ?? TAVILY_DEFAULT_BASE_URL,
      searchDepth: TAVILY_DEFAULT_SEARCH_DEPTH,
    })
    const result = await provider.search({ query: 'DeepSeek Harness', maxResults: 5 })
    expect(result.sources.length).toBeGreaterThan(0)
    for (const source of result.sources) expect(source.url).toMatch(/^https?:\/\//)
  }, 30_000)

  it('extracts text for a live URL', async () => {
    const provider = new TavilyFetchProvider({
      apiKey: apiKey!,
      baseURL: process.env.TAVILY_BASE_URL ?? TAVILY_DEFAULT_BASE_URL,
      extractDepth: TAVILY_DEFAULT_EXTRACT_DEPTH,
      maxBodyChars: TAVILY_DEFAULT_MAX_BODY_CHARS,
    })
    const result = await provider.fetch({ url: 'https://example.com' })
    expect(result.statusCode).toBe(200)
    expect(result.body.kind).toBe('text')
    expect(result.body.content.length).toBeGreaterThan(0)
  }, 30_000)
})
