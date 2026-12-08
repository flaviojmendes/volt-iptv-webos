import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel } from '../types/iptv';
import { GroupSummary } from '../utils/catalog';
import { smoothScrollTo } from '../utils/smoothScroll';
import { BrutalButton } from './BrutalUI';
import { TrailerPreview } from './TrailerPreview';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

export interface CatalogItem {
  id: string;
  title: string;
  group: string;
  groupId: string;
  logo?: string;
  year?: string;
  badge?: string;
  metaLine: string;
  channel: Channel;
  favoriteId: string;
  /** Saved watch progress (0-100) for Netflix-style Continue Watching bar */
  progressPct?: number;
  /** Resume status label, e.g. "38m left" or "S02 · E04 · 19m left" */
  resumeLabel?: string;
}

export interface CatalogRail {
  id: string;
  title: string;
  totalCount: number;
  items: CatalogItem[];
  seeAllGenreId?: string;
}

interface NetflixCatalogProps {
  kind: 'movie' | 'series';
  allItems: CatalogItem[];
  genreGroups: GroupSummary[];
  rails: CatalogRail[];
  favoritesSet: Set<string>;
  recentCount: number;
  favoriteCount: number;
  getItemsForGenre: (genreId: string) => CatalogItem[];
  onPrimaryAction: (item: CatalogItem) => void;
  onStartOver?: (item: CatalogItem) => void;
  onSecondaryAction?: (item: CatalogItem) => void;
  secondaryActionLabel?: string;
  primaryActionLabel?: (item: CatalogItem) => string;
  onToggleFavorite: (item: CatalogItem) => void;
  isLoading?: boolean;
  loadingLabel?: string;
  scope?: string;
}

const PREVIEW_DELAY_MS = 900;
const HERO_AUTO_PREVIEW_MS = 1300;
const GRID_OVERSCAN_ROWS = 2;

const CINEMA_PALETTES = [
  'linear-gradient(135deg, #171720 0%, #0E1525 55%, #09090B 100%)',
  'linear-gradient(135deg, #1E1418 0%, #150E14 55%, #09090B 100%)',
  'linear-gradient(135deg, #131B1C 0%, #0E1618 55%, #09090B 100%)',
  'linear-gradient(135deg, #1C1912 0%, #13120E 55%, #09090B 100%)',
  'linear-gradient(135deg, #181422 0%, #100E18 55%, #09090B 100%)',
  'linear-gradient(135deg, #14191D 0%, #0D1116 55%, #09090B 100%)',
];

