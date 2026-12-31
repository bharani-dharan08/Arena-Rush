import { and, desc, eq, or } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './index.ts';
import {
  cosmetics,
  friendships,
  matchPlayers,
  matchRecords,
  playerAchievements,
  playerInventory,
  playerProgression,
  playerRatings,
  playerStats,
  profiles,
} from './schema.ts';
import { ACHIEVEMENTS, COSMETICS_CATALOG, getFighterById } from '../shared/catalog.ts';
import {
  calculateElo,
  calculateMatchRewards,
  levelFromXp,
  normalizeUsername,
  validateUsername,
} from '../shared/progression.ts';
import type { FighterId, RoomMode } from '../shared/protocol.ts';

let catalogSeeded = false;

export async function ensureCosmeticsCatalogSeeded(): Promise<void> {
  if (catalogSeeded || !isDatabaseConfigured()) return;
  try {
    for (const item of COSMETICS_CATALOG) {
      await db
        .insert(cosmetics)
        .values({
          id: item.id,
          name: item.name,
          category: item.category,
          rarity: item.rarity,
          assetKey: item.assetKey,
          price: item.price,
          isAvailable: true,
        })
        .onConflictDoNothing({ target: cosmetics.id });
    }
    catalogSeeded = true;
  } catch (error) {
    console.error('Failed to seed cosmetics catalog:', error);
    throw new Error('Unable to initialize cosmetic catalog.', { cause: error });
  }
}

export interface FullPlayerProfile {
  id: number;
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  selectedFighter: FighterId;
  selectedGlove: string;
  createdAt: Date;
  stats: {
    matchesPlayed: number;
    wins: number;
    losses: number;
    draws: number;
    totalKnockouts: number;
    currentStreak: number;
    bestStreak: number;
  };
  progression: {
    xp: number;
    level: number;
    currency: number;
  };
  rating: {
    rating: number;
    gamesRated: number;
    season: string;
  };
  inventory: { cosmeticId: string; isEquipped: boolean; unlockedAt: Date }[];
  achievements: { achievementKey: string; unlockedAt: Date }[];
}

export async function getOrCreateProfile(params: {
  uid: string;
  email: string;
  displayName?: string | null;
  avatarUrl?: string | null;
}): Promise<FullPlayerProfile> {
  try {
    await ensureCosmeticsCatalogSeeded();
    const existing = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, params.uid))
      .limit(1);

    let profileRow = existing[0];

    if (!profileRow) {
      const baseName =
        params.displayName?.trim() ||
        params.email.split('@')[0] ||
        'Contender';
      const safeDisplayName = baseName.slice(0, 24);
      const baseUsername = normalizeUsername(
        `${baseName}_${params.uid.slice(0, 5)}`,
      );

      const inserted = await db
        .insert(profiles)
        .values({
          uid: params.uid,
          email: params.email,
          username: baseUsername,
          displayName: safeDisplayName,
          avatarUrl: params.avatarUrl ?? null,
          selectedFighter: 'vanguard',
          selectedGlove: 'obsidian_pro',
        })
        .onConflictDoUpdate({
          target: profiles.uid,
          set: {
            email: params.email,
            updatedAt: new Date(),
          },
        })
        .returning();

      profileRow = inserted[0];

      await Promise.all([
        db
          .insert(playerStats)
          .values({ userId: profileRow.id })
          .onConflictDoNothing({ target: playerStats.userId }),
        db
          .insert(playerProgression)
          .values({ userId: profileRow.id, xp: 0, level: 1, currency: 250 })
          .onConflictDoNothing({ target: playerProgression.userId }),
        db
          .insert(playerRatings)
          .values({ userId: profileRow.id, rating: 1000, gamesRated: 0, season: 'S1' })
          .onConflictDoNothing({ target: playerRatings.userId }),
        db
          .insert(playerInventory)
          .values({
            userId: profileRow.id,
            cosmeticId: 'obsidian_pro',
            isEquipped: true,
          })
          .onConflictDoNothing(),
      ]);
    }

    return await getFullProfileByUserId(profileRow.id);
  } catch (error) {
    console.error('Database profile upsert failed:', error);
    throw new Error('Unable to load player profile. Please try again later.', {
      cause: error,
    });
  }
}

