# Weather MCP Stdio Server 开发计划

## 架构概览

```mermaid
flowchart LR
    Client[MCP Client] -->|stdio| Server[Weather MCP Server]
    
    subgraph server_internal [MCP Server]
        Handler[Request Handler]
        GetAlerts[get-alerts Tool]
        GetForecast[get-forecast Tool]
    end
    
    Server --> Handler
    Handler --> GetAlerts
    Handler --> GetForecast
    GetAlerts -->|HTTP| NWS[api.weather.gov]
    GetForecast -->|HTTP| NWS
```

## 项目结构

```javascript
weather/
├── src/
│   ├── index.ts          # MCP server 主入口
│   └── index.test.ts     # 单元测试文件
├── package.json          # 依赖配置
├── tsconfig.json         # TypeScript 配置
└── build/                # 编译输出目录
```

## 实现细节

### 1. 更新 [package.json](package.json)

- 添加依赖: `@modelcontextprotocol/sdk`, `zod@3`
- 添加开发依赖: `typescript`, `@types/node`
- 添加脚本:
- `build`: TypeScript 编译
- `typecheck`: 静态类型检查 (`tsc --noEmit`)
- `inspector`: 使用 `@modelcontextprotocol/inspector` 进行测试

### 2. 创建 `tsconfig.json`

配置严格的 TypeScript 类型检查:

- `strict: true` - 启用所有严格类型检查
- `target: ES2022` - 现代 JavaScript 目标
- `module: Node16` - Node.js ESM 模块系统
- `outDir: ./build` - 输出到 build 目录

### 3. 服务器实现规划 (见 [src/implementation_plan.md](src/implementation_plan.md))

具体的代码实现细节、设计模式和工具逻辑将移至 `src` 目录下的独立计划文件中管理。

- 创建 `src/implementation_plan.md`
- 根据子计划实现 `src/index.ts`

### 4. 测试方案

本项目的测试策略涵盖自动化单元测试、协议验证和交互式调试。

#### 1. 单元与集成测试 (自动化)

使用 `vitest` 进行自动化测试。
- **目标**: 验证工具逻辑和 API 响应格式。
- **方法**: Mock `fetch` 请求以模拟 NWS API 响应，确服务器在不同 API 返回下的行为正确。
- **命令**: `pnpm test`

#### 2. 协议验证 (CLI)

通过标准输入输出 (stdio) 直接验证 MCP JSON-RPC 协议生命周期。

- **验证 `initialize` 请求**:
  ```bash
  # 发送 initialize 请求
  echo '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"test-client","version":"1.0"}}}' | node build/index.js
  ```

#### 3. 交互式测试 (MCP Inspector)

使用 MCP Inspector 进行可视化的交互式调试。
- **命令**: `pnpm run inspector`


