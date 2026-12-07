import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { isEditableElement, parseRemoteKeyEvent } from './remoteKeys';
import { playBackTick, playFocusTick, playSelectClick, unlockTvAudio } from '../utils/tvAudio';

export type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';

export interface FocusNodeConfig {
  id: string;
  scope?: string;
  group?: string;
  disabled?: boolean;
  onEnter?: () => void;
  onFocus?: () => void;
  /**
   * Optional directional hook for virtualized lists or explicit panel jumps.
   * Return:
   * - `true` if handled internally (e.g., virtual scroll handled focus)
   * - a target node `id` string to jump directly to that node
   * - `false` / `undefined` to fall back to geometric 2D spatial search
   */
  onArrow?: (dir: Direction) => boolean | string | void;
}

interface RegisteredNode extends FocusNodeConfig {
  el: HTMLElement | null;
}

interface SpatialContextValue {
  focusedId: string | null;
  activeScope: string;
  registerNode: (node: RegisteredNode) => void;
  unregisterNode: (id: string) => void;
  setFocus: (id: string, opts?: { scroll?: boolean; fromPointer?: boolean }) => void;
  moveDirection: (dir: Direction) => boolean;
  setScope: (scope: string) => void;
  triggerEnter: () => void;
  hasPointerMovedRecently: () => boolean;
}

const SpatialContext = createContext<SpatialContextValue | null>(null);

export interface BackEventContext {
  focusedId: string | null;
  focusedGroup?: string;
  setFocus: (id: string, opts?: { scroll?: boolean; fromPointer?: boolean }) => void;
}

interface SpatialProviderProps {
  children: React.ReactNode;
  activeScope?: string;
  onBack?: (ctx: BackEventContext) => void;
  onChannelStep?: (delta: 1 | -1) => void;
  onColorKey?: (color: 'RED' | 'GREEN' | 'YELLOW' | 'BLUE') => void;
  onDigit?: (digit: string) => void;
  onInfo?: () => void;
  onPlayPause?: () => void;
  onStop?: () => void;
  onSeekDelta?: (seconds: number) => void;
  onAnyActivity?: () => void;
}

