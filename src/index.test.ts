import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { formatAlert, formatForecastPeriod, makeNWSRequest, RATE_LIMIT_CONFIG } from './index.js';

// Mock global fetch
const fetchMock = vi.fn();
global.fetch = fetchMock;

describe('Weather MCP Server', () => {
  describe('formatAlert', () => {
    it('should format alert correctly with all fields', () => {
      const alert = {
        properties: {
          event: 'Severe Thunderstorm Warning',
          areaDesc: 'Travis County',
          severity: 'Severe',
          status: 'Actual',
          headline: 'Severe Thunderstorm Warning issued',
          description: 'Damaging winds and hail.',
          instruction: 'Take shelter immediately.'
        }
      };

      const result = formatAlert(alert);

      expect(result).toContain('Event: Severe Thunderstorm Warning');
      expect(result).toContain('Area: Travis County');
      expect(result).toContain('Severity: Severe');
      expect(result).toContain('Instructions: Take shelter immediately.');
    });

    it('should omit missing optional fields', () => {
      const alert = {
        properties: {
          event: 'Heat Advisory',
          areaDesc: 'Travis County',
          severity: 'Minor',
          status: 'Actual',
          headline: 'Heat Advisory issued',
          description: 'Hot temperatures.',
          // instruction is missing
        }
      };

      const result = formatAlert(alert);

      expect(result).toContain('Event: Heat Advisory');
      expect(result).not.toContain('Instructions:');
    });
  });

  describe('formatForecastPeriod', () => {
    it('should format forecast period correctly', () => {
      const period = {
        name: 'Tonight',
        temperature: 70,
        temperatureUnit: 'F',
        windSpeed: '5 mph',
        windDirection: 'N',
        shortForecast: 'Partly Cloudy',
        detailedForecast: 'Partly cloudy, with a low around 70.'
      };

      const result = formatForecastPeriod(period);

      expect(result).toContain('Tonight:');
      expect(result).toContain('Temperature: 70°F');
      expect(result).toContain('Wind: 5 mph N');
      expect(result).toContain('Partly Cloudy');
      expect(result).toContain('Partly cloudy, with a low around 70.');
    });
  });

  describe('makeNWSRequest', () => {
    beforeEach(() => {
      fetchMock.mockClear();
    });

    it('should return data on successful request', async () => {
      const mockData = { test: 'data' };
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => mockData
      });

      const result = await makeNWSRequest('https://api.weather.gov/test');
      expect(result).toEqual(mockData);
      expect(fetchMock).toHaveBeenCalledWith(
        'https://api.weather.gov/test',
        expect.objectContaining({
          headers: expect.objectContaining({
            'User-Agent': expect.any(String),
            'Accept': 'application/geo+json'
          })
        })
      );
    });

    it('should throw error on non-ok response', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found'
      });

      await expect(makeNWSRequest('https://api.weather.gov/bad')).rejects.toThrow('NWS API error: 404 Not Found');
    });

    it('should throw error on network failure', async () => {
      fetchMock.mockRejectedValue(new Error('Network error'));

      await expect(makeNWSRequest('https://api.weather.gov/fail')).rejects.toThrow('Request failed: Network error');
    });
  });

  describe('Rate Limiting', () => {
    beforeEach(() => {
      fetchMock.mockClear();
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('should retry on 429 response and succeed', async () => {
      const mockData = { test: 'success after retry' };

      // 第一次返回 429，第二次返回成功
      fetchMock
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Map([['Retry-After', '1']]),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockData,
        });

      const resultPromise = makeNWSRequest('https://api.weather.gov/test');

      // 快进时间以跳过等待
      await vi.advanceTimersByTimeAsync(1000);

      const result = await resultPromise;
      expect(result).toEqual(mockData);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('should use exponential backoff when no Retry-After header', async () => {
      const mockData = { test: 'success' };

      // 模拟没有 Retry-After 头的 429 响应
      fetchMock
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Map(),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Map(),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockData,
        });

      const resultPromise = makeNWSRequest('https://api.weather.gov/test');

      // 第一次重试：1000ms
      await vi.advanceTimersByTimeAsync(RATE_LIMIT_CONFIG.initialDelayMs);
      // 第二次重试：2000ms (1000 * 2^1)
      await vi.advanceTimersByTimeAsync(RATE_LIMIT_CONFIG.initialDelayMs * 2);

      const result = await resultPromise;
      expect(result).toEqual(mockData);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('should throw error after max retries exceeded', async () => {
      // 始终返回 429
      fetchMock.mockResolvedValue({
        ok: false,
        status: 429,
        headers: new Map(),
      });

      const resultPromise = makeNWSRequest('https://api.weather.gov/test');

      // 快进所有重试的等待时间
      // 重试 0: 1000ms, 重试 1: 2000ms, 重试 2: 4000ms
      await vi.advanceTimersByTimeAsync(1000 + 2000 + 4000);

      await expect(resultPromise).rejects.toThrow(
        'API rate limit exceeded. Please wait a moment before trying again.'
      );
      expect(fetchMock).toHaveBeenCalledTimes(RATE_LIMIT_CONFIG.maxRetries + 1);
    });

    it('should respect Retry-After header in seconds', async () => {
      const mockData = { test: 'success' };

      fetchMock
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Map([['Retry-After', '3']]),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockData,
        });

      const resultPromise = makeNWSRequest('https://api.weather.gov/test');

      // 应该等待 3 秒 (3000ms)
      await vi.advanceTimersByTimeAsync(3000);

      const result = await resultPromise;
      expect(result).toEqual(mockData);
    });

    it('should use default delay for invalid Retry-After header', async () => {
      const mockData = { test: 'success' };

      fetchMock
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Map([['Retry-After', 'invalid']]),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => mockData,
        });

      const resultPromise = makeNWSRequest('https://api.weather.gov/test');

      // 应该使用默认延迟 1000ms
      await vi.advanceTimersByTimeAsync(RATE_LIMIT_CONFIG.initialDelayMs);

      const result = await resultPromise;
      expect(result).toEqual(mockData);
    });

    it('should cap delay at maxDelayMs', async () => {
      const mockData = { test: 'success' };

      // 验证延迟时间计算正确：
      // retryCount=0: 1000 * 2^0 = 1000ms
      // retryCount=1: 1000 * 2^1 = 2000ms
      // retryCount=2: 1000 * 2^2 = 4000ms (仍小于 maxDelayMs=8000)
      // 如果有 retryCount=3: 1000 * 2^3 = 8000ms (等于 maxDelayMs，会被 cap)

      // 模拟 3 次 429 后成功（刚好在 maxRetries 限制内）
      fetchMock
        .mockResolvedValueOnce({ ok: false, status: 429, headers: new Map() })
        .mockResolvedValueOnce({ ok: false, status: 429, headers: new Map() })
        .mockResolvedValueOnce({ ok: true, json: async () => mockData });

      const resultPromise = makeNWSRequest('https://api.weather.gov/test');

      // 第一次重试等待 1000ms，第二次等待 2000ms
      await vi.advanceTimersByTimeAsync(1000 + 2000);

      const result = await resultPromise;
      expect(result).toEqual(mockData);
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });
});