function hashTitle(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getCinemaBackdrop(title: string): string {
  return CINEMA_PALETTES[hashTitle(title) % CINEMA_PALETTES.length];
}

function getGridCols(): number {
  if (typeof window === 'undefined') return 4;
  if (window.innerWidth < 640) return 2;
  if (window.innerWidth < 1024) return 3;
  return 4;
}

// ============================================================================
// NETFLIX 16:9 LANDSCAPE THUMBNAIL CARD (MORPHS INTO LIVE TRAILER ON FOCUS/HOVER)
// ============================================================================

interface CatalogThumbCardProps {
  item: CatalogItem;
  focusId: string;
  scope: string;
  groupName: string;
  isFavorite: boolean;
  isTrailerActive: boolean;
  previewMuted: boolean;
  onTogglePreviewMuted: () => void;
  onHoverOrFocus: (item: CatalogItem, cardKey: string) => void;
  onHoverLeave: (cardKey: string) => void;
  onActivate: (item: CatalogItem) => void;
  onToggleFavorite: (item: CatalogItem) => void;
  onArrow?: (dir: Direction) => boolean | string | void;
  className?: string;
}

const CatalogThumbCard: React.FC<CatalogThumbCardProps> = React.memo(
  ({
    item,
    focusId,
    scope,
    groupName,
    isFavorite,
    isTrailerActive,
    previewMuted,
    onTogglePreviewMuted,
    onHoverOrFocus,
    onHoverLeave,
    onActivate,
    onToggleFavorite,
    onArrow,
    className = '',
  }) => {
    const [imgErr, setImgErr] = useState(false);
    const [trailerPlaying, setTrailerPlaying] = useState(false);

    useEffect(() => {
      if (!isTrailerActive) setTrailerPlaying(false);
    }, [isTrailerActive]);

    const { focusProps } = useFocusable({
      id: focusId,
      scope,
      group: groupName,
      onFocus: () => onHoverOrFocus(item, focusId),
      onEnter: () => onActivate(item),
      onArrow,
    });

    const backdropGradient = useMemo(() => getCinemaBackdrop(item.title), [item.title]);

    return (
      <div
        {...focusProps}
        onMouseEnter={() => {
          focusProps.onMouseEnter();
          onHoverOrFocus(item, focusId);
        }}
        onMouseLeave={() => onHoverLeave(focusId)}
        className={`tv-focusable-frame group relative bg-[#111114] border border-[#232329] overflow-hidden transition-transform duration-200 ${
          isTrailerActive ? 'scale-[1.04] z-30 border-volt' : 'hover:scale-[1.03] hover:z-20 hover:border-[#4A4A56]'
        } ${className}`}
      >
        {/* 16:9 Widescreen Thumbnail Surface (explicit heights for LG webOS Chromium 53-87 compatibility) */}
        <div
          className="relative w-full h-[120px] sm:h-[140px] lg:h-[152px] shrink-0 overflow-hidden flex items-center justify-center"
          style={{ background: backdropGradient }}
        >
          {/* One-shot glass light sweep on card focus */}
          <div className="tv-card-sheen" />

          {/* Base Artwork or Editorial Fallback Poster */}
          {item.logo && !imgErr ? (
            <img
              src={item.logo}
              alt={item.title}
              loading="lazy"
              decoding="async"
              onError={() => setImgErr(true)}
              className="tv-card-art absolute inset-0 w-full h-full object-cover object-center"
            />
          ) : (
            <div className="w-full h-full p-3.5 flex flex-col justify-between relative">
              <div className="flex items-center justify-between font-tv-mono text-[10px] text-white/45 uppercase tracking-widest">
                <span className="truncate pr-2">{item.group}</span>
                {item.year && <span>{item.year}</span>}
              </div>
              <div className="font-tv-display text-sm sm:text-base text-paper/95 leading-tight line-clamp-2 pr-2">
                {item.title}
              </div>
              <div className="h-[2px] w-7 bg-volt/70" />
            </div>
          )}

          {/* LIVE INLINE TRAILER PREVIEW (Mounts ONLY inside the single hovered/focused card after 700ms!) */}
          {isTrailerActive && (
            <div className="absolute inset-0 z-10 bg-black/20">
              <TrailerPreview
                channel={item.channel}
                muted={previewMuted}
                seekIntoContent
                onPlayingChange={setTrailerPlaying}
              />
            </div>
          )}

          {/* Bottom Cinema Scrim for Crisp Text Contrast */}
          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#09090B]/95 via-[#09090B]/50 to-transparent pointer-events-none z-10" />

          {/* Top-Left Badge: Live Trailer Pulse OR Year / Seasons */}
          <div className="absolute top-2 left-2 z-20 flex items-center space-x-1.5 pointer-events-none">
            {isTrailerActive && trailerPlaying ? (
              <span className="bg-black/80 border border-volt/60 text-volt font-tv-mono text-[9px] uppercase tracking-widest px-1.5 py-0.5 flex items-center">
                <span className="w-1.5 h-1.5 bg-volt inline-block mr-1 animate-hard-blink" />
                Preview
              </span>
            ) : item.badge ? (
              <span className="bg-black/80 border border-white/10 text-paper font-tv-mono text-[9px] uppercase tracking-wider px-1.5 py-0.5">
                {item.badge}
              </span>
            ) : item.year ? (
              <span className="bg-black/80 border border-white/10 text-paper/90 font-tv-mono text-[10px] px-1.5 py-0.5">
                {item.year}
              </span>
            ) : null}
          </div>

          {/* Top-Right Quick Controls: Preview Audio Mute Toggle + My List Star */}
          <div className="absolute top-2 right-2 z-20 flex items-center space-x-1">
            {isTrailerActive && trailerPlaying && (
              <button
                type="button"
                title={previewMuted ? 'Unmute preview' : 'Mute preview'}
                onClick={(e) => {
                  e.stopPropagation();
                  onTogglePreviewMuted();
                }}
                className="bg-black/85 border border-white/20 text-paper hover:border-volt hover:text-volt font-tv-mono text-[10px] px-1.5 py-0.5 cursor-pointer"
              >
                {previewMuted ? '🔇' : '🔊'}
              </button>
            )}
            <button
              type="button"
              title={isFavorite ? 'Remove from My List' : 'Add to My List'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(item);
              }}
              className={`bg-black/80 border font-tv-mono text-[11px] px-1.5 py-0.5 cursor-pointer transition-opacity ${
                isFavorite
                  ? 'border-volt/50 text-volt opacity-100'
                  : 'border-white/15 text-paper/80 opacity-0 group-hover:opacity-100 hover:border-volt'
              }`}
            >
              {isFavorite ? '★' : '+'}
            </button>
          </div>

          {/* Subtle Play Indicator when Previewing */}
          <div
            className={`absolute bottom-2.5 right-2 z-20 bg-volt text-ink font-tv-mono text-[10px] font-bold px-2 py-0.5 pointer-events-none transition-opacity ${
              isTrailerActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            ▶
          </div>

          {/* Netflix-style Continue Watching Progress Bar */}
          {item.progressPct !== undefined && item.progressPct > 0 && (
            <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25 z-20 pointer-events-none">
              <div
                className="h-full bg-volt"
                style={{ width: `${Math.min(100, Math.max(3, Math.round(item.progressPct)))}%` }}
              />
            </div>
          )}
        </div>

        {/* Crisp Editorial Metadata Footer */}
        <div className="px-3 py-2 bg-[#111114] border-t border-[#1C1C22]">
          <div className="font-tv-display text-xs sm:text-sm text-paper truncate leading-snug">
            {item.title}
          </div>
          <div className="font-tv-mono text-[10px] sm:text-[11px] text-muted truncate mt-0.5">
            {item.resumeLabel ? (
              <span className="text-volt">{item.resumeLabel}</span>
            ) : (
              item.metaLine
            )}
          </div>
        </div>
      </div>
    );
  }
);

CatalogThumbCard.displayName = 'CatalogThumbCard';

// ============================================================================
// HORIZONTAL NETFLIX CAROUSEL ROW (LAZY EXPANDS CARDS AS YOU SCROLL/D-PAD)
// ============================================================================

interface HorizontalRailProps {
  rail: CatalogRail;
  railIndex: number;
  totalRails: number;
  prevRailFirstId: string | null;
  nextRailFirstId: string | null;
  favoritesSet: Set<string>;
  activeTrailerCardKey: string | null;
  previewMuted: boolean;
  onTogglePreviewMuted: () => void;
  onHoverOrFocus: (item: CatalogItem, cardKey: string) => void;
  onHoverLeave: (cardKey: string) => void;
  onActivate: (item: CatalogItem) => void;
  onToggleFavorite: (item: CatalogItem) => void;
  onSeeAll?: (genreId: string) => void;
  scope: string;
}

const HorizontalRail: React.FC<HorizontalRailProps> = React.memo(
  ({
    rail,
    railIndex,
    prevRailFirstId,
    nextRailFirstId,
    favoritesSet,
    activeTrailerCardKey,
    previewMuted,
    onTogglePreviewMuted,
    onHoverOrFocus,
    onHoverLeave,
    onActivate,
    onToggleFavorite,
    onSeeAll,
    scope,
  }) => {
    const scrollerRef = useRef<HTMLDivElement | null>(null);
    const [visibleLimit, setVisibleLimit] = useState(14);

    // Incrementally reveal more cards in the rail as user scrolls right (keeps initial DOM ultra-lean)
    const handleRailScroll = useCallback(() => {
      const el = scrollerRef.current;
      if (!el) return;
      if (el.scrollLeft + el.clientWidth > el.scrollWidth - 480) {
        setVisibleLimit((prev) => (prev < rail.items.length ? Math.min(rail.items.length, prev + 12) : prev));
      }
    }, [rail.items.length]);

    const scrollByPage = useCallback((dir: -1 | 1) => {
      const el = scrollerRef.current;
      if (!el) return;
      const delta = Math.max(320, el.clientWidth * 0.78) * dir;
      smoothScrollTo(el, { left: el.scrollLeft + delta, durationMs: 220 });
      if (dir === 1) {
        setVisibleLimit((prev) => Math.min(rail.items.length, prev + 12));
      }
    }, [rail.items.length]);

    const renderedItems = useMemo(
      () => rail.items.slice(0, visibleLimit),
      [rail.items, visibleLimit]
    );

    if (rail.items.length === 0) return null;

    return (
      <section className="relative py-3 lg:py-4">
        {/* Rail Header */}
        <div className="px-4 lg:px-8 mb-2.5 flex items-baseline justify-between space-x-3">
          <div className="flex items-baseline space-x-2.5 min-w-0">
            <h2 className="font-tv-display text-base sm:text-lg lg:text-xl text-paper truncate">
              {rail.title}
            </h2>
            <span className="font-tv-mono text-[11px] text-[#666672] shrink-0">
              {rail.totalCount.toLocaleString()}
            </span>
          </div>

          {rail.seeAllGenreId && onSeeAll && rail.totalCount > 6 && (
            <button
              type="button"
              onClick={() => onSeeAll(rail.seeAllGenreId!)}
              className="font-tv-mono text-xs text-muted hover:text-volt cursor-pointer shrink-0 transition-colors"
            >
              Explore All →
            </button>
          )}
        </div>

        {/* Horizontal Scrollable Row with Subtle Left/Right Chevrons on Desktop */}
        <div className="relative group/rail">
          <button
            type="button"
            aria-label="Scroll left"
            onClick={() => scrollByPage(-1)}
            className="hidden lg:flex absolute left-0 top-0 bottom-0 w-10 z-30 bg-gradient-to-r from-[#09090B]/95 to-transparent items-center justify-center text-paper/70 hover:text-volt opacity-0 group-hover/rail:opacity-100 transition-opacity cursor-pointer"
          >
            ◀
          </button>

          <div
            ref={scrollerRef}
            onScroll={handleRailScroll}
            className="no-scrollbar flex items-start space-x-3 lg:space-x-4 overflow-x-auto px-4 lg:px-8 py-1.5"
          >
            {renderedItems.map((item, idx) => {
              const cardFocusId = `nf-r${railIndex}-c${idx}-${item.id}`;
              const prevCardId =
                idx > 0 ? `nf-r${railIndex}-c${idx - 1}-${renderedItems[idx - 1].id}` : null;
              const nextCardId =
                idx + 1 < renderedItems.length
                  ? `nf-r${railIndex}-c${idx + 1}-${renderedItems[idx + 1].id}`
                  : null;

              return (
                <CatalogThumbCard
                  key={cardFocusId}
                  item={item}
                  focusId={cardFocusId}
                  scope={scope}
                  groupName={`nf-rail-${railIndex}`}
                  isFavorite={favoritesSet.has(item.favoriteId)}
                  isTrailerActive={activeTrailerCardKey === cardFocusId}
                  previewMuted={previewMuted}
                  onTogglePreviewMuted={onTogglePreviewMuted}
                  onHoverOrFocus={onHoverOrFocus}
                  onHoverLeave={onHoverLeave}
                  onActivate={onActivate}
                  onToggleFavorite={onToggleFavorite}
                  onArrow={(dir) => {
                    if (dir === 'LEFT') {
                      return prevCardId || true;
                    }
                    if (dir === 'RIGHT') {
                      if (idx >= visibleLimit - 4 && visibleLimit < rail.items.length) {
                        setVisibleLimit((prev) => Math.min(rail.items.length, prev + 10));
                      }
                      return nextCardId || true;
                    }
                    if (dir === 'UP') {
                      return prevRailFirstId || 'nf-hero-play';
                    }
                    if (dir === 'DOWN') {
                      return nextRailFirstId || true;
                    }
                    return false;
                  }}
                  className="w-[214px] sm:w-[248px] lg:w-[270px] shrink-0"
                />
              );
            })}

            {rail.seeAllGenreId && onSeeAll && rail.totalCount > renderedItems.length && (
              <button
                type="button"
                onClick={() => onSeeAll(rail.seeAllGenreId!)}
                className="w-[150px] sm:w-[180px] shrink-0 border border-dashed border-[#2C2C35] bg-[#0D0D10] hover:border-volt hover:text-volt flex flex-col items-center justify-center p-4 text-center cursor-pointer transition-colors"
              >
                <span className="font-tv-display text-sm text-paper">See All</span>
                <span className="font-tv-mono text-xs text-muted mt-1">
                  +{Math.max(0, rail.totalCount - renderedItems.length).toLocaleString()} more
                </span>
              </button>
            )}
          </div>

          <button
            type="button"
            aria-label="Scroll right"
            onClick={() => scrollByPage(1)}
            className="hidden lg:flex absolute right-0 top-0 bottom-0 w-10 z-30 bg-gradient-to-l from-[#09090B]/95 to-transparent items-center justify-center text-paper/70 hover:text-volt opacity-0 group-hover/rail:opacity-100 transition-opacity cursor-pointer"
          >
            ▶
          </button>
        </div>
      </section>
    );
  }
);

HorizontalRail.displayName = 'HorizontalRail';

// ============================================================================
// MAIN NETFLIX CATALOG COMPONENT (HERO BILLBOARD + HORIZONTAL RAILS + FULL GRID)
// ============================================================================

export const NetflixCatalog: React.FC<NetflixCatalogProps> = ({
  kind,
  allItems,
  genreGroups,
  rails,
  favoritesSet,
  recentCount,
  favoriteCount,
  getItemsForGenre,
  onPrimaryAction,
  onStartOver,
  onSecondaryAction,
  secondaryActionLabel,
  primaryActionLabel,
  onToggleFavorite,
  isLoading = false,
  loadingLabel = 'Organizing catalog…',
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();

  const [selectedGenre, setSelectedGenre] = useState<string>('ALL');
  const [highlighted, setHighlighted] = useState<CatalogItem | null>(allItems[0] || null);

  // Strictly ONE active trailer preview across the entire catalog (either 'hero' OR one focused card)
  const [trailerTarget, setTrailerTarget] = useState<
    { mode: 'hero' } | { mode: 'card'; cardKey: string } | null
  >(null);
  const [heroTrailerPlaying, setHeroTrailerPlaying] = useState(false);
  const [previewMuted, setPreviewMuted] = useState(true);

  const previewTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const lastGridRowRef = useRef<number>(0);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [gridScrollTop, setGridScrollTop] = useState(0);
  const [gridViewportH, setGridViewportH] = useState(600);
  const [gridCols, setGridCols] = useState<number>(() => getGridCols());
  const [gridRowHeight, setGridRowHeight] = useState<number>(226);
  const pendingFocusRef = useRef<string | null>(null);

  const clearPreviewTimer = useCallback(() => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  }, []);

  // Cancel pending preview immediately whenever the user is actively navigating via remote D-Pad
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        clearPreviewTimer();
        setTrailerTarget(null);
      }
    };
    window.addEventListener('keydown', onKey, { passive: true });
    return () => window.removeEventListener('keydown', onKey);
  }, [clearPreviewTimer]);

  // Reset highlighted item if playlist changes
  useEffect(() => {
    if (allItems.length > 0 && (!highlighted || !allItems.some((i) => i.id === highlighted.id))) {
      setHighlighted(allItems[0]);
    } else if (allItems.length === 0) {
      setHighlighted(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allItems]);

  // Auto-start subtle muted trailer in the Hero Billboard when arriving on Browse All
  useEffect(() => {
    clearPreviewTimer();
    if (selectedGenre === 'ALL' && highlighted) {
      previewTimerRef.current = window.setTimeout(() => {
        setTrailerTarget({ mode: 'hero' });
      }, HERO_AUTO_PREVIEW_MS);
    } else {
      setTrailerTarget(null);
    }
    return clearPreviewTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedGenre]);

  // Focus first hero CTA or first card on mount
  useEffect(() => {
    if (allItems.length > 0) {
      const t = window.setTimeout(() => {
        setFocus(selectedGenre === 'ALL' ? 'nf-hero-play' : `nf-grid-${allItems[0].id}`, {
          scroll: false,
        });
      }, 60);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounce Hero highlight by 150ms so gliding Left/Right across movies runs with 0 React re-renders!
  const handleCardHoverOrFocus = useCallback(
    (item: CatalogItem, cardKey: string) => {
      clearPreviewTimer();
      highlightTimerRef.current = window.setTimeout(() => {
        startTransition(() => {
          setHighlighted(item);
        });
      }, 150);
      // Immediately pause any other active trailer so we never overlap decoders
      setTrailerTarget((prev) =>
        prev?.mode === 'card' && prev.cardKey === cardKey ? prev : null
      );
      previewTimerRef.current = window.setTimeout(() => {
        setTrailerTarget({ mode: 'card', cardKey });
      }, PREVIEW_DELAY_MS);
    },
    [clearPreviewTimer]
  );

  const handleCardHoverLeave = useCallback(
    (cardKey: string) => {
      clearPreviewTimer();
      setTrailerTarget((prev) => (prev?.mode === 'card' && prev.cardKey === cardKey ? null : prev));
    },
    [clearPreviewTimer]
  );

  const handleHeroFocus = useCallback(() => {
    clearPreviewTimer();
    previewTimerRef.current = window.setTimeout(() => {
      setTrailerTarget({ mode: 'hero' });
    }, 550);
  }, [clearPreviewTimer]);

  const togglePreviewMuted = useCallback(() => {
    setPreviewMuted((m) => !m);
  }, []);

  // Cancel active trailer while scrolling vertically so scrolling stays locked at 60fps
  const handleVerticalScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement>) => {
      clearPreviewTimer();
      setTrailerTarget(null);
      if (selectedGenre !== 'ALL') {
        setGridScrollTop(e.currentTarget.scrollTop);
      }
    },
    [clearPreviewTimer, selectedGenre]
  );

  const genreItems = useMemo(
    () => (selectedGenre === 'ALL' ? [] : getItemsForGenre(selectedGenre)),
    [selectedGenre, getItemsForGenre]
  );

  useEffect(() => {
    if (selectedGenre === 'ALL') return;
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      const cols = getGridCols();
      const thumbH = window.innerWidth >= 1024 ? 152 : window.innerWidth >= 640 ? 140 : 120;
      setGridViewportH(el.clientHeight || 600);
      setGridCols(cols);
      setGridRowHeight(thumbH + 74);
    };
    measure();
    el.scrollTop = 0;
    setGridScrollTop(0);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [selectedGenre]);

  const totalGridRows = Math.ceil(genreItems.length / gridCols);
  const startGridRow = Math.max(0, Math.floor(gridScrollTop / gridRowHeight) - GRID_OVERSCAN_ROWS);
  const visibleGridRowCount = Math.ceil(gridViewportH / gridRowHeight) + GRID_OVERSCAN_ROWS * 2;
  const endGridRow = Math.min(totalGridRows, startGridRow + visibleGridRowCount);

  useEffect(() => {
    if (pendingFocusRef.current) {
      const id = pendingFocusRef.current;
      pendingFocusRef.current = null;
      requestAnimationFrame(() => setFocus(id, { scroll: false }));
    }
  }, [startGridRow, endGridRow, setFocus]);

  const handleStepGridIndex = useCallback(
    (targetIndex: number) => {
      const target = genreItems[targetIndex];
      if (!target) return;
      const targetRow = Math.floor(targetIndex / gridCols);
      const el = gridRef.current;
      if (el) {
        const top = targetRow * gridRowHeight;
        const bottom = top + gridRowHeight;
        const onRowUpdate = (t: number) => {
          const row = Math.floor(t / gridRowHeight);
          if (row !== lastGridRowRef.current) {
            lastGridRowRef.current = row;
            setGridScrollTop(t);
          }
        };
        if (top < el.scrollTop + 20) {
          const next = Math.max(0, top - 20);
          smoothScrollTo(el, {
            top: next,
            durationMs: 145,
            onUpdate: onRowUpdate,
          });
        } else if (bottom > el.scrollTop + gridViewportH - 20) {
          const next = Math.max(0, bottom - gridViewportH + 24);
          smoothScrollTo(el, {
            top: next,
            durationMs: 145,
            onUpdate: onRowUpdate,
          });
        }
      }
      const id = `nf-grid-${target.id}`;
      pendingFocusRef.current = id;
      setFocus(id, { scroll: false });
      handleCardHoverOrFocus(target, id);
    },
    [genreItems, gridCols, gridRowHeight, gridViewportH, setFocus, handleCardHoverOrFocus]
  );

  const selectedGenreLabel = useMemo(() => {
    if (selectedGenre === 'ALL') return kind === 'movie' ? 'Movies' : 'TV Series';
    if (selectedGenre === 'FAVORITES') return 'My List';
    if (selectedGenre === 'RECENT') return 'Continue Watching';
    return genreGroups.find((g) => g.id === selectedGenre)?.label || selectedGenre;
  }, [selectedGenre, genreGroups, kind]);

  const firstRailCardId = useMemo(() => {
    const firstRail = rails.find((r) => r.items.length > 0);
    if (!firstRail) return null;
    const rIdx = rails.indexOf(firstRail);
    return `nf-r${rIdx}-c0-${firstRail.items[0].id}`;
  }, [rails]);

  if (isLoading) {
    return (
      <div className="w-full h-full flex flex-col bg-[#09090B] overflow-hidden">
        <div className="h-[42vh] min-h-[260px] border-b border-[#1D1D23] bg-[#0D0D11] p-8 flex flex-col justify-end">
          <div className="h-3 w-36 bg-[#1C1C24] animate-pulse" />
          <div className="h-10 w-80 bg-[#1C1C24] animate-pulse mt-3" />
          <div className="font-tv-mono text-xs text-muted mt-3 uppercase tracking-widest">
            {loadingLabel}
          </div>
        </div>
        <div className="p-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="aspect-video bg-[#121217] border border-[#1E1E26] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (allItems.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#09090B] p-8">
        <div className="text-center max-w-md">
          <div className="font-tv-display text-2xl text-paper">
            No {kind === 'movie' ? 'movies' : 'series'} in this playlist
          </div>
          <p className="text-sm text-muted mt-2">
            Switch to Live TV or load a playlist that includes VOD {kind === 'movie' ? 'movies' : 'TV shows'}.
          </p>
        </div>
      </div>
    );
  }

  const heroItem = highlighted || allItems[0];
  const isHeroTrailerActive = selectedGenre === 'ALL' && trailerTarget?.mode === 'hero';
  const activeCardKey = trailerTarget?.mode === 'card' ? trailerTarget.cardKey : null;
  const heroFav = heroItem ? favoritesSet.has(heroItem.favoriteId) : false;

  return (
    <div className="w-full h-full flex flex-col bg-[#09090B] overflow-hidden">
      {/* TOP STICKY NETFLIX CATEGORY PILL BAR */}
      <div className="shrink-0 border-b border-[#1D1D23] bg-[#0B0B0E]/95 px-4 lg:px-8 py-2.5 flex items-center space-x-2 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={() => setSelectedGenre('ALL')}
          className={`px-3.5 py-1.5 font-tv-mono text-xs whitespace-nowrap border shrink-0 cursor-pointer transition-colors ${
            selectedGenre === 'ALL'
              ? 'bg-volt text-ink border-volt font-semibold'
              : 'bg-[#111114] text-muted border-[#232329] hover:text-paper'
          }`}
        >
          Browse All
        </button>

        {favoriteCount > 0 && (
          <button
            type="button"
            onClick={() => setSelectedGenre('FAVORITES')}
            className={`px-3.5 py-1.5 font-tv-mono text-xs whitespace-nowrap border shrink-0 cursor-pointer transition-colors ${
              selectedGenre === 'FAVORITES'
                ? 'bg-volt text-ink border-volt font-semibold'
                : 'bg-[#111114] text-muted border-[#232329] hover:text-paper'
            }`}
          >
            ★ My List ({favoriteCount})
          </button>
        )}

        {recentCount > 0 && (
          <button
            type="button"
            onClick={() => setSelectedGenre('RECENT')}
            className={`px-3.5 py-1.5 font-tv-mono text-xs whitespace-nowrap border shrink-0 cursor-pointer transition-colors ${
              selectedGenre === 'RECENT'
                ? 'bg-volt text-ink border-volt font-semibold'
                : 'bg-[#111114] text-muted border-[#232329] hover:text-paper'
            }`}
          >
            Continue Watching ({recentCount})
          </button>
        )}

        <span className="h-4 w-px bg-[#232329] shrink-0" />

        {genreGroups.map((g) => {
          const active = selectedGenre === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setSelectedGenre(g.id)}
              className={`px-3 py-1.5 font-tv-mono text-xs whitespace-nowrap border shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-volt text-ink border-volt font-semibold'
                  : 'bg-[#111114] text-muted border-[#232329] hover:text-paper'
              }`}
            >
              {g.label} ({g.count.toLocaleString()})
            </button>
          );
        })}
      </div>

      {/* ====================================================================
          MODE 1: NETFLIX BROWSE HOME (CINEMATIC HERO BILLBOARD + CATEGORY RAILS)
          ==================================================================== */}
      {selectedGenre === 'ALL' ? (
        <div
          onScroll={handleVerticalScroll}
          className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden pb-10"
        >
          {/* FULL-BLEED CINEMATIC HERO BILLBOARD */}
          {heroItem && (
            <div
              className="relative w-full min-h-[250px] sm:min-h-[300px] lg:h-[43vh] lg:min-h-[340px] lg:max-h-[450px] border-b border-[#1D1D23] overflow-hidden flex items-end"
              style={{ background: getCinemaBackdrop(heroItem.title) }}
            >
              {/* Artwork Backdrop with smooth crossfade */}
              {heroItem.logo && (
                <img
                  key={`hero-bg-${heroItem.id}`}
                  src={heroItem.logo}
                  alt={heroItem.title}
                  decoding="async"
                  className="tv-hero-fade absolute inset-0 w-full h-full object-cover opacity-55"
                />
              )}

              {/* Live Hero Video Trailer Preview (ONLY mounted when Hero is previewing, never duplicates card trailer!) */}
              {isHeroTrailerActive && (
                <div className="absolute inset-0 z-10">
                  <TrailerPreview
                    channel={heroItem.channel}
                    muted={previewMuted}
                    seekIntoContent
                    onPlayingChange={setHeroTrailerPlaying}
                  />
                </div>
              )}

              {/* Cinema Vignette Scrims (Netflix Left-to-Right + Bottom Fade) */}
              <div className="absolute inset-0 z-10 bg-gradient-to-r from-[#09090B] via-[#09090B]/75 to-[#09090B]/20 pointer-events-none" />
              <div className="absolute inset-0 z-10 bg-gradient-to-t from-[#09090B] via-[#09090B]/25 to-transparent pointer-events-none" />

              {/* Top-Right Hero Live Preview Status + Audio Toggle */}
              <div className="absolute top-4 right-4 lg:top-6 lg:right-8 z-20 flex items-center space-x-2">
                {isHeroTrailerActive && heroTrailerPlaying && (
                  <span className="bg-black/75 border border-volt/50 text-volt font-tv-mono text-[10px] uppercase tracking-widest px-2.5 py-1 flex items-center">
                    <span className="w-1.5 h-1.5 bg-volt inline-block mr-1.5 animate-hard-blink" />
                    Trailer Preview
                  </span>
                )}
                <button
                  type="button"
                  onClick={togglePreviewMuted}
                  className="bg-black/75 border border-white/15 hover:border-volt text-paper font-tv-mono text-xs px-3 py-1 cursor-pointer transition-colors"
                >
                  {previewMuted ? '🔇 Muted' : '🔊 Sound On'}
                </button>
              </div>

              {/* Hero Editorial Foreground Content */}
              <div className="relative z-20 w-full max-w-3xl px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
                <div className="flex items-center flex-wrap space-x-2 font-tv-mono text-[11px] sm:text-xs">
                  <span className="bg-volt text-ink font-bold uppercase tracking-widest px-2 py-0.5">
                    {kind === 'movie' ? 'VOLT Cinema' : 'VOLT Series'}
                  </span>
                  <span className="text-paper/90">{heroItem.group}</span>
                  {heroItem.year && (
                    <>
                      <span className="text-muted">·</span>
                      <span className="text-paper/80">{heroItem.year}</span>
                    </>
                  )}
                  <span className="text-muted">·</span>
                  <span className="text-muted">{heroItem.metaLine}</span>
                </div>

                <h1 className="font-tv-display text-2xl sm:text-4xl lg:text-5xl text-paper leading-[1.06] tracking-tight mt-2.5 line-clamp-2">
                  {heroItem.title}
                </h1>

                <p className="font-tv-mono text-[11px] sm:text-xs text-muted mt-2 hidden sm:block">
                  {heroItem.resumeLabel
                    ? `Continue watching · ${heroItem.resumeLabel}`
                    : 'Hover or focus any thumbnail below to play a live inline preview.'}
                </p>

                {heroItem.progressPct !== undefined && heroItem.progressPct > 0 && (
                  <div className="mt-3 w-56 h-[3px] bg-white/20 overflow-hidden">
                    <div
                      className="h-full bg-volt"
                      style={{ width: `${Math.min(100, Math.max(3, Math.round(heroItem.progressPct)))}%` }}
                    />
                  </div>
                )}

                <div className="mt-5 flex flex-wrap items-center space-x-2.5">
                  <BrutalButton
                    focusId="nf-hero-play"
                    scope={scope}
                    group="nf-hero"
                    variant="volt"
                    onFocus={handleHeroFocus}
                    onPress={() => onPrimaryAction(heroItem)}
                    onArrow={(dir) => {
                      if (dir === 'DOWN' && firstRailCardId) return firstRailCardId;
                      return false;
                    }}
                    className="px-6 sm:px-8 py-2.5 sm:py-3 text-sm sm:text-base"
                  >
                    {primaryActionLabel ? primaryActionLabel(heroItem) : '▶ Play Now'}
                  </BrutalButton>

                  {onStartOver && heroItem.progressPct !== undefined && heroItem.progressPct > 0 && (
                    <BrutalButton
                      focusId="nf-hero-restart"
                      scope={scope}
                      group="nf-hero"
                      variant="dark"
                      onFocus={handleHeroFocus}
                      onPress={() => onStartOver(heroItem)}
                      onArrow={(dir) => {
                        if (dir === 'DOWN' && firstRailCardId) return firstRailCardId;
                        return false;
                      }}
                      className="px-4 py-2.5 sm:py-3 text-sm"
                    >
                      ↺ Start Over
                    </BrutalButton>
                  )}

                  {onSecondaryAction && secondaryActionLabel && (
                    <BrutalButton
                      focusId="nf-hero-secondary"
                      scope={scope}
                      group="nf-hero"
                      variant="default"
                      onFocus={handleHeroFocus}
                      onPress={() => onSecondaryAction(heroItem)}
                      onArrow={(dir) => {
                        if (dir === 'DOWN' && firstRailCardId) return firstRailCardId;
                        return false;
                      }}
                      className="px-5 py-2.5 sm:py-3 text-sm sm:text-base"
                    >
                      {secondaryActionLabel}
                    </BrutalButton>
                  )}

                  <BrutalButton
                    focusId="nf-hero-list"
                    scope={scope}
                    group="nf-hero"
                    variant={heroFav ? 'coral' : 'dark'}
                    onFocus={handleHeroFocus}
                    onPress={() => onToggleFavorite(heroItem)}
                    onArrow={(dir) => {
                      if (dir === 'DOWN' && firstRailCardId) return firstRailCardId;
                      return false;
                    }}
                    className="px-5 py-2.5 sm:py-3 text-sm sm:text-base"
                  >
                    {heroFav ? '✓ In My List' : '+ My List'}
                  </BrutalButton>
                </div>
              </div>
            </div>
          )}

          {/* HORIZONTAL NETFLIX CATEGORY CAROUSEL RAILS */}
          <div className="pt-2 space-y-1">
            {rails.map((rail, rIdx) => {
              const prevRail = rIdx > 0 ? rails[rIdx - 1] : null;
              const nextRail = rIdx + 1 < rails.length ? rails[rIdx + 1] : null;
              const prevFirstId =
                prevRail && prevRail.items[0]
                  ? `nf-r${rIdx - 1}-c0-${prevRail.items[0].id}`
                  : null;
              const nextFirstId =
                nextRail && nextRail.items[0]
                  ? `nf-r${rIdx + 1}-c0-${nextRail.items[0].id}`
                  : null;

              return (
                <HorizontalRail
                  key={rail.id}
                  rail={rail}
                  railIndex={rIdx}
                  totalRails={rails.length}
                  prevRailFirstId={prevFirstId}
                  nextRailFirstId={nextFirstId}
                  favoritesSet={favoritesSet}
                  activeTrailerCardKey={activeCardKey}
                  previewMuted={previewMuted}
                  onTogglePreviewMuted={togglePreviewMuted}
                  onHoverOrFocus={handleCardHoverOrFocus}
                  onHoverLeave={handleCardHoverLeave}
                  onActivate={onSecondaryAction || onPrimaryAction}
                  onToggleFavorite={onToggleFavorite}
                  onSeeAll={(gid) => setSelectedGenre(gid)}
                  scope={scope}
                />
              );
            })}
          </div>
        </div>
      ) : (
        /* ====================================================================
           MODE 2: VIRTUALIZED FULL GENRE / MY LIST GRID (HANDLES 33,000+ ITEMS)
           ==================================================================== */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-4 lg:px-8 py-3 border-b border-[#1D1D23] bg-[#0C0C0F] flex items-center justify-between space-x-4 shrink-0">
            <div className="flex items-center space-x-3 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedGenre('ALL')}
                className="font-tv-mono text-xs text-muted hover:text-volt border border-[#26262E] px-3 py-1.5 cursor-pointer shrink-0"
              >
                ← Browse All
              </button>
              <h2 className="font-tv-display text-lg lg:text-2xl text-paper truncate">
                {selectedGenreLabel}
              </h2>
              <span className="font-tv-mono text-xs text-muted shrink-0">
                {genreItems.length.toLocaleString()}
              </span>
            </div>

            <button
              type="button"
              onClick={togglePreviewMuted}
              className="bg-[#111114] border border-[#26262E] hover:border-volt text-paper font-tv-mono text-xs px-3 py-1.5 cursor-pointer shrink-0"
            >
              {previewMuted ? '🔇 Previews Muted' : '🔊 Previews Sound On'}
            </button>
          </div>

          <div
            ref={gridRef}
            onScroll={handleVerticalScroll}
            className="flex-1 min-h-0 overflow-y-auto px-4 py-4 lg:px-8 lg:py-5"
            style={{ willChange: 'scroll-position' }}
          >
            {genreItems.length === 0 ? (
              <div className="h-full flex items-center justify-center font-tv-mono text-sm text-muted">
                No titles in {selectedGenreLabel}
              </div>
            ) : (
              <div
                style={{
                  height: `${totalGridRows * gridRowHeight}px`,
                  position: 'relative',
                  width: '100%',
                }}
              >
                {Array.from({ length: Math.max(0, endGridRow - startGridRow) }, (_, i) => {
                  const rowIdx = startGridRow + i;
                  const rowItems = genreItems.slice(rowIdx * gridCols, rowIdx * gridCols + gridCols);
                  return (
                    <div
                      key={rowIdx}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        height: `${gridRowHeight - 14}px`,
                        transform: `translate3d(0, ${rowIdx * gridRowHeight}px, 0)`,
                        gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                      }}
                      className="grid gap-3 lg:gap-4"
                    >
                      {rowItems.map((item, cIdx) => {
                        const flatIdx = rowIdx * gridCols + cIdx;
                        const focusId = `nf-grid-${item.id}`;
                        return (
                          <CatalogThumbCard
                            key={focusId}
                            item={item}
                            focusId={focusId}
                            scope={scope}
                            groupName="nf-genre-grid"
                            isFavorite={favoritesSet.has(item.favoriteId)}
                            isTrailerActive={activeCardKey === focusId}
                            previewMuted={previewMuted}
                            onTogglePreviewMuted={togglePreviewMuted}
                            onHoverOrFocus={handleCardHoverOrFocus}
                            onHoverLeave={handleCardHoverLeave}
                            onActivate={onSecondaryAction || onPrimaryAction}
                            onToggleFavorite={onToggleFavorite}
                            onArrow={(dir) => {
                              if (dir === 'LEFT') {
                                if (cIdx > 0) {
                                  handleStepGridIndex(flatIdx - 1);
                                  return true;
                                }
                                return true;
                              }
                              if (dir === 'RIGHT') {
                                if (cIdx < gridCols - 1 && flatIdx + 1 < genreItems.length) {
                                  handleStepGridIndex(flatIdx + 1);
                                }
                                return true;
                              }
                              if (dir === 'UP') {
                                if (rowIdx > 0) {
                                  handleStepGridIndex(flatIdx - gridCols);
                                  return true;
                                }
                                return false;
                              }
                              if (dir === 'DOWN') {
                                if (flatIdx + gridCols < genreItems.length) {
                                  handleStepGridIndex(flatIdx + gridCols);
                                  return true;
                                }
                                return true;
                              }
                              return false;
                            }}
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