export const SpatialNavigationProvider: React.FC<SpatialProviderProps> = ({
  children,
  activeScope = 'root',
  onBack,
  onChannelStep,
  onColorKey,
  onDigit,
  onInfo,
  onPlayPause,
  onStop,
  onSeekDelta,
  onAnyActivity,
}) => {
  const nodesRef = useRef<Map<string, RegisteredNode>>(new Map());
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const focusedIdRef = useRef<string | null>(null);
  const [scope, setScope] = useState<string>(activeScope);
  const scopeRef = useRef<string>(activeScope);

  // Track genuine Magic Remote / mouse movement so D-Pad scrolls never trigger accidental hover focus
  const lastPointerMoveRef = useRef<number>(0);
  const lastPointerPosRef = useRef<{ x: number; y: number }>({ x: -1, y: -1 });

  useEffect(() => {
    scopeRef.current = activeScope;
    setScope(activeScope);
  }, [activeScope]);

  // Keep refs to callbacks to avoid rebinding keydown listener
  const callbacksRef = useRef({
    onBack,
    onChannelStep,
    onColorKey,
    onDigit,
    onInfo,
    onPlayPause,
    onStop,
    onSeekDelta,
    onAnyActivity,
  });
  callbacksRef.current = {
    onBack,
    onChannelStep,
    onColorKey,
    onDigit,
    onInfo,
    onPlayPause,
    onStop,
    onSeekDelta,
    onAnyActivity,
  };

  const registerNode = useCallback((node: RegisteredNode) => {
    nodesRef.current.set(node.id, node);
  }, []);

  const unregisterNode = useCallback((id: string) => {
    nodesRef.current.delete(id);
  }, []);

  const setFocus = useCallback((id: string, opts?: { scroll?: boolean; fromPointer?: boolean }) => {
    const node = nodesRef.current.get(id);
    if (!node || node.disabled) return;
    if (focusedIdRef.current === id) return;

    focusedIdRef.current = id;
    setFocusedId(id);

    if (opts?.scroll !== false && !opts?.fromPointer && node.el) {
      try {
        node.el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {
        // Fallback for older webOS Chromium
        node.el.scrollIntoView(false);
      }
    }

    if (node.onFocus) {
      node.onFocus();
    }
  }, []);

  const getScopedNodes = useCallback(() => {
    const currentScope = scopeRef.current;
    const list: RegisteredNode[] = [];
    nodesRef.current.forEach((n) => {
      if (n.disabled || !n.el) return;
      if ((n.scope || 'root') !== currentScope) return;
      const rect = n.el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      list.push(n);
    });
    return list;
  }, []);

  const findBestCandidate = useCallback(
    (currentEl: HTMLElement, dir: Direction, candidates: RegisteredNode[], currentId: string): RegisteredNode | null => {
      const cur = currentEl.getBoundingClientRect();
      const curCx = cur.left + cur.width / 2;
      const curCy = cur.top + cur.height / 2;
      const tolerance = 6;

      let best: RegisteredNode | null = null;
      let bestScore = Infinity;

      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        if (cand.id === currentId || !cand.el) continue;
        const r = cand.el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;

        let primary = 0;
        let ortho = 0;
        let overlaps = false;

        if (dir === 'RIGHT') {
          if (r.left < cur.right - tolerance && cx <= curCx + tolerance) continue;
          primary = Math.max(0, r.left - cur.right);
          if (primary === 0) primary = Math.max(1, cx - curCx);
          ortho = Math.abs(cy - curCy);
          overlaps = r.bottom > cur.top && r.top < cur.bottom;
        } else if (dir === 'LEFT') {
          if (r.right > cur.left + tolerance && cx >= curCx - tolerance) continue;
          primary = Math.max(0, cur.left - r.right);
          if (primary === 0) primary = Math.max(1, curCx - cx);
          ortho = Math.abs(cy - curCy);
          overlaps = r.bottom > cur.top && r.top < cur.bottom;
        } else if (dir === 'DOWN') {
          if (r.top < cur.bottom - tolerance && cy <= curCy + tolerance) continue;
          primary = Math.max(0, r.top - cur.bottom);
          if (primary === 0) primary = Math.max(1, cy - curCy);
          ortho = Math.abs(cx - curCx);
          overlaps = r.right > cur.left && r.left < cur.right;
        } else if (dir === 'UP') {
          if (r.bottom > cur.top + tolerance && cy >= curCy - tolerance) continue;
          primary = Math.max(0, cur.top - r.bottom);
          if (primary === 0) primary = Math.max(1, curCy - cy);
          ortho = Math.abs(cx - curCx);
          overlaps = r.right > cur.left && r.left < cur.right;
        }

        // Strongly prefer aligned elements along the movement axis
        const orthoWeight = overlaps ? 1.15 : 3.4;
        const score = primary + ortho * orthoWeight;

        if (score < bestScore) {
          bestScore = score;
          best = cand;
        }
      }

      return best;
    },
    []
  );

  const moveDirection = useCallback(
    (dir: Direction): boolean => {
      const curId = focusedIdRef.current;
      const curNode = curId ? nodesRef.current.get(curId) : null;

      // Allow virtualized lists or explicit containers to intercept directional transitions
      if (curNode && (curNode.scope || 'root') === scopeRef.current && curNode.onArrow) {
        const res = curNode.onArrow(dir);
        if (res === true) return true;
        if (typeof res === 'string') {
          if (nodesRef.current.has(res)) {
            setFocus(res);
            return true;
          }
        }
      }

      const candidates = getScopedNodes();
      if (candidates.length === 0) return false;

      if (!curNode || !curNode.el || (curNode.scope || 'root') !== scopeRef.current) {
        // Focus the first visible node in the current scope
        setFocus(candidates[0].id);
        return true;
      }

      const best = findBestCandidate(curNode.el, dir, candidates, curNode.id);
      if (best) {
        setFocus(best.id);
        return true;
      }

      return false;
    },
    [findBestCandidate, getScopedNodes, setFocus]
  );

  const triggerEnter = useCallback(() => {
    const curId = focusedIdRef.current;
    if (!curId) return;
    const node = nodesRef.current.get(curId);
    if (!node || node.disabled) return;
    if ((node.scope || 'root') !== scopeRef.current) return;

    if (node.onEnter) {
      node.onEnter();
    } else if (node.el) {
      node.el.click();
    }
  }, []);

  const hasPointerMovedRecently = useCallback(() => {
    return Date.now() - lastPointerMoveRef.current < 350;
  }, []);

  // Track Magic Remote / Mouse pointer movement
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const dx = Math.abs(e.clientX - lastPointerPosRef.current.x);
      const dy = Math.abs(e.clientY - lastPointerPosRef.current.y);
      if (dx > 2 || dy > 2) {
        lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
        lastPointerMoveRef.current = Date.now();
        callbacksRef.current.onAnyActivity?.();
      }
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMouseMove);
  }, []);

  // Global TV Remote + Keyboard Handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      unlockTvAudio();
      callbacksRef.current.onAnyActivity?.();

      const parsed = parseRemoteKeyEvent(e);
      if (!parsed) return;

      const editing = isEditableElement(e.target);

      switch (parsed.action) {
        case 'UP':
        case 'DOWN':
        case 'LEFT':
        case 'RIGHT': {
          // If typing inside an input and pressing UP/DOWN, blur input and move spatial focus
          if (editing && (parsed.action === 'UP' || parsed.action === 'DOWN')) {
            (e.target as HTMLElement).blur();
          }
          e.preventDefault();
          if (moveDirection(parsed.action)) {
            playFocusTick();
          }
          break;
        }
        case 'OK': {
          if (editing) {
            // Allow Enter inside input to submit or trigger focused node
            const curId = focusedIdRef.current;
            const node = curId ? nodesRef.current.get(curId) : null;
            if (node && node.onEnter) {
              e.preventDefault();
              playSelectClick();
              node.onEnter();
            }
            return;
          }
          e.preventDefault();
          playSelectClick();
          triggerEnter();
          break;
        }
        case 'BACK': {
          if (editing) {
            (e.target as HTMLElement).blur();
            e.preventDefault();
            return;
          }
          e.preventDefault();
          playBackTick();
          const curId = focusedIdRef.current;
          const curNode = curId ? nodesRef.current.get(curId) : null;
          callbacksRef.current.onBack?.({
            focusedId: curId,
            focusedGroup: curNode?.group,
            setFocus,
          });
          break;
        }
        case 'CH_UP': {
          e.preventDefault();
          callbacksRef.current.onChannelStep?.(1);
          break;
        }
        case 'CH_DOWN': {
          e.preventDefault();
          callbacksRef.current.onChannelStep?.(-1);
          break;
        }
        case 'RED':
        case 'GREEN':
        case 'YELLOW':
        case 'BLUE': {
          e.preventDefault();
          callbacksRef.current.onColorKey?.(parsed.action);
          break;
        }
        case 'DIGIT': {
          if (parsed.digit) {
            e.preventDefault();
            callbacksRef.current.onDigit?.(parsed.digit);
          }
          break;
        }
        case 'INFO': {
          e.preventDefault();
          callbacksRef.current.onInfo?.();
          break;
        }
        case 'PLAY_PAUSE': {
          e.preventDefault();
          callbacksRef.current.onPlayPause?.();
          break;
        }
        case 'STOP': {
          e.preventDefault();
          callbacksRef.current.onStop?.();
          break;
        }
        case 'REWIND': {
          e.preventDefault();
          callbacksRef.current.onSeekDelta?.(-10);
          break;
        }
        case 'FAST_FORWARD': {
          e.preventDefault();
          callbacksRef.current.onSeekDelta?.(10);
          break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [moveDirection, triggerEnter]);

  return (
    <SpatialContext.Provider
      value={{
        focusedId,
        activeScope: scope,
        registerNode,
        unregisterNode,
        setFocus,
        moveDirection,
        setScope,
        triggerEnter,
        hasPointerMovedRecently,
      }}
    >
      {children}
    </SpatialContext.Provider>
  );
};