export async function getFullProfileByUserId(userId: number): Promise<FullPlayerProfile> {
  try {
    const [profileRows, statsRows, progRows, ratingRows, invRows, achRows] =
      await Promise.all([
        db.select().from(profiles).where(eq(profiles.id, userId)).limit(1),
        db.select().from(playerStats).where(eq(playerStats.userId, userId)).limit(1),
        db
          .select()
          .from(playerProgression)
          .where(eq(playerProgression.userId, userId))
          .limit(1),
        db
          .select()
          .from(playerRatings)
          .where(eq(playerRatings.userId, userId))
          .limit(1),
        db
          .select()
          .from(playerInventory)
          .where(eq(playerInventory.userId, userId)),
        db
          .select()
          .from(playerAchievements)
          .where(eq(playerAchievements.userId, userId)),
      ]);

    const p = profileRows[0];
    if (!p) {
      throw new Error('Profile not found.');
    }

    const stats = statsRows[0] ?? {
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      totalKnockouts: 0,
      currentStreak: 0,
      bestStreak: 0,
    };
    const prog = progRows[0] ?? { xp: 0, level: 1, currency: 250 };
    const rating = ratingRows[0] ?? { rating: 1000, gamesRated: 0, season: 'S1' };

    return {
      id: p.id,
      uid: p.uid,
      username: p.username,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl,
      selectedFighter: getFighterById(p.selectedFighter).id,
      selectedGlove: p.selectedGlove,
      createdAt: p.createdAt,
      stats: {
        matchesPlayed: stats.matchesPlayed,
        wins: stats.wins,
        losses: stats.losses,
        draws: stats.draws,
        totalKnockouts: stats.totalKnockouts,
        currentStreak: stats.currentStreak,
        bestStreak: stats.bestStreak,
      },
      progression: {
        xp: prog.xp,
        level: prog.level,
        currency: prog.currency,
      },
      rating: {
        rating: rating.rating,
        gamesRated: rating.gamesRated,
        season: rating.season,
      },
      inventory: invRows.map((i) => ({
        cosmeticId: i.cosmeticId,
        isEquipped: i.isEquipped,
        unlockedAt: i.unlockedAt,
      })),
      achievements: achRows.map((a) => ({
        achievementKey: a.achievementKey,
        unlockedAt: a.unlockedAt,
      })),
    };
  } catch (error) {
    console.error('Failed to read player profile:', error);
    throw new Error('Unable to retrieve player profile.', { cause: error });
  }
}

export async function updateOwnProfile(
  uid: string,
  updates: {
    username?: string;
    displayName?: string;
    selectedFighter?: FighterId;
    selectedGlove?: string;
  },
): Promise<FullPlayerProfile> {
  try {
    const existing = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, uid))
      .limit(1);
    const current = existing[0];
    if (!current) {
      throw new Error('Profile not found.');
    }

    const patch: Partial<typeof profiles.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (typeof updates.displayName === 'string') {
      const cleanName = updates.displayName.trim().slice(0, 24);
      if (cleanName.length < 2) {
        throw new Error('Display name must be at least 2 characters.');
      }
      patch.displayName = cleanName;
    }

    if (typeof updates.username === 'string') {
      const normalized = updates.username.trim().toLowerCase();
      const check = validateUsername(normalized);
      if (!check.valid) {
        throw new Error(check.reason ?? 'Invalid username.');
      }
      patch.username = normalized;
    }

    if (updates.selectedFighter) {
      patch.selectedFighter = getFighterById(updates.selectedFighter).id;
    }

    if (updates.selectedGlove) {
      const owns = await db
        .select()
        .from(playerInventory)
        .where(
          and(
            eq(playerInventory.userId, current.id),
            eq(playerInventory.cosmeticId, updates.selectedGlove),
          ),
        )
        .limit(1);
      if (owns.length === 0 && updates.selectedGlove !== 'obsidian_pro') {
        throw new Error('You must unlock this cosmetic before equipping it.');
      }
      patch.selectedGlove = updates.selectedGlove;
    }

    await db.update(profiles).set(patch).where(eq(profiles.id, current.id));
    return await getFullProfileByUserId(current.id);
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      (error.message.includes('Display name') ||
        error.message.includes('Username') ||
        error.message.includes('unlock'))
    ) {
      throw error;
    }
    const code = (error as { code?: string })?.code;
    if (code === '23505') {
      throw new Error('That username is already taken. Choose another handle.');
    }
    console.error('Failed to update profile:', error);
    throw new Error('Unable to update profile settings.', { cause: error });
  }
}

