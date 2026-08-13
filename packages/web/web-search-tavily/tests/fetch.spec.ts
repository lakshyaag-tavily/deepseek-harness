import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebRuntime from '@deepseek-ai/dsh-web'
import {
  TavilyFetchProvider,
  TAVILY_DEFAULT_MAX_BODY_CHARS,
  TAVILY_PROVIDER_ID,
} from '@deepseek-ai/dsh-web-search-tavily'
import * as tavilyPlugin from '@deepseek-ai/dsh-web-search-tavily'
import { mapTavilyExtractResponse } from '../src/fetch.ts'

const options = {
  apiKey: 'tavily-key',
  baseURL: 'https://api.tavily.test',
  extractDepth: 'basic' as const,
  maxBodyChars: TAVILY_DEFAULT_MAX_BODY_CHARS,
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' }, ...init })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Tavily extract mapping', () => {
  it('maps raw_content to a text body with status 200', () => {
    expect(mapTavilyExtractResponse(
      { results: [{ url: 'https://a.test/page', raw_content: '# Hello' }] },
      'https://a.test/page',
      100,
    )).toEqual({
      url: 'https://a.test/page',
      statusCode: 200,
      body: { kind: 'text', content: '# Hello' },
      truncated: false,
    })
  })

  it('uses the request URL when the result omits url', () => {
    expect(mapTavilyExtractResponse(
      { results: [{ raw_content: 'ok' }] },
      'https://requested.test/',
      100,
    ).url).toBe('https://requested.test/')
  })

  it('treats a missing raw_content as an empty text body', () => {
    expect(mapTavilyExtractResponse(
      { results: [{ url: 'https://a.test' }] },
      'https://a.test',
      100,
    ).body).toEqual({ kind: 'text', content: '' })
  })

  it('caps raw_content and sets truncated', () => {
    expect(mapTavilyExtractResponse(
      { results: [{ url: 'https://a.test', raw_content: 'abcdef' }] },
      'https://a.test',
      3,
    )).toEqual({
      url: 'https://a.test',
      statusCode: 200,
      body: { kind: 'text', content: 'abc' },
      truncated: true,
    })
  })

  it('prefers a successful result over failed_results', () => {
    expect(mapTavilyExtractResponse(
      {
        results: [{ url: 'https://a.test', raw_content: 'ok' }],
        failed_results: [{ url: 'https://a.test', error: 'ignored' }],
      },
      'https://a.test',
      100,
    ).body.content).toBe('ok')
  })

  it('throws WEB_PROVIDER_ERROR with the failed_results message when there is no result', () => {
    expect(() => mapTavilyExtractResponse(
      { failed_results: [{ url: 'https://a.test', error: 'could not extract' }] },
      'https://a.test',
      100,
    )).toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'could not extract' }))
  })

  it('throws when both results and failed_results are empty', () => {
    expect(() => mapTavilyExtractResponse({}, 'https://a.test', 100))
      .toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'Tavily extract returned no result' }))
  })

  it('throws the generic extract failure when failed_results carries no error string', () => {
    expect(() => mapTavilyExtractResponse(
      { failed_results: [{ url: 'https://a.test', error: '' }] },
      'https://a.test',
      100,
    )).toThrow(expect.objectContaining({ message: 'Tavily extract returned no result' }))
  })
})

describe('TavilyFetchProvider availability', () => {
  it('is unavailable without a key', () => {
    expect(new TavilyFetchProvider({ ...options, apiKey: '' }).available()).toBe(false)
  })

  it('is available with a key', () => {
    expect(new TavilyFetchProvider(options).available()).toBe(true)
  })

  it('is misconfigured when the base URL is unparseable', () => {
    expect(new TavilyFetchProvider({ ...options, baseURL: 'not a url' }).available()).toBe(false)
  })

  it('is misconfigured when maxBodyChars is not a positive integer', () => {
    expect(new TavilyFetchProvider({ ...options, maxBodyChars: 0 }).available()).toBe(false)
    expect(new TavilyFetchProvider({ ...options, maxBodyChars: 1.5 }).available()).toBe(false)
  })
})

