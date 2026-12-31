import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Compass,
  Hand,
  RefreshCw,
  Shield,
  Sliders,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { multiplayerClient, type ConnectionStatus } from '../client/multiplayerClient.ts';
import { FIGHTERS } from '../shared/catalog.ts';
import type {
  FighterId,
  MatchStateSnapshot,
  PunchType,
  RoomSlotSnapshot,
  ServerMessage,
} from '../shared/protocol.ts';
import { getAuthTokenOrNull } from '../lib/firebase.ts';
import { loadControlSettings, saveControlSettings } from '../game/controlSettings.ts';

interface MobileControllerViewProps {
  initialRoomCode?: string;
  initialPairingToken?: string;
  initialDisplayName?: string;
  onExit: () => void;
}

export const MobileControllerView: React.FC<MobileControllerViewProps> = ({
  initialRoomCode = '',
  initialPairingToken = '',
  initialDisplayName = '',
  onExit,
}) => {
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [pairingToken] = useState(initialPairingToken);
  const [displayName, setDisplayName] = useState(initialDisplayName || 'Phone Boxer');
  const [fighterId, setFighterId] = useState<FighterId>('vanguard');
  const [preferredSlot, setPreferredSlot] = useState<1 | 2>(1);

  const [connStatus, setConnStatus] = useState<ConnectionStatus>('disconnected');
  const [latencyMs, setLatencyMs] = useState(0);
  const [assignedSlot, setAssignedSlot] = useState<1 | 2 | null>(null);
  const [slots, setSlots] = useState<[RoomSlotSnapshot, RoomSlotSnapshot] | null>(null);
  const [ready, setReady] = useState(false);
  const [matchState, setMatchState] = useState<MatchStateSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const [controlCal] = useState(() => loadControlSettings());
  // Control mode: Contoured Fight-Pad vs Swipe Gesture Pad + Optional Motion Tilt
  const [swipeMode, setSwipeMode] = useState(false);
  const [motionEnabled, setMotionEnabled] = useState(false);
  const [motionError, setMotionError] = useState<string | null>(null);
  const [motionSensitivity, setMotionSensitivity] = useState(
    () => controlCal.mobile.gyroSensitivity,
  );
  const [neutralGamma, setNeutralGamma] = useState(0);
  const [neutralBeta, setNeutralBeta] = useState(45);
  const [guardHeld, setGuardHeld] = useState(false);
  const [joystickPos, setJoystickPos] = useState({ x: 0, y: 0 });
  const [joystickActive, setJoystickActive] = useState(false);
  const [activeStrike, setActiveStrike] = useState<PunchType | null>(null);
  const [activeDodge, setActiveDodge] = useState<'left' | 'right' | null>(null);
  const [lastGestureLabel, setLastGestureLabel] = useState<string>('');
  const [isLandscape, setIsLandscape] = useState(
    () => typeof window !== 'undefined' && window.innerWidth > window.innerHeight,
  );

  const joyCenterRef = useRef<{ x: number; y: number } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const lastMotionSendRef = useRef(0);
  const lastDodgeMotionRef = useRef(0);
  const smoothTiltRef = useRef({ x: 0, z: 0 });
  const latestOrientationRef = useRef({ beta: 45, gamma: 0 });
  const strikeTimerRef = useRef<number | null>(null);
  const dodgeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onResize = () => {
      setIsLandscape(window.innerWidth > window.innerHeight);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const unsubStatus = multiplayerClient.onStatusChange((st, lat) => {
      setConnStatus(st);
      setLatencyMs(lat);
    });

    const unsubMsg = multiplayerClient.onMessage((msg: ServerMessage) => {
      if (msg.type === 'room:joined') {
        if (msg.assignedSlot === 1 || msg.assignedSlot === 2) {
          setAssignedSlot(msg.assignedSlot);
          setSlots(msg.slots);
          setJoining(false);
          setErrorMsg(null);
        }
      } else if (msg.type === 'room:player_updated' || msg.type === 'room:ready_state') {
        setSlots(msg.slots);
      } else if (msg.type === 'match:state') {
        setMatchState(msg.state);
      } else if (msg.type === 'error') {
        setErrorMsg(msg.message);
        setJoining(false);
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, []);

  const handleJoin = useCallback(async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setErrorMsg('Enter a valid 6-character room code.');
      return;
    }
    setJoining(true);
    setErrorMsg(null);
    try {
      await multiplayerClient.connect();
      const idToken = await getAuthTokenOrNull();
      multiplayerClient.joinController({
        roomCode: cleanCode,
        pairingToken: pairingToken || undefined,
        preferredSlot: pairingToken ? undefined : preferredSlot,
        displayName: displayName.trim() || 'Phone Boxer',
        fighterId,
        idToken,
      });
    } catch (err) {
      setJoining(false);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reach room server.');
    }
  }, [roomCode, pairingToken, preferredSlot, displayName, fighterId]);

  const toggleReady = () => {
    const next = !ready;
    setReady(next);
    multiplayerClient.setReady(next);
    if (navigator.vibrate) navigator.vibrate(20);
  };

  const handleSelectFighter = (nextId: FighterId) => {
    setFighterId(nextId);
    if (assignedSlot) {
      multiplayerClient.selectFighter(nextId);
    }
  };

  // Optional DeviceOrientation motion tilt handler (footwork & slip dodge)
  const enableMotionControls = async () => {
    setMotionError(null);
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setMotionError('Motion sensors are unavailable in this browser. Touch fight-pad stays active.');
      return;
    }
    try {
      const devEvent = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof devEvent.requestPermission === 'function') {
        const result = await devEvent.requestPermission();
        if (result !== 'granted') {
          setMotionError('Motion permission declined. Falling back to touch fight-pad.');
          return;
        }
      }
      setNeutralBeta(latestOrientationRef.current.beta);
      setNeutralGamma(latestOrientationRef.current.gamma);
      setMotionEnabled(true);
    } catch {
      setMotionError('Motion sensor access requires HTTPS on supported mobile devices.');
    }
  };

  useEffect(() => {
    if (!motionEnabled || !assignedSlot) return;

    const onOrientation = (ev: DeviceOrientationEvent) => {
      if (ev.beta === null || ev.gamma === null) return;
      latestOrientationRef.current = { beta: ev.beta, gamma: ev.gamma };

      const rawX = ((ev.gamma - neutralGamma) / 28) * motionSensitivity;
      const rawZ = ((ev.beta - neutralBeta) / 26) * motionSensitivity;

      const deadX = Math.abs(rawX) < 0.16 ? 0 : Math.max(-1, Math.min(1, rawX));
      const deadZ = Math.abs(rawZ) < 0.18 ? 0 : Math.max(-1, Math.min(1, rawZ));

      smoothTiltRef.current.x = smoothTiltRef.current.x * 0.7 + deadX * 0.3;
      smoothTiltRef.current.z = smoothTiltRef.current.z * 0.7 + deadZ * 0.3;

      const now = performance.now();
      if (Math.abs(rawX) > 1.35 && now - lastDodgeMotionRef.current > 750) {
        lastDodgeMotionRef.current = now;
        const dir = rawX < 0 ? 'left' : 'right';
        multiplayerClient.sendDodge(dir);
        setLastGestureLabel(dir === 'left' ? 'TILT SLIP L' : 'TILT SLIP R');
      }

      if (now - lastMotionSendRef.current >= 65) {
        lastMotionSendRef.current = now;
        multiplayerClient.sendMove(
          Number(smoothTiltRef.current.x.toFixed(2)),
          Number(smoothTiltRef.current.z.toFixed(2)),
        );
      }
    };

    window.addEventListener('deviceorientation', onOrientation);
    return () => window.removeEventListener('deviceorientation', onOrientation);
  }, [motionEnabled, assignedSlot, neutralBeta, neutralGamma, motionSensitivity]);

  // Independent multi-touch virtual joystick handlers
  const handleJoystickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    joyCenterRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
    setJoystickActive(true);
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoystickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!joyCenterRef.current) return;
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoystickEnd = () => {
    joyCenterRef.current = null;
    setJoystickActive(false);
    setJoystickPos({ x: 0, y: 0 });
    multiplayerClient.sendMove(0, 0);
  };

  const updateJoystick = (clientX: number, clientY: number) => {
    if (!joyCenterRef.current) return;
    const maxRadius = isLandscape ? 40 : 48;
    const dx = clientX - joyCenterRef.current.x;
    const dy = clientY - joyCenterRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxRadius);
    const mag = clamped / maxRadius;
    const deadzone = controlCal.mobile.touchDeadzone;
    const activeMag = mag < deadzone ? 0 : (mag - deadzone) / Math.max(0.01, 1 - deadzone);
    const nx = dist > 2 ? (dx / dist) * activeMag : 0;
    const ny = dist > 2 ? (dy / dist) * activeMag : 0;
    setJoystickPos({ x: (dist > 2 ? dx / dist : 0) * clamped, y: (dist > 2 ? dy / dist : 0) * clamped });
    multiplayerClient.sendMove(Number(nx.toFixed(2)), Number(ny.toFixed(2)));
  };

  // Deliberate swipe-to-strike gesture surface
  const handleSwipeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    swipeStartRef.current = { x: e.clientX, y: e.clientY, ts: performance.now() };
  };

  const handleSwipeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!swipeStartRef.current) return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    const dist = Math.hypot(dx, dy);
    swipeStartRef.current = null;

    let punch: PunchType = 'jab';
    if (dist < controlCal.mobile.swipeThresholdPx) {
      punch = 'jab';
    } else if (Math.abs(dy) > Math.abs(dx)) {
      punch = dy < 0 ? 'uppercut' : 'cross';
    } else {
      punch = dx < 0 ? 'hook_l' : 'hook_r';
    }
    triggerPunch(punch);
  };

  const triggerPunch = (punch: PunchType) => {
    multiplayerClient.sendPunch(punch);
    setActiveStrike(punch);
    setLastGestureLabel(punch === 'hook_r' ? 'BODY HOOK' : punch.replace('_', ' ').toUpperCase());
    if (strikeTimerRef.current) window.clearTimeout(strikeTimerRef.current);
    strikeTimerRef.current = window.setTimeout(() => setActiveStrike(null), 130);
    if (controlCal.mobile.hapticsEnabled && navigator.vibrate) {
      navigator.vibrate(punch === 'jab' ? 16 : punch === 'uppercut' ? 38 : 26);
    }
  };

  const triggerDodge = (dir: 'left' | 'right') => {
    multiplayerClient.sendDodge(dir);
    setActiveDodge(dir);
    setLastGestureLabel(dir === 'left' ? 'SLIP LEFT' : 'SLIP RIGHT');
    if (dodgeTimerRef.current) window.clearTimeout(dodgeTimerRef.current);
    dodgeTimerRef.current = window.setTimeout(() => setActiveDodge(null), 150);
    if (controlCal.mobile.hapticsEnabled && navigator.vibrate) navigator.vibrate(14);
  };

  const myFighter =
    matchState && assignedSlot ? matchState.fighters[assignedSlot - 1] : null;
  const cornerAccentBorder =
    assignedSlot === 2 ? 'border-violet-400/50' : 'border-cyan-400/50';
  const cornerAccentText =
    assignedSlot === 2 ? 'text-violet-300' : 'text-cyan-300';

  return (
    <div
      className="fixed inset-0 z-40 bg-[#07090f] text-slate-100 flex flex-col touch-controller-surface overflow-x-hidden overflow-y-auto select-none"
      style={{
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* Vegas PPV Fight-Pad Top Telemetry Strip */}
      <header className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[#d4a853]/25 bg-[#0b0e16]">
        <button
          type="button"
          onClick={() => {
            multiplayerClient.leaveRoom();
            onExit();
          }}
          className="flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer px-2 py-1 bg-[#141926] border border-white/10"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Exit</span>
        </button>

        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-display font-extrabold text-sm tracking-[0.2em] text-[#d4a853] uppercase truncate">
            {assignedSlot ? `ROOM ${roomCode}` : 'ARENA RUSH FIGHT-PAD'}
          </span>
          {assignedSlot && (
            <span className={`text-[11px] font-mono-num font-bold ${cornerAccentText} shrink-0`}>
              CORNER {assignedSlot}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-mono-num shrink-0">
          {connStatus === 'connected' ? (
            <span className="flex items-center gap-1 text-emerald-300">
              <Wifi className="w-3.5 h-3.5" />
              <span>{latencyMs}ms</span>
            </span>
          ) : connStatus === 'connecting' || connStatus === 'reconnecting' ? (
            <span className="flex items-center gap-1 text-amber-300">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span className="uppercase">{connStatus}</span>
            </span>
          ) : (
            <span className="flex items-center gap-1 text-slate-400">
              <WifiOff className="w-3.5 h-3.5" />
              <span>READY TO PAIR</span>
            </span>
          )}
        </div>
      </header>

      {/* Pairing Setup Screen (Adaptive Portrait + Landscape 2-Column Layout) */}
      {!assignedSlot ? (
        <div className="flex-1 flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-2xl bg-[#0b0e16] border border-[#d4a853]/30 overflow-hidden shadow-2xl">
            <div className="h-[2px] bg-gradient-to-r from-cyan-400/75 via-[#d4a853] to-violet-400/75" />
            <div className="p-4 sm:p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
                <div>
                  <div className="text-[10px] font-mono-num tracking-[0.28em] text-[#d4a853] uppercase">
                    WIRELESS CONTROLLER PAIRING
                  </div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-wide text-white uppercase">
                    Connect Phone Fight-Pad
                  </h1>
                </div>
                <span className="text-[11px] font-mono-num text-slate-400">
                  {isLandscape ? 'LANDSCAPE DECK READY' : 'ROTATE FOR WIDE DECK'}
                </span>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="mb-3 px-3 py-2 bg-rose-950/75 border border-rose-500/45 text-xs text-rose-200"
                >
                  {errorMsg}
                </div>
              )}

              <div
                className={`grid gap-4 ${
                  isLandscape ? 'grid-cols-2 items-start' : 'grid-cols-1'
                }`}
              >
                {/* Left column: Room code, name, corner */}
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label
                        htmlFor="ctrl-room"
                        className="block text-[11px] font-mono-num uppercase tracking-wider text-slate-400 mb-1"
                      >
                        Room Code
                      </label>
                      <input
                        id="ctrl-room"
                        type="text"
                        value={roomCode}
                        onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                        placeholder="K7M4QX"
                        maxLength={8}
                        className="w-full px-3 py-2 bg-[#07090f] border border-white/15 font-mono-num text-base tracking-[0.22em] text-white focus:outline-none focus:border-[#d4a853]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="ctrl-name"
                        className="block text-[11px] font-mono-num uppercase tracking-wider text-slate-400 mb-1"
                      >
                        Corner Name
                      </label>
                      <input
                        id="ctrl-name"
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        maxLength={24}
                        className="w-full px-3 py-2 bg-[#07090f] border border-white/15 text-sm text-white focus:outline-none focus:border-[#d4a853]"
                      />
                    </div>
                  </div>

                  {!pairingToken && (
                    <div>
                      <span className="block text-[11px] font-mono-num uppercase tracking-wider text-slate-400 mb-1">
                        Corner Assignment
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setPreferredSlot(1)}
                          className={`py-2 text-xs font-bold tracking-wider uppercase border cursor-pointer transition-colors ${
                            preferredSlot === 1
                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                              : 'bg-[#07090f] border-white/10 text-slate-400'
                          }`}
                        >
                          Corner 1 · Cyan
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreferredSlot(2)}
                          className={`py-2 text-xs font-bold tracking-wider uppercase border cursor-pointer transition-colors ${
                            preferredSlot === 2
                              ? 'bg-violet-500/20 border-violet-400 text-violet-200'
                              : 'bg-[#07090f] border-white/10 text-slate-400'
                          }`}
                        >
                          Corner 2 · Violet
                        </button>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={joining}
                    onClick={() => void handleJoin()}
                    className="w-full py-3 bg-[#d4a853] hover:bg-[#e3ba68] active:scale-[0.99] disabled:opacity-50 text-[#07090f] font-display font-extrabold text-xl tracking-widest uppercase cursor-pointer transition-all"
                  >
                    {joining ? 'Connecting...' : 'Pair Fighter Corner'}
                  </button>
                </div>

                {/* Right column: Fighter roster picker */}
                <div>
                  <span className="block text-[11px] font-mono-num uppercase tracking-wider text-slate-400 mb-1.5">
                    Select Fighter
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {FIGHTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFighterId(f.id)}
                        className={`p-2.5 border text-left cursor-pointer transition-colors ${
                          fighterId === f.id
                            ? 'bg-[#161d2e] border-[#d4a853] text-white'
                            : 'bg-[#07090f] border-white/10 text-slate-400'
                        }`}
                      >
                        <div className="font-display font-bold text-base uppercase tracking-wide leading-tight">
                          {f.name}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {f.nickname} · {f.stance}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Paired Ergonomic Dual-Thumb Fight-Pad (Adaptive Landscape-First + Portrait Fallback) */
        <div className="flex-1 flex flex-col justify-between p-2.5 sm:p-3 gap-2 max-w-5xl w-full mx-auto">
          {/* Compact Fighter Status & Controls Mode Bar */}
          <div className="bg-[#0b0e16] border border-white/12 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3 min-w-0">
              <span className="font-display font-bold text-lg uppercase tracking-wider text-white truncate">
                {slots?.[assignedSlot - 1]?.displayName ?? displayName}
              </span>
              {myFighter ? (
                <div className="flex items-center gap-2.5">
                  <div className="w-20 sm:w-28">
                    <div className="flex justify-between text-[10px] font-mono-num text-slate-400">
                      <span>HP</span>
                      <span className="text-white">{Math.round(myFighter.hp)}</span>
                    </div>
                    <div className="h-1.5 bg-[#161c29] overflow-hidden">
                      <div
                        className={assignedSlot === 2 ? 'h-full bg-violet-400' : 'h-full bg-cyan-400'}
                        style={{ width: `${Math.max(0, Math.min(100, (myFighter.hp / myFighter.maxHp) * 100))}%` }}
                      />
                    </div>
                  </div>
                  <div className="w-16 sm:w-24">
                    <div className="flex justify-between text-[10px] font-mono-num text-slate-400">
                      <span>STM</span>
                      <span className="text-[#e6c27a]">{Math.round(myFighter.stamina)}</span>
                    </div>
                    <div className="h-1.5 bg-[#161c29] overflow-hidden">
                      <div
                        className={`h-full ${myFighter.exhausted ? 'bg-rose-500' : 'bg-[#d4a853]'}`}
                        style={{ width: `${Math.max(0, Math.min(100, (myFighter.stamina / myFighter.maxStamina) * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <span className="text-[11px] text-slate-400 hidden sm:inline">
                  Pick fighter & tap Ready
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setSwipeMode((v) => !v)}
                className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border cursor-pointer ${
                  swipeMode
                    ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                    : 'bg-[#121723] border-white/10 text-slate-300'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span>{swipeMode ? 'Swipe ON' : 'Fight-Pad'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  motionEnabled ? setMotionEnabled(false) : void enableMotionControls()
                }
                className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold border cursor-pointer ${
                  motionEnabled
                    ? 'bg-violet-500/25 border-violet-400 text-violet-200'
                    : 'bg-[#121723] border-white/10 text-slate-300'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>{motionEnabled ? 'Tilt ON' : 'Tilt'}</span>
              </button>

              {motionEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setNeutralBeta(latestOrientationRef.current.beta);
                      setNeutralGamma(latestOrientationRef.current.gamma);
                      setLastGestureLabel('CALIBRATED');
                    }}
                    className="px-2 py-1.5 text-[11px] bg-[#121723] border border-white/15 text-slate-200 cursor-pointer"
                  >
                    Zero
                  </button>
                  <label className="flex items-center gap-1 text-[10px] font-mono-num text-slate-400">
                    <Sliders className="w-3 h-3" />
                    <input
                      type="range"
                      min={0.5}
                      max={1.8}
                      step={0.1}
                      value={motionSensitivity}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setMotionSensitivity(val);
                        const latest = loadControlSettings();
                        saveControlSettings({
                          ...latest,
                          mobile: { ...latest.mobile, gyroSensitivity: val },
                        });
                      }}
                      className="w-14 accent-[#d4a853]"
                    />
                  </label>
                </>
              )}

              {(!matchState || matchState.phase === 'completed') && (
                <button
                  type="button"
                  onClick={toggleReady}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-extrabold uppercase tracking-wider cursor-pointer ${
                    ready
                      ? 'bg-emerald-400 text-[#07090f]'
                      : 'bg-[#d4a853] text-[#07090f]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{ready ? 'Ready' : 'Tap Ready'}</span>
                </button>
              )}

              {matchState?.phase === 'completed' && (
                <button
                  type="button"
                  onClick={() => multiplayerClient.requestRematch()}
                  className="px-3 py-1.5 bg-violet-500 hover:bg-violet-400 text-white text-xs font-extrabold uppercase tracking-wider cursor-pointer"
                >
                  Rematch
                </button>
              )}
            </div>
          </div>

          {/* Pre-match fighter selector strip */}
          {(!matchState || matchState.phase === 'lobby') && (
            <div className="grid grid-cols-4 gap-1.5">
              {FIGHTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => handleSelectFighter(f.id)}
                  className={`py-1.5 px-2 border text-[11px] font-display font-bold uppercase tracking-wider cursor-pointer ${
                    fighterId === f.id
                      ? 'bg-[#171f31] border-[#d4a853] text-white'
                      : 'bg-[#0b0e16] border-white/10 text-slate-400'
                  }`}
                >
                  {f.nickname}
                </button>
              ))}
            </div>
          )}

          {motionError && (
            <div className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-500/35 px-3 py-1.5">
              {motionError}
            </div>
          )}

          {/* Dual-Thumb Console Fight-Pad Deck (Landscape 2-column, Portrait stacked) */}
          <div
            className={`flex-1 grid gap-2.5 min-h-[210px] ${
              isLandscape ? 'grid-cols-[1fr_1.2fr]' : 'grid-cols-1'
            }`}
          >
            {/* LEFT THUMB DECK: Precision Analog Stick + Slip Paddles */}
            <div className="bg-[#0b0e16] border border-white/12 p-3 flex flex-col items-center justify-between gap-2.5">
              <div className="w-full flex items-center justify-between text-[10px] font-mono-num tracking-widest text-slate-500 uppercase">
                <span>FOOTWORK</span>
                {lastGestureLabel && <span className="text-[#d4a853]">{lastGestureLabel}</span>}
              </div>

              {/* Recessed Analog Stick Well */}
              <div
                onPointerDown={handleJoystickDown}
                onPointerMove={handleJoystickMove}
                onPointerUp={handleJoystickEnd}
                onPointerCancel={handleJoystickEnd}
                role="application"
                aria-label="Footwork virtual joystick"
                className={`relative rounded-full bg-[#06080d] border-2 flex items-center justify-center transition-colors ${
                  isLandscape ? 'w-32 h-32' : 'w-40 h-40'
                } ${joystickActive ? cornerAccentBorder : 'border-white/15'}`}
              >
                {/* Crosshair directional notches */}
                <div className="absolute inset-3 rounded-full border border-dashed border-white/10 pointer-events-none" />
                <div className="absolute top-1.5 w-1 h-2 bg-white/20 pointer-events-none" />
                <div className="absolute bottom-1.5 w-1 h-2 bg-white/20 pointer-events-none" />
                <div className="absolute left-1.5 h-1 w-2 bg-white/20 pointer-events-none" />
                <div className="absolute right-1.5 h-1 w-2 bg-white/20 pointer-events-none" />

                {/* Tactile Thumb Puck */}
                <div
                  className={`rounded-full border-2 shadow-lg pointer-events-none transition-transform duration-75 ${
                    isLandscape ? 'w-12 h-12' : 'w-14 h-14'
                  } ${
                    assignedSlot === 2
                      ? 'bg-[#1a1630] border-violet-400'
                      : 'bg-[#112430] border-cyan-400'
                  }`}
                  style={{
                    transform: `translate(${joystickPos.x}px, ${joystickPos.y}px)`,
                  }}
                />
              </div>

              {/* Ergonomic Slip Dodge Paddles */}
              <div className="grid grid-cols-2 gap-2 w-full max-w-[280px]">
                <button
                  type="button"
                  onPointerDown={() => triggerDodge('left')}
                  className={`py-2.5 border font-display font-bold text-base tracking-widest uppercase transition-all cursor-pointer ${
                    activeDodge === 'left'
                      ? 'bg-cyan-400 text-[#07090f] border-cyan-300 scale-[0.97]'
                      : 'bg-[#121723] border-white/15 text-slate-200'
                  }`}
                >
                  SLIP L
                </button>
                <button
                  type="button"
                  onPointerDown={() => triggerDodge('right')}
                  className={`py-2.5 border font-display font-bold text-base tracking-widest uppercase transition-all cursor-pointer ${
                    activeDodge === 'right'
                      ? 'bg-cyan-400 text-[#07090f] border-cyan-300 scale-[0.97]'
                      : 'bg-[#121723] border-white/15 text-slate-200'
                  }`}
                >
                  SLIP R
                </button>
              </div>
            </div>

            {/* RIGHT THUMB DECK: Contoured 5-Strike Cluster + Hold-to-Guard Bumper */}
            <div className="bg-[#0b0e16] border border-white/12 p-3 flex flex-col justify-between gap-2.5">
              {swipeMode ? (
                <div
                  onPointerDown={handleSwipeDown}
                  onPointerUp={handleSwipeUp}
                  className="flex-1 min-h-[135px] bg-[#06080d] border-2 border-dashed border-[#d4a853]/45 flex flex-col items-center justify-center text-center p-4"
                >
                  <div className="font-display text-2xl font-extrabold tracking-widest text-[#d4a853] uppercase">
                    SWIPE TO STRIKE
                  </div>
                  <p className="text-[11px] font-mono-num text-slate-400 mt-1">
                    TAP JAB · DOWN CROSS · L/R HOOK · UP UPPERCUT
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 flex-1">
                  <button
                    type="button"
                    onPointerDown={() => triggerPunch('jab')}
                    className={`min-h-[48px] font-display font-extrabold text-xl sm:text-2xl tracking-widest uppercase transition-all cursor-pointer border ${
                      activeStrike === 'jab'
                        ? 'bg-white text-[#07090f] border-white scale-[0.96]'
                        : 'bg-cyan-400 text-[#07090f] border-cyan-300'
                    }`}
                  >
                    JAB
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => triggerPunch('cross')}
                    className={`min-h-[48px] font-display font-extrabold text-xl sm:text-2xl tracking-widest uppercase transition-all cursor-pointer border ${
                      activeStrike === 'cross'
                        ? 'bg-white text-[#07090f] border-white scale-[0.96]'
                        : 'bg-slate-100 text-[#07090f] border-white/80'
                    }`}
                  >
                    CROSS
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => triggerPunch('hook_l')}
                    className={`min-h-[48px] font-display font-bold text-lg sm:text-xl tracking-widest uppercase transition-all cursor-pointer border ${
                      activeStrike === 'hook_l'
                        ? 'bg-violet-400 text-[#07090f] border-violet-300 scale-[0.96]'
                        : 'bg-[#161d2e] text-slate-100 border-violet-400/40'
                    }`}
                  >
                    L HOOK
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => triggerPunch('hook_r')}
                    className={`min-h-[48px] font-display font-bold text-lg sm:text-xl tracking-widest uppercase transition-all cursor-pointer border ${
                      activeStrike === 'hook_r'
                        ? 'bg-violet-400 text-[#07090f] border-violet-300 scale-[0.96]'
                        : 'bg-[#161d2e] text-slate-100 border-violet-400/40'
                    }`}
                  >
                    BODY HOOK
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => triggerPunch('uppercut')}
                    className={`col-span-2 min-h-[46px] font-display font-extrabold text-xl sm:text-2xl tracking-[0.16em] uppercase transition-all cursor-pointer border ${
                      activeStrike === 'uppercut'
                        ? 'bg-white text-[#07090f] border-white scale-[0.97]'
                        : 'bg-[#d4a853] text-[#07090f] border-[#e6c27a]'
                    }`}
                  >
                    UPPERCUT
                  </button>
                </div>
              )}

              {/* Full-width Hold-to-Guard Trigger */}
              <button
                type="button"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setGuardHeld(true);
                  multiplayerClient.sendGuard(true);
                  if (navigator.vibrate) navigator.vibrate(12);
                }}
                onPointerUp={() => {
                  setGuardHeld(false);
                  multiplayerClient.sendGuard(false);
                }}
                onPointerCancel={() => {
                  setGuardHeld(false);
                  multiplayerClient.sendGuard(false);
                }}
                className={`w-full py-3 font-display font-extrabold text-lg sm:text-xl tracking-[0.18em] uppercase flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                  guardHeld
                    ? 'bg-violet-500 border-violet-300 text-white scale-[0.98]'
                    : 'bg-[#121723] border-violet-400/40 text-violet-200'
                }`}
              >
                <Shield className="w-4 h-4" />
                <span>{guardHeld ? 'GUARD ACTIVE' : 'HOLD TO GUARD'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
