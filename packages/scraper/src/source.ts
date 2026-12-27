import {
  type GameConfig,
  type IngestPayload,
  type TrendHistoryItem,
  type TrendHistoryResponse,
} from '@lottery/core';

const API_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
  device: '1',
};

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export const DEFAULT_SOURCE_BASE_URLS =
  'https://tp2api.hfp7f9.com:10151,https://tp2api-cf.17nohb.com:2083';

export interface ParsedSourceEntry {
  token: string;
  baseUrls: string[];
}

export function parseSourceBaseUrls(raw: string): string[] {
  return raw
    .split(/[|,]/g)
    .map((url) => url.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function parseSourceEntryUrl(entryUrl: string): ParsedSourceEntry {
  let url: URL;
  try {
    url = new URL(entryUrl.trim());
  } catch {
    throw new Error('SOURCE_ENTRY_URL must be a valid URL');
  }

  const token = url.searchParams.get('token')?.trim();
  if (!token) {
    throw new Error('SOURCE_ENTRY_URL is missing required query parameter: token');
  }

  const apiParam = url.searchParams.get('api')?.trim();
  if (!apiParam) {
    return { token, baseUrls: [] };
  }

  const decoded = Buffer.from(apiParam, 'base64').toString('utf8');
  const baseUrls = parseSourceBaseUrls(decoded).filter((candidate) =>
    /^https?:\/\//i.test(candidate)
  );
  if (baseUrls.length === 0) {
    throw new Error(
      'SOURCE_ENTRY_URL has invalid base64 api parameter (no http/https URLs found)'
    );
  }

  return { token, baseUrls };
}

export function resolveSourceConfig(
  env: Record<string, string | undefined>
): { sourceBaseUrl: string; sourceToken: string } {
  const entryUrl = env.SOURCE_ENTRY_URL?.trim();
  if (entryUrl) {
    const parsed = parseSourceEntryUrl(entryUrl);
    const sourceToken = env.SOURCE_TOKEN?.trim() || parsed.token;
    const sourceBaseUrl =
      env.SOURCE_BASE_URL?.trim() ||
      (parsed.baseUrls.length > 0
        ? parsed.baseUrls.join(',')
        : DEFAULT_SOURCE_BASE_URLS);
    return { sourceBaseUrl, sourceToken };
  }

  const sourceToken = env.SOURCE_TOKEN?.trim();
  if (!sourceToken) {
    throw new Error('SOURCE_ENTRY_URL or SOURCE_TOKEN is required');
  }

  return {
    sourceBaseUrl: env.SOURCE_BASE_URL?.trim() || DEFAULT_SOURCE_BASE_URLS,
    sourceToken,
  };
}

export function deriveDrawTime(
  issue: string,
  saleStartTime: string | null | undefined,
  intervalMinutes: number
): string {
  const match = issue.trim().match(/^(\d{4})(\d{2})(\d{2})-(\d+)$/);
  if (match && intervalMinutes > 0) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const seq = Number(match[4]);

    if (seq > 0) {
      const utcMs =
        Date.UTC(year, month - 1, day, 0, 0, 0) + seq * intervalMinutes * 60_000;
      const d = new Date(utcMs);
      const yyyy = String(d.getUTCFullYear()).padStart(4, '0');
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mi = String(d.getUTCMinutes()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}T${hh}:${mi}:00`;
    }
  }

  const datePart = saleStartTime?.trim();
  if (datePart && /^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    return `${datePart}T00:00:00`;
  }
  return new Date().toISOString().slice(0, 19);
}

export function parseDrawNumbers(code: string | null | undefined): number[] {
  if (!code) return [];
  return code
    .trim()
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((part) => Number(part));
}

export function buildIngestPayload(
  game: GameConfig,
  items: TrendHistoryItem[]
): IngestPayload {
  return {
    game_id: game.id,
    draws: items.map((item) => ({
      period_id: item.issue.trim(),
      draw_time: deriveDrawTime(
        item.issue,
        item.saleStartTime,
        game.intervalMinutes
      ),
      numbers: parseDrawNumbers(item.code),
      raw_data: item,
    })),
  };
}

export class SourceClient {
  private readonly baseUrls: string[];

  constructor(
    sourceBaseUrl: string,
    private readonly sourceToken: string,
    private readonly timeoutMs: number
  ) {
    this.baseUrls = parseSourceBaseUrls(sourceBaseUrl);
    if (this.baseUrls.length === 0) {
      throw new Error('SOURCE_BASE_URL must contain at least one valid URL');
    }
  }

  async fetchHistory(
    game: GameConfig,
    range: number
  ): Promise<TrendHistoryItem[]> {
    let lastError: unknown;

    for (const baseUrl of this.baseUrls) {
      try {
        return await this.fetchFromBaseUrl(baseUrl, game, range);
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new Error(String(lastError ?? 'Failed to fetch history'));
  }

  private async fetchFromBaseUrl(
    baseUrl: string,
    game: GameConfig,
    range: number
  ): Promise<TrendHistoryItem[]> {
    const url = `${baseUrl}/coron/trendGraph/chart/history?ticketId=${game.ticketId}&num=${range}`;
    const res = await fetchWithTimeout(
      url,
      {
        headers: {
          ...API_HEADERS,
          token: this.sourceToken,
        },
      },
      this.timeoutMs
    );

    if (!res.ok) {
      throw new Error(`chart/history returned ${res.status} from ${baseUrl}`);
    }

    const raw = (await res.json()) as TrendHistoryResponse;
    if (raw.code !== 0) {
      throw new Error(
        `chart/history error code=${raw.code} msg=${raw.msg} from ${baseUrl}`
      );
    }

    return Array.isArray(raw.data) ? raw.data : [];
  }
}
