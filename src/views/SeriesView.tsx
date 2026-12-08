import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, SeriesShow } from '../types/iptv';
import { GroupSummary, normalizeText } from '../utils/catalog';
import { BrutalButton } from '../components/BrutalUI';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface SeriesViewProps {
  shows: SeriesShow[];
  groups: GroupSummary[];
  selectedShow: SeriesShow | null;
  favoritesSet: Set<string>;
  onSelectShow: (show: SeriesShow | null) => void;
  onPlayEpisode: (episodeChannel: Channel) => void;
  onToggleFavorite: (channel: Channel) => void;
  scope?: string;
}

const ROW_HEIGHT = 256;
const OVERSCAN_ROWS = 2;

function getGridCols(): number {
  if (typeof window === 'undefined') return 4;
  if (window.innerWidth < 640) return 2;
  if (window.innerWidth < 1024) return 3;
  return 4;
}

interface ShowCardProps {
  show: SeriesShow;
  cols: number;
  rowIndex: number;
  colIndex: number;
  totalItems: number;
  scope: string;
  onHighlight: (s: SeriesShow) => void;
  onOpenShow: (s: SeriesShow) => void;
  onStepIndex: (targetIndex: number) => void;
  onExitLeft: () => string | false;
}

const ShowCard: React.FC<ShowCardProps> = React.memo(
  ({
    show,
    cols,
    rowIndex,
    colIndex,
    totalItems,
    scope,
    onHighlight,
    onOpenShow,
    onStepIndex,
    onExitLeft,
  }) => {
    const [imgErr, setImgErr] = useState(false);
    const flatIdx = rowIndex * cols + colIndex;

    const { focusProps } = useFocusable({
      id: `show-card-${show.id}`,
      scope,
      group: 'series-grid',
      onFocus: () => onHighlight(show),
      onEnter: () => onOpenShow(show),
      onArrow: (dir: Direction) => {
        if (dir === 'LEFT') {
          if (colIndex === 0) return onExitLeft();
          onStepIndex(flatIdx - 1);
          return true;
        }
        if (dir === 'RIGHT') {
          if (colIndex < cols - 1 && flatIdx + 1 < totalItems) {
            onStepIndex(flatIdx + 1);
          }
          return true;
        }
        if (dir === 'UP') {
          if (rowIndex > 0) {
            onStepIndex(flatIdx - cols);
            return true;
          }
          return false;
        }
        if (dir === 'DOWN') {
          if (flatIdx + cols < totalItems) {
            onStepIndex(flatIdx + cols);
            return true;
          }
          return true;
        }
        return false;
      },
    });

    return (
      <div
        {...focusProps}
        className="tv-focusable-frame bg-[#111114] border border-[#232329] h-full flex flex-col overflow-hidden"
      >
        <div className="flex-1 bg-[#0C0C0F] relative overflow-hidden flex items-center justify-center">
          {show.logo && !imgErr ? (
            <img
              src={show.logo}
              alt={show.title}
              onError={() => setImgErr(true)}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="font-tv-mono text-xs text-[#52525B] uppercase tracking-widest px-3 text-center">
              {show.title.slice(0, 24)}
            </span>
          )}
          <span className="absolute bottom-2 left-2 bg-black/80 text-volt font-tv-mono text-[10px] px-2 py-0.5">
            {show.seasons.length} {show.seasons.length === 1 ? 'Season' : 'Seasons'} · {show.totalEpisodes} Ep
          </span>
        </div>
        <div className="px-3 py-2.5 bg-[#111114] border-t border-[#1D1D23] shrink-0">
          <div className="font-tv-display text-sm text-paper truncate">{show.title}</div>
          <div className="font-tv-mono text-[11px] text-muted truncate mt-0.5">
            {show.group}
            {show.year ? ` · ${show.year}` : ''}
          </div>
        </div>
      </div>
    );
  }
);

ShowCard.displayName = 'ShowCard';

