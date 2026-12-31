export interface EloOutcome {
  player1After: number;
  player2After: number;
  delta1: number;
  delta2: number;
}

export function calculateElo(
  rating1: number,
  rating2: number,
  gamesRated1: number,
  gamesRated2: number,
  score1: 0 | 0.5 | 1,
): EloOutcome {
  const expected1 = 1 / (1 + Math.pow(10, (rating2 - rating1) / 400));
  const expected2 = 1 - expected1;
  const k1 = gamesRated1 < 20 ? 32 : 24;
  const k2 = gamesRated2 < 20 ? 32 : 24;

  const score2 = 1 - score1;
  const rawDelta1 = Math.round(k1 * (score1 - expected1));
  const rawDelta2 = Math.round(k2 * (score2 - expected2));

  const player1After = Math.max(100, rating1 + rawDelta1);
  const player2After = Math.max(100, rating2 + rawDelta2);

  return {
    player1After,
    player2After,
    delta1: player1After - rating1,
    delta2: player2After - rating2,
  };
}

export function levelFromXp(xp: number): number {
  const safeXp = Math.max(0, Math.floor(xp));
  return Math.floor(Math.sqrt(safeXp / 120)) + 1;
}

export function xpForLevel(level: number): number {
  const l = Math.max(1, Math.floor(level));
  return (l - 1) * (l - 1) * 120;
}

export function calculateMatchRewards(params: {
  result: 'win' | 'loss' | 'draw';
  knockdownsScored: number;
  damageDealt: number;
  isRanked: boolean;
  isForfeit?: boolean;
}): { xp: number; currency: number } {
  if (params.isForfeit && params.result === 'loss') {
    return { xp: 0, currency: 0 };
  }
  const baseXp =
    params.result === 'win' ? 140 : params.result === 'draw' ? 85 : 55;
  const koBonus = Math.min(3, Math.max(0, params.knockdownsScored)) * 25;
  const dmgBonus = Math.min(60, Math.floor(Math.max(0, params.damageDealt) / 5));
  const rankedMult = params.isRanked ? 1.2 : 1.0;

  const xp = Math.round((baseXp + koBonus + dmgBonus) * rankedMult);
  const baseCurrency =
    params.result === 'win' ? 75 : params.result === 'draw' ? 40 : 25;
  const currency = Math.round((baseCurrency + koBonus * 0.5) * rankedMult);

  return { xp, currency };
}

export function normalizeUsername(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 20);
  return cleaned.length >= 3 ? cleaned : `boxer_${Math.floor(1000 + Math.random() * 9000)}`;
}

export function validateUsername(raw: string): { valid: boolean; reason?: string } {
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 20) {
    return { valid: false, reason: 'Username must be between 3 and 20 characters.' };
  }
  if (!/^[a-z0-9_]+$/.test(trimmed)) {
    return {
      valid: false,
      reason: 'Username may only contain lowercase letters, numbers, and underscores.',
    };
  }
  return { valid: true };
}