export async function unlockAndEquipCosmetic(
  uid: string,
  cosmeticId: string,
  action: 'unlock' | 'equip',
): Promise<FullPlayerProfile> {
  try {
    await ensureCosmeticsCatalogSeeded();
    const profileRows = await db
      .select()
      .from(profiles)
      .where(eq(profiles.uid, uid))
      .limit(1);
    const profile = profileRows[0];
    if (!profile) throw new Error('Profile not found.');

    const itemRows = await db
      .select()
      .from(cosmetics)
      .where(eq(cosmetics.id, cosmeticId))
      .limit(1);
    const item = itemRows[0];
    if (!item || !item.isAvailable) {
      throw new Error('Cosmetic item is unavailable.');
    }

    await db.transaction(async (tx) => {
      const existingInv = await tx
        .select()
        .from(playerInventory)
        .where(
          and(
            eq(playerInventory.userId, profile.id),
            eq(playerInventory.cosmeticId, cosmeticId),
          ),
        )
        .limit(1);

      if (action === 'unlock') {
        if (existingInv.length === 0) {
          const progRows = await tx
            .select()
            .from(playerProgression)
            .where(eq(playerProgression.userId, profile.id))
            .limit(1);
          const prog = progRows[0];
          if (!prog || prog.currency < item.price) {
            throw new Error('Insufficient Arena Credits to unlock this cosmetic.');
          }
          await tx
            .update(playerProgression)
            .set({
              currency: prog.currency - item.price,
              updatedAt: new Date(),
            })
            .where(eq(playerProgression.userId, profile.id));

          await tx.insert(playerInventory).values({
            userId: profile.id,
            cosmeticId: item.id,
            isEquipped: true,
          });
        }
      } else if (existingInv.length === 0 && item.price > 0) {
        throw new Error('Unlock this cosmetic before equipping it.');
      } else if (existingInv.length === 0) {
        await tx.insert(playerInventory).values({
          userId: profile.id,
          cosmeticId: item.id,
          isEquipped: true,
        });
      }

      // Equip selected glove
      await tx
        .update(playerInventory)
        .set({ isEquipped: false })
        .where(eq(playerInventory.userId, profile.id));

      await tx
        .update(playerInventory)
        .set({ isEquipped: true })
        .where(
          and(
            eq(playerInventory.userId, profile.id),
            eq(playerInventory.cosmeticId, item.id),
          ),
        );

      await tx
        .update(profiles)
        .set({ selectedGlove: item.id, updatedAt: new Date() })
        .where(eq(profiles.id, profile.id));
    });

    return await getFullProfileByUserId(profile.id);
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      (error.message.includes('Insufficient') ||
        error.message.includes('Unlock') ||
        error.message.includes('unavailable'))
    ) {
      throw error;
    }
    console.error('Cosmetic operation failed:', error);
    throw new Error('Unable to update cosmetic inventory.', { cause: error });
  }
}

export interface LeaderboardEntry {
  rank: number;
  username: string;
  displayName: string;
  selectedFighter: string;
  rating: number;
  wins: number;
  losses: number;
  draws: number;
  totalKnockouts: number;
  bestStreak: number;
  level: number;
}

