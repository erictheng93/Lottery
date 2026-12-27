export interface GameConfig {
  id: string;
  ticketId: number;
  name: string;
  numCount: number;
  intervalMinutes: number;
}

export const GAMES: GameConfig[] = [
  { id: 'tw539_1m', ticketId: 331, name: '539 1分彩', numCount: 5, intervalMinutes: 1 },
  { id: 'lhc_1m', ticketId: 12, name: '極速六合彩', numCount: 7, intervalMinutes: 1 },
  { id: 'lhc_5m', ticketId: 59, name: '六合五分彩', numCount: 7, intervalMinutes: 5 },
];

export const DEFAULT_GAME_ID = 'tw539_1m';

export function findGame(gameId: string): GameConfig | undefined {
  return GAMES.find((game) => game.id === gameId);
}
