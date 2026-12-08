/**
 * LG webOS Magic Remote & Standard TV Remote KeyCodes + Desktop Fallbacks
 */
export const TV_KEYS = {
  // Directional Pad
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  OK: 13,

  // LG webOS Hardware Back Key + Desktop Fallbacks
  WEBOS_BACK: 461,
  ESCAPE: 27,
  BACKSPACE: 8,

  // Channel Zapping (LG webOS 427/428 + Desktop PageUp/PageDown)
  CH_UP: 427,
  CH_DOWN: 428,
  PAGE_UP: 33,
  PAGE_DOWN: 34,

  // LG Color Buttons (Red, Green, Yellow, Blue)
  RED: 403,
  GREEN: 404,
  YELLOW: 405,
  BLUE: 406,

  // Media Transport & Info
  PLAY: 415,
  PAUSE: 19,
  STOP: 413,
  REWIND: 412,
  FAST_FORWARD: 417,
  INFO: 457,
  PREV_CHANNEL: 463,
  PREV_CHANNEL_ALT: 1019,
} as const;

export type RemoteAction =
  | 'UP'
  | 'DOWN'
  | 'LEFT'
  | 'RIGHT'
  | 'OK'
  | 'BACK'
  | 'CH_UP'
  | 'CH_DOWN'
  | 'RED'
  | 'GREEN'
  | 'YELLOW'
  | 'BLUE'
  | 'INFO'
  | 'PLAY_PAUSE'
  | 'STOP'
  | 'REWIND'
  | 'FAST_FORWARD'
  | 'PREV_CHANNEL'
  | 'DIGIT';

export interface ParsedRemoteEvent {
  action: RemoteAction;
  digit?: string;
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

export function parseRemoteKeyEvent(e: KeyboardEvent): ParsedRemoteEvent | null {
  const code = e.keyCode || e.which;
  const key = e.key;
  const editing = isEditableElement(e.target);

  // Hardware webOS Back or Escape always maps to BACK
  if (code === TV_KEYS.WEBOS_BACK || code === TV_KEYS.ESCAPE || key === 'GoBack' || key === 'BrowserBack') {
    return { action: 'BACK' };
  }
  if (code === TV_KEYS.BACKSPACE && !editing) {
    return { action: 'BACK' };
  }

  // Directional Pad
  if (code === TV_KEYS.UP || key === 'ArrowUp') return { action: 'UP' };
  if (code === TV_KEYS.DOWN || key === 'ArrowDown') return { action: 'DOWN' };
  if (code === TV_KEYS.LEFT || key === 'ArrowLeft') {
    if (editing) return null; // Let cursor move inside text field
    return { action: 'LEFT' };
  }
  if (code === TV_KEYS.RIGHT || key === 'ArrowRight') {
    if (editing) return null;
    return { action: 'RIGHT' };
  }
  if (code === TV_KEYS.OK || key === 'Enter') return { action: 'OK' };

  // Channel Up / Down (LG webOS 427/428 + PageUp/PageDown + [ / ] when not typing)
  if (code === TV_KEYS.CH_UP || code === TV_KEYS.PAGE_UP || (!editing && key === ']')) {
    return { action: 'CH_UP' };
  }
  if (code === TV_KEYS.CH_DOWN || code === TV_KEYS.PAGE_DOWN || (!editing && key === '[')) {
    return { action: 'CH_DOWN' };
  }

  // LG Color Buttons + Desktop Shortcuts (F1-F4 or R/G/Y/B when not typing)
  if (code === TV_KEYS.RED || key === 'F1' || (!editing && !e.metaKey && !e.ctrlKey && (key === 'r' || key === 'R'))) {
    return { action: 'RED' };
  }
  if (code === TV_KEYS.GREEN || key === 'F2' || (!editing && !e.metaKey && !e.ctrlKey && (key === 'g' || key === 'G'))) {
    return { action: 'GREEN' };
  }
  if (code === TV_KEYS.YELLOW || key === 'F3' || (!editing && !e.metaKey && !e.ctrlKey && (key === 'y' || key === 'Y'))) {
    return { action: 'YELLOW' };
  }
  if (code === TV_KEYS.BLUE || key === 'F4' || (!editing && !e.metaKey && !e.ctrlKey && (key === 'b' || key === 'B'))) {
    return { action: 'BLUE' };
  }

  // Info & Media Transport (Play, Pause, Stop, Rewind, Fast Forward)
  if (code === TV_KEYS.INFO || (!editing && (key === 'i' || key === 'I'))) {
    return { action: 'INFO' };
  }
  if (code === TV_KEYS.PLAY || code === TV_KEYS.PAUSE || (!editing && key === ' ')) {
    return { action: 'PLAY_PAUSE' };
  }
  if (code === TV_KEYS.STOP) {
    return { action: 'STOP' };
  }
  if (code === TV_KEYS.REWIND) {
    return { action: 'REWIND' };
  }
  if (code === TV_KEYS.FAST_FORWARD) {
    return { action: 'FAST_FORWARD' };
  }
  if (
    code === TV_KEYS.PREV_CHANNEL ||
    code === TV_KEYS.PREV_CHANNEL_ALT ||
    (!editing && !e.metaKey && !e.ctrlKey && (key === 'l' || key === 'L'))
  ) {
    return { action: 'PREV_CHANNEL' };
  }

  // Numeric Zapping (0-9) when not typing inside an input
  if (!editing && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (key >= '0' && key <= '9') {
      return { action: 'DIGIT', digit: key };
    }
    if (code >= 48 && code <= 57) {
      return { action: 'DIGIT', digit: String(code - 48) };
    }
    if (code >= 96 && code <= 105) {
      return { action: 'DIGIT', digit: String(code - 96) };
    }
  }

  return null;
}
