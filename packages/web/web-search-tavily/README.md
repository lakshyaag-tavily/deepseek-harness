# @deepseek-ai/dsh-web-search-tavily

English | [中文](README.zh.md)

A [Tavily](https://tavily.com)-backed `WebSearchProvider` and `WebFetchProvider` for the harness [web capability seam](../web/README.md) (`ctx.web`). Search calls Tavily's `POST /search` endpoint and maps the flat `results[]` into the seam's normalized `WebSearchResult`. Fetch calls `POST /extract` for one URL and maps `raw_content` into `WebFetchResult`.

This is an **implementation** package: it registers providers into `ctx.web`, it does not own the `ctx.web` key and it does not register a model-facing tool (that is `@deepseek-ai/dsh-tool-web`). Like `@deepseek-ai/dsh-llm-deepseek`, it is a function/namespace plugin (`inject: ['web']`) that registers its backends, not a default-export service.

## Config

| Key | Default | Meaning |
|---|---|---|
| `apiKey` | `$TAVILY_API_KEY` | Tavily API key. Empty/absent makes both providers unavailable. |
| `baseURL` | `https://api.tavily.com` | Endpoint base; `/search` or `/extract` is appended. An unparseable value makes both providers unavailable. |
| `searchDepth` | `basic` | Retrieval depth sent as Tavily's `search_depth`: `ultra-fast`, `fast`, `basic`, or `advanced`. |
| `numResults` | (unset) | Default result count when a request carries no `maxResults`. Unset sends no default. Must be a positive integer. Tavily accepts at most 20. |
| `extractDepth` | `basic` | Retrieval depth sent as Tavily's `extract_depth`: `basic` or `advanced`. |
| `maxBodyChars` | `100000` | Cap on mapped extract `raw_content`. Longer bodies set `truncated`. Must be a positive integer. |

```yaml
- id: web-search-tavily
  name: '@deepseek-ai/dsh-web-search-tavily'
  config:
    apiKey: !!js process.env.TAVILY_API_KEY
```

Select search with `searchProvider: tavily` on `@deepseek-ai/dsh-web`, or `$DSH_WEB_SEARCH_PROVIDER=tavily`. Select fetch with `fetchProvider: tavily` or `$DSH_WEB_FETCH_PROVIDER=tavily`. The plugin always registers both providers; if `dsh-web-fetch-http` is also mounted, set `fetchProvider` (`http` or `tavily`) or fetch execution fails as `WEB_PROVIDER_AMBIGUOUS`. Neither provider is mounted in the shipped base composition.

## Mapping

Tavily search returns a flat `results[]`. This provider does not request the generated `answer`, so seam `content` is omitted. Each result maps to a `WebSearchSource`: `url` ← `url` (a result with a blank URL is dropped), `title` ← `title`, `snippet` ← `content`, `publishedAt` ← `published_date`. A request's `maxResults` wins over the configured `numResults` default and is sent as Tavily's `max_results` for a cost/latency optimization; the final bound is enforced by the seam.

Tavily extract is the fetch backend. The request is one URL; the provider sends `{ urls: [url], extract_depth, format: 'markdown' }`. A successful extract maps to `WebFetchResult`: `url` ← result `url` (the request URL if the result omits it), `statusCode` `200` (Tavily does not return an origin HTTP status), `body` `{ kind: 'text', content }` ← `raw_content` (empty when absent), `truncated` when `raw_content` exceeds `maxBodyChars`. `failed_results` or an empty `results[]` surface as `WebError` `WEB_PROVIDER_ERROR`. HTTP(S)-only URLs without embedded credentials are accepted; other URLs fail as `WEB_INVALID_URL` or `WEB_BLOCKED_URL` before Tavily is contacted.

Provider failures (HTTP errors, network failure, unparseable or wrong-shape bodies) surface as `WebError` `WEB_PROVIDER_ERROR`; an aborted request surfaces as `WEB_ABORTED`. HTTP redirects are rejected before the `Location` target is contacted and surface as `WEB_PROVIDER_ERROR`.

## Model Experience

Indirectly, through [`dsh-tool-web`](../tool-web/README.md), which retains this provider's `maxResults`-bounded URLs, titles, snippets, and publication dates, or the extract text body under `Fetched <url> (HTTP 200)`, or its exact `Tavily search aborted`, `Tavily extract aborted`, `Tavily search request failed: <error>`, `Tavily extract request failed: <error>`, and `Tavily returned an unprocessable response body: <error>` failures under the consumer's error wrapper while generated answers and provider-private fields remain outside context.

#### KV Cache effect

No direct invalidation; the named consumer owns any request-prefix changes.

## Known Limitations and Deferred Work

- **A search result with a blank URL is dropped entirely** — the seam requires a URL, so fewer sources than the requested count can return.
- **Tavily rejects `max_results` above 20** — a configured or request bound above that cap fails as `WEB_PROVIDER_ERROR` rather than being clamped.
- **Extract reports `statusCode: 200` on success** — Tavily does not return the origin HTTP status; a failed extract is `WEB_PROVIDER_ERROR`, not a non-2xx `WebFetchResult`.
- **Only `searchDepth`/`numResults`/`extractDepth`/`maxBodyChars` are exposed** — Tavily's other search and extract controls (topic, time range, domain filters, `include_answer`, `query`, chunks) wait on provider-neutral Service Definition fields ([seam Agent Note](../../../.agents/notes/implemented/architecture/2026-06-24-web-capability-seam.md)).
- **Abort classification is error-shape-based** — only a `DOMException` named `AbortError` maps to `WEB_ABORTED`; an abort carrying a custom reason (e.g. `dsh-timeout`'s `TimeoutReason`) surfaces as `WEB_PROVIDER_ERROR`.
