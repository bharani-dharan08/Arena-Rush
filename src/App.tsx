import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { BoxingArenaScene, type CameraMode, type GraphicsPreset } from './game/BoxingArenaScene.ts';
import { boxingAudio, type AudioSettings } from './game/audioEngine.ts';
import {
  buildHudControlsSummary,
  createDefaultControlSettings,
  loadControlSettings,
  saveControlSettings,
  type ControlSettings,
} from './game/controlSettings.ts';
import type { VictoryCutsceneFrame } from './game/victoryCutscene.ts';
import { BoxingSimulation } from './shared/combatEngine.ts';
import {
  AI_DIFFICULTY_PROFILES,
  type AiControllerConfig,
  type AiDifficulty,
  type AiPersonality,
  type PracticeDrillMode,
} from './shared/aiController.ts';
import {
  CHALLENGE_TRIALS,
  ChallengeTracker,
  PracticeTracker,
  loadCareerProgress,
  loadChallengeRecords,
  recordCareerVictory,
  saveCareerProgress,
  saveChallengeRecord,
  type CareerProgress,
  type CareerStage,
  type ChallengeHudSnapshot,
  type ChallengeRecordsMap,
  type ChallengeTrialId,
  type PracticeTelemetry,
  type SoloModeKind,
} from './shared/gameModes.ts';
import { getFighterById } from './shared/catalog.ts';
import type {
  ConfirmedHitEvent,
  DodgeDirection,
  FighterId,
  MatchCompletedPayload,
  MatchStateSnapshot,
  PunchType,
  RoomMode,
  ServerMessage,
} from './shared/protocol.ts';
import { multiplayerClient } from './client/multiplayerClient.ts';
import { auth, authFetch, getAuthTokenOrNull } from './lib/firebase.ts';
import { TitleScreen } from './components/TitleScreen.tsx';
import { MatchHud } from './components/MatchHud.tsx';
import { MobileControllerView } from './components/MobileControllerView.tsx';
import {
  LobbyModal,
  type ActiveRoomSession,
  type LobbyTab,
  type PracticeStartConfig,
} from './components/LobbyModal.tsx';
import {
  AuthModal,
  LeaderboardModal,
  ProfileModal,
  SettingsModal,
  type ClientProfileData,
  type MatchHistoryRow,
} from './components/PlatformPanels.tsx';
import { MatchResultModal, PauseModal } from './components/MatchOverlays.tsx';
import { VictoryCutsceneOverlay } from './components/VictoryCutsceneOverlay.tsx';

type AppShellState = 'title' | 'playing' | 'paused' | 'victory_cutscene' | 'gameover';

function createShowcaseSnapshot(
  p1Fighter: FighterId,
  p1Glove: string,
  p2Fighter: FighterId,
  p2Name: string,
): MatchStateSnapshot {
  const sim = new BoxingSimulation({
    matchId: 'showcase',
    rounds: 3,
    roundDurationSec: 90,
    p1: { fighterId: p1Fighter, gloveId: p1Glove, displayName: 'Marcus Vance' },
    p2: { fighterId: p2Fighter, gloveId: 'violet_pulse', displayName: p2Name },
    skipCountdown: true,
  });
  return sim.getSnapshot();
}

