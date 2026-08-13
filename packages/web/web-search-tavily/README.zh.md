# @deepseek-ai/dsh-web-search-tavily

[English](README.md) | 中文

由 [Tavily](https://tavily.com) 支持的 `WebSearchProvider` 与 `WebFetchProvider`，用于 harness [web 能力 seam](../web/README.md)（`ctx.web`）。搜索调用 Tavily 的 `POST /search` 端点，把扁平 `results[]` 映射为 seam 规范化的 `WebSearchResult`。抓取对单个 URL 调用 `POST /extract`，把 `raw_content` 映射为 `WebFetchResult`。

这是一个**实现**包：它向 `ctx.web` 注册提供方，不拥有 `ctx.web` 键，也不注册面向模型的工具（后者属于 `@deepseek-ai/dsh-tool-web`）。与 `@deepseek-ai/dsh-llm-deepseek` 一样，它是函数／命名空间插件（`inject: ['web']`），负责注册后端，而非默认导出服务。

## 配置

| 配置键 | 默认值 | 含义 |
|---|---|---|
| `apiKey` | `$TAVILY_API_KEY` | Tavily API 密钥。为空或缺失时两个提供方都不可用。 |
| `baseURL` | `https://api.tavily.com` | 端点基址；追加 `/search` 或 `/extract`。无法解析时两个提供方都不可用。 |
| `searchDepth` | `basic` | 以 Tavily `search_depth` 发送的检索深度：`ultra-fast`、`fast`、`basic` 或 `advanced`。 |
| `numResults` | （未设置） | 请求不含 `maxResults` 时使用的默认结果数。未设置时不发送默认值。必须是正整数。Tavily 最多接受 20。 |
| `extractDepth` | `basic` | 以 Tavily `extract_depth` 发送的检索深度：`basic` 或 `advanced`。 |
| `maxBodyChars` | `100000` | 映射后的 extract `raw_content` 上限。超长正文会设置 `truncated`。必须是正整数。 |

```yaml
- id: web-search-tavily
  name: '@deepseek-ai/dsh-web-search-tavily'
  config:
    apiKey: !!js process.env.TAVILY_API_KEY
```

通过 `@deepseek-ai/dsh-web` 上的 `searchProvider: tavily`，或 `$DSH_WEB_SEARCH_PROVIDER=tavily` 选择搜索。通过 `fetchProvider: tavily` 或 `$DSH_WEB_FETCH_PROVIDER=tavily` 选择抓取。插件总会注册两个提供方；若同时装入 `dsh-web-fetch-http`，必须设置 `fetchProvider`（`http` 或 `tavily`），否则抓取执行会以 `WEB_PROVIDER_AMBIGUOUS` 失败。两个提供方都不会装入已交付的基础组装。

## 映射

Tavily 搜索返回扁平 `results[]`。本提供方不请求生成式 `answer`，因此省略 seam 的 `content`。每项结果映射为 `WebSearchSource`：`url` ← `url`（URL 为空的结果会被丢弃）、`title` ← `title`、`snippet` ← `content`、`publishedAt` ← `published_date`。请求的 `maxResults` 优先于已配置的默认 `numResults`，并作为 Tavily `max_results` 发送，以优化成本和延迟；最终上限由 seam 强制执行。

Tavily extract 是抓取后端。请求是单个 URL；提供方发送 `{ urls: [url], extract_depth, format: 'markdown' }`。成功的 extract 映射为 `WebFetchResult`：`url` ← 结果的 `url`（结果省略时用请求 URL）、`statusCode` 为 `200`（Tavily 不返回源站 HTTP 状态）、`body` `{ kind: 'text', content }` ← `raw_content`（缺失时为空）、当 `raw_content` 超过 `maxBodyChars` 时 `truncated`。`failed_results` 或空的 `results[]` 以 `WebError` `WEB_PROVIDER_ERROR` 呈现。只接受不含嵌入凭证的 HTTP(S) URL；其他 URL 在联系 Tavily 之前以 `WEB_INVALID_URL` 或 `WEB_BLOCKED_URL` 失败。

提供方失败（HTTP 错误、网络失败、响应体无法解析或结构不符）以 `WebError` `WEB_PROVIDER_ERROR` 呈现；中止请求以 `WEB_ABORTED` 呈现。HTTP 重定向会在访问 `Location` 指向的目标之前被拒绝，并以 `WEB_PROVIDER_ERROR` 呈现。

## 模型体验

通过 [`dsh-tool-web`](../tool-web/README.md) 间接影响；该工具保留此提供方经 `maxResults` 限制的 URL、标题、snippet 与发布日期，或在 `Fetched <url> (HTTP 200)` 下保留 extract 文本正文，或将确切的错误消息 `Tavily search aborted`、`Tavily extract aborted`、`Tavily search request failed: <error>`、`Tavily extract request failed: <error>` 和 `Tavily returned an unprocessable response body: <error>` 置于消费方的错误包装层内；生成答案与提供方私有字段不进入上下文。

#### KV Cache 影响

不会直接导致 KV Cache 失效；请求前缀变更由上述消费方负责。

## 已知限制与暂缓事项

- **URL 为空的搜索结果会被整个丢弃**：seam 要求 URL，因此返回源可能少于请求数量。
- **Tavily 拒绝大于 20 的 `max_results`**：配置或请求上限超过该上限时以 `WEB_PROVIDER_ERROR` 失败，而不是被截断。
- **Extract 成功时报告 `statusCode: 200`**：Tavily 不返回源站 HTTP 状态；失败的 extract 是 `WEB_PROVIDER_ERROR`，不是非 2xx 的 `WebFetchResult`。
- **只公开 `searchDepth`／`numResults`／`extractDepth`／`maxBodyChars`**：Tavily 的其他搜索与 extract 控制项（topic、时间范围、域名过滤条件、`include_answer`、`query`、chunks）等待提供方无关的 Service Definition 字段（见 [seam Agent Note](../../../.agents/notes/implemented/architecture/2026-06-24-web-capability-seam.md)）。
- **按错误形状分类中止**：只有 `DOMException` 且名为 `AbortError` 时才映射为 `WEB_ABORTED`；携带自定义原因的中止（例如 `dsh-timeout` 的 `TimeoutReason`）会呈现为 `WEB_PROVIDER_ERROR`。