describe('TavilyFetchProvider URL hygiene', () => {
  it('rejects a non-http(s) URL before contacting Tavily', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(new TavilyFetchProvider(options).fetch({ url: 'ftp://example.com' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects credentials in the URL before contacting Tavily', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(new TavilyFetchProvider(options).fetch({ url: 'https://user:pass@example.com' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_BLOCKED_URL' }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('rejects an unparseable URL', async () => {
    await expect(new TavilyFetchProvider(options).fetch({ url: 'not a url' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
  })

  it('rejects a URL over the length cap', async () => {
    await expect(new TavilyFetchProvider(options).fetch({ url: `https://example.com/${'a'.repeat(3000)}` }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_INVALID_URL' }))
  })
})

describe('TavilyFetchProvider request mapping', () => {
  it('sends urls, extract_depth, markdown format, and bearer auth', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ results: [{ url: 'https://a.test', raw_content: 'hi' }] }))
    vi.stubGlobal('fetch', fetchMock)

    const provider = new TavilyFetchProvider({ ...options, extractDepth: 'advanced' })
    await provider.fetch({ url: 'https://a.test/page' })

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.tavily.test/extract')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' })
    expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer tavily-key')
    expect(JSON.parse(init.body as string)).toEqual({
      urls: ['https://a.test/page'],
      extract_depth: 'advanced',
      format: 'markdown',
    })
  })

  it('forwards the abort signal', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ results: [{ raw_content: 'ok' }] }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    await new TavilyFetchProvider(options).fetch({ url: 'https://a.test' }, controller.signal)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.signal).toBe(controller.signal)
  })
})

describe('TavilyFetchProvider error handling', () => {
  it('maps an HTTP error to WEB_PROVIDER_ERROR with the provider message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ detail: 'bad key' }, { status: 401 })))
    await expect(new TavilyFetchProvider(options).fetch({ url: 'https://a.test' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'bad key' }))
  })

  it('maps a network failure to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('connection refused'))))
    await expect(new TavilyFetchProvider(options).fetch({ url: 'https://a.test' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('maps an abort to WEB_ABORTED', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new DOMException('aborted', 'AbortError'))))
    await expect(new TavilyFetchProvider(options).fetch({ url: 'https://a.test' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_ABORTED', message: 'Tavily extract aborted' }))
  })

  it('maps a well-formed body of the wrong shape to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ results: {} }, { status: 200 })))
    await expect(new TavilyFetchProvider(options).fetch({ url: 'https://a.test' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR' }))
  })

  it('maps failed_results to WEB_PROVIDER_ERROR', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({
      failed_results: [{ url: 'https://a.test', error: 'timeout' }],
    })))
    await expect(new TavilyFetchProvider(options).fetch({ url: 'https://a.test' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_ERROR', message: 'timeout' }))
  })
})

describe('web-search-tavily fetch plugin registration', () => {
  it('registers the fetch provider into ctx.web (HMR-safe)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ results: [{ raw_content: 'ok' }] })))
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: TAVILY_PROVIDER_ID })
    const fiber = await ctx.plugin(tavilyPlugin, { apiKey: 'tavily-key' })
    await expect(ctx.web.fetch({ url: 'https://a.test' })).resolves.toMatchObject({
      statusCode: 200,
      body: { kind: 'text', content: 'ok' },
    })
    await fiber.dispose()
    await expect(ctx.web.fetch({ url: 'https://a.test' }))
      .rejects.toThrow(expect.objectContaining({ code: 'WEB_PROVIDER_CONFIGURED_MISSING' }))
  })

  it('threads extractDepth and maxBodyChars config into the request and mapping', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ results: [{ raw_content: 'abcdef' }] }))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = new Context()
    await ctx.plugin(WebRuntime, { fetchProvider: TAVILY_PROVIDER_ID })
    const fiber = await ctx.plugin(tavilyPlugin, { apiKey: 'tavily-key', extractDepth: 'advanced', maxBodyChars: 3 })
    const result = await ctx.web.fetch({ url: 'https://a.test' })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string)).toMatchObject({ extract_depth: 'advanced', format: 'markdown' })
    expect(result).toMatchObject({ body: { kind: 'text', content: 'abc' }, truncated: true })
    await fiber.dispose()
  })
})
