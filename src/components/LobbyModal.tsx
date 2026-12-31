import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Copy,
  Flame,
  Globe,
  Lock,
  Play,
  QrCode,
  Shield,
  Smartphone,
  Swords,
  Target,
  Trophy,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { FIGHTERS } from '../shared/catalog.ts';
import {
  AI_DIFFICULTY_PROFILES,
  AI_PERSONALITY_PROFILES,
  type AiDifficulty,
  type AiPersonality,
  type PracticeDrillMode,
} from '../shared/aiController.ts';
import {
  CAREER_CIRCUIT,
  CHALLENGE_TRIALS,
  isCareerStageUnlocked,
  type CareerProgress,
  type CareerStage,
  type ChallengeRecordsMap,
  type ChallengeTrialId,
} from '../shared/gameModes.ts';
import type { FighterId, RoomMode, RoomSlotSnapshot } from '../shared/protocol.ts';

export type LobbyTab =
  | 'practice'
  | 'career'
  | 'challenge'
  | 'shared'
  | 'private'
  | 'online';

export interface ActiveRoomSession {
  roomCode: string;
  mode: RoomMode;
  assignedSlot: 1 | 2 | 'host' | 'spectator';
  pairingTokens: { slot1: string; slot2: string };
  slots: [RoomSlotSnapshot, RoomSlotSnapshot];
  canStart: boolean;
  rounds: number;
  roundDurationSec: number;
}

export interface PracticeStartConfig {
  rounds: number;
  roundDurationSec: number;
  difficulty: AiDifficulty;
  personality: AiPersonality;
  drillMode: PracticeDrillMode;
}

interface LobbyModalProps {
  isOpen: boolean;
  initialTab?: LobbyTab;
  onClose: () => void;
  isAuthenticated: boolean;
  playerName: string;
  selectedFighter: FighterId;
  opponentFighter: FighterId;
  onSelectFighter: (id: FighterId) => void;
  onSelectOpponentFighter: (id: FighterId) => void;
  careerProgress: CareerProgress;
  challengeRecords: ChallengeRecordsMap;
  activeRoom: ActiveRoomSession | null;
  matchmakingStatus: {
    searching: boolean;
    queueType: 'quick_match' | 'ranked';
    waitSec: number;
    playersInQueue: number;
  } | null;
  lobbyError: string | null;
  onStartPractice: (config: PracticeStartConfig) => void;
  onStartCareerStage: (stage: CareerStage) => void;
  onStartChallenge: (trialId: ChallengeTrialId) => void;
  onCreateRoom: (mode: RoomMode, rounds: number, roundDurationSec: number) => void;
  onJoinRoom: (roomCode: string) => void;
  onToggleReady: (ready: boolean) => void;
  onStartRoomMatch: () => void;
  onLeaveRoom: () => void;
  onJoinMatchmaking: (queueType: 'quick_match' | 'ranked') => void;
  onLeaveMatchmaking: () => void;
  onOpenAuth: () => void;
  onOpenController: (roomCode?: string) => void;
}

interface NetworkInfo {
  publicBaseUrl: string;
  lanUrls: string[];
  isLocalhost: boolean;
}

const DRILL_OPTIONS: Array<{ id: PracticeDrillMode; label: string; desc: string }> = [
  { id: 'free_spar', label: 'Free Sparring', desc: 'Full AI opponent using selected tier & style.' },
  { id: 'stationary', label: 'Heavy Bag Dummy', desc: 'Standing target for combos & head/body zones.' },
  { id: 'guard_drill', label: 'Guard & Break', desc: 'Alternates high shell & straight punches.' },
  { id: 'dodge_drill', label: 'Slip Timing', desc: 'Telegraphed hooks & crosses for Q/E slips.' },
  { id: 'counter_drill', label: 'Counter Punish', desc: 'Wide openings with recovery windows to counter.' },
];

const DIFFICULTY_LIST: AiDifficulty[] = ['easy', 'medium', 'hard', 'brutal', 'critical'];
const PERSONALITY_LIST: AiPersonality[] = ['balanced', 'pressure', 'defensive', 'counter'];

