import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { isEditableElement, parseRemoteKeyEvent } from './remoteKeys';
import { playBackTick, playFocusTick, playSelectClick, unlockTvAudio } from '../utils/tvAudio';
import { smoothScrollElementIntoView } from '../utils/smoothScroll';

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

interface ScopedCandidate {
  node: RegisteredNode;
  rect: DOMRect;
}

interface SpatialContextValue {
  getFocusedId: () => string | null;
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
  onPrevChannel?: () => void;
  onAnyActivity?: () => void;
}

/**
 * Zero-re-render Spatial Navigation Engine for 10-foot Smart TVs.
 * Focus transitions toggle `data-focused` directly on the previous & next DOM nodes
 * in O(1) without triggering React re-renders across sibling focusable controls.
 */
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
  onPrevChannel,
  onAnyActivity,
}) => {
  const nodesRef = useRef<Map<string, RegisteredNode>>(new Map());
  const focusedIdRef = useRef<string | null>(null);
  const scopeRef = useRef<string>(activeScope);
  const gliderRef = useRef<HTMLDivElement | null>(null);
  const gliderRafRef = useRef<number | null>(null);
  const gliderSettleTimerRef = useRef<number | null>(null);
  const pressTimerRef = useRef<number | null>(null);

  // Track genuine Magic Remote / mouse movement so D-Pad scrolls never trigger accidental hover focus
  const lastPointerMoveRef = useRef<number>(0);
  const lastPointerPosRef = useRef<{ x: number; y: number }>({ x: -1, y: -1 });

  const hideGlider = useCallback(() => {
    const g = gliderRef.current;
    if (!g) return;
    g.style.opacity = '0';
  }, []);

  const syncGliderToElement = useCallback((el: HTMLElement | null, immediate = false) => {
    const g = gliderRef.current;
    if (!g) return;
    if (!el || !document.body.contains(el)) {
      g.style.opacity = '0';
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > window.innerHeight) {
      g.style.opacity = '0';
      return;
    }
    if (immediate) {
      g.style.transition = 'none';
    } else {
      g.style.transition =
        'transform 185ms cubic-bezier(0.22, 1, 0.36, 1), width 185ms cubic-bezier(0.22, 1, 0.36, 1), height 185ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease-out';
    }
    g.style.transform = `translate3d(${Math.round(r.left) - 2}px, ${Math.round(r.top) - 2}px, 0)`;
    g.style.width = `${Math.round(r.width) + 4}px`;
    g.style.height = `${Math.round(r.height) + 4}px`;
    g.style.opacity = '1';
  }, []);

  const scheduleGliderSync = useCallback(
    (el: HTMLElement | null) => {
      if (gliderRafRef.current !== null) window.cancelAnimationFrame(gliderRafRef.current);
      if (gliderSettleTimerRef.current !== null) window.clearTimeout(gliderSettleTimerRef.current);

      gliderRafRef.current = window.requestAnimationFrame(() => {
        syncGliderToElement(el, false);
        gliderRafRef.current = null;
      });

      // Re-lock glider cleanly once smooth scrolling settles
      gliderSettleTimerRef.current = window.setTimeout(() => {
        const curId = focusedIdRef.current;
        const curEl = curId ? nodesRef.current.get(curId)?.el || null : null;
        if (curEl === el) {
          syncGliderToElement(curEl, false);
        }
      }, 215);
    },
    [syncGliderToElement]
  );

  const flashPressedState = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    el.setAttribute('data-pressed', 'true');
    if (pressTimerRef.current !== null) window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = window.setTimeout(() => {
      el.setAttribute('data-pressed', 'false');
    }, 135);
  }, []);

  useEffect(() => {
    scopeRef.current = activeScope;
    hideGlider();
  }, [activeScope, hideGlider]);

  // Keep glider aligned on scroll / resize without blocking the scroll thread
  useEffect(() => {
    let scrollRaf: number | null = null;
    const onViewportChange = () => {
      if (scrollRaf !== null) return;
      scrollRaf = window.requestAnimationFrame(() => {
        scrollRaf = null;
        const curId = focusedIdRef.current;
        const curNode = curId ? nodesRef.current.get(curId) : null;
        if (curNode?.el && (curNode.scope || 'root') === scopeRef.current) {
          syncGliderToElement(curNode.el, true);
        } else {
          hideGlider();
        }
      });
    };
    window.addEventListener('scroll', onViewportChange, { capture: true, passive: true });
    window.addEventListener('resize', onViewportChange, { passive: true });
    return () => {
      if (scrollRaf !== null) window.cancelAnimationFrame(scrollRaf);
      window.removeEventListener('scroll', onViewportChange, { capture: true });
      window.removeEventListener('resize', onViewportChange);
    };
  }, [syncGliderToElement, hideGlider]);

  const setScope = useCallback((nextScope: string) => {
    scopeRef.current = nextScope;
  }, []);

  const getFocusedId = useCallback(() => focusedIdRef.current, []);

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
    onPrevChannel,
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
    onPrevChannel,
    onAnyActivity,
  };

  const registerNode = useCallback((node: RegisteredNode) => {
    nodesRef.current.set(node.id, node);
    if (node.el) {
      node.el.setAttribute('data-focused', focusedIdRef.current === node.id ? 'true' : 'false');
    }
  }, []);

  const unregisterNode = useCallback((id: string) => {
    const existing = nodesRef.current.get(id);
    if (existing?.el) {
      existing.el.setAttribute('data-focused', 'false');
      existing.el.setAttribute('data-pressed', 'false');
    }
    nodesRef.current.delete(id);
    if (focusedIdRef.current === id) {
      focusedIdRef.current = null;
      hideGlider();
    }
  }, [hideGlider]);

  const setFocus = useCallback(
    (id: string, opts?: { scroll?: boolean; fromPointer?: boolean }) => {
      const node = nodesRef.current.get(id);
      if (!node || node.disabled) return;

      const prevId = focusedIdRef.current;
      if (prevId === id) {
        if (node.el && node.el.getAttribute('data-focused') !== 'true') {
          node.el.setAttribute('data-focused', 'true');
        }
        scheduleGliderSync(node.el);
        return;
      }

      if (prevId) {
        const prevNode = nodesRef.current.get(prevId);
        if (prevNode?.el) {
          prevNode.el.setAttribute('data-focused', 'false');
          prevNode.el.setAttribute('data-pressed', 'false');
        }
      }

      focusedIdRef.current = id;
      if (node.el) {
        node.el.setAttribute('data-focused', 'true');
      }

      if (opts?.scroll !== false && !opts?.fromPointer && node.el) {
        smoothScrollElementIntoView(node.el, { marginX: 72, marginY: 64, durationMs: 180 });
      }

      scheduleGliderSync(node.el);

      if (node.onFocus) {
        node.onFocus();
      }
    },
    [scheduleGliderSync]
  );

  // Measure each candidate's bounding rect ONCE per directional move (avoids double layout reflow)
  const getScopedCandidates = useCallback((): ScopedCandidate[] => {
    const currentScope = scopeRef.current;
    const list: ScopedCandidate[] = [];
    nodesRef.current.forEach((n) => {
      if (n.disabled || !n.el) return;
      if ((n.scope || 'root') !== currentScope) return;
      const rect = n.el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      list.push({ node: n, rect });
    });
    return list;
  }, []);

  const findBestCandidate = useCallback(
    (
      currentEl: HTMLElement,
      dir: Direction,
      candidates: ScopedCandidate[],
      currentId: string
    ): RegisteredNode | null => {
      const cur = currentEl.getBoundingClientRect();
      const curCx = cur.left + cur.width / 2;
      const curCy = cur.top + cur.height / 2;
      const tolerance = 6;

      let best: RegisteredNode | null = null;
      let bestScore = Infinity;

      for (let i = 0; i < candidates.length; i++) {
        const { node: cand, rect: r } = candidates[i];
        if (cand.id === currentId) continue;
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

      const candidates = getScopedCandidates();
      if (candidates.length === 0) return false;

      if (!curNode || !curNode.el || (curNode.scope || 'root') !== scopeRef.current) {
        setFocus(candidates[0].node.id);
        return true;
      }

      const best = findBestCandidate(curNode.el, dir, candidates, curNode.id);
      if (best) {
        setFocus(best.id);
        return true;
      }

      return false;
    },
    [findBestCandidate, getScopedCandidates, setFocus]
  );

  const triggerEnter = useCallback(() => {
    const curId = focusedIdRef.current;
    if (!curId) {
      // Zero-stuck recovery: focus first visible element if nothing was focused yet
      const candidates = getScopedCandidates();
      if (candidates.length > 0) {
        setFocus(candidates[0].node.id);
      }
      return;
    }
    const node = nodesRef.current.get(curId);
    if (!node || node.disabled) return;
    if ((node.scope || 'root') !== scopeRef.current) return;

    flashPressedState(node.el);

    if (node.onEnter) {
      node.onEnter();
    } else if (node.el) {
      node.el.click();
    }
  }, [flashPressedState, getScopedCandidates, setFocus]);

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
        case 'PREV_CHANNEL': {
          e.preventDefault();
          callbacksRef.current.onPrevChannel?.();
          break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [moveDirection, triggerEnter, setFocus]);

  // Stable context object — never triggers re-renders across focusable children
  const contextValue = useMemo<SpatialContextValue>(
    () => ({
      getFocusedId,
      registerNode,
      unregisterNode,
      setFocus,
      moveDirection,
      setScope,
      triggerEnter,
      hasPointerMovedRecently,
    }),
    [
      getFocusedId,
      registerNode,
      unregisterNode,
      setFocus,
      moveDirection,
      setScope,
      triggerEnter,
      hasPointerMovedRecently,
    ]
  );

  return (
    <SpatialContext.Provider value={contextValue}>
      {children}
      <div ref={gliderRef} className="volt-focus-glider" aria-hidden="true" />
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
    [ctx]
  );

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

  const handleMouseEnter = useCallback(() => {
    if (!configRef.current.disabled && ctx.hasPointerMovedRecently()) {
      ctx.setFocus(configRef.current.id, { fromPointer: true, scroll: false });
    }
  }, [ctx]);

  const handleMouseDown = useCallback(() => {
    if (!configRef.current.disabled) {
      ctx.setFocus(configRef.current.id, { fromPointer: true, scroll: false });
    }
  }, [ctx]);

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (!configRef.current.disabled) {
        ctx.setFocus(configRef.current.id, { fromPointer: true, scroll: false });
        configRef.current.onEnter?.();
      }
    },
    [ctx]
  );

  const setFocusSelf = useCallback(() => {
    ctx.setFocus(configRef.current.id);
  }, [ctx]);

  const focusProps = useMemo(
    () => ({
      ref: setRef as React.Ref<any>,
      'data-focus-id': config.id,
      onMouseEnter: handleMouseEnter,
      onMouseDown: handleMouseDown,
      onClick: handleClick,
    }),
    [setRef, config.id, handleMouseEnter, handleMouseDown, handleClick]
  );

  return {
    focusProps,
    setFocusSelf,
  };
}
