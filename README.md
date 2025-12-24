# Weather MCP Server

一个基于 [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) 的天气服务器，通过 stdio 传输协议提供美国国家气象局 (NWS) 的天气数据查询功能。

## 功能特性

- 🌤️ **天气预报查询** - 根据经纬度获取详细的天气预报信息
- ⚠️ **天气警报查询** - 根据州代码获取当前活跃的天气警报
- 🔄 **自动重试机制** - 内置指数退避的速率限制处理
- ✅ **输入验证** - 使用 Zod 进行严格的参数校验

## 安装

```bash
# 克隆项目后，安装依赖
pnpm install

# 构建项目
pnpm build
```

## 使用方法

### 在 MCP 客户端中配置

将以下配置添加到你的 MCP 客户端配置文件中：

```json
{
  "mcpServers": {
    "weather": {
      "command": "node",
      "args": ["/path/to/weather/build/index.js"]
    }
  }
}
```

### 可用工具

#### `get-alerts`

根据美国州代码获取当前活跃的天气警报。

**参数：**
| 参数名 | 类型 | 描述 |
|--------|------|------|
| `state` | string | 两位州代码，如 `CA`、`TX` |

**示例：**
```json
{
  "state": "CA"
}
```

#### `get-forecast`

根据经纬度坐标获取天气预报。

**参数：**
| 参数名 | 类型 | 描述 |
|--------|------|------|
| `latitude` | number | 纬度 (-90 到 90) |
| `longitude` | number | 经度 (-180 到 180) |

**示例：**
```json
{
  "latitude": 37.7749,
  "longitude": -122.4194
}
```

## 开发

### 可用脚本

```bash
# 构建项目
pnpm build

# 类型检查
pnpm typecheck

# 运行测试
pnpm test

# 使用 MCP Inspector 进行交互式调试
pnpm inspector
```

### 项目结构

```
weather/
├── src/
│   ├── index.ts          # MCP 服务器主入口
│   └── index.test.ts     # 单元测试
├── build/                # 编译输出目录
├── package.json          # 依赖配置
├── tsconfig.json         # TypeScript 配置
└── README.md             # 项目文档
```

### 技术栈

- **TypeScript** - 类型安全的开发体验
- **@modelcontextprotocol/sdk** - MCP 服务器 SDK
- **Zod** - 运行时类型验证
- **Vitest** - 单元测试框架

## 数据来源

本服务器使用 [美国国家气象局 (NWS) API](https://www.weather.gov/documentation/services-web-api) 获取天气数据。

> ⚠️ **注意**：NWS API 仅提供美国地区的天气数据。

## 许可证

ISC

