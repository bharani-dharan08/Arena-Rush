import 'dotenv/config';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { AuthoritativeMultiplayerServer } from './src/server/multiplayerServer.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  deleteOwnAccount,
  getOrCreateProfile,
  getPlayerMatchHistory,
  getPublicLeaderboard,
  listFriends,
  respondFriendRequest,
  sendFriendRequest,
  unlockAndEquipCosmetic,
  updateOwnProfile,
} from './src/db/repository.ts';
import { isDatabaseConfigured } from './src/db/index.ts';
import { ACHIEVEMENTS, COSMETICS_CATALOG, FIGHTERS } from './src/shared/catalog.ts';
import { FighterIdSchema } from './src/shared/protocol.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

function getLanIpv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const addresses: string[] = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}

const ProfilePatchSchema = z.object({
  username: z.string().trim().min(3).max(20).optional(),
  displayName: z.string().trim().min(2).max(24).optional(),
  selectedFighter: FighterIdSchema.optional(),
  selectedGlove: z.string().min(2).max(40).optional(),
});

const CosmeticActionSchema = z.object({
  cosmeticId: z.string().min(2).max(40),
  action: z.enum(['unlock', 'equip']),
});

const FriendRequestSchema = z.object({
  username: z.string().trim().min(3).max(24),
});

