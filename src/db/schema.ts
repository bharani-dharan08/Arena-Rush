import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull(),
    username: text('username').notNull().unique(),
    displayName: text('display_name').notNull(),
    avatarUrl: text('avatar_url'),
    selectedFighter: text('selected_fighter').notNull().default('vanguard'),
    selectedGlove: text('selected_glove').notNull().default('obsidian_pro'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('profiles_username_idx').on(table.username)],
);

export const playerStats = pgTable('player_stats', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  matchesPlayed: integer('matches_played').notNull().default(0),
  wins: integer('wins').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  draws: integer('draws').notNull().default(0),
  totalKnockouts: integer('total_knockouts').notNull().default(0),
  currentStreak: integer('current_streak').notNull().default(0),
  bestStreak: integer('best_streak').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const playerProgression = pgTable('player_progression', {
  userId: integer('user_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  xp: integer('xp').notNull().default(0),
  level: integer('level').notNull().default(1),
  currency: integer('currency').notNull().default(250),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const playerRatings = pgTable(
  'player_ratings',
  {
    userId: integer('user_id')
      .primaryKey()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    rating: integer('rating').notNull().default(1000),
    gamesRated: integer('games_rated').notNull().default(0),
    season: text('season').notNull().default('S1'),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('player_ratings_rank_idx').on(table.season, table.rating)],
);

export const matchRecords = pgTable(
  'match_records',
  {
    id: text('id').primaryKey(),
    mode: text('mode').notNull(),
    status: text('status').notNull().default('completed'),
    startedAt: timestamp('started_at').notNull(),
    endedAt: timestamp('ended_at').notNull(),
    winnerUserId: integer('winner_user_id').references(() => profiles.id, {
      onDelete: 'set null',
    }),
    result: text('result').notNull(),
    durationMs: integer('duration_ms').notNull(),
    serverVersion: text('server_version').notNull().default('1.0.0'),
  },
  (table) => [index('match_records_ended_idx').on(table.endedAt)],
);

export const matchPlayers = pgTable(
  'match_players',
  {
    id: serial('id').primaryKey(),
    matchId: text('match_id')
      .notNull()
      .references(() => matchRecords.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    fighterSlot: integer('fighter_slot').notNull(),
    fighterId: text('fighter_id').notNull(),
    result: text('result').notNull(),
    damageDealt: integer('damage_dealt').notNull().default(0),
    knockdowns: integer('knockdowns').notNull().default(0),
    ratingBefore: integer('rating_before').notNull().default(1000),
    ratingAfter: integer('rating_after').notNull().default(1000),
  },
  (table) => [
    uniqueIndex('match_players_slot_uniq').on(table.matchId, table.fighterSlot),
    uniqueIndex('match_players_user_uniq').on(table.matchId, table.userId),
    index('match_players_user_idx').on(table.userId),
  ],
);

export const cosmetics = pgTable('cosmetics', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  rarity: text('rarity').notNull(),
  assetKey: text('asset_key').notNull(),
  price: integer('price').notNull().default(0),
  isAvailable: boolean('is_available').notNull().default(true),
});

export const playerInventory = pgTable(
  'player_inventory',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    cosmeticId: text('cosmetic_id')
      .notNull()
      .references(() => cosmetics.id, { onDelete: 'cascade' }),
    unlockedAt: timestamp('unlocked_at').defaultNow().notNull(),
    isEquipped: boolean('is_equipped').notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.userId, table.cosmeticId] })],
);

export const playerAchievements = pgTable(
  'player_achievements',
  {
    userId: integer('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    achievementKey: text('achievement_key').notNull(),
    unlockedAt: timestamp('unlocked_at').defaultNow().notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.achievementKey] })],
);

export const friendships = pgTable(
  'friendships',
  {
    id: serial('id').primaryKey(),
    requesterId: integer('requester_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    addresseeId: integer('addressee_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('pending'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('friendships_pair_uniq').on(table.requesterId, table.addresseeId),
    index('friendships_addressee_idx').on(table.addresseeId),
  ],
);

export const profilesRelations = relations(profiles, ({ one, many }) => ({
  stats: one(playerStats, {
    fields: [profiles.id],
    references: [playerStats.userId],
  }),
  progression: one(playerProgression, {
    fields: [profiles.id],
    references: [playerProgression.userId],
  }),
  rating: one(playerRatings, {
    fields: [profiles.id],
    references: [playerRatings.userId],
  }),
  matches: many(matchPlayers),
  inventory: many(playerInventory),
  achievements: many(playerAchievements),
}));

export const matchRecordsRelations = relations(matchRecords, ({ many }) => ({
  players: many(matchPlayers),
}));

export const matchPlayersRelations = relations(matchPlayers, ({ one }) => ({
  match: one(matchRecords, {
    fields: [matchPlayers.matchId],
    references: [matchRecords.id],
  }),
  profile: one(profiles, {
    fields: [matchPlayers.userId],
    references: [profiles.id],
  }),
}));