export const SeriesView: React.FC<SeriesViewProps> = ({
  shows,
  groups,
  selectedShow,
  favoritesSet,
  onSelectShow,
  onPlayEpisode,
  onToggleFavorite,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [selectedGroup, setSelectedGroup] = useState<string>('ALL');
  const [highlightedShow, setHighlightedShow] = useState<SeriesShow | null>(shows[0] || null);
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(1);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(600);
  const [cols, setCols] = useState<number>(() => getGridCols());
  const pendingFocusRef = useRef<string | null>(null);

  useEffect(() => {
    if (selectedShow) {
      const firstSeason = selectedShow.seasons[0]?.seasonNumber ?? 1;
      setSelectedSeasonNum(firstSeason);
      const firstEp = selectedShow.seasons[0]?.episodes[0];
      if (firstEp) {
        const t = window.setTimeout(
          () => setFocus(`series-ep-${firstEp.channel.id}`, { scroll: false }),
          60
        );
        return () => window.clearTimeout(t);
      }
    }
  }, [selectedShow, setFocus]);

  const filteredShows = useMemo(() => {
    if (selectedGroup === 'ALL') return shows;
    if (selectedGroup === 'FAVORITES') {
      return shows.filter((s) => favoritesSet.has(s.firstChannel.id));
    }
    return shows.filter((s) => (normalizeText(s.group) || 'series') === selectedGroup);
  }, [shows, selectedGroup, favoritesSet]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const measure = () => {
      setViewportH(el.clientHeight || 600);
      setCols(getGridCols());
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [selectedShow]);

  useEffect(() => {
    if (!selectedShow && filteredShows[0]) {
      const t = window.setTimeout(
        () => setFocus(`show-card-${filteredShows[0].id}`, { scroll: false }),
        60
      );
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedShow]);

  const totalRows = Math.ceil(filteredShows.length / cols);
  const startRow = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const visibleRowCount = Math.ceil(viewportH / ROW_HEIGHT) + OVERSCAN_ROWS * 2;
  const endRow = Math.min(totalRows, startRow + visibleRowCount);

  useEffect(() => {
    if (pendingFocusRef.current) {
      const id = pendingFocusRef.current;
      pendingFocusRef.current = null;
      requestAnimationFrame(() => setFocus(id, { scroll: false }));
    }
  }, [startRow, endRow, setFocus]);

  const handleStepIndex = useCallback(
    (targetIndex: number) => {
      const target = filteredShows[targetIndex];
      if (!target) return;
      const targetRow = Math.floor(targetIndex / cols);
      const el = gridRef.current;
      if (el) {
        const top = targetRow * ROW_HEIGHT;
        const bottom = top + ROW_HEIGHT;
        if (top < el.scrollTop + 12) {
          const next = Math.max(0, top - 12);
          el.scrollTop = next;
          setScrollTop(next);
        } else if (bottom > el.scrollTop + viewportH - 12) {
          const next = Math.max(0, bottom - viewportH + 16);
          el.scrollTop = next;
          setScrollTop(next);
        }
      }
      const id = `show-card-${target.id}`;
      pendingFocusRef.current = id;
      setFocus(id, { scroll: false });
      setHighlightedShow(target);
    },
    [filteredShows, viewportH, cols, setFocus]
  );

  const selectGroupAndFocus = useCallback(
    (gId: string) => {
      setSelectedGroup(gId);
      const next =
        gId === 'ALL'
          ? shows
          : gId === 'FAVORITES'
          ? shows.filter((s) => favoritesSet.has(s.firstChannel.id))
          : shows.filter((s) => (normalizeText(s.group) || 'series') === gId);
      if (gridRef.current) {
        gridRef.current.scrollTop = 0;
        setScrollTop(0);
      }
      if (next[0]) {
        setHighlightedShow(next[0]);
        window.setTimeout(() => setFocus(`show-card-${next[0].id}`, { scroll: false }), 50);
      }
    },
    [shows, favoritesSet, setFocus]
  );

  const favShowCount = useMemo(() => {
    if (favoritesSet.size === 0) return 0;
    let count = 0;
    for (let i = 0; i < shows.length; i++) {
      if (favoritesSet.has(shows[i].firstChannel.id)) count++;
    }
    return count;
  }, [shows, favoritesSet]);

  // STAGE 2: SHOW DETAIL — SEASONS & EPISODES
  if (selectedShow) {
    const activeSeason =
      selectedShow.seasons.find((s) => s.seasonNumber === selectedSeasonNum) ||
      selectedShow.seasons[0];

    return (
      <div className="w-full h-full flex flex-col bg-[#09090B] overflow-hidden">
        {/* Show Header */}
        <div className="px-4 py-4 lg:px-8 lg:py-5 border-b border-[#232329] bg-[#0C0C0F] flex flex-col lg:flex-row lg:items-center justify-between gap-4 shrink-0">
          <div className="flex items-center space-x-4 lg:space-x-5 min-w-0 flex-1">
            {selectedShow.logo && (
              <img
                src={selectedShow.logo}
                alt={selectedShow.title}
                className="w-14 h-20 lg:w-16 lg:h-24 object-cover border border-[#232329] shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center flex-wrap gap-x-2 font-tv-mono text-xs text-muted">
                <span className="text-volt">{selectedShow.group}</span>
                {selectedShow.year && (
                  <>
                    <span>·</span>
                    <span>{selectedShow.year}</span>
                  </>
                )}
                <span>·</span>
                <span>
                  {selectedShow.seasons.length}{' '}
                  {selectedShow.seasons.length === 1 ? 'Season' : 'Seasons'}
                </span>
                <span>·</span>
                <span>{selectedShow.totalEpisodes} Ep</span>
              </div>
              <h1 className="font-tv-display text-xl lg:text-3xl text-paper truncate mt-1">
                {selectedShow.title}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <BrutalButton
              focusId="series-back-btn"
              scope={scope}
              variant="dark"
              onPress={() => onSelectShow(null)}
              className="px-4 py-2.5 text-sm"
            >
              ← All Series
            </BrutalButton>
            <BrutalButton
              focusId="series-play-first"
              scope={scope}
              variant="volt"
              onPress={() => onPlayEpisode(selectedShow.firstChannel)}
              className="px-5 py-2.5 text-sm"
            >
              ▶ Play S{String(selectedShow.seasons[0]?.seasonNumber ?? 1).padStart(2, '0')} E01
            </BrutalButton>
            <BrutalButton
              focusId="series-fav-btn"
              scope={scope}
              variant={favoritesSet.has(selectedShow.firstChannel.id) ? 'coral' : 'default'}
              onPress={() => onToggleFavorite(selectedShow.firstChannel)}
              className="px-4 py-2.5 text-sm"
            >
              {favoritesSet.has(selectedShow.firstChannel.id) ? '★ Saved' : '☆ Save'}
            </BrutalButton>
          </div>
        </div>

        {/* Season Tabs */}
        <div className="px-4 lg:px-8 py-3 border-b border-[#1D1D23] flex items-center space-x-2 overflow-x-auto shrink-0">
          {selectedShow.seasons.map((season) => {
            const isCur = season.seasonNumber === activeSeason?.seasonNumber;
            return (
              <BrutalButton
                key={season.seasonNumber}
                focusId={`series-season-${season.seasonNumber}`}
                scope={scope}
                group="series-seasons"
                variant={isCur ? 'volt' : 'dark'}
                onPress={() => setSelectedSeasonNum(season.seasonNumber)}
                className="px-4 py-1.5 text-xs md:text-sm"
              >
                Season {season.seasonNumber}{' '}
                <span className="font-tv-mono text-[11px] opacity-70 ml-1.5">
                  ({season.episodes.length})
                </span>
              </BrutalButton>
            );
          })}
        </div>

        {/* Episode List */}
        <div className="flex-1 overflow-y-auto px-4 py-4 lg:px-8 lg:py-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
            {(activeSeason?.episodes || []).map((ep) => (
              <BrutalButton
                key={ep.channel.id}
                focusId={`series-ep-${ep.channel.id}`}
                scope={scope}
                group="series-episodes"
                variant="default"
                onPress={() => onPlayEpisode(ep.channel)}
                className="w-full px-5 py-3.5 justify-between"
              >
                <div className="flex items-center min-w-0 flex-1 pr-4">
                  <span className="font-tv-mono text-xs text-volt focus-ink w-20 shrink-0">
                    {ep.episodeLabel}
                  </span>
                  <span className="font-tv-display text-sm md:text-base text-paper focus-ink truncate">
                    {ep.channel.name}
                  </span>
                </div>
                <span className="font-tv-mono text-xs text-muted focus-muted shrink-0">▶ Play</span>
              </BrutalButton>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // STAGE 1: BROWSE DEDUPLICATED TV SHOWS
  if (shows.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#09090B] p-8">
        <div className="text-center max-w-md">
          <div className="font-tv-display text-2xl text-paper">No series in this playlist</div>
          <p className="text-sm text-muted mt-2">
            Switch to Live TV or load a playlist that includes TV shows and series.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col lg:flex-row overflow-hidden bg-[#09090B]">
      {/* MOBILE HORIZONTAL SERIES CATEGORY STRIP (< lg) */}
      <div className="lg:hidden shrink-0 border-b border-[#232329] bg-[#0B0B0E] flex items-center space-x-1.5 overflow-x-auto px-3 py-2.5">
        {[
          { id: 'ALL', label: 'All Series', count: shows.length },
          { id: 'FAVORITES', label: 'Favorites', count: favShowCount },
          ...groups,
        ].map((g) => {
          const active = selectedGroup === g.id;
          return (
            <button
              key={`mob-s-${g.id}`}
              type="button"
              onClick={() => setSelectedGroup(g.id)}
              className={`px-3 py-1.5 font-tv-mono text-xs whitespace-nowrap border shrink-0 ${
                active
                  ? 'bg-volt text-ink border-volt font-semibold'
                  : 'bg-[#111114] text-muted border-[#232329]'
              }`}
            >
              {g.label} ({g.count})
            </button>
          );
        })}
      </div>

      {/* LEFT SERIES GROUPS SIDEBAR (22%, lg+) */}
      <aside className="hidden lg:flex w-[22%] min-w-[220px] h-full border-r border-[#232329] bg-[#0B0B0E] flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto py-3">
          <SeriesGroupRow
            id="series-cat-ALL"
            label="All Series"
            count={shows.length}
            active={selectedGroup === 'ALL'}
            scope={scope}
            onSelect={() => selectGroupAndFocus('ALL')}
            onRight={() => (filteredShows[0] ? `show-card-${filteredShows[0].id}` : false)}
          />
          <SeriesGroupRow
            id="series-cat-FAVORITES"
            label="Favorites"
            count={favShowCount}
            active={selectedGroup === 'FAVORITES'}
            scope={scope}
            onSelect={() => selectGroupAndFocus('FAVORITES')}
            onRight={() => (filteredShows[0] ? `show-card-${filteredShows[0].id}` : false)}
          />

          <div className="px-5 pt-3 pb-2 mt-2 border-t border-[#1D1D23] flex items-center justify-between">
            <span className="font-tv-mono text-[11px] uppercase tracking-widest text-[#666672]">
              Categories
            </span>
            <span className="font-tv-mono text-[11px] text-[#666672]">{groups.length}</span>
          </div>

          {groups.map((g) => (
            <SeriesGroupRow
              key={g.id}
              id={`series-cat-${g.id}`}
              label={g.label}
              count={g.count}
              active={selectedGroup === g.id}
              scope={scope}
              onSelect={() => selectGroupAndFocus(g.id)}
              onRight={() => (filteredShows[0] ? `show-card-${filteredShows[0].id}` : false)}
            />
          ))}
        </div>
      </aside>

      {/* RIGHT: FEATURED SHOW + VIRTUALIZED SHOW POSTER GRID */}
      <section className="flex-1 h-full flex flex-col overflow-hidden bg-[#09090B]">
        {highlightedShow && (
          <div className="hidden lg:flex px-7 py-4 border-b border-[#1D1D23] bg-[#0C0C0F] items-center justify-between gap-6 shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center space-x-2 font-tv-mono text-xs text-muted">
                <span className="text-volt">{highlightedShow.group}</span>
                <span>·</span>
                <span>
                  {highlightedShow.seasons.length}{' '}
                  {highlightedShow.seasons.length === 1 ? 'Season' : 'Seasons'}
                </span>
                <span>·</span>
                <span>{highlightedShow.totalEpisodes} Episodes</span>
              </div>
              <h1 className="font-tv-display text-2xl md:text-3xl text-paper truncate mt-0.5">
                {highlightedShow.title}
              </h1>
            </div>

            <BrutalButton
              focusId="series-hero-open"
              scope={scope}
              variant="volt"
              onPress={() => onSelectShow(highlightedShow)}
              className="px-6 py-2.5 text-sm shrink-0"
            >
              View Episodes
            </BrutalButton>
          </div>
        )}

        <div
          ref={gridRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="flex-1 overflow-y-auto px-3.5 py-4 lg:px-7 lg:py-5"
          style={{ willChange: 'scroll-position' }}
        >
          {filteredShows.length === 0 ? (
            <div className="h-full flex items-center justify-center font-tv-mono text-sm text-muted">
              No series in this category
            </div>
          ) : (
            <div style={{ height: `${totalRows * ROW_HEIGHT}px`, position: 'relative', width: '100%' }}>
              {Array.from({ length: Math.max(0, endRow - startRow) }, (_, i) => {
                const rowIdx = startRow + i;
                const rowItems = filteredShows.slice(rowIdx * cols, rowIdx * cols + cols);
                return (
                  <div
                    key={rowIdx}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      height: `${ROW_HEIGHT - 14}px`,
                      transform: `translate3d(0, ${rowIdx * ROW_HEIGHT}px, 0)`,
                      gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                    }}
                    className="grid gap-3 lg:gap-4"
                  >
                    {rowItems.map((show, cIdx) => (
                      <ShowCard
                        key={show.id}
                        show={show}
                        cols={cols}
                        rowIndex={rowIdx}
                        colIndex={cIdx}
                        totalItems={filteredShows.length}
                        scope={scope}
                        onHighlight={setHighlightedShow}
                        onOpenShow={(s) => onSelectShow(s)}
                        onStepIndex={handleStepIndex}
                        onExitLeft={() => `series-cat-${selectedGroup}`}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

interface SeriesGroupRowProps {
  id: string;
  label: string;
  count: number;
  active: boolean;
  scope: string;
  onSelect: () => void;
  onRight: () => string | false;
}

const SeriesGroupRow: React.FC<SeriesGroupRowProps> = React.memo(
  ({ id, label, count, active, scope, onSelect, onRight }) => {
    const { focusProps } = useFocusable({
      id,
      scope,
      group: 'series-categories',
      onEnter: onSelect,
      onArrow: (dir) => (dir === 'RIGHT' ? onRight() : false),
    });

    return (
      <button
        type="button"
        {...focusProps}
        onClick={onSelect}
        className={`tv-focusable w-full flex items-center justify-between px-5 py-3 text-left relative ${
          active ? 'bg-[#16161B] text-paper font-semibold' : 'bg-transparent text-muted'
        }`}
      >
        {active && <span className="absolute left-0 top-0 bottom-0 w-[3px] bg-volt" />}
        <span className="truncate text-sm md:text-base focus-ink pr-3">{label}</span>
        <span className="font-tv-mono text-xs text-[#666672] focus-muted shrink-0">
          {count.toLocaleString()}
        </span>
      </button>
    );
  }
);

SeriesGroupRow.displayName = 'SeriesGroupRow';