const FriendRespondSchema = z.object({
  friendshipId: z.number().int().positive(),
  accept: z.boolean(),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  // Basic security headers (preserving iframe preview compatibility)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Strict CORS check if ALLOWED_ORIGINS is configured
  const allowedOrigins = (process.env['ALLOWED_ORIGINS'] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.length > 0 && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Lightweight per-IP rate limiter for /api/* endpoints
  const apiRateBuckets = new Map<string, { count: number; resetAt: number }>();
  app.use('/api', (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const isStrict = req.path === '/qr' || req.method !== 'GET';
    const key = `${ip}:${isStrict ? 'w' : 'r'}`;
    const limit = isStrict ? 45 : 150;
    const now = Date.now();
    const entry = apiRateBuckets.get(key);
    if (!entry || now > entry.resetAt) {
      apiRateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (entry.count >= limit) {
      res.status(429).json({ error: 'Too many requests. Please slow down and try again.' });
      return;
    }
    entry.count += 1;
    next();
  });

  const server = http.createServer(app);
  const mpServer = new AuthoritativeMultiplayerServer(server);

  // Health & operational metadata
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'arena-rush-server',
      version: '1.0.0',
      databaseConfigured: isDatabaseConfigured(),
      multiplayer: mpServer.getStats(),
      timestamp: new Date().toISOString(),
    });
  });

  // LAN / Online pairing URL helper for QR codes
  app.get('/api/network-info', (req, res) => {
    const forwardedProto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim();
    const proto = forwardedProto || req.protocol || 'http';
    const host = req.headers.host || `localhost:${PORT}`;
    const publicBaseUrl = (process.env['APP_URL'] || `${proto}://${host}`).replace(/\/$/, '');
    const lanIps = getLanIpv4Addresses();
    const lanPublicOverride = process.env['LAN_PUBLIC_URL']?.trim();
    const lanUrls = lanPublicOverride
      ? [lanPublicOverride.replace(/\/$/, '')]
      : lanIps.map((ip) => `http://${ip}:${PORT}`);

    res.json({
      publicBaseUrl,
      lanUrls,
      isLocalhost: host.includes('localhost') || host.includes('127.0.0.1'),
    });
  });

  // Generate QR code data URL strictly for Arena Rush controller pairing links
  app.get('/api/qr', async (req, res) => {
    const target = typeof req.query['url'] === 'string' ? req.query['url'] : '';
    if (!target || target.length > 512) {
      res.status(400).json({ error: 'Valid pairing URL is required.' });
      return;
    }
    try {
      const parsed = new URL(target);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Only HTTP(S) URLs are permitted.' });
        return;
      }
      const modeParam = parsed.searchParams.get('mode');
      const roomParam = parsed.searchParams.get('room') || '';
      if (parsed.pathname !== '/' || modeParam !== 'controller' || !/^[A-Z0-9]{4,8}$/i.test(roomParam)) {
        res.status(400).json({ error: 'QR endpoint only encodes Arena Rush controller pairing URLs.' });
        return;
      }

      // Allow current server host, configured APP_URL / LAN_PUBLIC_URL, localhost, or private LAN IPv4
      const allowedHosts = new Set<string>(['localhost', '127.0.0.1']);
      const reqHost = (req.headers.host || '').split(':')[0];
      if (reqHost) allowedHosts.add(reqHost);
      for (const envUrl of [process.env['APP_URL'], process.env['LAN_PUBLIC_URL']]) {
        if (envUrl) {
          try {
            allowedHosts.add(new URL(envUrl).hostname);
          } catch {
            // ignore invalid env URL
          }
        }
      }
      for (const ip of getLanIpv4Addresses()) {
        allowedHosts.add(ip);
      }
      const isPrivateIpv4 =
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname) ||
        /^192\.168\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname) ||
        /^172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname);

      if (!allowedHosts.has(parsed.hostname) && !isPrivateIpv4) {
        res.status(403).json({ error: 'QR pairing host is not authorized for this server.' });
        return;
      }

      const dataUrl = await QRCode.toDataURL(parsed.toString(), {
        width: 240,
        margin: 1,
        color: {
          dark: '#0B0D12',
          light: '#F8FAFC',
        },
      });
      res.json({ dataUrl });
    } catch {
      res.status(400).json({ error: 'Unable to generate QR code for the supplied URL.' });
    }
  });

  // Public game catalog (fighters, cosmetics, achievements)
  app.get('/api/catalog', (_req, res) => {
    res.json({
      fighters: FIGHTERS,
      cosmetics: COSMETICS_CATALOG,
      achievements: ACHIEVEMENTS,
    });
  });

  // Public seasonal leaderboard from PostgreSQL
  app.get('/api/leaderboard', async (req, res) => {
    try {
      const season = typeof req.query['season'] === 'string' ? req.query['season'].slice(0, 12) : 'S1';
      if (!isDatabaseConfigured()) {
        res.json({ season, entries: [] });
        return;
      }
      const entries = await getPublicLeaderboard(season, 25);
      res.json({ season, entries });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load rankings.';
      res.status(500).json({ error: message });
    }
  });

  // Authenticated player profile + stats + inventory + match history
  app.get('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.user!;
      const profile = await getOrCreateProfile({
        uid: user.uid,
        email: user.email ?? `${user.uid}@arena-rush.local`,
        displayName: user.name ?? null,
        avatarUrl: user.picture ?? null,
      });
      const history = await getPlayerMatchHistory(user.uid, 15);
      res.json({ profile, history });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to load profile.';
      res.status(500).json({ error: message });
    }
  });

  // Update own profile permitted fields only (cannot modify XP, currency, stats, or rating)
  app.patch('/api/profile', requireAuth, async (req: AuthRequest, res) => {
    const parsed = ProfilePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update fields.' });
      return;
    }
    try {
      const profile = await updateOwnProfile(req.user!.uid, parsed.data);
      res.json({ profile });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Profile update failed.';
      const status =
        message.includes('taken') || message.includes('must') || message.includes('Invalid')
          ? 400
          : 500;
      res.status(status).json({ error: message });
    }
  });

  // Unlock or equip cosmetic item (server-verified credit balance)
  app.post('/api/cosmetics', requireAuth, async (req: AuthRequest, res) => {
    const parsed = CosmeticActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cosmetic request.' });
      return;
    }
    try {
      const profile = await unlockAndEquipCosmetic(
        req.user!.uid,
        parsed.data.cosmeticId,
        parsed.data.action,
      );
      res.json({ profile });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Cosmetic action failed.';
      const status =
        message.includes('Insufficient') || message.includes('Unlock') || message.includes('unavailable')
          ? 400
          : 500;
      res.status(status).json({ error: message });
    }
  });

  // Friendships endpoints (authorized participants only)
  app.get('/api/friends', requireAuth, async (req: AuthRequest, res) => {
    try {
      const friends = await listFriends(req.user!.uid);
      res.json({ friends });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to load friends.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/friends/request', requireAuth, async (req: AuthRequest, res) => {
    const parsed = FriendRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Enter a valid username (3–24 characters).' });
      return;
    }
    try {
      const result = await sendFriendRequest(req.user!.uid, parsed.data.username);
      const friends = await listFriends(req.user!.uid);
      res.json({ ...result, friends });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Friend request failed.';
      const status =
        message.includes('boxer') ||
        message.includes('yourself') ||
        message.includes('friends') ||
        message.includes('pending')
          ? 400
          : 500;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/friends/respond', requireAuth, async (req: AuthRequest, res) => {
    const parsed = FriendRespondSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid friend response payload.' });
      return;
    }
    try {
      await respondFriendRequest(
        req.user!.uid,
        parsed.data.friendshipId,
        parsed.data.accept,
      );
      const friends = await listFriends(req.user!.uid);
      res.json({ friends });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unable to update friend status.';
      res.status(400).json({ error: message });
    }
  });

  // Account data deletion (GDPR / privacy compliance)
  app.delete('/api/account', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteOwnAccount(req.user!.uid);
      res.json({ deleted: true });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Account deletion failed.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ARENA RUSH server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
