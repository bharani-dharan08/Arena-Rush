export type ControlAction =
  | 'moveUp'
  | 'moveDown'
  | 'moveLeft'
  | 'moveRight'
  | 'jab'
  | 'cross'
  | 'hookLeft'
  | 'hookBody'
  | 'uppercut'
  | 'guard'
  | 'dodgeLeft'
  | 'dodgeRight'
  | 'camera'
  | 'mute'
  | 'pause';

export type KeyBindings = Record<ControlAction, string>;

export interface ControlActionMeta {
  action: ControlAction;
  label: string;
  category: 'Movement' | 'Offense' | 'Defense' | 'Utility';
}

export const CONTROL_ACTION_META: ControlActionMeta[] = [
  { action: 'moveUp', label: 'Step Forward / Up', category: 'Movement' },
  { action: 'moveDown', label: 'Step Back / Down', category: 'Movement' },
  { action: 'moveLeft', label: 'Strafe Left', category: 'Movement' },
  { action: 'moveRight', label: 'Strafe Right', category: 'Movement' },
  { action: 'jab', label: 'Lead Jab (Head)', category: 'Offense' },
  { action: 'cross', label: 'Power Cross (Head)', category: 'Offense' },
  { action: 'hookLeft', label: 'Left Hook (Head)', category: 'Offense' },
  { action: 'hookBody', label: 'Right Body Hook (Stamina Sap)', category: 'Offense' },
  { action: 'uppercut', label: 'Uppercut (Guard Breaker)', category: 'Offense' },
  { action: 'guard', label: 'High Guard (Hold)', category: 'Defense' },
  { action: 'dodgeLeft', label: 'Slip Left', category: 'Defense' },
  { action: 'dodgeRight', label: 'Slip Right', category: 'Defense' },
  { action: 'camera', label: 'Cycle Camera', category: 'Utility' },
  { action: 'mute', label: 'Mute Audio', category: 'Utility' },
  { action: 'pause', label: 'Pause Match', category: 'Utility' },
];

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  moveUp: 'KeyW',
  moveDown: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  jab: 'KeyJ',
  cross: 'KeyK',
  hookLeft: 'KeyL',
  hookBody: 'KeyU',
  uppercut: 'KeyI',
  guard: 'Space',
  dodgeLeft: 'KeyQ',
  dodgeRight: 'KeyE',
  camera: 'KeyC',
  mute: 'KeyM',
  pause: 'Escape',
};

export interface MobileControlCalibration {
  touchDeadzone: number; // 0.05..0.35
  gyroSensitivity: number; // 0.5..1.8
  swipeThresholdPx: number; // 16..44
  hapticsEnabled: boolean;
}

export const DEFAULT_MOBILE_CALIBRATION: MobileControlCalibration = {
  touchDeadzone: 0.12,
  gyroSensitivity: 1.0,
  swipeThresholdPx: 24,
  hapticsEnabled: true,
};

export interface ControlSettings {
  bindings: KeyBindings;
  mobile: MobileControlCalibration;
}

const STORAGE_KEY = 'arena_rush_controls_v1';

export function createDefaultControlSettings(): ControlSettings {
  return {
    bindings: { ...DEFAULT_KEY_BINDINGS },
    mobile: { ...DEFAULT_MOBILE_CALIBRATION },
  };
}

export function loadControlSettings(): ControlSettings {
  const defaults = createDefaultControlSettings();
  if (typeof window === 'undefined' || !window.localStorage) {
    return defaults;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<ControlSettings>;
    const bindings: KeyBindings = { ...defaults.bindings };
    if (parsed.bindings && typeof parsed.bindings === 'object') {
      for (const action of Object.keys(defaults.bindings) as ControlAction[]) {
        const val = parsed.bindings[action];
        if (typeof val === 'string' && val.length > 0 && val.length <= 24) {
          bindings[action] = val;
        }
      }
    }
    const mob: Partial<MobileControlCalibration> =
      parsed.mobile && typeof parsed.mobile === 'object' ? parsed.mobile : {};
    const mobile: MobileControlCalibration = {
      touchDeadzone:
        typeof mob.touchDeadzone === 'number'
          ? Math.max(0.05, Math.min(0.35, mob.touchDeadzone))
          : defaults.mobile.touchDeadzone,
      gyroSensitivity:
        typeof mob.gyroSensitivity === 'number'
          ? Math.max(0.5, Math.min(1.8, mob.gyroSensitivity))
          : defaults.mobile.gyroSensitivity,
      swipeThresholdPx:
        typeof mob.swipeThresholdPx === 'number'
          ? Math.max(16, Math.min(44, Math.round(mob.swipeThresholdPx)))
          : defaults.mobile.swipeThresholdPx,
      hapticsEnabled:
        typeof mob.hapticsEnabled === 'boolean'
          ? mob.hapticsEnabled
          : defaults.mobile.hapticsEnabled,
    };
    return { bindings, mobile };
  } catch {
    return defaults;
  }
}

export function saveControlSettings(settings: ControlSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

/**
 * Rebinds a single action cleanly. If another action already uses `newCode`,
 * swaps their keys so no action is left unbound or silently shadowed.
 */
export function rebindControlAction(
  bindings: KeyBindings,
  action: ControlAction,
  newCode: string,
): KeyBindings {
  if (!newCode || newCode.length > 24) return bindings;
  const next: KeyBindings = { ...bindings };
  const previousCode = next[action];
  const conflictingAction = (Object.keys(next) as ControlAction[]).find(
    (k) => k !== action && next[k] === newCode,
  );
  next[action] = newCode;
  if (conflictingAction) {
    next[conflictingAction] = previousCode;
  }
  return next;
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'Space':
      return 'SPACE';
    case 'Escape':
      return 'ESC';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'SHIFT';
    case 'Semicolon':
      return ';';
    default:
      return code.toUpperCase();
  }
}

export function buildHudControlsSummary(bindings: KeyBindings): string {
  const move = `${formatKeyCode(bindings.moveUp)}${formatKeyCode(bindings.moveLeft)}${formatKeyCode(bindings.moveDown)}${formatKeyCode(bindings.moveRight)}`;
  return `${move} Move · ${formatKeyCode(bindings.jab)} Jab · ${formatKeyCode(bindings.cross)} Cross · ${formatKeyCode(bindings.hookLeft)} Hook · ${formatKeyCode(bindings.hookBody)} Body · ${formatKeyCode(bindings.uppercut)} Upper · ${formatKeyCode(bindings.guard)} Guard · ${formatKeyCode(bindings.dodgeLeft)}/${formatKeyCode(bindings.dodgeRight)} Slip`;
}