export const LobbyModal: React.FC<LobbyModalProps> = ({
  isOpen,
  initialTab = 'practice',
  onClose,
  isAuthenticated,
  playerName,
  selectedFighter,
  opponentFighter,
  onSelectFighter,
  onSelectOpponentFighter,
  careerProgress,
  challengeRecords,
  activeRoom,
  matchmakingStatus,
  lobbyError,
  onStartPractice,
  onStartCareerStage,
  onStartChallenge,
  onCreateRoom,
  onJoinRoom,
  onToggleReady,
  onStartRoomMatch,
  onLeaveRoom,
  onJoinMatchmaking,
  onLeaveMatchmaking,
  onOpenAuth,
  onOpenController,
}) => {
  const [tab, setTab] = useState<LobbyTab>(initialTab);
  const [rounds, setRounds] = useState(3);
  const [roundDurationSec, setRoundDurationSec] = useState(90);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>('medium');
  const [aiPersonality, setAiPersonality] = useState<AiPersonality>('balanced');
  const [drillMode, setDrillMode] = useState<PracticeDrillMode>('free_spar');

  const [joinCode, setJoinCode] = useState('');
  const [networkInfo, setNetworkInfo] = useState<NetworkInfo | null>(null);
  const [baseUrlChoice, setBaseUrlChoice] = useState<string>('');
  const [qrSlot1, setQrSlot1] = useState<string | null>(null);
  const [qrSlot2, setQrSlot2] = useState<string | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen && !activeRoom) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab, activeRoom]);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/network-info')
      .then((r) => r.json())
      .then((data: NetworkInfo) => {
        setNetworkInfo(data);
        const preferred =
          data.isLocalhost && data.lanUrls.length > 0 ? data.lanUrls[0] : data.publicBaseUrl;
        setBaseUrlChoice(preferred);
      })
      .catch(() => {
        setBaseUrlChoice(window.location.origin);
      });
  }, [isOpen]);

  useEffect(() => {
    if (!activeRoom || !baseUrlChoice) {
      setQrSlot1(null);
      setQrSlot2(null);
      return;
    }
    const url1 = `${baseUrlChoice}/?mode=controller&room=${activeRoom.roomCode}&token=${activeRoom.pairingTokens.slot1}`;
    const url2 = `${baseUrlChoice}/?mode=controller&room=${activeRoom.roomCode}&token=${activeRoom.pairingTokens.slot2}`;

    Promise.all([
      fetch(`/api/qr?url=${encodeURIComponent(url1)}`).then((r) => r.json()),
      fetch(`/api/qr?url=${encodeURIComponent(url2)}`).then((r) => r.json()),
    ])
      .then(([res1, res2]) => {
        setQrSlot1(res1.dataUrl ?? null);
        setQrSlot2(res2.dataUrl ?? null);
      })
      .catch(() => {
        setQrSlot1(null);
        setQrSlot2(null);
      });
  }, [activeRoom, baseUrlChoice]);

  if (!isOpen) return null;

  const copyText = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedLabel(label);
    window.setTimeout(() => setCopiedLabel(null), 1800);
  };

  const mySlotReady =
    activeRoom && (activeRoom.assignedSlot === 1 || activeRoom.assignedSlot === 2)
      ? activeRoom.slots[activeRoom.assignedSlot - 1].ready
      : false;

  const tabItems: Array<{ id: LobbyTab; label: string; icon: React.ReactNode }> = [
    { id: 'practice', label: 'Practice Lab', icon: <Swords className="w-4 h-4" /> },
    { id: 'career', label: 'AI Career', icon: <Trophy className="w-4 h-4" /> },
    { id: 'challenge', label: 'Challenges', icon: <Target className="w-4 h-4" /> },
    { id: 'shared', label: 'Local Wi-Fi (QR)', icon: <Wifi className="w-4 h-4" /> },
    { id: 'private', label: 'Private Room', icon: <Smartphone className="w-4 h-4" /> },
    { id: 'online', label: 'Online Ranked', icon: <Globe className="w-4 h-4" /> },
  ];

  const medalBadgeStyle = (medal: string | undefined) => {
    if (medal === 'gold') return 'bg-[#d4a853]/20 border-[#d4a853] text-[#f2d084]';
    if (medal === 'silver') return 'bg-slate-300/15 border-slate-300/60 text-slate-200';
    if (medal === 'bronze') return 'bg-amber-700/25 border-amber-500/60 text-amber-300';
    return 'bg-[#07090f] border-white/10 text-slate-500';
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Arena Rush Fight Hub"
      className="fixed inset-0 z-40 bg-black/82 flex items-center justify-center p-3 sm:p-5"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-[#0b0e16] border border-[#d4a853]/30 shadow-2xl flex flex-col overflow-hidden">
        <div className="h-[2px] bg-gradient-to-r from-cyan-400/75 via-[#d4a853] to-violet-400/75" />

        {/* Header */}
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-white/10">
          <div>
            <div className="text-[10px] font-mono-num tracking-[0.28em] text-[#d4a853] uppercase">
              CHAMPIONSHIP FIGHT NIGHT  ·  MODE HUB
            </div>
            <h2 className="font-display text-3xl font-extrabold tracking-wider text-white uppercase leading-tight">
              ARENA RUSH FIGHT HUB
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-xs font-mono-num text-slate-400">
              CORNER: <strong className="text-slate-100">{playerName}</strong>
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Fight Hub"
              className="w-9 h-9 flex items-center justify-center bg-[#141926] hover:bg-[#1e2638] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        {!activeRoom && (
          <div className="flex items-center gap-1 px-4 sm:px-6 pt-2.5 border-b border-white/10 overflow-x-auto bg-[#090c13]">
            {tabItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex items-center gap-2 px-3.5 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  tab === item.id
                    ? 'border-[#d4a853] text-[#f2d084]'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {lobbyError && (
            <div
              role="alert"
              className="px-4 py-3 bg-rose-950/75 border border-rose-500/45 text-sm text-rose-200"
            >
              {lobbyError}
            </div>
          )}

          {/* Active Room View */}
          {activeRoom ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 bg-[#07090f] border border-white/12 p-4">
                <div>
                  <div className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-[#d4a853]">
                    {activeRoom.mode.replace('_', ' ')} · {activeRoom.rounds} RDS ×{' '}
                    {activeRoom.roundDurationSec}S
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="font-mono-num text-3xl font-extrabold tracking-[0.25em] text-white">
                      {activeRoom.roomCode}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText(activeRoom.roomCode, 'code')}
                      className="flex items-center gap-1 px-2.5 py-1 bg-[#141a28] hover:bg-[#1e2638] border border-white/10 text-xs text-slate-200 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedLabel === 'code' ? 'Copied' : 'Copy Code'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenController(activeRoom.roomCode)}
                    className="flex items-center gap-1.5 px-3 py-2 bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-xs font-semibold text-violet-200 cursor-pointer"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Open Phone Fight-Pad</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLeaveRoom}
                    className="px-3.5 py-2 bg-rose-950/60 hover:bg-rose-900/60 border border-rose-500/35 text-xs font-semibold text-rose-200 cursor-pointer"
                  >
                    Leave Room
                  </button>
                </div>
              </div>

              {/* Base URL selector for Local Wi-Fi vs Public Internet QR */}
              {networkInfo && (networkInfo.lanUrls.length > 0 || networkInfo.publicBaseUrl) && (
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#07090f] border border-white/10 px-4 py-3 text-xs">
                  <div className="flex items-center gap-2 text-slate-300">
                    <Wifi className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>
                      QR Pairing Host (select your Local Wi-Fi IP for same-network phones):
                    </span>
                  </div>
                  <select
                    value={baseUrlChoice}
                    onChange={(e) => setBaseUrlChoice(e.target.value)}
                    aria-label="Select QR pairing base URL"
                    className="bg-[#121723] border border-white/15 px-3 py-1.5 text-slate-100 font-mono-num"
                  >
                    {networkInfo.lanUrls.map((u) => (
                      <option key={u} value={u}>
                        Local Wi-Fi · {u}
                      </option>
                    ))}
                    <option value={networkInfo.publicBaseUrl}>
                      Public URL · {networkInfo.publicBaseUrl}
                    </option>
                  </select>
                </div>
              )}

              {/* Two Fighter Corner Cards with Single-Use QR Codes & Latency */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeRoom.slots.map((slot, idx) => {
                  const qrImg = idx === 0 ? qrSlot1 : qrSlot2;
                  const token =
                    idx === 0
                      ? activeRoom.pairingTokens.slot1
                      : activeRoom.pairingTokens.slot2;
                  const pairLink = `${baseUrlChoice}/?mode=controller&room=${activeRoom.roomCode}&token=${token}`;
                  const isCyan = slot.slot === 1;

                  return (
                    <div
                      key={slot.slot}
                      className={`p-4 border bg-[#07090f] flex flex-col justify-between gap-4 ${
                        slot.connected
                          ? isCyan
                            ? 'border-cyan-400/50'
                            : 'border-violet-400/50'
                          : 'border-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div
                            className={`text-[11px] font-mono-num font-bold uppercase tracking-widest ${
                              isCyan ? 'text-cyan-300' : 'text-violet-300'
                            }`}
                          >
                            Corner {slot.slot}
                          </div>
                          <div className="font-display text-2xl font-bold text-white uppercase">
                            {slot.connected ? slot.displayName : 'Waiting for Fighter...'}
                          </div>
                          {slot.connected && (
                            <div className="text-xs font-mono-num text-slate-400 mt-0.5">
                              {FIGHTERS.find((f) => f.id === slot.fighterId)?.name ??
                                slot.fighterId}{' '}
                              · {slot.isController ? 'Phone Fight-Pad' : 'Desktop'} ·{' '}
                              {slot.latencyMs}ms
                            </div>
                          )}
                        </div>
                        <span
                          className={`px-2.5 py-1 text-[11px] font-mono-num font-bold uppercase border ${
                            slot.connected
                              ? slot.ready
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                                : 'bg-amber-500/15 text-amber-300 border-amber-400/40'
                              : 'bg-slate-800/70 text-slate-400 border-white/10'
                          }`}
                        >
                          {slot.reconnecting
                            ? 'Reconnecting'
                            : slot.connected
                              ? slot.ready
                                ? 'Ready'
                                : 'Connected'
                              : 'Open Slot'}
                        </span>
                      </div>

                      {!slot.connected && (
                        <div className="flex items-center gap-4 bg-[#0d111b] border border-white/10 p-3">
                          {qrImg ? (
                            <img
                              src={qrImg}
                              alt={`QR Code for Corner ${slot.slot}`}
                              className="w-28 h-28 bg-white p-1 shrink-0"
                            />
                          ) : (
                            <div className="w-28 h-28 bg-[#151a27] flex items-center justify-center text-slate-500 shrink-0">
                              <QrCode className="w-8 h-8" />
                            </div>
                          )}
                          <div className="text-xs text-slate-300 space-y-2 min-w-0">
                            <p className="font-semibold text-white">
                              Scan with phone camera for Corner {slot.slot}
                            </p>
                            <p className="text-slate-400">
                              Single-use QR link expires in 5 min. Or enter room code{' '}
                              <span className="font-mono-num text-[#d4a853]">
                                {activeRoom.roomCode}
                              </span>
                              .
                            </p>
                            <button
                              type="button"
                              onClick={() => copyText(pairLink, `link${slot.slot}`)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#161c2a] hover:bg-[#1e2638] border border-white/10 text-slate-200 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              <span>
                                {copiedLabel === `link${slot.slot}`
                                  ? 'Link Copied'
                                  : 'Copy Pairing Link'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Fighter Selection inside Room (when player holds a slot) */}
              {(activeRoom.assignedSlot === 1 || activeRoom.assignedSlot === 2) && (
                <div>
                  <div className="text-[11px] font-mono-num uppercase tracking-widest text-slate-400 mb-2">
                    Your Fighter Selection
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {FIGHTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onSelectFighter(f.id)}
                        className={`p-3 border text-left transition-all cursor-pointer ${
                          selectedFighter === f.id
                            ? 'bg-[#171f31] border-[#d4a853] text-white'
                            : 'bg-[#07090f] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="font-display text-lg font-bold uppercase">{f.name}</div>
                        <div className="text-xs text-slate-400">{f.nickname}</div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Room Start / Ready Footer */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
                <p className="text-xs text-slate-400">
                  {activeRoom.canStart
                    ? 'Both corners are locked and ready for the bell.'
                    : 'Pair both corners and tap Ready on each device to begin.'}
                </p>
                <div className="flex items-center gap-3">
                  {(activeRoom.assignedSlot === 1 || activeRoom.assignedSlot === 2) && (
                    <button
                      type="button"
                      onClick={() => onToggleReady(!mySlotReady)}
                      className={`flex items-center gap-2 px-5 py-2.5 font-bold text-xs uppercase tracking-wider cursor-pointer ${
                        mySlotReady
                          ? 'bg-emerald-400 text-[#07090f]'
                          : 'bg-[#171d2c] border border-white/15 text-slate-100'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{mySlotReady ? 'Ready' : 'Mark Ready'}</span>
                    </button>
                  )}

                  {(activeRoom.assignedSlot === 'host' || activeRoom.assignedSlot === 1) && (
                    <button
                      type="button"
                      disabled={!activeRoom.canStart}
                      onClick={onStartRoomMatch}
                      className="flex items-center gap-2 px-6 py-2.5 bg-[#d4a853] hover:bg-[#e3ba68] disabled:opacity-40 disabled:cursor-not-allowed text-[#07090f] font-display text-xl font-extrabold tracking-widest uppercase cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Ring Bell &amp; Start</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Tab Contents when not currently inside an active room */
            <>
              {/* Shared Fighter Roster Selector for Practice / Career / Challenge / Rooms */}
              {tab !== 'shared' && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-[#d4a853]">
                      Your Corner Fighter
                    </span>
                    <span className="text-xs text-slate-400">
                      Distinct reach, speed, power &amp; stance
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    {FIGHTERS.map((f) => {
                      const active = selectedFighter === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => onSelectFighter(f.id)}
                          className={`p-3 border text-left transition-all cursor-pointer ${
                            active
                              ? 'bg-[#171f31] border-[#d4a853] text-white'
                              : 'bg-[#07090f] border-white/10 text-slate-300 hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-display text-lg font-extrabold tracking-wide uppercase">
                              {f.name}
                            </span>
                            <span
                              className="w-2.5 h-2.5 shrink-0"
                              style={{ backgroundColor: f.accentColor }}
                            />
                          </div>
                          <div className="text-[11px] font-mono-num text-slate-400 mt-0.5">
                            {f.nickname} · {f.stance}
                          </div>
                          <div className="grid grid-cols-3 gap-1 mt-2 text-[10px] font-mono-num text-slate-300">
                            <span>SPD {Math.round(f.speedMultiplier * 100)}</span>
                            <span>PWR {Math.round(f.powerMultiplier * 100)}</span>
                            <span>RCH {Math.round(f.reachMultiplier * 100)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 1: PRACTICE LAB */}
              {tab === 'practice' && (
                <div className="space-y-4">
                  {/* Training Drill Mode */}
                  <div className="bg-[#07090f] border border-white/12 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-cyan-300">
                        1 · Training Scenario
                      </span>
                      <span className="text-[11px] text-slate-400">
                        Instant ring reset available mid-session
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                      {DRILL_OPTIONS.map((d) => (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => setDrillMode(d.id)}
                          className={`p-2.5 border text-left cursor-pointer transition-colors ${
                            drillMode === d.id
                              ? 'bg-[#171f31] border-cyan-400 text-white'
                              : 'bg-[#0b0e16] border-white/10 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <div className="text-xs font-bold uppercase tracking-wide">{d.label}</div>
                          <p className="text-[11px] text-slate-400 mt-1 leading-snug">{d.desc}</p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 5 Genuine AI Difficulty Tiers + 4 Personalities */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="bg-[#07090f] border border-white/12 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-[#d4a853]">
                          2 · AI Difficulty (Fair — No Stat Cheats)
                        </span>
                        <span className="text-[11px] font-mono-num text-slate-400">
                          React {Math.round(AI_DIFFICULTY_PROFILES[aiDifficulty].reactionDelaySec * 1000)}ms
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {DIFFICULTY_LIST.map((diff) => {
                          const active = aiDifficulty === diff;
                          return (
                            <button
                              key={diff}
                              type="button"
                              onClick={() => setAiDifficulty(diff)}
                              className={`py-2 px-1.5 border text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                                active
                                  ? diff === 'critical'
                                    ? 'bg-rose-500/25 border-rose-400 text-rose-200'
                                    : 'bg-[#d4a853] border-[#e6c27a] text-[#07090f]'
                                  : 'bg-[#0b0e16] border-white/10 text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {AI_DIFFICULTY_PROFILES[diff].label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-xs text-slate-300">
                        {AI_DIFFICULTY_PROFILES[aiDifficulty].tagline}
                      </p>
                      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-num text-slate-400 pt-1 border-t border-white/10">
                        <span>
                          Combo Depth:{' '}
                          <strong className="text-white">
                            {AI_DIFFICULTY_PROFILES[aiDifficulty].comboMaxLength}x
                          </strong>
                        </span>
                        <span>
                          Guard:{' '}
                          <strong className="text-white">
                            {Math.round(AI_DIFFICULTY_PROFILES[aiDifficulty].blockAccuracy * 100)}%
                          </strong>
                        </span>
                        <span>
                          Adapt:{' '}
                          <strong className="text-white">
                            {Math.round(AI_DIFFICULTY_PROFILES[aiDifficulty].adaptationStrength * 100)}%
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="bg-[#07090f] border border-white/12 p-4 space-y-3">
                      <div className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-violet-300">
                        3 · Opponent Fighter &amp; Fighting Style
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {FIGHTERS.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => onSelectOpponentFighter(f.id)}
                            className={`py-1.5 px-2 border text-[11px] font-bold uppercase cursor-pointer ${
                              opponentFighter === f.id
                                ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                                : 'bg-[#0b0e16] border-white/10 text-slate-400'
                            }`}
                          >
                            {f.nickname}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {PERSONALITY_LIST.map((p) => (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setAiPersonality(p)}
                            className={`py-2 px-2 border text-xs font-semibold cursor-pointer ${
                              aiPersonality === p
                                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                : 'bg-[#0b0e16] border-white/10 text-slate-400'
                            }`}
                          >
                            {AI_PERSONALITY_PROFILES[p].label}
                          </button>
                        ))}
                      </div>
                      <p className="text-xs text-slate-400">
                        {AI_PERSONALITY_PROFILES[aiPersonality].description}
                      </p>
                    </div>
                  </div>

                  {/* Round Rules + Launch */}
                  <div className="flex flex-wrap items-center justify-between gap-4 bg-[#07090f] border border-white/12 p-4">
                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                      <label className="flex items-center gap-2">
                        <span className="font-mono-num uppercase text-slate-400">Rounds</span>
                        <select
                          value={rounds}
                          onChange={(e) => setRounds(Number(e.target.value))}
                          className="bg-[#121723] border border-white/15 px-2.5 py-1.5 text-white font-mono-num"
                        >
                          <option value={1}>1 Round</option>
                          <option value={2}>2 Rounds</option>
                          <option value={3}>3 Rounds</option>
                        </select>
                      </label>
                      <label className="flex items-center gap-2">
                        <span className="font-mono-num uppercase text-slate-400">Clock</span>
                        <select
                          value={roundDurationSec}
                          onChange={(e) => setRoundDurationSec(Number(e.target.value))}
                          className="bg-[#121723] border border-white/15 px-2.5 py-1.5 text-white font-mono-num"
                        >
                          <option value={60}>60s</option>
                          <option value={90}>90s</option>
                          <option value={120}>120s</option>
                        </select>
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onStartPractice({
                          rounds,
                          roundDurationSec,
                          difficulty: aiDifficulty,
                          personality: aiPersonality,
                          drillMode,
                        })
                      }
                      className="px-7 py-3 bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090f] font-display text-2xl font-extrabold tracking-widest uppercase cursor-pointer"
                    >
                      Start Practice Session
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: AI CAREER CIRCUIT */}
              {tab === 'career' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-[#07090f] border border-[#d4a853]/35 p-4">
                    <div>
                      <div className="text-[11px] font-mono-num uppercase tracking-[0.24em] text-[#d4a853]">
                        CHAMPIONSHIP LADDER · 5 STAGES
                      </div>
                      <h3 className="font-display text-2xl font-extrabold uppercase text-white">
                        Road to the Undisputed Belt
                      </h3>
                    </div>
                    <div className="flex items-center gap-4 text-xs font-mono-num">
                      <div className="text-right">
                        <div className="text-slate-400">CLEARED</div>
                        <div className="text-base font-bold text-white">
                          {careerProgress.completedStageIds.length} / {CAREER_CIRCUIT.length}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-slate-400">BELTS WON</div>
                        <div className="text-base font-bold text-[#d4a853]">
                          {careerProgress.championshipBeltsWon}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-slate-400">PURSE</div>
                        <div className="text-base font-bold text-cyan-300">
                          {careerProgress.careerCredits} CR
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {CAREER_CIRCUIT.map((stage, idx) => {
                      const unlocked = isCareerStageUnlocked(idx, careerProgress);
                      const cleared = careerProgress.completedStageIds.includes(stage.id);
                      return (
                        <div
                          key={stage.id}
                          className={`p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
                            stage.isTitleBout
                              ? 'bg-[#12100b] border-[#d4a853]/55'
                              : unlocked
                                ? 'bg-[#07090f] border-white/14'
                                : 'bg-[#07090f]/60 border-white/6 opacity-65'
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-num uppercase">
                              <span
                                className={
                                  stage.isTitleBout ? 'text-[#d4a853] font-bold' : 'text-cyan-300'
                                }
                              >
                                {stage.eventBanner}
                              </span>
                              <span className="text-slate-600">·</span>
                              <span className="text-amber-300 font-bold">
                                {AI_DIFFICULTY_PROFILES[stage.difficulty].label} AI
                              </span>
                              <span className="text-slate-600">·</span>
                              <span className="text-slate-400">
                                {AI_PERSONALITY_PROFILES[stage.personality].label}
                              </span>
                              {cleared && (
                                <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> CLEARED
                                </span>
                              )}
                            </div>
                            <div className="font-display text-2xl font-extrabold uppercase text-white tracking-wide">
                              vs. {stage.rivalName}{' '}
                              <span className="text-slate-400 font-semibold text-lg">
                                “{stage.rivalNickname}”
                              </span>
                            </div>
                            <p className="text-xs text-slate-400">{stage.scoutingNote}</p>
                            <div className="text-[11px] font-mono-num text-slate-400 pt-0.5">
                              {stage.rounds} Rounds × {stage.roundDurationSec}s · Reward:{' '}
                              <span className="text-[#d4a853]">
                                +{stage.rewardCredits} CR &amp; “{stage.unlockTitle}” Title
                              </span>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={!unlocked}
                            onClick={() => onStartCareerStage(stage)}
                            className={`shrink-0 px-5 py-2.5 font-display text-xl font-extrabold tracking-widest uppercase flex items-center justify-center gap-2 cursor-pointer ${
                              !unlocked
                                ? 'bg-[#141824] text-slate-500 border border-white/10 cursor-not-allowed'
                                : stage.isTitleBout
                                  ? 'bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090f]'
                                  : 'bg-cyan-400 hover:bg-cyan-300 text-[#07090f]'
                            }`}
                          >
                            {unlocked ? (
                              <>
                                <Flame className="w-4 h-4" />
                                <span>{cleared ? 'Rematch' : 'Enter Bout'}</span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-4 h-4" />
                                <span>Locked</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 3: CHALLENGE MODE TRIALS */}
              {tab === 'challenge' && (
                <div className="space-y-4">
                  <div className="bg-[#07090f] border border-white/12 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-mono-num uppercase tracking-[0.24em] text-cyan-300">
                        SKILL TRIALS · MEDAL RANKED
                      </div>
                      <h3 className="font-display text-2xl font-extrabold uppercase text-white">
                        Combo, Defense &amp; Survival Challenges
                      </h3>
                    </div>
                    <p className="text-xs text-slate-400 max-w-md">
                      Sharpen timing under live round pressure. Pass objectives before time runs
                      out to earn Bronze, Silver, or Championship Gold medals.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {CHALLENGE_TRIALS.map((trial) => {
                      const rec = challengeRecords[trial.id];
                      return (
                        <div
                          key={trial.id}
                          className="bg-[#07090f] border border-white/12 p-4 flex flex-col justify-between gap-4"
                        >
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-mono-num uppercase tracking-widest text-[#d4a853]">
                                {trial.category} · {trial.durationSec}s
                              </span>
                              <span
                                className={`px-2 py-0.5 text-[10px] font-mono-num font-bold uppercase border ${medalBadgeStyle(
                                  rec?.medal,
                                )}`}
                              >
                                {rec?.medal && rec.medal !== 'none'
                                  ? `${rec.medal} MEDAL`
                                  : 'UNRANKED'}
                              </span>
                            </div>

                            <h4 className="font-display text-2xl font-extrabold uppercase text-white leading-tight">
                              {trial.title}
                            </h4>
                            <p className="text-xs text-slate-400 leading-relaxed">
                              {trial.description}
                            </p>

                            <div className="p-2.5 bg-[#0d111b] border border-white/10 text-xs font-mono-num text-cyan-200 flex items-center gap-2">
                              <Award className="w-4 h-4 text-[#d4a853] shrink-0" />
                              <span>{trial.objectiveSummary}</span>
                            </div>

                            {rec && (
                              <div className="text-[11px] font-mono-num text-slate-400">
                                Best Score:{' '}
                                <strong className="text-white">{rec.bestScore}</strong> · Cleared{' '}
                                {rec.completions}×
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => onStartChallenge(trial.id)}
                            className="w-full py-2.5 bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090f] font-display text-xl font-extrabold tracking-widest uppercase cursor-pointer"
                          >
                            Launch Trial
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* TAB 4: LOCAL WI-FI SHARED-SCREEN (2 PHONE CONTROLLERS) */}
              {tab === 'shared' && (
                <div className="bg-[#07090f] border border-white/12 p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-cyan-300">
                        LOCAL WI-FI · SHARED SCREEN
                      </div>
                      <h3 className="font-display text-2xl font-extrabold uppercase text-white mt-0.5">
                        Host Big-Screen Ring for 2 Phone Controllers
                      </h3>
                      <p className="text-sm text-slate-400 mt-1 max-w-2xl">
                        Display the live Vegas PPV 3D arena on this computer or TV while two friends
                        on the same Wi-Fi scan unique single-use QR codes to turn their phones into
                        low-latency touch/swipe/tilt fight-pads.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="text-xs text-slate-300 flex items-center gap-2">
                      <span className="font-mono-num uppercase text-slate-400">Rounds</span>
                      <select
                        value={rounds}
                        onChange={(e) => setRounds(Number(e.target.value))}
                        className="bg-[#121723] border border-white/15 px-3 py-2 text-white font-mono-num"
                      >
                        <option value={1}>1 Round</option>
                        <option value={2}>2 Rounds</option>
                        <option value={3}>3 Rounds</option>
                      </select>
                    </label>
                    <label className="text-xs text-slate-300 flex items-center gap-2">
                      <span className="font-mono-num uppercase text-slate-400">Clock</span>
                      <select
                        value={roundDurationSec}
                        onChange={(e) => setRoundDurationSec(Number(e.target.value))}
                        className="bg-[#121723] border border-white/15 px-3 py-2 text-white font-mono-num"
                      >
                        <option value={60}>60s</option>
                        <option value={90}>90s</option>
                        <option value={120}>120s</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => onCreateRoom('shared_screen', rounds, roundDurationSec)}
                      className="ml-auto px-6 py-3 bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090f] font-display text-2xl font-extrabold tracking-widest uppercase cursor-pointer"
                    >
                      Create Shared-Screen Room
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 5: PRIVATE FRIEND ROOM */}
              {tab === 'private' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-[#07090f] border border-white/12 p-5 space-y-4">
                    <div className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-[#d4a853]">
                      HOST PRIVATE 1V1
                    </div>
                    <h3 className="font-display text-2xl font-extrabold uppercase text-white">
                      Create Friend Room
                    </h3>
                    <p className="text-xs text-slate-400">
                      Each device renders its own arena view or connects a phone controller using
                      your 6-character room code.
                    </p>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => onCreateRoom('online_private', rounds, roundDurationSec)}
                        className="w-full py-2.5 bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090f] font-display text-xl font-extrabold tracking-widest uppercase cursor-pointer"
                      >
                        Host Desktop / Cross-Device Room
                      </button>
                      <button
                        type="button"
                        onClick={() => onCreateRoom('individual_mobile', rounds, roundDurationSec)}
                        className="w-full py-2.5 bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/40 text-violet-200 font-semibold text-sm cursor-pointer"
                      >
                        Host Individual Mobile 1v1 Room
                      </button>
                    </div>
                  </div>

                  <div className="bg-[#07090f] border border-white/12 p-5 space-y-4">
                    <div className="text-[11px] font-mono-num uppercase tracking-[0.2em] text-cyan-300">
                      JOIN BY CODE
                    </div>
                    <h3 className="font-display text-2xl font-extrabold uppercase text-white">
                      Enter Room Code
                    </h3>
                    <p className="text-xs text-slate-400">
                      Join a friend’s private room directly or pair this screen as a wireless phone
                      fight-pad.
                    </p>
                    <input
                      type="text"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="ROOM CODE (E.G. K7M4QX)"
                      maxLength={8}
                      aria-label="Private room code"
                      className="w-full px-3.5 py-2.5 bg-[#0d111b] border border-white/15 font-mono-num text-lg tracking-[0.2em] text-white focus:outline-none focus:border-[#d4a853]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={joinCode.trim().length < 4}
                        onClick={() => onJoinRoom(joinCode.trim().toUpperCase())}
                        className="flex-1 py-2.5 bg-cyan-400 hover:bg-cyan-300 disabled:opacity-40 text-[#07090f] font-display text-xl font-extrabold tracking-widest uppercase cursor-pointer"
                      >
                        Join Room
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenController(joinCode.trim().toUpperCase())}
                        className="px-4 py-2.5 bg-[#141926] border border-white/15 text-xs font-semibold text-slate-200 cursor-pointer"
                      >
                        As Phone
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 6: ONLINE MATCHMAKING */}
              {tab === 'online' && (
                <div className="space-y-4">
                  {matchmakingStatus?.searching ? (
                    <div className="bg-[#07090f] border border-[#d4a853]/45 p-6 text-center space-y-3">
                      <div className="font-display text-3xl font-extrabold uppercase text-[#d4a853] tracking-wider">
                        Searching{' '}
                        {matchmakingStatus.queueType === 'ranked' ? 'Ranked' : 'Quick Match'} Queue...
                      </div>
                      <p className="text-sm font-mono-num text-slate-300">
                        Wait Time: {matchmakingStatus.waitSec}s · Contenders in Queue:{' '}
                        {matchmakingStatus.playersInQueue}
                      </p>
                      <p className="text-xs text-slate-400">
                        Tip: Open a second browser tab and join the same queue to test live
                        server-authoritative matchmaking right away.
                      </p>
                      <button
                        type="button"
                        onClick={onLeaveMatchmaking}
                        className="px-5 py-2 bg-rose-950/70 hover:bg-rose-900/70 border border-rose-500/40 text-sm font-semibold text-rose-200 cursor-pointer"
                      >
                        Cancel Search
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="bg-[#07090f] border border-white/12 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-cyan-300 font-semibold text-xs font-mono-num uppercase tracking-wider">
                          <Users className="w-4 h-4" />
                          <span>UNRANKED ONLINE</span>
                        </div>
                        <h3 className="font-display text-2xl font-extrabold uppercase text-white">
                          Quick Match 1v1
                        </h3>
                        <p className="text-xs text-slate-400">
                          Fast 2-round bouts open to guests and signed-in accounts on our
                          server-authoritative 30Hz combat engine.
                        </p>
                        <button
                          type="button"
                          onClick={() => onJoinMatchmaking('quick_match')}
                          className="w-full py-2.5 bg-cyan-400 hover:bg-cyan-300 text-[#07090f] font-display text-xl font-extrabold tracking-widest uppercase cursor-pointer"
                        >
                          Find Quick Match
                        </button>
                      </div>

                      <div className="bg-[#07090f] border border-[#d4a853]/35 p-5 space-y-3">
                        <div className="flex items-center gap-2 text-[#d4a853] font-semibold text-xs font-mono-num uppercase tracking-wider">
                          <Shield className="w-4 h-4" />
                          <span>SEASON 1 RANKED · ELO</span>
                        </div>
                        <h3 className="font-display text-2xl font-extrabold uppercase text-white">
                          Ranked Division
                        </h3>
                        <p className="text-xs text-slate-400">
                          3-round official bouts with server-validated Elo ratings, XP, currency
                          rewards, and cosmetic unlocks. Cosmetics grant zero stat advantages.
                        </p>
                        {isAuthenticated ? (
                          <button
                            type="button"
                            onClick={() => onJoinMatchmaking('ranked')}
                            className="w-full py-2.5 bg-[#d4a853] hover:bg-[#e3ba68] text-[#07090f] font-display text-xl font-extrabold tracking-widest uppercase cursor-pointer"
                          >
                            Enter Ranked Queue
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onOpenAuth}
                            className="w-full py-2.5 bg-amber-500/20 hover:bg-amber-500/30 border border-[#d4a853]/50 text-[#f2d084] font-bold text-sm cursor-pointer"
                          >
                            Sign In Required for Ranked
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
