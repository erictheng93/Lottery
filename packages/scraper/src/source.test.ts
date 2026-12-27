import { describe, expect, test } from 'bun:test';
import type { GameConfig, TrendHistoryItem } from '@lottery/core';
import {
  buildIngestPayload,
  DEFAULT_SOURCE_BASE_URLS,
  deriveDrawTime,
  parseDrawNumbers,
  parseSourceBaseUrls,
  parseSourceEntryUrl,
  resolveSourceConfig,
} from './source';

describe('parseSourceBaseUrls', () => {
  test('splits comma and pipe separated URLs and strips trailing slashes', () => {
    expect(
      parseSourceBaseUrls(
        'https://a.example:10151/ | https://b.example:2083///, '
      )
    ).toEqual(['https://a.example:10151', 'https://b.example:2083']);
  });
});

describe('parseSourceEntryUrl', () => {
  test('extracts token and decodes base64 api hosts from full H5 URL', () => {
    const apiBase64 = Buffer.from(
      'https://api1.example:10151|https://api2.example:2083'
    ).toString('base64');
    const url = `https://h5.example:11750/?token=abc123&&mcHideSize=0&api=${apiBase64}&colorTheme=#/trend/12/LHC/kaijianghaoma/noNeed`;

    expect(parseSourceEntryUrl(url)).toEqual({
      token: 'abc123',
      baseUrls: ['https://api1.example:10151', 'https://api2.example:2083'],
    });
  });

  test('returns empty baseUrls when api param is absent', () => {
    expect(parseSourceEntryUrl('https://h5.example/?token=only-token')).toEqual({
      token: 'only-token',
      baseUrls: [],
    });
  });

  test('throws on invalid URL, missing token, or invalid api base64', () => {
    expect(() => parseSourceEntryUrl('not-a-url')).toThrow(
      'SOURCE_ENTRY_URL must be a valid URL'
    );
    expect(() => parseSourceEntryUrl('https://h5.example/?foo=bar')).toThrow(
      'missing required query parameter: token'
    );
    expect(() =>
      parseSourceEntryUrl('https://h5.example/?token=abc&api=bm90LWEtdXJs')
    ).toThrow('invalid base64 api parameter');
  });
});

describe('resolveSourceConfig', () => {
  test('uses SOURCE_ENTRY_URL when provided and falls back to defaults if api is omitted', () => {
    const apiBase64 = Buffer.from('https://custom.example:8443').toString(
      'base64'
    );
    expect(
      resolveSourceConfig({
        SOURCE_ENTRY_URL: `https://h5.example/?token=tok1&api=${apiBase64}`,
      })
    ).toEqual({
      sourceBaseUrl: 'https://custom.example:8443',
      sourceToken: 'tok1',
    });

    expect(
      resolveSourceConfig({
        SOURCE_ENTRY_URL: 'https://h5.example/?token=tok2',
      })
    ).toEqual({
      sourceBaseUrl: DEFAULT_SOURCE_BASE_URLS,
      sourceToken: 'tok2',
    });
  });

  test('supports explicit SOURCE_TOKEN without SOURCE_ENTRY_URL and throws when both missing', () => {
    expect(resolveSourceConfig({ SOURCE_TOKEN: 'manual-tok' })).toEqual({
      sourceBaseUrl: DEFAULT_SOURCE_BASE_URLS,
      sourceToken: 'manual-tok',
    });
    expect(() => resolveSourceConfig({})).toThrow(
      'SOURCE_ENTRY_URL or SOURCE_TOKEN is required'
    );
  });
});

describe('deriveDrawTime', () => {
  test('derives exact draw time from issue sequence and intervalMinutes', () => {
    expect(deriveDrawTime('20261227-1426', '2026-12-27', 1)).toBe(
      '2026-12-27T23:46:00'
    );
    expect(deriveDrawTime('20261227-285', '2026-12-27', 5)).toBe(
      '2026-12-27T23:45:00'
    );
    expect(deriveDrawTime('20261227-1440', '2026-12-27', 1)).toBe(
      '2026-12-28T00:00:00'
    );
  });

  test('falls back to saleStartTime when issue format is unexpected', () => {
    expect(deriveDrawTime('custom-issue', '2026-12-27', 1)).toBe(
      '2026-12-27T00:00:00'
    );
  });
});

describe('parseDrawNumbers', () => {
  test('parses comma- or space-separated numbers', () => {
    expect(parseDrawNumbers('34,08,39,33,23')).toEqual([34, 8, 39, 33, 23]);
    expect(parseDrawNumbers('40 14 37 33 27 34 31')).toEqual([
      40, 14, 37, 33, 27, 34, 31,
    ]);
    expect(parseDrawNumbers('')).toEqual([]);
  });
});

describe('buildIngestPayload', () => {
  test('converts trend history items into normalized ingest draws', () => {
    const game: GameConfig = {
      id: 'tw539_1m',
      ticketId: 331,
      name: '539 1分彩',
      numCount: 5,
      intervalMinutes: 1,
    };
    const items: TrendHistoryItem[] = [
      {
        issue: '20261227-1426',
        code: '34,08,39,33,23',
        codeStyle: null,
        saleStartTime: '2026-12-27',
      },
    ];

    expect(buildIngestPayload(game, items)).toEqual({
      game_id: 'tw539_1m',
      draws: [
        {
          period_id: '20261227-1426',
          draw_time: '2026-12-27T23:46:00',
          numbers: [34, 8, 39, 33, 23],
          raw_data: items[0],
        },
      ],
    });
  });
});
