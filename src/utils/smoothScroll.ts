/**
 * Interruptible 60fps Smooth Scroll Engine for LG webOS & Modern Browsers.
 *
 * Unlike native CSS `scroll-behavior: smooth` (unsupported on older webOS Chromium
 * and notorious for queuing/lagging during rapid TV D-Pad key-repeat), this engine
 * drives `scrollTop` / `scrollLeft` via a single `requestAnimationFrame` cubic-ease-out
 * curve per container. Calling it again mid-flight immediately retargets from the
 * current position with ZERO stutter and ZERO stuck backlog when you release the key.
 */

interface ActiveScrollJob {
  rafId: number;
  targetTop: number;
  targetLeft: number;
  startTop: number;
  startLeft: number;
  startTime: number;
  durationMs: number;
  onUpdate?: (top: number, left: number) => void;
}

const activeJobs = new WeakMap<HTMLElement, ActiveScrollJob>();

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

export function smoothScrollTo(
  el: HTMLElement,
  opts: {
    top?: number;
    left?: number;
    durationMs?: number;
    onUpdate?: (top: number, left: number) => void;
  }
): void {
  const existing = activeJobs.get(el);
  if (existing) {
    window.cancelAnimationFrame(existing.rafId);
  }

  const startTop = el.scrollTop;
  const startLeft = el.scrollLeft;
  const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
  const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth);

  const targetTop =
    opts.top !== undefined ? Math.max(0, Math.min(maxTop, opts.top)) : startTop;
  const targetLeft =
    opts.left !== undefined ? Math.max(0, Math.min(maxLeft, opts.left)) : startLeft;

  const deltaTop = targetTop - startTop;
  const deltaLeft = targetLeft - startLeft;

  // Skip animation for tiny sub-pixel adjustments
  if (Math.abs(deltaTop) < 1.5 && Math.abs(deltaLeft) < 1.5) {
    el.scrollTop = targetTop;
    el.scrollLeft = targetLeft;
    opts.onUpdate?.(targetTop, targetLeft);
    activeJobs.delete(el);
    return;
  }

  const durationMs = opts.durationMs ?? 175;
  const startTime = performance.now();

  const job: ActiveScrollJob = {
    rafId: 0,
    targetTop,
    targetLeft,
    startTop,
    startLeft,
    startTime,
    durationMs,
    onUpdate: opts.onUpdate,
  };

  const step = (now: number) => {
    const elapsed = now - job.startTime;
    const progress = Math.min(1, elapsed / job.durationMs);
    const eased = easeOutCubic(progress);

    const nextTop = job.startTop + (job.targetTop - job.startTop) * eased;
    const nextLeft = job.startLeft + (job.targetLeft - job.startLeft) * eased;

    el.scrollTop = nextTop;
    el.scrollLeft = nextLeft;
    job.onUpdate?.(nextTop, nextLeft);

    if (progress < 1) {
      job.rafId = window.requestAnimationFrame(step);
    } else {
      el.scrollTop = job.targetTop;
      el.scrollLeft = job.targetLeft;
      job.onUpdate?.(job.targetTop, job.targetLeft);
      activeJobs.delete(el);
    }
  };

  job.rafId = window.requestAnimationFrame(step);
  activeJobs.set(el, job);
}

/**
 * Smoothly scrolls nearest scrollable horizontal and vertical ancestors so `targetEl`
 * is comfortably framed inside the TV viewport with breathing margin (never glued to the edge).
 */
export function smoothScrollElementIntoView(
  targetEl: HTMLElement,
  opts?: { marginX?: number; marginY?: number; durationMs?: number }
): void {
  const marginX = opts?.marginX ?? 64;
  const marginY = opts?.marginY ?? 56;
  const durationMs = opts?.durationMs ?? 185;

  let parent = targetEl.parentElement;
  let scrolledX = false;
  let scrolledY = false;

  while (parent && parent !== document.body && (!scrolledX || !scrolledY)) {
    const style = window.getComputedStyle(parent);
    const canScrollX =
      !scrolledX &&
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      parent.scrollWidth > parent.clientWidth + 4;
    const canScrollY =
      !scrolledY &&
      (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
      parent.scrollHeight > parent.clientHeight + 4;

    if (canScrollX || canScrollY) {
      const pRect = parent.getBoundingClientRect();
      const tRect = targetEl.getBoundingClientRect();

      let nextLeft: number | undefined;
      let nextTop: number | undefined;

      if (canScrollX) {
        const relLeft = tRect.left - pRect.left;
        const relRight = tRect.right - pRect.left;
        if (relLeft < marginX) {
          nextLeft = parent.scrollLeft + relLeft - marginX;
        } else if (relRight > pRect.width - marginX) {
          nextLeft = parent.scrollLeft + (relRight - (pRect.width - marginX));
        }
        scrolledX = true;
      }

      if (canScrollY) {
        const relTop = tRect.top - pRect.top;
        const relBottom = tRect.bottom - pRect.top;
        if (relTop < marginY) {
          nextTop = parent.scrollTop + relTop - marginY;
        } else if (relBottom > pRect.height - marginY) {
          nextTop = parent.scrollTop + (relBottom - (pRect.height - marginY));
        }
        scrolledY = true;
      }

      if (nextLeft !== undefined || nextTop !== undefined) {
        smoothScrollTo(parent, { left: nextLeft, top: nextTop, durationMs });
      }
    }

    parent = parent.parentElement;
  }
}