export default function App() {
  // Check URL query params for direct QR Phone Controller pairing or deterministic inspection hooks
  const urlParams = new URLSearchParams(window.location.search);
  const initialControllerMode = urlParams.get('mode') === 'controller';
  const initialRoomParam = urlParams.get('room') || '';
  const initialTokenParam = urlParams.get('token') || '';
  const autoStartParam = urlParams.get('autostart') === '1';
  const cameraParam = urlParams.get('camera') as CameraMode | null;
  const demoModeParam = urlParams.get('demo');
  const demoTabParam = urlParams.get('tab');
  const demoSeekParam = urlParams.get('seek');
  const demoWinnerParam = urlParams.get('winner');
  const difficultyParam = urlParams.get('difficulty') as AiDifficulty | null;
  const drillParam = urlParams.get('drill') as PracticeDrillMode | null;

  const [controllerMode, setControllerMode] = useState(initialControllerMode);
  const [controllerRoomPrefill, setControllerRoomPrefill] = useState(initialRoomParam);

  const [shellState, setShellState] = useState<AppShellState>('title');
  const [isMultiplayerMatch, setIsMultiplayerMatch] = useState(false);
  const [localSlot, setLocalSlot] = useState<1 | 2 | 'host' | 'spectator'>(1);

  const [selectedFighter, setSelectedFighter] = useState<FighterId>('vanguard');
  const [opponentFighter, setOpponentFighter] = useState<FighterId>('striker');
  const [selectedGlove, setSelectedGlove] = useState<string>('obsidian_pro');

  // Solo Modes State (Practice Lab, AI Career Circuit, Challenge Trials)
  const [soloModeKind, setSoloModeKind] = useState<SoloModeKind>('practice');
  const [careerProgress, setCareerProgress] = useState<CareerProgress>(() =>
    loadCareerProgress(),
  );
  const [challengeRecords, setChallengeRecords] = useState<ChallengeRecordsMap>(() =>
    loadChallengeRecords(),
  );
  const [activeCareerStage, setActiveCareerStage] = useState<CareerStage | null>(null);
  const [activeChallengeId, setActiveChallengeId] = useState<ChallengeTrialId | null>(null);
  const [practiceTelemetry, setPracticeTelemetry] = useState<PracticeTelemetry | null>(null);
  const [challengeHud, setChallengeHud] = useState<ChallengeHudSnapshot | null>(null);
  const [opponentTag, setOpponentTag] = useState<string | null>(null);
  const [lastGuardBreakTick, setLastGuardBreakTick] = useState(0);

  // Modals
  const [lobbyOpen, setLobbyOpen] = useState(false);
  const [lobbyInitialTab, setLobbyInitialTab] = useState<LobbyTab>('practice');
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
    'settings' | 'controls' | 'legal'
  >('settings');

  // Auth & PostgreSQL Profile State
  const [profile, setProfile] = useState<ClientProfileData | null>(null);
  const [matchHistory, setMatchHistory] = useState<MatchHistoryRow[]>([]);

  // Multiplayer Room & Matchmaking State
  const [activeRoom, setActiveRoom] = useState<ActiveRoomSession | null>(null);
  const [matchmakingStatus, setMatchmakingStatus] = useState<{
    searching: boolean;
    queueType: 'quick_match' | 'ranked';
    waitSec: number;
    playersInQueue: number;
  } | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState(0);
  const [reconnectingSlot, setReconnectingSlot] = useState<1 | 2 | null>(null);
  const [reconnectingGrace, setReconnectingGrace] = useState(15);

  // HUD & Match Result State (throttled updates; canvas stays isolated in ref)
  const [hudState, setHudState] = useState<MatchStateSnapshot>(() =>
    createShowcaseSnapshot('vanguard', 'obsidian_pro', 'striker', 'Cobalt Flash'),
  );
  const [lastHit, setLastHit] = useState<ConfirmedHitEvent | null>(null);
  const [matchResult, setMatchResult] = useState<MatchCompletedPayload | null>(null);
  const [cutsceneFrame, setCutsceneFrame] = useState<VictoryCutsceneFrame | null>(null);
  const [replayingKo, setReplayingKo] = useState(false);

  // Settings, Controls & Accessibility
  const [audioSettings, setAudioSettings] = useState<AudioSettings>(() =>
    boxingAudio.getSettings(),
  );
  const [controlSettings, setControlSettings] = useState<ControlSettings>(() =>
    loadControlSettings(),
  );
  const [graphicsPreset, setGraphicsPreset] = useState<GraphicsPreset>('standard');
  const [reducedMotion, setReducedMotion] = useState(() =>
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  );
  const [reducedEffects, setReducedEffects] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('title');
  const [isTouchViewport, setIsTouchViewport] = useState(() => window.innerWidth < 820);

  const controlsSummary = useMemo(
    () => buildHudControlsSummary(controlSettings.bindings),
    [controlSettings.bindings],
  );

  // Stable Refs for WebGL canvas & simulation loop (zero React re-mounts)
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<BoxingArenaScene | null>(null);
  const practiceSimRef = useRef<BoxingSimulation | null>(null);
  const aiConfigRef = useRef<AiControllerConfig>({
    difficulty: 'medium',
    personality: 'balanced',
    drillMode: 'free_spar',
  });
  const practiceTrackerRef = useRef<PracticeTracker | null>(null);
  const challengeTrackerRef = useRef<ChallengeTracker | null>(null);
  const soloModeRef = useRef<SoloModeKind>('practice');
  const activeCareerStageRef = useRef<CareerStage | null>(null);
  const activeChallengeIdRef = useRef<ChallengeTrialId | null>(null);
  const controlSettingsRef = useRef<ControlSettings>(controlSettings);

  const shellStateRef = useRef<AppShellState>('title');
  const isMultiplayerRef = useRef(false);
  const localSlotRef = useRef<1 | 2 | 'host' | 'spectator'>(1);
  const keysHeldRef = useRef<Set<string>>(new Set());
  const lastHudSyncRef = useRef(0);
  const lastNetMoveSendRef = useRef(0);
  const replayFramesRef = useRef<MatchStateSnapshot[]>([]);
  const replayCursorRef = useRef(0);
  const replayingKoRef = useRef(false);
  const practiceStartTimeRef = useRef(0);
  const lastPracticeConfigRef = useRef<PracticeStartConfig>({
    rounds: 3,
    roundDurationSec: 90,
    difficulty: 'medium',
    personality: 'balanced',
    drillMode: 'free_spar',
  });
  const latestHudSnapshotRef = useRef<MatchStateSnapshot>(hudState);

  shellStateRef.current = shellState;
  isMultiplayerRef.current = isMultiplayerMatch;
  localSlotRef.current = localSlot;
  replayingKoRef.current = replayingKo;
  latestHudSnapshotRef.current = hudState;
  soloModeRef.current = soloModeKind;
  activeCareerStageRef.current = activeCareerStage;
  activeChallengeIdRef.current = activeChallengeId;
  controlSettingsRef.current = controlSettings;

  // Mirror shell state to document.body.dataset.state for deterministic accessibility & tests
  useEffect(() => {
    document.body.dataset.state = shellState;
  }, [shellState]);

  useEffect(() => {
    document.body.classList.toggle('high-contrast', highContrast);
  }, [highContrast]);

  useEffect(() => {
    const onResize = () => setIsTouchViewport(window.innerWidth < 820);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleUpdateControls = useCallback((next: ControlSettings) => {
    setControlSettings(next);
    saveControlSettings(next);
  }, []);

  const handleResetControls = useCallback(() => {
    const defaults = createDefaultControlSettings();
    setControlSettings(defaults);
    saveControlSettings(defaults);
  }, []);

  // Load authenticated PostgreSQL profile
  const loadAccountProfile = useCallback(async () => {
    try {
      const res = await authFetch('/api/profile');
      if (!res.ok) return;
      const data = await res.json();
      if (data.profile) {
        setProfile(data.profile);
        setSelectedFighter(data.profile.selectedFighter);
        setSelectedGlove(data.profile.selectedGlove);
      }
      if (Array.isArray(data.history)) {
        setMatchHistory(data.history);
      }
    } catch {
      // Not signed in or transient error
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      if (user) {
        void loadAccountProfile();
      } else {
        setProfile(null);
        setMatchHistory([]);
      }
    });
    return () => unsub();
  }, [loadAccountProfile]);

  // Helper to apply local or networked combat input
  const dispatchMove = useCallback((x: number, z: number) => {
    if (isMultiplayerRef.current) {
      if (localSlotRef.current === 1 || localSlotRef.current === 2) {
        multiplayerClient.sendMove(x, z);
      }
    } else if (practiceSimRef.current) {
      practiceSimRef.current.setMoveInput(1, x, z, performance.now() / 1000);
    }
  }, []);

  const dispatchPunch = useCallback((punch: PunchType) => {
    boxingAudio.unlock();
    boxingAudio.playWhoosh(punch === 'jab' ? 'light' : punch === 'cross' ? 'medium' : 'heavy');
    if (isMultiplayerRef.current) {
      if (localSlotRef.current === 1 || localSlotRef.current === 2) {
        multiplayerClient.sendPunch(punch);
      }
    } else if (practiceSimRef.current) {
      practiceSimRef.current.queuePunchInput(1, punch);
    }
  }, []);

  const dispatchGuard = useCallback((active: boolean) => {
    if (isMultiplayerRef.current) {
      if (localSlotRef.current === 1 || localSlotRef.current === 2) {
        multiplayerClient.sendGuard(active);
      }
    } else if (practiceSimRef.current) {
      practiceSimRef.current.setGuardInput(1, active);
    }
  }, []);

  const dispatchDodge = useCallback((dir: DodgeDirection) => {
    boxingAudio.unlock();
    boxingAudio.playWhoosh('light');
    if (isMultiplayerRef.current) {
      if (localSlotRef.current === 1 || localSlotRef.current === 2) {
        multiplayerClient.sendDodge(dir);
      }
    } else if (practiceSimRef.current) {
      practiceSimRef.current.queueDodgeInput(1, dir);
    }
  }, []);

  const launchVictoryCutscene = useCallback(
    (
      result: MatchCompletedPayload,
      options?: { seekSec?: number; winnerFighterId?: FighterId },
    ) => {
      setMatchResult(result);
      setReplayingKo(false);
      keysHeldRef.current.clear();

      if (result.winnerSlot !== 1 && result.winnerSlot !== 2) {
        sceneRef.current?.stopVictoryCutscene();
        setCutsceneFrame(null);
        setShellState('gameover');
        return;
      }

      const winnerSlot = result.winnerSlot;
      const winnerStat = result.stats[winnerSlot - 1];
      const winnerFighterId =
        options?.winnerFighterId ??
        latestHudSnapshotRef.current.fighters[winnerSlot - 1]?.fighterId ??
        (winnerSlot === 1 ? selectedFighter : opponentFighter);
      const archetype = getFighterById(winnerFighterId);

      setShellState('victory_cutscene');
      setCameraMode('victory_cutscene');
      boxingAudio.playVictoryFanfare();

      sceneRef.current?.startVictoryCutscene(
        {
          winnerSlot,
          winnerName: winnerStat?.displayName || archetype.name,
          winnerNickname: archetype.nickname,
          winReason: result.winReason,
          reducedMotion,
        },
        {
          seekSec: options?.seekSec,
          onFrame: (frame) => {
            if (frame.enteredBeltPresentation || frame.enteredBeltHoist) {
              boxingAudio.playBeltPresentationChime();
            }
            setCutsceneFrame(frame);
          },
          onComplete: () => {
            setShellState('gameover');
          },
        },
      );
    },
    [opponentFighter, reducedMotion, selectedFighter],
  );

  const handleSkipVictoryCutscene = useCallback(() => {
    if (sceneRef.current?.isVictoryCutsceneActive()) {
      sceneRef.current.skipVictoryCutscene();
    } else {
      setShellState('gameover');
    }
  }, []);

  const launchVictoryCutsceneRef = useRef(launchVictoryCutscene);
  launchVictoryCutsceneRef.current = launchVictoryCutscene;

  // Unified Solo Bout Launcher (Practice Lab, AI Career Circuit, Challenge Mode)
  const launchSoloSimulation = useCallback(
    (params: {
      kind: SoloModeKind;
      matchId: string;
      rounds: number;
      roundDurationSec: number;
      p2FighterId: FighterId;
      p2GloveId: string;
      p2DisplayName: string;
      aiConfig: AiControllerConfig;
      opponentBadge: string;
      careerStage: CareerStage | null;
      challengeId: ChallengeTrialId | null;
      skipCountdown?: boolean;
    }) => {
      boxingAudio.unlock();
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      keysHeldRef.current.clear();

      const sim = new BoxingSimulation({
        matchId: params.matchId,
        rounds: params.rounds,
        roundDurationSec: params.roundDurationSec,
        p1: {
          fighterId: selectedFighter,
          gloveId: selectedGlove,
          displayName: profile?.displayName || 'Challenger',
        },
        p2: {
          fighterId: params.p2FighterId,
          gloveId: params.p2GloveId,
          displayName: params.p2DisplayName,
        },
        skipCountdown: params.skipCountdown ?? false,
      });

      practiceSimRef.current = sim;
      aiConfigRef.current = params.aiConfig;
      practiceStartTimeRef.current = Date.now();
      replayFramesRef.current = [];

      setSoloModeKind(params.kind);
      setActiveCareerStage(params.careerStage);
      setActiveChallengeId(params.challengeId);
      setOpponentTag(params.opponentBadge);

      if (params.kind === 'practice') {
        const tracker = new PracticeTracker(params.aiConfig.drillMode ?? 'free_spar');
        practiceTrackerRef.current = tracker;
        challengeTrackerRef.current = null;
        setPracticeTelemetry(tracker.getSnapshot());
        setChallengeHud(null);
      } else if (params.kind === 'challenge' && params.challengeId) {
        const tracker = new ChallengeTracker(params.challengeId);
        challengeTrackerRef.current = tracker;
        practiceTrackerRef.current = null;
        setChallengeHud(tracker.getSnapshot());
        setPracticeTelemetry(null);
      } else {
        practiceTrackerRef.current = null;
        challengeTrackerRef.current = null;
        setPracticeTelemetry(null);
        setChallengeHud(null);
      }

      sceneRef.current?.stopVictoryCutscene();
      setCutsceneFrame(null);
      setReplayingKo(false);
      setMatchResult(null);
      setIsMultiplayerMatch(false);
      setLocalSlot(1);
      setLobbyOpen(false);
      setShellState('playing');
      setCameraMode('broadcast');
      sceneRef.current?.setCameraMode('broadcast');
      const snap = sim.getSnapshot();
      sceneRef.current?.setMatchState(snap);
      setHudState(snap);
      if (params.skipCountdown) boxingAudio.playBell(1);
    },
    [selectedFighter, selectedGlove, profile?.displayName],
  );

  // Start Solo Practice Bout
  const startPracticeBout = useCallback(
    (config: PracticeStartConfig, skipCountdown = false) => {
      lastPracticeConfigRef.current = config;
      const oppArch = getFighterById(opponentFighter);
      const diffLabel = AI_DIFFICULTY_PROFILES[config.difficulty].label;
      launchSoloSimulation({
        kind: 'practice',
        matchId: `practice_${Date.now()}`,
        rounds: config.rounds,
        roundDurationSec: config.roundDurationSec,
        p2FighterId: opponentFighter,
        p2GloveId: 'violet_pulse',
        p2DisplayName:
          config.drillMode === 'stationary' ? 'Heavy Bag Partner' : oppArch.nickname,
        aiConfig: {
          difficulty: config.difficulty,
          personality: config.personality,
          drillMode: config.drillMode,
        },
        opponentBadge:
          config.drillMode === 'free_spar'
            ? `${diffLabel} AI`
            : config.drillMode.replace('_', ' '),
        careerStage: null,
        challengeId: null,
        skipCountdown,
      });
    },
    [launchSoloSimulation, opponentFighter],
  );

  const startCareerBout = useCallback(
    (stage: CareerStage) => {
      setOpponentFighter(stage.rivalFighterId);
      launchSoloSimulation({
        kind: 'career',
        matchId: `career_${stage.id}_${Date.now()}`,
        rounds: stage.rounds,
        roundDurationSec: stage.roundDurationSec,
        p2FighterId: stage.rivalFighterId,
        p2GloveId: stage.rivalGloveId,
        p2DisplayName: stage.rivalName,
        aiConfig: {
          difficulty: stage.difficulty,
          personality: stage.personality,
          drillMode: 'free_spar',
        },
        opponentBadge: `${AI_DIFFICULTY_PROFILES[stage.difficulty].label} · ${stage.rivalNickname}`,
        careerStage: stage,
        challengeId: null,
        skipCountdown: false,
      });
    },
    [launchSoloSimulation],
  );

  const startChallengeTrial = useCallback(
    (trialId: ChallengeTrialId) => {
      const def = CHALLENGE_TRIALS.find((t) => t.id === trialId) ?? CHALLENGE_TRIALS[0];
      setOpponentFighter(def.opponentFighterId);
      launchSoloSimulation({
        kind: 'challenge',
        matchId: `challenge_${def.id}_${Date.now()}`,
        rounds: 1,
        roundDurationSec: def.durationSec,
        p2FighterId: def.opponentFighterId,
        p2GloveId: 'cobalt_strike',
        p2DisplayName: def.opponentName,
        aiConfig: {
          difficulty: def.opponentDifficulty,
          personality: def.opponentPersonality,
          drillMode: def.drillMode,
        },
        opponentBadge: def.category,
        careerStage: null,
        challengeId: def.id,
        skipCountdown: false,
      });
    },
    [launchSoloSimulation],
  );

  const handleInstantResetPractice = useCallback(() => {
    const sim = practiceSimRef.current;
    if (!sim || isMultiplayerRef.current) return;
    sim.resetBoutState(true);
    practiceTrackerRef.current?.reset();
    if (practiceTrackerRef.current) {
      setPracticeTelemetry(practiceTrackerRef.current.getSnapshot());
    }
    const snap = sim.getSnapshot();
    sceneRef.current?.setMatchState(snap);
    setHudState(snap);
    boxingAudio.playBell(1);
  }, []);

  // Mount Three.js Arena Scene ONCE in isolated container
  useEffect(() => {
    if (controllerMode || !canvasMountRef.current) return;

    const initialSnap = createShowcaseSnapshot(
      selectedFighter,
      selectedGlove,
      opponentFighter,
      'Sparring Pro',
    );
    const arena = new BoxingArenaScene(canvasMountRef.current, initialSnap, {
      reducedMotion,
      reducedEffects,
      graphicsPreset,
    });
    sceneRef.current = arena;
    (window as unknown as { __arenaSceneFps?: () => number }).__arenaSceneFps = () =>
      sceneRef.current?.getFps() ?? 0;

    arena.setOnTick((dt) => {
      // Slow-motion KO replay playback
      if (replayingKoRef.current && replayFramesRef.current.length > 1) {
        replayCursorRef.current =
          (replayCursorRef.current + dt * 11) % replayFramesRef.current.length;
        const frame = replayFramesRef.current[Math.floor(replayCursorRef.current)];
        if (frame) arena.setMatchState(frame);
        return;
      }

      if (shellStateRef.current !== 'playing') return;

      // Read continuous movement via customizable keybindings (+ Arrow fallback)
      const keys = keysHeldRef.current;
      const b = controlSettingsRef.current.bindings;
      const moveX =
        (keys.has(b.moveRight) || keys.has('ArrowRight') ? 1 : 0) -
        (keys.has(b.moveLeft) || keys.has('ArrowLeft') ? 1 : 0);
      const moveZ =
        (keys.has(b.moveDown) || keys.has('ArrowDown') ? 1 : 0) -
        (keys.has(b.moveUp) || keys.has('ArrowUp') ? 1 : 0);

      if (isMultiplayerRef.current) {
        const now = performance.now();
        if (
          (localSlotRef.current === 1 || localSlotRef.current === 2) &&
          now - lastNetMoveSendRef.current >= 50
        ) {
          lastNetMoveSendRef.current = now;
          multiplayerClient.sendMove(moveX, moveZ);
        }
        return;
      }

      // Local Solo Simulation step (Practice / AI Career / Challenge Mode)
      const sim = practiceSimRef.current;
      if (!sim) return;

      sim.setMoveInput(1, moveX, moveZ, performance.now() / 1000);
      sim.updateAiController(dt, 2, aiConfigRef.current);
      const events = sim.step(dt);

      if (events.countdownTick !== null) {
        boxingAudio.playCountdownBeep(events.countdownTick === 0);
      }

      for (const hit of events.hits) {
        arena.triggerImpactFeedback(hit);
        boxingAudio.playImpact({
          weight: hit.weight,
          blocked: hit.blocked,
          counter: hit.counter,
        });
        setLastHit(hit);
      }

      if (events.guardBreaks.length > 0) {
        setLastGuardBreakTick(sim.tick);
      }

      for (const kd of events.knockdowns) {
        boxingAudio.playKnockdown(kd.isKo);
      }

      if (events.roundEnded) {
        boxingAudio.playBell(2);
      }

      const snap = sim.getSnapshot();
      arena.setMatchState(snap);

      // Update mode trackers
      let latestPracticeTel: PracticeTelemetry | null = null;
      let latestChallengeSnap: ChallengeHudSnapshot | null = null;

      if (practiceTrackerRef.current) {
        latestPracticeTel = practiceTrackerRef.current.update(events);
      }
      if (challengeTrackerRef.current) {
        latestChallengeSnap = challengeTrackerRef.current.update(dt, events, snap);
      }

      // Keep ring buffer of recent frames for slow-mo KO replay
      if (sim.phase === 'fighting' || sim.phase === 'ko_slowmo') {
        replayFramesRef.current.push(snap);
        if (replayFramesRef.current.length > 120) {
          replayFramesRef.current.shift();
        }
      }

      // Throttle React HUD state updates to ~15Hz so WebGL never stalls
      const now = performance.now();
      if (
        now - lastHudSyncRef.current >= 65 ||
        events.hits.length > 0 ||
        events.dodgedStrikes.length > 0 ||
        events.matchCompleted
      ) {
        lastHudSyncRef.current = now;
        setHudState(snap);
        if (latestPracticeTel) setPracticeTelemetry(latestPracticeTel);
        if (latestChallengeSnap) setChallengeHud(latestChallengeSnap);
      }

      if (events.matchCompleted) {
        const elapsed = Date.now() - practiceStartTimeRef.current;
        const [f1, f2] = sim.fighters;

        let resolvedWinner: 1 | 2 | null = events.matchCompleted.winnerSlot;
        let resolvedReason = events.matchCompleted.winReason;

        // Persist Career victory if player beat the rival
        if (
          soloModeRef.current === 'career' &&
          activeCareerStageRef.current &&
          resolvedWinner === 1
        ) {
          const stageId = activeCareerStageRef.current.id;
          setCareerProgress((prev) => {
            const { next } = recordCareerVictory(prev, stageId);
            saveCareerProgress(next);
            return next;
          });
        }

        // Evaluate and persist Challenge trial result
        if (
          soloModeRef.current === 'challenge' &&
          activeChallengeIdRef.current &&
          challengeTrackerRef.current
        ) {
          const finalChallenge = challengeTrackerRef.current.getSnapshot();
          setChallengeHud(finalChallenge);
          const trialId = activeChallengeIdRef.current;
          setChallengeRecords((prev) =>
            saveChallengeRecord(prev, trialId, finalChallenge.score, finalChallenge.medal),
          );
          resolvedWinner = finalChallenge.passed ? 1 : 2;
          resolvedReason = finalChallenge.passed ? 'decision' : 'ko';
        }

        const completedPayload: MatchCompletedPayload = {
          matchId: sim.matchId,
          mode: 'online_private',
          winnerSlot: resolvedWinner,
          winReason: resolvedReason,
          durationMs: elapsed,
          roundsCompleted: sim.round,
          persisted: false,
          stats: [
            {
              slot: 1,
              displayName: f1.displayName,
              damageDealt: Math.round(f1.damageDealt),
              hitsLanded: f1.hitsLanded,
              hitsThrown: f1.hitsThrown,
              knockdowns: f2.knockdowns,
            },
            {
              slot: 2,
              displayName: f2.displayName,
              damageDealt: Math.round(f2.damageDealt),
              hitsLanded: f2.hitsLanded,
              hitsThrown: f2.hitsThrown,
              knockdowns: f1.knockdowns,
            },
          ],
        };
        launchVictoryCutsceneRef.current(completedPayload, {
          winnerFighterId:
            completedPayload.winnerSlot === 2 ? f2.fighterId : f1.fighterId,
        });
      }
    });

    return () => {
      arena.dispose();
      sceneRef.current = null;
    };
  }, [controllerMode]);

  // Preview fighter/glove changes on title screen
  useEffect(() => {
    sceneRef.current?.previewFighters(
      selectedFighter,
      selectedGlove,
      opponentFighter,
      'violet_pulse',
    );
  }, [selectedFighter, selectedGlove, opponentFighter]);

  // Sync settings to 3D engine
  useEffect(() => {
    sceneRef.current?.setGraphicsPreset(graphicsPreset);
  }, [graphicsPreset]);

  useEffect(() => {
    sceneRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    sceneRef.current?.setReducedEffects(reducedEffects);
  }, [reducedEffects]);

  // Support deterministic URL boot hooks for inspection & quick demos
  useEffect(() => {
    if (controllerMode) return;
    if (demoModeParam === 'hub') {
      const validTabs: LobbyTab[] = [
        'practice',
        'career',
        'challenge',
        'shared',
        'private',
        'online',
      ];
      if (demoTabParam && validTabs.includes(demoTabParam as LobbyTab)) {
        setLobbyInitialTab(demoTabParam as LobbyTab);
      }
      setLobbyOpen(true);
      return;
    }

    if (demoModeParam === 'settings') {
      if (demoTabParam === 'controls' || demoTabParam === 'legal') {
        setSettingsInitialTab(demoTabParam);
      }
      setSettingsOpen(true);
      return;
    }

    if (demoModeParam === 'victory') {
      const winnerSlot: 1 | 2 = demoWinnerParam === '2' ? 2 : 1;
      const demoSnap = createShowcaseSnapshot(
        selectedFighter,
        selectedGlove,
        opponentFighter,
        'Cobalt Flash',
      );
      sceneRef.current?.setMatchState(demoSnap);
      setHudState(demoSnap);
      const parsedSeek =
        demoSeekParam !== null && !Number.isNaN(Number(demoSeekParam))
          ? Number(demoSeekParam)
          : undefined;
      const demoResult: MatchCompletedPayload = {
        matchId: 'championship_showcase',
        mode: 'online_private',
        winnerSlot,
        winReason: 'ko',
        durationMs: 142_000,
        roundsCompleted: 2,
        persisted: false,
        stats: [
          {
            slot: 1,
            displayName: 'Marcus Vance',
            damageDealt: 184,
            hitsLanded: 34,
            hitsThrown: 52,
            knockdowns: 2,
          },
          {
            slot: 2,
            displayName: 'Cobalt Flash',
            damageDealt: 121,
            hitsLanded: 24,
            hitsThrown: 49,
            knockdowns: 0,
          },
        ],
      };
      launchVictoryCutscene(demoResult, {
        seekSec: parsedSeek,
        winnerFighterId: winnerSlot === 1 ? selectedFighter : opponentFighter,
      });
      return;
    }

    if (autoStartParam) {
      const validDiffs: AiDifficulty[] = ['easy', 'medium', 'hard', 'brutal', 'critical'];
      const validDrills: PracticeDrillMode[] = [
        'free_spar',
        'stationary',
        'guard_drill',
        'dodge_drill',
        'counter_drill',
      ];
      startPracticeBout(
        {
          rounds: 3,
          roundDurationSec: 90,
          difficulty:
            difficultyParam && validDiffs.includes(difficultyParam) ? difficultyParam : 'medium',
          personality: 'balanced',
          drillMode: drillParam && validDrills.includes(drillParam) ? drillParam : 'free_spar',
        },
        true,
      );
      if (cameraParam && ['broadcast', 'closeup', 'p1', 'p2', 'ko_replay'].includes(cameraParam)) {
        setCameraMode(cameraParam);
        sceneRef.current?.setCameraMode(cameraParam);
      }
    }
  }, [
    autoStartParam,
    cameraParam,
    controllerMode,
    demoModeParam,
    demoTabParam,
    demoSeekParam,
    demoWinnerParam,
    difficultyParam,
    drillParam,
  ]);

  // Multiplayer WebSocket event subscription
  useEffect(() => {
    if (controllerMode) return;

    const unsubStatus = multiplayerClient.onStatusChange((_st, lat) => {
      setLatencyMs(lat);
    });

    const unsubMsg = multiplayerClient.onMessage((msg: ServerMessage) => {
      if (msg.type === 'room:joined') {
        setLobbyError(null);
        setMatchmakingStatus(null);
        setActiveRoom({
          roomCode: msg.roomCode,
          mode: msg.mode,
          assignedSlot: msg.assignedSlot,
          pairingTokens: msg.pairingTokens,
          slots: msg.slots,
          canStart: false,
          rounds: msg.rounds,
          roundDurationSec: msg.roundDurationSec,
        });
        setLocalSlot(msg.assignedSlot);
      } else if (msg.type === 'room:player_updated') {
        setActiveRoom((prev) =>
          prev
            ? {
                ...prev,
                slots: msg.slots,
                pairingTokens: msg.pairingTokens ?? prev.pairingTokens,
              }
            : prev,
        );
      } else if (msg.type === 'room:ready_state') {
        setActiveRoom((prev) =>
          prev ? { ...prev, slots: msg.slots, canStart: msg.canStart } : prev,
        );
      } else if (msg.type === 'match:countdown') {
        boxingAudio.playCountdownBeep(msg.secondsLeft === 0);
      } else if (msg.type === 'match:state') {
        setIsMultiplayerMatch(true);
        setPracticeTelemetry(null);
        setChallengeHud(null);
        setActiveCareerStage(null);
        setOpponentTag(null);
        setLobbyOpen(false);
        if (
          shellStateRef.current === 'title' ||
          shellStateRef.current === 'gameover' ||
          shellStateRef.current === 'victory_cutscene'
        ) {
          sceneRef.current?.stopVictoryCutscene();
          setCutsceneFrame(null);
          setShellState('playing');
          setMatchResult(null);
          setReplayingKo(false);
          replayFramesRef.current = [];
          const desiredCam: CameraMode =
            localSlotRef.current === 'host' || localSlotRef.current === 'spectator'
              ? 'broadcast'
              : activeRoom?.mode === 'individual_mobile'
                ? localSlotRef.current === 1
                  ? 'p1'
                  : 'p2'
                : 'broadcast';
          setCameraMode(desiredCam);
          sceneRef.current?.setCameraMode(desiredCam);
        }
        sceneRef.current?.setMatchState(msg.state);
        setHudState(msg.state);
        if (msg.state.phase === 'fighting' || msg.state.phase === 'ko_slowmo') {
          replayFramesRef.current.push(msg.state);
          if (replayFramesRef.current.length > 90) replayFramesRef.current.shift();
        }
      } else if (msg.type === 'combat:confirmed_hit') {
        sceneRef.current?.triggerImpactFeedback(msg.hit);
        boxingAudio.playImpact({
          weight: msg.hit.weight,
          blocked: msg.hit.blocked,
          counter: msg.hit.counter,
        });
        setLastHit(msg.hit);
      } else if (msg.type === 'combat:knockdown') {
        boxingAudio.playKnockdown(msg.event.isKo);
      } else if (msg.type === 'match:round_end') {
        boxingAudio.playBell(2);
      } else if (msg.type === 'match:completed') {
        setReconnectingSlot(null);
        launchVictoryCutscene(msg.result);
        void loadAccountProfile();
      } else if (msg.type === 'matchmaking:status') {
        setMatchmakingStatus(msg.searching ? msg : null);
      } else if (msg.type === 'connection:reconnecting') {
        setReconnectingSlot(msg.slot);
        setReconnectingGrace(msg.graceSeconds);
      } else if (msg.type === 'connection:recovered') {
        setReconnectingSlot(null);
      } else if (msg.type === 'error') {
        setLobbyError(msg.message);
      }
    });

    return () => {
      unsubStatus();
      unsubMsg();
    };
  }, [controllerMode, activeRoom?.mode, loadAccountProfile, launchVictoryCutscene]);

  // Unified Customizable Keyboard Input Listener on window (with blur key release hygiene)
  useEffect(() => {
    if (controllerMode) return;

    const isTextInputFocused = () => {
      const tag = document.activeElement?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTextInputFocused()) return;
      if (settingsOpen) return; // Allow SettingsModal keybind capture cleanly

      const b = controlSettingsRef.current.bindings;

      // Title screen Start Handshake (Enter or Space starts practice bout when no modal is open)
      if (
        shellStateRef.current === 'title' &&
        !lobbyOpen &&
        !authOpen &&
        !profileOpen &&
        !leaderboardOpen &&
        !settingsOpen
      ) {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          startPracticeBout(lastPracticeConfigRef.current, false);
          return;
        }
      }

      if (e.code === b.mute && !e.repeat) {
        setAudioSettings((prev) => {
          const next = { ...prev, muted: !prev.muted };
          boxingAudio.updateSettings(next);
          return next;
        });
        return;
      }

      // Skip active victory celebration cutscene via Space, Enter, or Escape
      if (shellStateRef.current === 'victory_cutscene') {
        if (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          handleSkipVictoryCutscene();
          return;
        }
      }

      if (e.code === b.pause || e.code === 'Escape' || (e.code === 'KeyP' && !e.repeat)) {
        if (shellStateRef.current === 'playing') {
          e.preventDefault();
          keysHeldRef.current.clear();
          setShellState('paused');
          return;
        } else if (shellStateRef.current === 'paused') {
          e.preventDefault();
          setShellState('playing');
          return;
        }
      }

      if (shellStateRef.current !== 'playing') return;

      if (e.code === b.camera && !e.repeat) {
        setCameraMode((prev) => {
          const next: CameraMode =
            prev === 'broadcast'
              ? 'closeup'
              : prev === 'closeup'
                ? 'p1'
                : prev === 'p1'
                  ? 'p2'
                  : 'broadcast';
          sceneRef.current?.setCameraMode(next);
          return next;
        });
        return;
      }

      keysHeldRef.current.add(e.code);

      if (e.code === b.guard) {
        e.preventDefault();
        if (!e.repeat) dispatchGuard(true);
        return;
      }

      if (e.repeat) return;

      if (e.code === b.jab) {
        dispatchPunch('jab');
      } else if (e.code === b.cross) {
        dispatchPunch('cross');
      } else if (e.code === b.hookLeft) {
        dispatchPunch('hook_l');
      } else if (e.code === b.hookBody || e.code === 'Semicolon') {
        dispatchPunch('hook_r');
      } else if (e.code === b.uppercut) {
        dispatchPunch('uppercut');
      } else if (e.code === b.dodgeLeft) {
        dispatchDodge('left');
      } else if (e.code === b.dodgeRight) {
        dispatchDodge('right');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeldRef.current.delete(e.code);
      if (e.code === controlSettingsRef.current.bindings.guard) {
        dispatchGuard(false);
      }
    };

    const clearHeld = () => {
      keysHeldRef.current.clear();
      dispatchGuard(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearHeld);
    document.addEventListener('visibilitychange', clearHeld);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearHeld);
      document.removeEventListener('visibilitychange', clearHeld);
    };
  }, [
    controllerMode,
    lobbyOpen,
    authOpen,
    profileOpen,
    leaderboardOpen,
    settingsOpen,
    startPracticeBout,
    handleSkipVictoryCutscene,
    dispatchPunch,
    dispatchGuard,
    dispatchDodge,
  ]);

  // Lobby networking callbacks
  const handleCreateRoom = async (mode: RoomMode, rounds: number, roundDurationSec: number) => {
    setLobbyError(null);
    try {
      await multiplayerClient.connect();
      const idToken = await getAuthTokenOrNull();
      multiplayerClient.createRoom({
        mode,
        rounds,
        roundDurationSec,
        displayName: profile?.displayName || 'Host Corner',
        fighterId: selectedFighter,
        gloveId: selectedGlove,
        idToken,
      });
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Unable to connect to multiplayer server.');
    }
  };

  const handleJoinRoom = async (roomCode: string) => {
    setLobbyError(null);
    try {
      await multiplayerClient.connect();
      const idToken = await getAuthTokenOrNull();
      multiplayerClient.joinRoom({
        roomCode,
        displayName: profile?.displayName || 'Challenger',
        fighterId: selectedFighter,
        gloveId: selectedGlove,
        idToken,
      });
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Unable to join room.');
    }
  };

  const handleJoinMatchmaking = async (queueType: 'quick_match' | 'ranked') => {
    setLobbyError(null);
    try {
      await multiplayerClient.connect();
      const idToken = await getAuthTokenOrNull();
      multiplayerClient.joinMatchmaking({
        queueType,
        displayName: profile?.displayName || 'Contender',
        fighterId: selectedFighter,
        gloveId: selectedGlove,
        idToken,
      });
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Unable to join matchmaking queue.');
    }
  };

  const handleReturnTitle = () => {
    keysHeldRef.current.clear();
    practiceSimRef.current = null;
    practiceTrackerRef.current = null;
    challengeTrackerRef.current = null;
    if (isMultiplayerMatch) {
      multiplayerClient.leaveRoom();
      setActiveRoom(null);
      setIsMultiplayerMatch(false);
    }
    sceneRef.current?.stopVictoryCutscene();
    setCutsceneFrame(null);
    setMatchResult(null);
    setPracticeTelemetry(null);
    setChallengeHud(null);
    setActiveCareerStage(null);
    setActiveChallengeId(null);
    setOpponentTag(null);
    setReplayingKo(false);
    setShellState('title');
    setCameraMode('title');
    sceneRef.current?.setCameraMode('title');
    sceneRef.current?.setMatchState(
      createShowcaseSnapshot(selectedFighter, selectedGlove, opponentFighter, 'Sparring Pro'),
    );
  };

  const handleRestartCurrentSolo = () => {
    if (soloModeKind === 'career' && activeCareerStage) {
      startCareerBout(activeCareerStage);
    } else if (soloModeKind === 'challenge' && activeChallengeId) {
      startChallengeTrial(activeChallengeId);
    } else {
      startPracticeBout(lastPracticeConfigRef.current, false);
    }
  };

  // Dedicated Phone Controller view
  if (controllerMode) {
    return (
      <MobileControllerView
        initialRoomCode={controllerRoomPrefill}
        initialPairingToken={initialTokenParam}
        initialDisplayName={profile?.displayName}
        onExit={() => {
          setControllerMode(false);
          window.history.replaceState({}, '', '/');
        }}
      />
    );
  }

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#07090e]">
      {/* Isolated Full-Bleed WebGL Canvas Container */}
      <div ref={canvasMountRef} className="fixed inset-0 w-full h-full" />

      {/* Title Screen */}
      {shellState === 'title' && (
        <TitleScreen
          signedInUser={
            profile
              ? {
                  displayName: profile.displayName,
                  rating: profile.rating.rating,
                  level: profile.progression.level,
                }
              : null
          }
          controlsSummary={controlsSummary}
          onQuickFight={() => startPracticeBout(lastPracticeConfigRef.current, false)}
          onOpenLobby={() => {
            boxingAudio.unlock();
            setLobbyInitialTab('practice');
            setLobbyOpen(true);
          }}
          onOpenController={() => {
            boxingAudio.unlock();
            setControllerRoomPrefill(activeRoom?.roomCode ?? '');
            setControllerMode(true);
          }}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenRankings={() => setLeaderboardOpen(true)}
          onOpenSettings={() => {
            setSettingsInitialTab('settings');
            setSettingsOpen(true);
          }}
          onOpenAuth={() => setAuthOpen(true)}
        />
      )}

      {/* Live Match HUD */}
      {(shellState === 'playing' || shellState === 'paused') && (
        <MatchHud
          state={hudState}
          isMultiplayer={isMultiplayerMatch}
          localSlot={localSlot}
          latencyMs={latencyMs}
          reconnectingSlot={reconnectingSlot}
          reconnectingGrace={reconnectingGrace}
          muted={audioSettings.muted}
          cameraMode={cameraMode}
          lastHit={lastHit}
          lastGuardBreakTick={lastGuardBreakTick}
          showTouchControls={
            isTouchViewport && localSlot !== 'host' && localSlot !== 'spectator'
          }
          controlsSummary={controlsSummary}
          opponentTag={opponentTag}
          careerBanner={activeCareerStage ? activeCareerStage.eventBanner : null}
          practiceTelemetry={practiceTelemetry}
          challengeHud={challengeHud}
          onResetPractice={
            !isMultiplayerMatch && soloModeKind === 'practice'
              ? handleInstantResetPractice
              : undefined
          }
          onToggleMute={() => {
            setAudioSettings((prev) => {
              const next = { ...prev, muted: !prev.muted };
              boxingAudio.updateSettings(next);
              return next;
            });
          }}
          onCycleCamera={() => {
            setCameraMode((prev) => {
              const next: CameraMode =
                prev === 'broadcast'
                  ? 'closeup'
                  : prev === 'closeup'
                    ? 'p1'
                    : prev === 'p1'
                      ? 'p2'
                      : 'broadcast';
              sceneRef.current?.setCameraMode(next);
              return next;
            });
          }}
          onPause={() => setShellState('paused')}
          onTouchMove={dispatchMove}
          onTouchPunch={dispatchPunch}
          onTouchGuard={dispatchGuard}
          onTouchDodge={dispatchDodge}
        />
      )}

      {/* Pause Modal */}
      <PauseModal
        isOpen={shellState === 'paused'}
        isMultiplayer={isMultiplayerMatch}
        onResume={() => setShellState('playing')}
        onRestart={handleRestartCurrentSolo}
        onOpenSettings={() => {
          setSettingsInitialTab('controls');
          setSettingsOpen(true);
        }}
        onReturnTitle={handleReturnTitle}
      />

      {/* Slow-Motion Championship Victory Cutscene Overlay */}
      {shellState === 'victory_cutscene' && (
        <VictoryCutsceneOverlay
          frame={cutsceneFrame}
          onSkip={handleSkipVictoryCutscene}
        />
      )}

      {/* Match Result & Slow-Mo KO Replay Modal */}
      <MatchResultModal
        result={shellState === 'gameover' ? matchResult : null}
        hasReplay={replayFramesRef.current.length > 8}
        replayingKo={replayingKo}
        onReplayVictory={
          matchResult && matchResult.winnerSlot !== null
            ? () => launchVictoryCutscene(matchResult)
            : undefined
        }
        onToggleKoReplay={() => {
          setReplayingKo((prev) => {
            const next = !prev;
            replayCursorRef.current = 0;
            if (next) {
              sceneRef.current?.stopVictoryCutscene();
            }
            sceneRef.current?.setCameraMode(next ? 'ko_replay' : 'broadcast');
            return next;
          });
        }}
        onRematch={() => {
          sceneRef.current?.stopVictoryCutscene();
          setCutsceneFrame(null);
          if (isMultiplayerMatch) {
            multiplayerClient.requestRematch();
          } else {
            handleRestartCurrentSolo();
          }
        }}
        onReturnLobby={() => {
          const prevMode = soloModeKind;
          handleReturnTitle();
          setLobbyInitialTab(
            prevMode === 'career'
              ? 'career'
              : prevMode === 'challenge'
                ? 'challenge'
                : 'practice',
          );
          setLobbyOpen(true);
        }}
      />

      {/* Unified Fight Hub Modal (Practice Lab, AI Career, Challenges, Local Wi-Fi, Private, Online) */}
      <LobbyModal
        isOpen={lobbyOpen}
        initialTab={lobbyInitialTab}
        onClose={() => setLobbyOpen(false)}
        isAuthenticated={Boolean(profile)}
        playerName={profile?.displayName || 'Guest Boxer'}
        selectedFighter={selectedFighter}
        opponentFighter={opponentFighter}
        onSelectFighter={(id) => {
          setSelectedFighter(id);
          if (activeRoom) multiplayerClient.selectFighter(id, selectedGlove);
          if (profile) {
            void authFetch('/api/profile', {
              method: 'PATCH',
              body: JSON.stringify({ selectedFighter: id }),
            }).catch(() => {});
          }
        }}
        onSelectOpponentFighter={setOpponentFighter}
        careerProgress={careerProgress}
        challengeRecords={challengeRecords}
        activeRoom={activeRoom}
        matchmakingStatus={matchmakingStatus}
        lobbyError={lobbyError}
        onStartPractice={(cfg) => startPracticeBout(cfg, false)}
        onStartCareerStage={(stage) => startCareerBout(stage)}
        onStartChallenge={(trialId) => startChallengeTrial(trialId)}
        onCreateRoom={(m, r, d) => void handleCreateRoom(m, r, d)}
        onJoinRoom={(code) => void handleJoinRoom(code)}
        onToggleReady={(r) => multiplayerClient.setReady(r)}
        onStartRoomMatch={() => multiplayerClient.requestStart()}
        onLeaveRoom={() => {
          multiplayerClient.leaveRoom();
          setActiveRoom(null);
        }}
        onJoinMatchmaking={(q) => void handleJoinMatchmaking(q)}
        onLeaveMatchmaking={() => multiplayerClient.leaveMatchmaking()}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenController={(code) => {
          setLobbyOpen(false);
          setControllerRoomPrefill(code ?? '');
          setControllerMode(true);
        }}
      />

      {/* Auth Modal */}
      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={() => void loadAccountProfile()}
      />

      {/* Profile, Cosmetics, Achievements & Friends Modal */}
      <ProfileModal
        isOpen={profileOpen}
        onClose={() => setProfileOpen(false)}
        profile={profile}
        history={matchHistory}
        onProfileUpdated={(next) => {
          setProfile(next);
          setSelectedFighter(next.selectedFighter);
          setSelectedGlove(next.selectedGlove);
        }}
        onSignedOut={() => {
          setProfile(null);
          setMatchHistory([]);
        }}
        onOpenAuth={() => setAuthOpen(true)}
      />

      {/* Season 1 Leaderboard Modal */}
      <LeaderboardModal
        isOpen={leaderboardOpen}
        onClose={() => setLeaderboardOpen(false)}
      />

      {/* Settings, Controls, Accessibility & Legal Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        initialSection={settingsInitialTab}
        onClose={() => setSettingsOpen(false)}
        audio={audioSettings}
        onUpdateAudio={(patch) => {
          setAudioSettings((prev) => {
            const next = { ...prev, ...patch };
            boxingAudio.updateSettings(next);
            return next;
          });
        }}
        graphicsPreset={graphicsPreset}
        onChangeGraphics={setGraphicsPreset}
        reducedMotion={reducedMotion}
        onToggleReducedMotion={setReducedMotion}
        reducedEffects={reducedEffects}
        onToggleReducedEffects={setReducedEffects}
        highContrast={highContrast}
        onToggleHighContrast={setHighContrast}
        controlSettings={controlSettings}
        onUpdateControls={handleUpdateControls}
        onResetControls={handleResetControls}
        isAuthenticated={Boolean(profile)}
        onAccountDeleted={() => {
          setProfile(null);
          setMatchHistory([]);
        }}
      />
    </main>
  );
}