export async function getPublicLeaderboard(
  season = 'S1',
  limit = 25,
): Promise<LeaderboardEntry[]> {
  try {
    const rows = await db
      .select({
        username: profiles.username,
        displayName: profiles.displayName,
        selectedFighter: profiles.selectedFighter,
        rating: playerRatings.rating,
        wins: playerStats.wins,
        losses: playerStats.losses,
        draws: playerStats.draws,
        totalKnockouts: playerStats.totalKnockouts,
        bestStreak: playerStats.bestStreak,
        level: playerProgression.level,
      })
      .from(playerRatings)
      .innerJoin(profiles, eq(playerRatings.userId, profiles.id))
      .innerJoin(playerStats, eq(playerStats.userId, profiles.id))
      .innerJoin(playerProgression, eq(playerProgression.userId, profiles.id))
      .where(eq(playerRatings.season, season))
      .orderBy(desc(playerRatings.rating), desc(playerStats.wins))
      .limit(limit);

    return rows.map((row, index) => ({
      rank: index + 1,
      ...row,
    }));
  } catch (error) {
    console.error('Failed to query leaderboard:', error);
    throw new Error('Unable to load rankings right now.', { cause: error });
  }
}

export async function getPlayerMatchHistory(uid: string, limit = 15) {
  try {
    const profileRows = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.uid, uid))
      .limit(1);
    const p = profileRows[0];
    if (!p) return [];

    const rows = await db
      .select({
        matchId: matchRecords.id,
        mode: matchRecords.mode,
        result: matchPlayers.result,
        winReason: matchRecords.result,
        fighterId: matchPlayers.fighterId,
        damageDealt: matchPlayers.damageDealt,
        knockdowns: matchPlayers.knockdowns,
        ratingBefore: matchPlayers.ratingBefore,
        ratingAfter: matchPlayers.ratingAfter,
        durationMs: matchRecords.durationMs,
        endedAt: matchRecords.endedAt,
      })
      .from(matchPlayers)
      .innerJoin(matchRecords, eq(matchPlayers.matchId, matchRecords.id))
      .where(eq(matchPlayers.userId, p.id))
      .orderBy(desc(matchRecords.endedAt))
      .limit(limit);

    return rows;
  } catch (error) {
    console.error('Failed to load match history:', error);
    throw new Error('Unable to load match history.', { cause: error });
  }
}

export async function listFriends(uid: string) {
  try {
    const meRows = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.uid, uid))
      .limit(1);
    const me = meRows[0];
    if (!me) return [];

    const rels = await db
      .select()
      .from(friendships)
      .where(
        or(eq(friendships.requesterId, me.id), eq(friendships.addresseeId, me.id)),
      )
      .orderBy(desc(friendships.updatedAt));

    const results = [];
    for (const rel of rels) {
      const otherId = rel.requesterId === me.id ? rel.addresseeId : rel.requesterId;
      const otherRows = await db
        .select({
          username: profiles.username,
          displayName: profiles.displayName,
          rating: playerRatings.rating,
        })
        .from(profiles)
        .leftJoin(playerRatings, eq(playerRatings.userId, profiles.id))
        .where(eq(profiles.id, otherId))
        .limit(1);
      if (otherRows[0]) {
        results.push({
          id: rel.id,
          username: otherRows[0].username,
          displayName: otherRows[0].displayName,
          rating: otherRows[0].rating ?? 1000,
          status: rel.status,
          direction: rel.requesterId === me.id ? 'outgoing' : 'incoming',
        });
      }
    }
    return results;
  } catch (error) {
    console.error('Failed to load friends:', error);
    throw new Error('Unable to load friends list.', { cause: error });
  }
}

