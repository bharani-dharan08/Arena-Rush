import React, { useEffect, useState } from 'react';
import {
  Award,
  Keyboard,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  UserPlus,
  X,
} from 'lucide-react';
import {
  authFetch,
  logOut,
  requestPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/firebase.ts';
import { ACHIEVEMENTS, COSMETICS_CATALOG, FIGHTERS } from '../shared/catalog.ts';
import type { FighterId } from '../shared/protocol.ts';
import type { AudioSettings } from '../game/audioEngine.ts';
import type { GraphicsPreset } from '../game/BoxingArenaScene.ts';
import {
  CONTROL_ACTION_META,
  formatKeyCode,
  rebindControlAction,
  type ControlAction,
  type ControlSettings,
  type MobileControlCalibration,
} from '../game/controlSettings.ts';
import { xpForLevel } from '../shared/progression.ts';

export interface ClientProfileData {
  id: number;
  uid: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  selectedFighter: FighterId;
  selectedGlove: string;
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
  inventory: { cosmeticId: string; isEquipped: boolean }[];
  achievements: { achievementKey: string; unlockedAt: string }[];
}

export interface MatchHistoryRow {
  matchId: string;
  mode: string;
  result: string;
  winReason: string;
  fighterId: string;
  damageDealt: number;
  knockdowns: number;
  ratingBefore: number;
  ratingAfter: number;
  durationMs: number;
  endedAt: string;
}

interface LeaderboardRow {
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

interface FriendRow {
  id: number;
  username: string;
  displayName: string;
  rating: number;
  status: string;
  direction: 'incoming' | 'outgoing';
}

/* ===========================
   1. AUTH MODAL
   =========================== */
export const AuthModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
}> = ({ isOpen, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setBusy(true);
    try {
      if (mode === 'register') {
        await signUpWithEmail(trimmedEmail, password);
        onSuccess();
        onClose();
      } else if (mode === 'signin') {
        await signInWithEmail(trimmedEmail, password);
        onSuccess();
        onClose();
      } else {
        await requestPasswordReset(trimmedEmail);
        setNotice('Password reset instructions sent if an account exists for that email.');
      }
    } catch (err: unknown) {
      const raw = err instanceof Error ? err.message : 'Authentication failed.';
      if (raw.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not yet enabled in Firebase Console. Use Google Sign-In above or enable Email/Password under Firebase Authentication > Sign-in method.',
        );
      } else {
        setError(raw);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sign in to Arena Rush"
      className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md bg-[#11151e] border border-white/12 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-display text-3xl font-bold text-white">Arena Rush Account</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Save profiles, ranked ratings, cosmetics, and match history in PostgreSQL.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#1a202e] text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-xs text-emerald-200">
            {notice}
          </div>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleGoogle()}
          className="w-full py-3 px-4 bg-white hover:bg-slate-100 text-[#0B0D12] font-semibold text-sm rounded-lg transition-colors cursor-pointer disabled:opacity-50"
        >
          {busy ? 'Authenticating...' : 'Continue with Google'}
        </button>

        <div className="flex items-center gap-3 text-xs text-slate-500">
          <div className="flex-1 h-px bg-white/10" />
          <span>or email account</span>
          <div className="flex-1 h-px bg-white/10" />
        </div>

        <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
          <div>
            <label htmlFor="auth-email" className="block text-xs text-slate-300 mb-1">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="w-full px-3 py-2.5 bg-[#0B0D12] border border-white/15 rounded-lg text-sm text-white focus:outline-none focus:border-cyan-400"
            />
          </div>

          {mode !== 'reset' && (
            <div>
              <label htmlFor="auth-password" className="block text-xs text-slate-300 mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                className="w-full px-3 py-2.5 bg-[#0B0D12] border border-white/15 rounded-lg text-sm text-white focus:outline-none focus:border-cyan-400"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 bg-cyan-400 hover:bg-cyan-300 text-[#07090E] font-bold text-sm rounded-lg cursor-pointer disabled:opacity-50"
          >
            {mode === 'signin'
              ? 'Sign In with Email'
              : mode === 'register'
                ? 'Create Account'
                : 'Send Password Reset'}
          </button>
        </form>

        <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
          <button
            type="button"
            onClick={() => setMode(mode === 'signin' ? 'register' : 'signin')}
            className="hover:text-cyan-300 cursor-pointer"
          >
            {mode === 'signin' ? 'Need an account? Register' : 'Already registered? Sign in'}
          </button>
          <button
            type="button"
            onClick={() => setMode(mode === 'reset' ? 'signin' : 'reset')}
            className="hover:text-cyan-300 cursor-pointer"
          >
            {mode === 'reset' ? 'Back to Sign In' : 'Forgot password?'}
          </button>
        </div>
      </div>
    </div>
  );
};

/* ===========================
   2. PROFILE, COSMETICS, ACHIEVEMENTS & FRIENDS MODAL
   =========================== */
export const ProfileModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  profile: ClientProfileData | null;
  history: MatchHistoryRow[];
  onProfileUpdated: (next: ClientProfileData) => void;
  onSignedOut: () => void;
  onOpenAuth: () => void;
}> = ({
  isOpen,
  onClose,
  profile,
  history,
  onProfileUpdated,
  onSignedOut,
  onOpenAuth,
}) => {
  const [subTab, setSubTab] = useState<'overview' | 'cosmetics' | 'achievements' | 'friends'>(
    'overview',
  );
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [friendUsername, setFriendUsername] = useState('');

  useEffect(() => {
    if (profile) {
      setDisplayName(profile.displayName);
      setUsername(profile.username);
    }
  }, [profile]);

  useEffect(() => {
    if (!isOpen || !profile || subTab !== 'friends') return;
    authFetch('/api/friends')
      .then((r) => r.json())
      .then((data) => setFriends(data.friends ?? []))
      .catch(() => {});
  }, [isOpen, profile, subTab]);

  if (!isOpen) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await authFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, username }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save profile.');
      onProfileUpdated(data.profile);
      setFeedback('Profile updated and saved to PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleCosmeticAction = async (cosmeticId: string, action: 'unlock' | 'equip') => {
    setError(null);
    setFeedback(null);
    try {
      const res = await authFetch('/api/cosmetics', {
        method: 'POST',
        body: JSON.stringify({ cosmeticId, action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action failed.');
      onProfileUpdated(data.profile);
      setFeedback(action === 'unlock' ? 'Cosmetic unlocked and equipped!' : 'Cosmetic equipped.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update cosmetic.');
    }
  };

  const handleAddFriend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);
    try {
      const res = await authFetch('/api/friends/request', {
        method: 'POST',
        body: JSON.stringify({ username: friendUsername }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Friend request failed.');
      setFriends(data.friends ?? []);
      setFriendUsername('');
      setFeedback('Friend request processed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send request.');
    }
  };

  const handleRespondFriend = async (friendshipId: number, accept: boolean) => {
    try {
      const res = await authFetch('/api/friends/respond', {
        method: 'POST',
        body: JSON.stringify({ friendshipId, accept }),
      });
      const data = await res.json();
      if (res.ok) setFriends(data.friends ?? []);
    } catch {
      // ignore
    }
  };

  const ownedSet = new Set(profile?.inventory.map((i) => i.cosmeticId) ?? ['obsidian_pro']);
  const unlockedAchSet = new Set(profile?.achievements.map((a) => a.achievementKey) ?? []);

  const currentLevelXp = profile ? xpForLevel(profile.progression.level) : 0;
  const nextLevelXp = profile ? xpForLevel(profile.progression.level + 1) : 120;
  const xpProgress = profile
    ? Math.min(
        100,
        Math.round(
          ((profile.progression.xp - currentLevelXp) / Math.max(1, nextLevelXp - currentLevelXp)) *
            100,
        ),
      )
    : 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Player Profile and Progression"
      className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-4xl max-h-[90vh] bg-[#11151e] border border-white/12 rounded-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <h2 className="font-display text-3xl font-bold text-white">Boxer Profile & Locker</h2>
          <div className="flex items-center gap-2">
            {profile && (
              <button
                type="button"
                onClick={() => {
                  void logOut().then(() => {
                    onSignedOut();
                    onClose();
                  });
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-[#1a202e] hover:bg-rose-950/70 text-slate-300 hover:text-rose-200 rounded-lg text-xs font-medium cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile"
              className="w-9 h-9 flex items-center justify-center rounded-lg bg-[#1a202e] text-slate-300 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {!profile ? (
          <div className="p-10 text-center space-y-4">
            <p className="text-slate-300 text-sm">
              Sign in to save your boxer profile, track ranked rating, earn Arena Credits, and
              unlock tournament glove cosmetics.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="px-6 py-3 bg-cyan-400 text-[#07090E] font-bold text-sm rounded-lg cursor-pointer"
            >
              Sign In / Create Account
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-1 px-6 pt-3 border-b border-white/10 overflow-x-auto">
              {[
                { id: 'overview' as const, label: 'Stats & History' },
                { id: 'cosmetics' as const, label: `Glove Locker (${profile.progression.currency} CR)` },
                { id: 'achievements' as const, label: 'Achievements' },
                { id: 'friends' as const, label: 'Friends' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`px-4 py-2.5 text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
                    subTab === t.id
                      ? 'border-cyan-400 text-cyan-300'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {error && (
                <div role="alert" className="p-3 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
                  {error}
                </div>
              )}
              {feedback && (
                <div className="p-3 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-xs text-emerald-200">
                  {feedback}
                </div>
              )}

              {subTab === 'overview' && (
                <>
                  {/* Stats summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-4">
                      <div className="text-xs text-slate-400">Ranked Rating</div>
                      <div className="font-display text-3xl font-extrabold text-cyan-300 tabular-nums mt-1">
                        {profile.rating.rating}
                      </div>
                      <div className="text-[11px] text-slate-500">{profile.rating.season}</div>
                    </div>
                    <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-4">
                      <div className="text-xs text-slate-400">Record (W-L-D)</div>
                      <div className="font-display text-3xl font-extrabold text-white tabular-nums mt-1">
                        {profile.stats.wins}-{profile.stats.losses}-{profile.stats.draws}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {profile.stats.totalKnockouts} KOs
                      </div>
                    </div>
                    <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-4">
                      <div className="text-xs text-slate-400">Level & XP</div>
                      <div className="font-display text-3xl font-extrabold text-amber-300 tabular-nums mt-1">
                        LVL {profile.progression.level}
                      </div>
                      <div className="mt-1.5 h-1.5 bg-[#1a202e] rounded overflow-hidden">
                        <div className="h-full bg-amber-400" style={{ width: `${xpProgress}%` }} />
                      </div>
                    </div>
                    <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-4">
                      <div className="text-xs text-slate-400">Best Win Streak</div>
                      <div className="font-display text-3xl font-extrabold text-violet-300 tabular-nums mt-1">
                        {profile.stats.bestStreak}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Current: {profile.stats.currentStreak}
                      </div>
                    </div>
                  </div>

                  {/* Edit permitted profile fields */}
                  <form
                    onSubmit={(e) => void handleSaveProfile(e)}
                    className="bg-[#0B0D12] border border-white/10 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-3 items-end"
                  >
                    <div>
                      <label htmlFor="prof-display" className="block text-xs text-slate-400 mb-1">
                        Display Name
                      </label>
                      <input
                        id="prof-display"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        maxLength={24}
                        className="w-full px-3 py-2 bg-[#141821] border border-white/15 rounded-lg text-sm text-white"
                      />
                    </div>
                    <div>
                      <label htmlFor="prof-user" className="block text-xs text-slate-400 mb-1">
                        Unique Handle (a-z, 0-9, _)
                      </label>
                      <input
                        id="prof-user"
                        type="text"
                        value={username}
                        onChange={(e) => setUsername(e.target.value.toLowerCase())}
                        maxLength={20}
                        className="w-full px-3 py-2 bg-[#141821] border border-white/15 rounded-lg text-sm font-mono-num text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="px-5 py-2 bg-cyan-400 hover:bg-cyan-300 text-[#07090E] font-bold text-sm rounded-lg cursor-pointer"
                    >
                      {saving ? 'Saving...' : 'Save Profile'}
                    </button>
                  </form>

                  {/* Match History */}
                  <div>
                    <h3 className="text-sm font-semibold text-slate-200 mb-2.5">
                      Recent Server-Verified Matches
                    </h3>
                    {history.length === 0 ? (
                      <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-5 text-sm text-slate-400">
                        No completed multiplayer bouts recorded yet. Enter Quick Match, Ranked, or a
                        Private Room to build your fight record.
                      </div>
                    ) : (
                      <div className="overflow-x-auto bg-[#0B0D12] border border-white/10 rounded-xl">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-white/10 text-slate-400">
                            <tr>
                              <th className="px-4 py-2.5">Result</th>
                              <th className="px-4 py-2.5">Mode</th>
                              <th className="px-4 py-2.5">Fighter</th>
                              <th className="px-4 py-2.5">Damage</th>
                              <th className="px-4 py-2.5">Rating</th>
                              <th className="px-4 py-2.5">Method</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5 font-mono-num">
                            {history.map((m) => (
                              <tr key={m.matchId}>
                                <td
                                  className={`px-4 py-2.5 font-bold uppercase ${
                                    m.result === 'win'
                                      ? 'text-emerald-400'
                                      : m.result === 'loss'
                                        ? 'text-rose-400'
                                        : 'text-amber-300'
                                  }`}
                                >
                                  {m.result}
                                </td>
                                <td className="px-4 py-2.5 text-slate-300">{m.mode}</td>
                                <td className="px-4 py-2.5 text-slate-300">{m.fighterId}</td>
                                <td className="px-4 py-2.5 text-slate-200">{m.damageDealt}</td>
                                <td className="px-4 py-2.5 text-cyan-300">
                                  {m.ratingBefore} → {m.ratingAfter}
                                </td>
                                <td className="px-4 py-2.5 text-slate-400 uppercase">{m.winReason}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}

              {subTab === 'cosmetics' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Cosmetic gloves provide zero combat advantage in ranked play.</span>
                    <span className="font-mono-num text-amber-300 font-bold">
                      BALANCE: {profile.progression.currency} ARENA CREDITS
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {COSMETICS_CATALOG.map((item) => {
                      const owned = ownedSet.has(item.id) || item.price === 0;
                      const equipped = profile.selectedGlove === item.id;
                      return (
                        <div
                          key={item.id}
                          className={`bg-[#0B0D12] border rounded-xl p-4 flex flex-col justify-between gap-3 ${
                            equipped ? 'border-cyan-400' : 'border-white/10'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-5 h-5 rounded-full border border-white/25"
                                  style={{ backgroundColor: item.primaryHex }}
                                />
                                <span
                                  className="w-2.5 h-5 rounded-sm"
                                  style={{ backgroundColor: item.accentHex }}
                                />
                              </div>
                              <span className="text-[11px] font-mono-num text-slate-400">
                                {item.rarity}
                              </span>
                            </div>
                            <h4 className="font-display text-xl font-bold text-white">
                              {item.name}
                            </h4>
                            <p className="text-xs text-slate-400 mt-1">{item.description}</p>
                          </div>

                          {equipped ? (
                            <div className="py-2 text-center text-xs font-mono-num font-bold text-cyan-300 bg-cyan-500/10 rounded-lg border border-cyan-400/30">
                              EQUIPPED
                            </div>
                          ) : owned ? (
                            <button
                              type="button"
                              onClick={() => void handleCosmeticAction(item.id, 'equip')}
                              className="w-full py-2 bg-[#1c2333] hover:bg-[#273147] text-white text-xs font-semibold rounded-lg cursor-pointer"
                            >
                              Equip Gloves
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleCosmeticAction(item.id, 'unlock')}
                              className="w-full py-2 bg-amber-400 hover:bg-amber-300 text-[#07090E] text-xs font-bold rounded-lg cursor-pointer"
                            >
                              Unlock · {item.price} CR
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {subTab === 'achievements' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {ACHIEVEMENTS.map((ach) => {
                    const done = unlockedAchSet.has(ach.key);
                    return (
                      <div
                        key={ach.key}
                        className={`p-4 rounded-xl border flex items-start gap-3 ${
                          done
                            ? 'bg-[#121c29] border-cyan-400/40'
                            : 'bg-[#0B0D12] border-white/10 opacity-75'
                        }`}
                      >
                        <Award
                          className={`w-5 h-5 shrink-0 mt-0.5 ${
                            done ? 'text-cyan-400' : 'text-slate-500'
                          }`}
                        />
                        <div className="flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="font-semibold text-sm text-white">{ach.title}</h4>
                            <span className="text-xs font-mono-num text-amber-300">
                              +{ach.rewardCurrency} CR
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-1">{ach.description}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {subTab === 'friends' && (
                <div className="space-y-4">
                  <form onSubmit={(e) => void handleAddFriend(e)} className="flex gap-2">
                    <input
                      type="text"
                      value={friendUsername}
                      onChange={(e) => setFriendUsername(e.target.value)}
                      placeholder="Add friend by username..."
                      className="flex-1 px-3.5 py-2.5 bg-[#0B0D12] border border-white/15 rounded-lg text-sm text-white"
                    />
                    <button
                      type="submit"
                      className="flex items-center gap-2 px-4 py-2.5 bg-cyan-400 text-[#07090E] font-bold text-sm rounded-lg cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Send Request</span>
                    </button>
                  </form>

                  {friends.length === 0 ? (
                    <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-6 text-sm text-slate-400 text-center">
                      No friends or pending requests yet. Share your handle{' '}
                      <span className="font-mono-num text-cyan-300">@{profile.username}</span> to
                      connect.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {friends.map((fr) => (
                        <div
                          key={fr.id}
                          className="bg-[#0B0D12] border border-white/10 rounded-lg px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {fr.displayName}{' '}
                              <span className="font-mono-num text-xs text-slate-400">
                                @{fr.username}
                              </span>
                            </div>
                            <div className="text-xs text-slate-400">
                              {fr.rating} ELO · {fr.status}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            {fr.status === 'pending' && fr.direction === 'incoming' && (
                              <button
                                type="button"
                                onClick={() => void handleRespondFriend(fr.id, true)}
                                className="px-3 py-1.5 bg-cyan-400 text-[#07090E] text-xs font-bold rounded cursor-pointer"
                              >
                                Accept
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleRespondFriend(fr.id, false)}
                              className="px-3 py-1.5 bg-[#1a202e] text-slate-300 text-xs rounded cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

/* ===========================
   3. LEADERBOARDS MODAL
   =========================== */
export const LeaderboardModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const [entries, setEntries] = useState<LeaderboardRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setError(null);
    fetch('/api/leaderboard?season=S1')
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Unable to load rankings.');
        setEntries(data.entries ?? []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load rankings.'))
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Season 1 Rankings"
      className="fixed inset-0 z-40 bg-black/80 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-3xl max-h-[88vh] bg-[#11151e] border border-white/12 rounded-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-3xl font-bold text-white">Season 1 Leaderboard</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close leaderboard"
            className="w-9 h-9 flex items-center justify-center rounded-lg bg-[#1a202e] text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {loading ? (
            <p className="text-sm text-slate-400 text-center py-8">Loading verified rankings...</p>
          ) : error ? (
            <div role="alert" className="p-4 rounded-lg bg-rose-950/70 border border-rose-500/40 text-sm text-rose-200">
              {error}
            </div>
          ) : entries.length === 0 ? (
            <div className="bg-[#0B0D12] border border-white/10 rounded-xl p-8 text-center space-y-2">
              <Sparkles className="w-7 h-7 text-cyan-400 mx-auto" />
              <p className="text-sm text-slate-200 font-medium">
                Season 1 rankings are open for contenders.
              </p>
              <p className="text-xs text-slate-400">
                Sign in and complete ranked matches to claim the top spot on the PostgreSQL
                leaderboard.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto bg-[#0B0D12] border border-white/10 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-4 py-3">Contender</th>
                    <th className="px-4 py-3">Fighter</th>
                    <th className="px-4 py-3">ELO</th>
                    <th className="px-4 py-3">W-L-D</th>
                    <th className="px-4 py-3">KOs</th>
                    <th className="px-4 py-3">LVL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono-num">
                  {entries.map((row) => (
                    <tr key={row.username} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-bold text-amber-300">#{row.rank}</td>
                      <td className="px-4 py-3 font-sans">
                        <div className="font-semibold text-white">{row.displayName}</div>
                        <div className="text-[11px] font-mono-num text-slate-500">
                          @{row.username}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-300">
                        {FIGHTERS.find((f) => f.id === row.selectedFighter)?.nickname ??
                          row.selectedFighter}
                      </td>
                      <td className="px-4 py-3 font-bold text-cyan-300">{row.rating}</td>
                      <td className="px-4 py-3 text-slate-200">
                        {row.wins}-{row.losses}-{row.draws}
                      </td>
                      <td className="px-4 py-3 text-slate-300">{row.totalKnockouts}</td>
                      <td className="px-4 py-3 text-slate-400">{row.level}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* ===========================
   4. SETTINGS, CONTROLS, ACCESSIBILITY & LEGAL MODAL
   =========================== */
export const SettingsModal: React.FC<{
  isOpen: boolean;
  initialSection?: 'settings' | 'controls' | 'legal';
  onClose: () => void;
  audio: AudioSettings;
  onUpdateAudio: (patch: Partial<AudioSettings>) => void;
  graphicsPreset: GraphicsPreset;
  onChangeGraphics: (preset: GraphicsPreset) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: (v: boolean) => void;
  reducedEffects: boolean;
  onToggleReducedEffects: (v: boolean) => void;
  highContrast: boolean;
  onToggleHighContrast: (v: boolean) => void;
  controlSettings: ControlSettings;
  onUpdateControls: (next: ControlSettings) => void;
  onResetControls: () => void;
  isAuthenticated: boolean;
  onAccountDeleted: () => void;
}> = ({
  isOpen,
  initialSection = 'settings',
  onClose,
  audio,
  onUpdateAudio,
  graphicsPreset,
  onChangeGraphics,
  reducedMotion,
  onToggleReducedMotion,
  reducedEffects,
  onToggleReducedEffects,
  highContrast,
  onToggleHighContrast,
  controlSettings,
  onUpdateControls,
  onResetControls,
  isAuthenticated,
  onAccountDeleted,
}) => {
  const [section, setSection] = useState<'settings' | 'controls' | 'legal'>(initialSection);
  const [listeningAction, setListeningAction] = useState<ControlAction | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSection(initialSection);
      setListeningAction(null);
    }
  }, [isOpen, initialSection]);

  // Live keyboard capture when user clicks an action to rebind
  useEffect(() => {
    if (!isOpen || !listeningAction) return;
    const onCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape' && listeningAction !== 'pause') {
        setListeningAction(null);
        return;
      }
      const nextBindings = rebindControlAction(controlSettings.bindings, listeningAction, e.code);
      onUpdateControls({
        ...controlSettings,
        bindings: nextBindings,
      });
      setListeningAction(null);
    };
    window.addEventListener('keydown', onCaptureKey, true);
    return () => window.removeEventListener('keydown', onCaptureKey, true);
  }, [isOpen, listeningAction, controlSettings, onUpdateControls]);

  if (!isOpen) return null;

  const updateMobile = (patch: Partial<MobileControlCalibration>) => {
    onUpdateControls({
      ...controlSettings,
      mobile: { ...controlSettings.mobile, ...patch },
    });
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await authFetch('/api/account', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not delete account data.');
      await logOut();
      onAccountDeleted();
      onClose();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Account deletion failed.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings, Controls, Accessibility and Legal"
      className="fixed inset-0 z-50 bg-black/82 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] bg-[#0b0e16] border border-[#d4a853]/30 flex flex-col overflow-hidden shadow-2xl">
        <div className="h-[2px] bg-gradient-to-r from-cyan-400/75 via-[#d4a853] to-violet-400/75" />
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div>
            <div className="text-[10px] font-mono-num tracking-[0.26em] text-[#d4a853] uppercase">
              SYSTEM &amp; INPUT CONFIGURATION
            </div>
            <h2 className="font-display text-3xl font-extrabold uppercase tracking-wider text-white">
              Settings &amp; Controls
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 flex items-center justify-center bg-[#141926] hover:bg-[#1e2638] border border-white/10 text-slate-300 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-6 pt-3 border-b border-white/10 bg-[#090c13] overflow-x-auto">
          <button
            type="button"
            onClick={() => setSection('settings')}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
              section === 'settings'
                ? 'border-[#d4a853] text-[#f2d084]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Audio &amp; Display
          </button>
          <button
            type="button"
            onClick={() => setSection('controls')}
            className={`flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
              section === 'controls'
                ? 'border-[#d4a853] text-[#f2d084]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Keyboard className="w-4 h-4" />
            <span>Controls &amp; Calibration</span>
          </button>
          <button
            type="button"
            onClick={() => setSection('legal')}
            className={`px-4 py-2 text-xs sm:text-sm font-semibold border-b-2 whitespace-nowrap cursor-pointer ${
              section === 'legal'
                ? 'border-[#d4a853] text-[#f2d084]'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            Privacy, Terms &amp; Account
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {section === 'settings' && (
            <>
              <div className="space-y-3">
                <h3 className="text-xs font-mono-num uppercase tracking-widest text-[#d4a853]">
                  Audio Mix
                </h3>
                <label className="flex items-center justify-between text-sm text-slate-300">
                  <span>Mute All Audio</span>
                  <input
                    type="checkbox"
                    checked={audio.muted}
                    onChange={(e) => onUpdateAudio({ muted: e.target.checked })}
                    className="w-4 h-4 accent-[#d4a853]"
                  />
                </label>

                <label className="block text-xs text-slate-400">
                  <div className="flex justify-between mb-1">
                    <span>Impact &amp; Bell Effects</span>
                    <span className="font-mono-num">{Math.round(audio.sfxVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audio.sfxVolume}
                    onChange={(e) => onUpdateAudio({ sfxVolume: Number(e.target.value) })}
                    className="w-full accent-[#d4a853]"
                  />
                </label>

                <label className="block text-xs text-slate-400">
                  <div className="flex justify-between mb-1">
                    <span>Arena Crowd Ambience</span>
                    <span className="font-mono-num">{Math.round(audio.ambienceVolume * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={audio.ambienceVolume}
                    onChange={(e) => onUpdateAudio({ ambienceVolume: Number(e.target.value) })}
                    className="w-full accent-[#d4a853]"
                  />
                </label>
              </div>

              <div className="space-y-3 pt-4 border-t border-white/10">
                <h3 className="text-xs font-mono-num uppercase tracking-widest text-[#d4a853]">
                  Graphics Preset
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {(['low', 'standard', 'high'] as const).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onChangeGraphics(preset)}
                      className={`py-2.5 border text-sm font-semibold uppercase tracking-wider cursor-pointer ${
                        graphicsPreset === preset
                          ? 'bg-[#d4a853] text-[#07090E] border-[#e6c27a]'
                          : 'bg-[#07090f] border-white/15 text-slate-300'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-400">
                  Low preset reduces pixel ratio, shadows, and particle density for older mobile
                  browsers.
                </p>
              </div>

              <div className="space-y-3 pt-4 border-t border-white/10">
                <h3 className="text-xs font-mono-num uppercase tracking-widest text-[#d4a853]">
                  Accessibility &amp; Visual Comfort
                </h3>
                <label className="flex items-center justify-between text-sm text-slate-300">
                  <span>Reduced Motion (disables camera shake &amp; lowers pan speed)</span>
                  <input
                    type="checkbox"
                    checked={reducedMotion}
                    onChange={(e) => onToggleReducedMotion(e.target.checked)}
                    className="w-4 h-4 accent-[#d4a853]"
                  />
                </label>
                <label className="flex items-center justify-between text-sm text-slate-300">
                  <span>Reduced Effects (minimizes sweat particles, flashes &amp; light shafts)</span>
                  <input
                    type="checkbox"
                    checked={reducedEffects}
                    onChange={(e) => onToggleReducedEffects(e.target.checked)}
                    className="w-4 h-4 accent-[#d4a853]"
                  />
                </label>
                <label className="flex items-center justify-between text-sm text-slate-300">
                  <span>High-Contrast UI Borders</span>
                  <input
                    type="checkbox"
                    checked={highContrast}
                    onChange={(e) => onToggleHighContrast(e.target.checked)}
                    className="w-4 h-4 accent-[#d4a853]"
                  />
                </label>
              </div>
            </>
          )}

          {section === 'controls' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-mono-num uppercase tracking-widest text-[#d4a853]">
                    Keyboard Bindings (Click Any Key to Rebind)
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Bindings persist locally and auto-swap if you pick an already-assigned key.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setListeningAction(null);
                    onResetControls();
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-[#141926] hover:bg-[#1e2638] border border-white/15 text-xs font-semibold text-slate-200 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Defaults</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CONTROL_ACTION_META.map((item) => {
                  const isListening = listeningAction === item.action;
                  return (
                    <div
                      key={item.action}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-[#07090f] border border-white/10"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-200 truncate">
                          {item.label}
                        </div>
                        <div className="text-[10px] font-mono-num uppercase text-slate-500">
                          {item.category}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setListeningAction(isListening ? null : item.action)
                        }
                        className={`px-3 py-1 min-w-[74px] text-center font-mono-num text-xs font-bold border cursor-pointer transition-colors ${
                          isListening
                            ? 'bg-cyan-400 text-[#07090f] border-cyan-300 animate-pulse'
                            : 'bg-[#141926] hover:border-[#d4a853] border-white/15 text-[#f2d084]'
                        }`}
                      >
                        {isListening
                          ? 'PRESS KEY'
                          : formatKeyCode(controlSettings.bindings[item.action])}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Mobile Touch & Gyro Calibration */}
              <div className="space-y-3 pt-4 border-t border-white/10">
                <h3 className="text-xs font-mono-num uppercase tracking-widest text-cyan-300">
                  Mobile Touch &amp; Gyroscope Calibration
                </h3>

                <label className="block text-xs text-slate-400">
                  <div className="flex justify-between mb-1">
                    <span>Virtual Stick Deadzone</span>
                    <span className="font-mono-num">
                      {Math.round(controlSettings.mobile.touchDeadzone * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.05}
                    max={0.35}
                    step={0.01}
                    value={controlSettings.mobile.touchDeadzone}
                    onChange={(e) =>
                      updateMobile({ touchDeadzone: Number(e.target.value) })
                    }
                    className="w-full accent-cyan-400"
                  />
                </label>

                <label className="block text-xs text-slate-400">
                  <div className="flex justify-between mb-1">
                    <span>Gyroscope Tilt Sensitivity</span>
                    <span className="font-mono-num">
                      {controlSettings.mobile.gyroSensitivity.toFixed(1)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.8}
                    step={0.1}
                    value={controlSettings.mobile.gyroSensitivity}
                    onChange={(e) =>
                      updateMobile({ gyroSensitivity: Number(e.target.value) })
                    }
                    className="w-full accent-cyan-400"
                  />
                </label>

                <label className="block text-xs text-slate-400">
                  <div className="flex justify-between mb-1">
                    <span>Swipe Gesture Threshold</span>
                    <span className="font-mono-num">
                      {controlSettings.mobile.swipeThresholdPx}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={16}
                    max={44}
                    step={2}
                    value={controlSettings.mobile.swipeThresholdPx}
                    onChange={(e) =>
                      updateMobile({ swipeThresholdPx: Number(e.target.value) })
                    }
                    className="w-full accent-cyan-400"
                  />
                </label>

                <label className="flex items-center justify-between text-sm text-slate-300">
                  <span>Mobile Haptic Feedback (Vibration on Strikes)</span>
                  <input
                    type="checkbox"
                    checked={controlSettings.mobile.hapticsEnabled}
                    onChange={(e) =>
                      updateMobile({ hapticsEnabled: e.target.checked })
                    }
                    className="w-4 h-4 accent-cyan-400"
                  />
                </label>
              </div>
            </div>
          )}

          {section === 'legal' && (
            <div className="space-y-5 text-xs text-slate-300 leading-relaxed">
              <div className="bg-[#07090f] border border-white/10 p-4 space-y-2">
                <div className="flex items-center gap-2 text-cyan-300 font-semibold text-sm">
                  <ShieldCheck className="w-4 h-4" />
                  <span>Privacy Policy &amp; Data Minimization</span>
                </div>
                <p>
                  Arena Rush stores only your authentication identifier, chosen username, display
                  name, match summaries, ranked rating, cosmetic inventory, and friend connections
                  in PostgreSQL. Transient combat inputs and phone sensor streams are processed in
                  memory during live matches and never written to permanent logs.
                </p>
              </div>

              <div className="bg-[#07090f] border border-white/10 p-4 space-y-2">
                <h3 className="text-sm font-semibold text-white">Terms &amp; Fair Play</h3>
                <p>
                  All online hits, damage, knockdowns, match winners, XP, and Elo rating deltas are
                  calculated strictly on the authoritative server. Cosmetics are earnable through
                  gameplay and grant zero statistical advantages in ranked bouts.
                </p>
              </div>

              {isAuthenticated && (
                <div className="bg-rose-950/35 border border-rose-500/35 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
                    <Trash2 className="w-4 h-4" />
                    <span>Delete Account Data</span>
                  </div>
                  <p className="text-rose-200/80">
                    Permanently erase your Arena Rush profile, statistics, inventory, and match
                    participant links from PostgreSQL. This action cannot be undone.
                  </p>
                  {deleteError && <p className="text-rose-300 font-medium">{deleteError}</p>}
                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="px-4 py-2 bg-rose-600/80 hover:bg-rose-600 text-white font-semibold cursor-pointer"
                    >
                      Request Account Deletion
                    </button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleDeleteAccount()}
                        className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                      >
                        {deleting ? 'Deleting...' : 'Confirm Permanent Deletion'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="px-4 py-2 bg-[#1a202e] text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
