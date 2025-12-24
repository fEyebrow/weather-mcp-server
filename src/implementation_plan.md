# Weather MCP Server Implementation Plan

本计划详细描述 `src/index.ts` 的实现细节，特别是代码重构和模块化设计。

## 目标

- 实现类型安全的 MCP 服务器
- 封装通用的 API 请求方法
- 使用 SDK 内置的注册模式管理工具 (`McpServer.registerTool`)

## 核心组件设计

### 1. 通用请求方法 (`makeNWSRequest`)

封装 `fetch` 请求，统一处理：
- HTTP Headers (User-Agent, Accept)
- **网络错误捕获** (fetch 本身的异常，如网络不可达、DNS 解析失败等)
- 错误检查 (response.ok)
- JSON 解析
- 泛型返回类型支持
- **Rate Limiting 处理** (429 状态码检测与指数退避重试)

#### Rate Limiting 处理

NWS API 可能在高频请求时返回 HTTP 429 (Too Many Requests) 状态码。为了提高服务的健壮性和用户体验，`makeNWSRequest` 内置了速率限制处理机制：

**指数退避策略 (Exponential Backoff)**:
- **初始延迟**: 1000ms
- **退避倍数**: 2x (每次重试延迟翻倍)
- **最大延迟**: 8000ms
- **最大重试次数**: 3 次

**Retry-After 头解析**: 如果 API 响应包含 `Retry-After` 头，优先使用该值作为等待时间。

**用户友好警告**: 当重试耗尽仍失败时，返回清晰的错误信息：
```
"API rate limit exceeded. Please wait a moment before trying again."
```

**流程图**:

```mermaid
flowchart TD
    A[发起请求] --> B{响应状态}
    B -->|200 OK| C[返回数据]
    B -->|429 Rate Limited| D{还有剩余重试次数?}
    D -->|有| E[等待退避时间]
    E --> A
    D -->|没有| F[返回速率限制警告]
    B -->|其他错误| G[抛出错误]
```

#### 配置常量

```typescript
const RATE_LIMIT_CONFIG = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 8000,
};
```

#### 代码实现

```typescript
async function makeNWSRequest<T>(url: string, retryCount = 0): Promise<T> {
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/geo+json",
      },
    });

    // 处理速率限制
    if (response.status === 429) {
      if (retryCount >= RATE_LIMIT_CONFIG.maxRetries) {
        throw new Error(
          "API rate limit exceeded. Please wait a moment before trying again."
        );
      }

      // 计算退避时间：优先使用 Retry-After 头，否则使用指数退避
      const retryAfter = response.headers.get("Retry-After");
      let delayMs: number;

      if (retryAfter) {
        // Retry-After 可能是秒数或日期字符串
        const seconds = parseInt(retryAfter, 10);
        delayMs = isNaN(seconds) ? RATE_LIMIT_CONFIG.initialDelayMs : seconds * 1000;
      } else {
        delayMs = Math.min(
          RATE_LIMIT_CONFIG.initialDelayMs * Math.pow(2, retryCount),
          RATE_LIMIT_CONFIG.maxDelayMs
        );
      }

      // 等待后重试
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return makeNWSRequest<T>(url, retryCount + 1);
    }

    if (!response.ok) {
      throw new Error(`NWS API error: ${response.status} ${response.statusText}`);
    }

    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(`Request failed: ${error.message}`);
    }
    throw new Error("Unknown request error");
  }
}
```

### 2. 类型定义

为 NWS API 响应定义清晰的 TypeScript 接口：
- `NWSAlertsResponse`
- `NWSPointsResponse`
- `NWSForecastResponse`

### 3. 服务器与工具注册 (`McpServer`)

使用 `@modelcontextprotocol/sdk` 提供的 `McpServer` 类来简化服务器创建和工具注册。

#### 服务器初始化

```typescript
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

const server = new McpServer({
  name: "weather",
  version: "1.0.0"
});
```

#### 工具注册模式

直接使用 `server.registerTool` 方法，将定义与处理逻辑绑定：

```typescript
server.registerTool(
  "tool-name",
  {
    description: "工具描述",
    inputSchema: {
      param1: z.string().describe("参数描述"),
      // ...
    },
  },
  async ({ param1 }) => {
    // 处理逻辑
    return {
      content: [{ type: "text", text: "结果" }]
    };
  }
);
```

### 4. 工具实现

#### `get-alerts`
- **输入**: `state` (2位代码)
- **API**: `${NWS_API_BASE}/alerts/active?area=${state}`
- **注册**:
```typescript
server.registerTool(
  "get-alerts",
  {
    description: "根据州代码获取当前的天气警报",
    inputSchema: {
      state: z.string().length(2).describe("两位州代码 (如 'CA', 'TX')"),
    },
  },
  async ({ state }) => {
    // 实现逻辑
  }
);
```

#### `get-forecast`
- **输入**: `latitude`, `longitude`
- **流程**:
  1. 调用 `/points/${lat},${lon}` 获取 metadata
  2. 从 metadata 提取 `forecast` URL
  3. 调用 `forecast` URL 获取预报数据
- **注册**:
```typescript
server.registerTool(
  "get-forecast",
  {
    description: "根据经纬度获取天气预报",
    inputSchema: {
      latitude: z.number().min(-90).max(90).describe("纬度"),
      longitude: z.number().min(-180).max(180).describe("经度"),
    },
  },
  async ({ latitude, longitude }) => {
    // 实现逻辑
  }
);
```

### 5. 启动服务器

```typescript
const transport = new StdioServerTransport();
await server.connect(transport);
```

## 错误处理

### 错误类型

1. **网络层错误** (在 `makeNWSRequest` 中捕获)
   - 网络不可达 (`TypeError: Failed to fetch`)
   - DNS 解析失败
   - 连接超时
   - SSL/TLS 错误

2. **HTTP 层错误** (在 `makeNWSRequest` 中检查)
   - 4xx 客户端错误 (如 404 Not Found, 400 Bad Request)
   - 5xx 服务器错误 (如 500 Internal Server Error, 503 Service Unavailable)

3. **应用层错误** (在工具处理函数中捕获)
   - 参数验证失败 (由 `zod` 处理)
   - 响应数据格式异常

### 处理策略

- 使用 `zod` 进行参数验证，抛出友好的验证错误
- 在 `makeNWSRequest` 中使用 try-catch 捕获 fetch 异常和 API 错误
- 在工具处理函数中统一捕获异常并返回带 `isError: true` 的 MCP 响应
- 错误信息应包含足够的上下文，便于调试