export async function sendFriendRequest(uid: string, targetUsername: string) {
  try {
    const cleanTarget = targetUsername.trim().toLowerCase();
    const [meRows, targetRows] = await Promise.all([
      db.select().from(profiles).where(eq(profiles.uid, uid)).limit(1),
      db.select().from(profiles).where(eq(profiles.username, cleanTarget)).limit(1),
    ]);
    const me = meRows[0];
    const target = targetRows[0];
    if (!me) throw new Error('Profile not found.');
    if (!target) throw new Error(`No boxer found with username "${cleanTarget}".`);
    if (me.id === target.id) throw new Error('You cannot add yourself as a friend.');

    const existing = await db
      .select()
      .from(friendships)
      .where(
        or(
          and(
            eq(friendships.requesterId, me.id),
            eq(friendships.addresseeId, target.id),
          ),
          and(
            eq(friendships.requesterId, target.id),
            eq(friendships.addresseeId, me.id),
          ),
        ),
      )
      .limit(1);

    if (existing[0]) {
      if (existing[0].status === 'accepted') {
        throw new Error('You are already friends with this player.');
      }
      if (existing[0].addresseeId === me.id) {
        await db
          .update(friendships)
          .set({ status: 'accepted', updatedAt: new Date() })
          .where(eq(friendships.id, existing[0].id));
        return { status: 'accepted' };
      }
      throw new Error('Friend request already pending.');
    }

    await db.insert(friendships).values({
      requesterId: me.id,
      addresseeId: target.id,
      status: 'pending',
    });
    return { status: 'pending' };
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      (error.message.includes('boxer') ||
        error.message.includes('yourself') ||
        error.message.includes('friends') ||
        error.message.includes('pending'))
    ) {
      throw error;
    }
    console.error('Friend request failed:', error);
    throw new Error('Unable to send friend request.', { cause: error });
  }
}

export async function respondFriendRequest(
  uid: string,
  friendshipId: number,
  accept: boolean,
) {
  try {
    const meRows = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(eq(profiles.uid, uid))
      .limit(1);
    const me = meRows[0];
    if (!me) throw new Error('Profile not found.');

    const relRows = await db
      .select()
      .from(friendships)
      .where(eq(friendships.id, friendshipId))
      .limit(1);
    const rel = relRows[0];
    if (!rel || (rel.addresseeId !== me.id && rel.requesterId !== me.id)) {
      throw new Error('Friend request not found.');
    }

    if (accept && rel.addresseeId === me.id) {
      await db
        .update(friendships)
        .set({ status: 'accepted', updatedAt: new Date() })
        .where(eq(friendships.id, rel.id));
    } else {
      await db.delete(friendships).where(eq(friendships.id, rel.id));
    }
  } catch (error: unknown) {
    if (error instanceof Error && error.message.includes('not found')) {
      throw error;
    }
    console.error('Respond friend request failed:', error);
    throw new Error('Unable to update friend request.', { cause: error });
  }
}

export async function deleteOwnAccount(uid: string): Promise<void> {
  try {
    await db.delete(profiles).where(eq(profiles.uid, uid));
  } catch (error) {
    console.error('Account deletion failed:', error);
    throw new Error('Unable to delete account right now.', { cause: error });
  }
}

export interface FinalizeMatchInput {
  matchId: string;
  mode: RoomMode;
  startedAt: Date;
  endedAt: Date;
  winnerSlot: 1 | 2 | null;
  winReason: 'ko' | 'tko' | 'decision' | 'forfeit' | 'draw';
  durationMs: number;
  players: [
    {
      uid: string | null;
      fighterId: FighterId;
      damageDealt: number;
      knockdowns: number;
    },
    {
      uid: string | null;
      fighterId: FighterId;
      damageDealt: number;
      knockdowns: number;
    },
  ];
}

export interface FinalizedPlayerReward {
  ratingBefore: number;
  ratingAfter: number;
  xpEarned: number;
  currencyEarned: number;
}

