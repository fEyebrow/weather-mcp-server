#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { fileURLToPath } from "url";

// 常量定义
const NWS_API_BASE = "https://api.weather.gov";
const USER_AGENT = "weather-mcp-server/1.0.0";

// Rate Limiting 配置
export const RATE_LIMIT_CONFIG = {
  maxRetries: 3,
  initialDelayMs: 1000,
  maxDelayMs: 8000,
};

// ============ 类型定义 ============

export interface NWSAlertFeature {
  properties: {
    event: string;
    areaDesc: string;
    severity: string;
    status: string;
    headline: string;
    description: string;
    instruction?: string;
  };
}

export interface NWSAlertsResponse {
  features: NWSAlertFeature[];
}

export interface NWSPointsResponse {
  properties: {
    forecast: string;
    forecastHourly: string;
    gridId: string;
    gridX: number;
    gridY: number;
  };
}

export interface NWSForecastPeriod {
  name: string;
  temperature: number;
  temperatureUnit: string;
  windSpeed: string;
  windDirection: string;
  shortForecast: string;
  detailedForecast: string;
}

export interface NWSForecastResponse {
  properties: {
    periods: NWSForecastPeriod[];
  };
}

// ============ 通用请求方法 ============

export async function makeNWSRequest<T>(url: string, retryCount = 0): Promise<T> {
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
      // 网络错误或已处理的 API 错误
      throw new Error(`Request failed: ${error.message}`);
    }
    throw new Error("Unknown request error");
  }
}

// ============ 格式化函数 ============

export function formatAlert(feature: NWSAlertFeature): string {
  const props = feature.properties;
  return [
    `Event: ${props.event}`,
    `Area: ${props.areaDesc}`,
    `Severity: ${props.severity}`,
    `Status: ${props.status}`,
    `Headline: ${props.headline}`,
    `Description: ${props.description}`,
    props.instruction ? `Instructions: ${props.instruction}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export function formatForecastPeriod(period: NWSForecastPeriod): string {
  return [
    `${period.name}:`,
    `  Temperature: ${period.temperature}°${period.temperatureUnit}`,
    `  Wind: ${period.windSpeed} ${period.windDirection}`,
    `  ${period.shortForecast}`,
    `  ${period.detailedForecast}`,
  ].join("\n");
}

// ============ 服务器初始化 ============

const server = new McpServer({
  name: "weather",
  version: "1.0.0",
});

// ============ 工具注册 ============

// get-alerts 工具
server.registerTool(
  "get-alerts",
  {
    description: "根据州代码获取当前的天气警报",
    inputSchema: {
      state: z.string().length(2).describe("两位州代码 (如 'CA', 'TX')"),
    },
  },
  async ({ state }) => {
    try {
      const upperState = state.toUpperCase();
      const url = `${NWS_API_BASE}/alerts/active?area=${upperState}`;
      const data = await makeNWSRequest<NWSAlertsResponse>(url);

      if (!data.features || data.features.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: `No active alerts for ${upperState}`,
            },
          ],
        };
      }

      const alertsText = data.features.map(formatAlert).join("\n\n---\n\n");

      return {
        content: [
          {
            type: "text",
            text: `Active alerts for ${upperState}:\n\n${alertsText}`,
          },
        ],
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      return {
        content: [
          {
            type: "text",
            text: `Failed to get alerts: ${errorMessage}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// get-forecast 工具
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
    try {
      // 第一步：获取 points metadata
      const pointsUrl = `${NWS_API_BASE}/points/${latitude},${longitude}`;
      const pointsData = await makeNWSRequest<NWSPointsResponse>(pointsUrl);

      // 第二步：从 metadata 中提取 forecast URL 并获取预报数据
      const forecastUrl = pointsData.properties.forecast;
      const forecastData = await makeNWSRequest<NWSForecastResponse>(forecastUrl);

      if (!forecastData.properties.periods || forecastData.properties.periods.length === 0) {
        return {
          content: [
            {
              type: "text",
              text: `No forecast data available for coordinates (${latitude}, ${longitude})`,
            },
          ],
        };
      }

      const forecastText = forecastData.properties.periods.map(formatForecastPeriod).join("\n\n");

      return {
        content: [
          {
            type: "text",
            text: `Weather forecast for (${latitude}, ${longitude}):\n\n${forecastText}`,
          },
        ],
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      return {
        content: [
          {
            type: "text",
            text: `Failed to get forecast: ${errorMessage}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ============ 启动服务器 ============

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error("Server error:", error);
    process.exit(1);
  });
}