export function useSpatialNavigation() {
  const ctx = useContext(SpatialContext);
  if (!ctx) {
    throw new Error('useSpatialNavigation must be used inside SpatialNavigationProvider');
  }
  return ctx;
}

export function useFocusable(config: FocusNodeConfig) {
  const ctx = useSpatialNavigation();
  const elRef = useRef<HTMLElement | null>(null);
  const configRef = useRef(config);
  configRef.current = config;

  const setRef = useCallback(
    (el: HTMLElement | null) => {
      elRef.current = el;
      if (el) {
        ctx.registerNode({
          id: configRef.current.id,
          scope: configRef.current.scope,
          group: configRef.current.group,
          disabled: configRef.current.disabled,
          onEnter: () => configRef.current.onEnter?.(),
          onFocus: () => configRef.current.onFocus?.(),
          onArrow: configRef.current.onArrow
            ? (dir) => configRef.current.onArrow?.(dir)
            : undefined,
          el,
        });
      }
    },
    [ctx, config.id]
  );

  // Update node registration when metadata/disabled/scope changes
  useEffect(() => {
    if (elRef.current) {
      ctx.registerNode({
        id: config.id,
        scope: config.scope,
        group: config.group,
        disabled: config.disabled,
        onEnter: () => configRef.current.onEnter?.(),
        onFocus: () => configRef.current.onFocus?.(),
        onArrow: configRef.current.onArrow
          ? (dir) => configRef.current.onArrow?.(dir)
          : undefined,
        el: elRef.current,
      });
    }
    return () => {
      ctx.unregisterNode(config.id);
    };
  }, [ctx, config.id, config.scope, config.group, config.disabled]);

  const isFocused = ctx.focusedId === config.id;

  const focusProps = {
    ref: setRef as React.Ref<any>,
    'data-focus-id': config.id,
    'data-focused': isFocused ? 'true' : 'false',
    onMouseEnter: () => {
      if (!configRef.current.disabled && ctx.hasPointerMovedRecently()) {
        ctx.setFocus(configRef.current.id, { fromPointer: true, scroll: false });
      }
    },
    onMouseDown: () => {
      if (!configRef.current.disabled) {
        ctx.setFocus(configRef.current.id, { fromPointer: true, scroll: false });
      }
    },
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!configRef.current.disabled) {
        ctx.setFocus(configRef.current.id, { fromPointer: true, scroll: false });
        configRef.current.onEnter?.();
      }
    },
  };

  return {
    isFocused,
    focusProps,
    setFocusSelf: () => ctx.setFocus(config.id),
  };
}