export async function finalizeAuthoritativeMatch(
  input: FinalizeMatchInput,
): Promise<{
  persisted: boolean;
  rewards: [FinalizedPlayerReward | null, FinalizedPlayerReward | null];
}> {
  if (!isDatabaseConfigured()) {
    return { persisted: false, rewards: [null, null] };
  }

  const uid1 = input.players[0].uid;
  const uid2 = input.players[1].uid;
  if (!uid1 && !uid2) {
    return { persisted: false, rewards: [null, null] };
  }

  try {
    return await db.transaction(async (tx) => {
      // Idempotency guard: never reward the same matchId twice
      const existingMatch = await tx
        .select({ id: matchRecords.id })
        .from(matchRecords)
        .where(eq(matchRecords.id, input.matchId))
        .limit(1);

      if (existingMatch.length > 0) {
        return { persisted: true, rewards: [null, null] };
      }

      const p1Rows = uid1
        ? await tx.select().from(profiles).where(eq(profiles.uid, uid1)).limit(1)
        : [];
      const p2Rows = uid2
        ? await tx.select().from(profiles).where(eq(profiles.uid, uid2)).limit(1)
        : [];

      const prof1 = p1Rows[0] ?? null;
      const prof2 = p2Rows[0] ?? null;

      // Anti-collusion guard: same account cannot farm ranked Elo against itself
      const isSameAccount = Boolean(prof1 && prof2 && prof1.id === prof2.id);
      const isRankedEligible =
        input.mode === 'ranked' &&
        Boolean(prof1 && prof2) &&
        !isSameAccount &&
        input.winReason !== 'forfeit';

      const [r1Rows, r2Rows] = await Promise.all([
        prof1
          ? tx
              .select()
              .from(playerRatings)
              .where(eq(playerRatings.userId, prof1.id))
              .limit(1)
          : Promise.resolve([]),
        prof2
          ? tx
              .select()
              .from(playerRatings)
              .where(eq(playerRatings.userId, prof2.id))
              .limit(1)
          : Promise.resolve([]),
      ]);

      const rating1Before = r1Rows[0]?.rating ?? 1000;
      const games1 = r1Rows[0]?.gamesRated ?? 0;
      const rating2Before = r2Rows[0]?.rating ?? 1000;
      const games2 = r2Rows[0]?.gamesRated ?? 0;

      let rating1After = rating1Before;
      let rating2After = rating2Before;

      if (isRankedEligible) {
        const score1: 0 | 0.5 | 1 =
          input.winnerSlot === 1 ? 1 : input.winnerSlot === 2 ? 0 : 0.5;
        const elo = calculateElo(
          rating1Before,
          rating2Before,
          games1,
          games2,
          score1,
        );
        rating1After = elo.player1After;
        rating2After = elo.player2After;
      }

      const winnerUserId =
        input.winnerSlot === 1
          ? prof1?.id ?? null
          : input.winnerSlot === 2
            ? prof2?.id ?? null
            : null;

      await tx.insert(matchRecords).values({
        id: input.matchId,
        mode: input.mode,
        status: input.winReason === 'forfeit' ? 'forfeited' : 'completed',
        startedAt: input.startedAt,
        endedAt: input.endedAt,
        winnerUserId,
        result: input.winReason,
        durationMs: Math.max(0, Math.round(input.durationMs)),
        serverVersion: '1.0.0',
      });

      const rewards: [FinalizedPlayerReward | null, FinalizedPlayerReward | null] = [
        null,
        null,
      ];

      const entries = [
        {
          slot: 1 as const,
          prof: prof1,
          data: input.players[0],
          opponentKnockdowns: input.players[1].knockdowns,
          rBefore: rating1Before,
          rAfter: rating1After,
          gamesRated: games1,
        },
        {
          slot: 2 as const,
          prof: prof2,
          data: input.players[1],
          opponentKnockdowns: input.players[0].knockdowns,
          rBefore: rating2Before,
          rAfter: rating2After,
          gamesRated: games2,
        },
      ];

      for (const entry of entries) {
        if (!entry.prof) continue;
        if (isSameAccount && entry.slot === 2) continue;

        const playerResult: 'win' | 'loss' | 'draw' =
          input.winnerSlot === null
            ? 'draw'
            : input.winnerSlot === entry.slot
              ? 'win'
              : 'loss';

        await tx.insert(matchPlayers).values({
          matchId: input.matchId,
          userId: entry.prof.id,
          fighterSlot: entry.slot,
          fighterId: entry.data.fighterId,
          result: playerResult,
          damageDealt: Math.round(entry.data.damageDealt),
          knockdowns: entry.opponentKnockdowns,
          ratingBefore: entry.rBefore,
          ratingAfter: entry.rAfter,
        });

        // Update stats
        const stRows = await tx
          .select()
          .from(playerStats)
          .where(eq(playerStats.userId, entry.prof.id))
          .limit(1);
        const st = stRows[0] ?? {
          matchesPlayed: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          totalKnockouts: 0,
          currentStreak: 0,
          bestStreak: 0,
        };

        const isWin = playerResult === 'win';
        const isKoWin =
          isWin && (input.winReason === 'ko' || input.winReason === 'tko');
        const nextStreak = isWin ? st.currentStreak + 1 : 0;
        const nextBest = Math.max(st.bestStreak, nextStreak);
        const nextMatches = st.matchesPlayed + 1;

        await tx
          .update(playerStats)
          .set({
            matchesPlayed: nextMatches,
            wins: st.wins + (isWin ? 1 : 0),
            losses: st.losses + (playerResult === 'loss' ? 1 : 0),
            draws: st.draws + (playerResult === 'draw' ? 1 : 0),
            totalKnockouts: st.totalKnockouts + (isKoWin ? 1 : 0),
            currentStreak: nextStreak,
            bestStreak: nextBest,
            updatedAt: new Date(),
          })
          .where(eq(playerStats.userId, entry.prof.id));

        // Update rating if ranked eligible
        if (isRankedEligible) {
          await tx
            .update(playerRatings)
            .set({
              rating: entry.rAfter,
              gamesRated: entry.gamesRated + 1,
              updatedAt: new Date(),
            })
            .where(eq(playerRatings.userId, entry.prof.id));
        }

        // Compute deterministic XP & credits
        const reward = calculateMatchRewards({
          result: playerResult,
          knockdownsScored: entry.opponentKnockdowns,
          damageDealt: entry.data.damageDealt,
          isRanked: isRankedEligible,
          isForfeit: input.winReason === 'forfeit',
        });

        // Check and grant server-side achievements
        let bonusCredits = 0;
        const unlockedKeys: string[] = ['first_bout'];
        if (isKoWin) unlockedKeys.push('first_ko');
        if (nextStreak >= 3) unlockedKeys.push('streak_3');
        if (entry.data.damageDealt >= 140) unlockedKeys.push('counter_master');
        if (nextMatches >= 10) unlockedKeys.push('veteran_10');
        if (entry.rAfter >= 1100) unlockedKeys.push('champion_1100');

        for (const key of unlockedKeys) {
          const insertedAch = await tx
            .insert(playerAchievements)
            .values({ userId: entry.prof.id, achievementKey: key })
            .onConflictDoNothing()
            .returning();
          if (insertedAch.length > 0) {
            const def = ACHIEVEMENTS.find((a) => a.key === key);
            if (def) bonusCredits += def.rewardCurrency;
          }
        }

        const progRows = await tx
          .select()
          .from(playerProgression)
          .where(eq(playerProgression.userId, entry.prof.id))
          .limit(1);
        const prog = progRows[0] ?? { xp: 0, level: 1, currency: 250 };
        const nextXp = prog.xp + reward.xp;
        const nextLevel = levelFromXp(nextXp);
        const nextCurrency = prog.currency + reward.currency + bonusCredits;

        await tx
          .update(playerProgression)
          .set({
            xp: nextXp,
            level: nextLevel,
            currency: nextCurrency,
            updatedAt: new Date(),
          })
          .where(eq(playerProgression.userId, entry.prof.id));

        rewards[entry.slot - 1] = {
          ratingBefore: entry.rBefore,
          ratingAfter: entry.rAfter,
          xpEarned: reward.xp,
          currencyEarned: reward.currency + bonusCredits,
        };
      }

      return { persisted: true, rewards };
    });
  } catch (error) {
    console.error('Failed to finalize authoritative match in PostgreSQL:', error);
    return { persisted: false, rewards: [null, null] };
  }
}
