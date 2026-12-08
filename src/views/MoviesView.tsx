import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Channel } from '../types/iptv';
import { buildCleanGroups, cleanGroupLabel } from '../utils/catalog';
import { BrutalButton } from '../components/BrutalUI';
import { Direction, useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';

interface MoviesViewProps {
  movies: Channel[];
  favoritesSet: Set<string>;
  recentChannelIds: string[];
  onPlayMovie: (movie: Channel) => void;
  onToggleFavorite: (movie: Channel) => void;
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

interface MovieCardProps {
  movie: Channel;
  cols: number;
  rowIndex: number;
  colIndex: number;
  totalItems: number;
  isFavorite: boolean;
  scope: string;
  onHighlight: (m: Channel) => void;
  onSelect: (m: Channel) => void;
  onStepIndex: (targetIndex: number) => void;
  onExitLeft: () => string | false;
}

const MovieCard: React.FC<MovieCardProps> = React.memo(
  ({
    movie,
    cols,
    rowIndex,
    colIndex,
    totalItems,
    isFavorite,
    scope,
    onHighlight,
    onSelect,
    onStepIndex,
    onExitLeft,
  }) => {
    const [imgErr, setImgErr] = useState(false);
    const flatIdx = rowIndex * cols + colIndex;

    const { focusProps } = useFocusable({
      id: `movie-card-${movie.id}`,
      scope,
      group: 'movie-grid',
      onFocus: () => onHighlight(movie),
      onEnter: () => onSelect(movie),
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
          return false; // let spatial nav move up to Featured / Top Nav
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
          {movie.logo && !imgErr ? (
            <img
              src={movie.logo}
              alt={movie.name}
              onError={() => setImgErr(true)}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="font-tv-mono text-xs text-[#52525B] uppercase tracking-widest px-3 text-center">
              {movie.name.slice(0, 24)}
            </span>
          )}
          {movie.year && (
            <span className="absolute top-2 left-2 bg-black/80 text-paper font-tv-mono text-[10px] px-1.5 py-0.5">
              {movie.year}
            </span>
          )}
          {isFavorite && (
            <span className="absolute top-2 right-2 bg-black/80 text-volt font-tv-mono text-xs px-1.5 py-0.5">
              ★
            </span>
          )}
        </div>
        <div className="px-3 py-2.5 bg-[#111114] border-t border-[#1D1D23] shrink-0">
          <div className="font-tv-display text-sm text-paper truncate">{movie.name}</div>
          <div className="font-tv-mono text-[11px] text-muted truncate mt-0.5">
            {cleanGroupLabel(movie.group, 'movie')}
          </div>
        </div>
      </div>
    );
  }
);

MovieCard.displayName = 'MovieCard';

export const MoviesView: React.FC<MoviesViewProps> = ({
  movies,
  favoritesSet,
  recentChannelIds,
  onPlayMovie,
  onToggleFavorite,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [selectedGenre, setSelectedGenre] = useState<string>('ALL');
  const [highlighted, setHighlighted] = useState<Channel | null>(movies[0] || null);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(600);
  const [cols, setCols] = useState<number>(() => getGridCols());
  const pendingFocusRef = useRef<string | null>(null);

  const { genreGroups, groupByChannelId, movieIdSet } = useMemo(() => {
    const { groups, groupByChannelId: map } = buildCleanGroups(movies, 'movie');
    const ids = new Set<string>();
    for (let i = 0; i < movies.length; i++) ids.add(movies[i].id);
    return { genreGroups: groups, groupByChannelId: map, movieIdSet: ids };
  }, [movies]);

  const systemGroups = useMemo(() => {
    let favCount = 0;
    if (favoritesSet.size > 0) {
      favoritesSet.forEach((id) => {
        if (movieIdSet.has(id)) favCount++;
      });
    }
    let recCount = 0;
    for (let i = 0; i < recentChannelIds.length; i++) {
      if (movieIdSet.has(recentChannelIds[i])) recCount++;
    }
    return [
      { id: 'ALL', label: 'All Movies', count: movies.length },
      { id: 'FAVORITES', label: 'Favorites', count: favCount },
      { id: 'RECENT', label: 'Recent', count: recCount },
    ];
  }, [movies.length, favoritesSet, recentChannelIds, movieIdSet]);

  const filteredMovies = useMemo(() => {
    if (selectedGenre === 'ALL') return movies;
    if (selectedGenre === 'FAVORITES') return movies.filter((m) => favoritesSet.has(m.id));
    if (selectedGenre === 'RECENT') {
      const byId = new Map(movies.map((m) => [m.id, m]));
      return recentChannelIds.map((id) => byId.get(id)).filter((m): m is Channel => Boolean(m));
    }
    return movies.filter((m) => groupByChannelId.get(m.id) === selectedGenre);
  }, [movies, selectedGenre, favoritesSet, recentChannelIds, groupByChannelId]);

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
  }, []);

  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.scrollTop = 0;
      setScrollTop(0);
    }
    if (filteredMovies[0]) {
      setHighlighted(filteredMovies[0]);
    }
  }, [selectedGenre, filteredMovies]);

  useEffect(() => {
    const first = filteredMovies[0];
    if (first) {
      const t = window.setTimeout(() => setFocus(`movie-card-${first.id}`, { scroll: false }), 60);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalRows = Math.ceil(filteredMovies.length / cols);
  const startRow = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN_ROWS);
  const visibleRowCount = Math.ceil(viewportH / ROW_HEIGHT) + OVERSCAN_ROWS * 2;
  const endRow = Math.min(totalRows, startRow + visibleRowCount);

  useEffect(() => {
    if (pendingFocusRef.current) {
      const targetId = pendingFocusRef.current;
      pendingFocusRef.current = null;
      requestAnimationFrame(() => setFocus(targetId, { scroll: false }));
    }
  }, [startRow, endRow, setFocus]);

  const handleStepIndex = useCallback(
    (targetIndex: number) => {
      const target = filteredMovies[targetIndex];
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
      const id = `movie-card-${target.id}`;
      pendingFocusRef.current = id;
      setFocus(id, { scroll: false });
      setHighlighted(target);
    },
    [filteredMovies, viewportH, cols, setFocus]
  );

  const selectGenreAndFocus = useCallback(
    (gId: string) => {
      setSelectedGenre(gId);
      const next =
        gId === 'ALL'
          ? movies
          : gId === 'FAVORITES'
          ? movies.filter((m) => favoritesSet.has(m.id))
          : gId === 'RECENT'
          ? (() => {
              const byId = new Map(movies.map((m) => [m.id, m]));
              return recentChannelIds.map((id) => byId.get(id)).filter((m): m is Channel => Boolean(m));
            })()
          : movies.filter((m) => groupByChannelId.get(m.id) === gId);
      if (next[0]) {
        setHighlighted(next[0]);
        window.setTimeout(() => setFocus(`movie-card-${next[0].id}`, { scroll: false }), 50);
      }
    },
    [movies, favoritesSet, recentChannelIds, groupByChannelId, setFocus]
  );

  if (movies.length === 0) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#09090B] p-8">
        <div className="text-center max-w-md">
          <div className="font-tv-display text-2xl text-paper">No movies in this playlist</div>
          <p className="text-sm text-muted mt-2">
            Switch to Live TV or load a playlist that includes VOD movies.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col lg:flex-row overflow-hidden bg-[#09090B]">
      {/* MOBILE HORIZONTAL GENRE STRIP (< lg) */}
      <div className="lg:hidden shrink-0 border-b border-[#232329] bg-[#0B0B0E] flex items-center space-x-1.5 overflow-x-auto px-3 py-2.5">
        {[...systemGroups, ...genreGroups].map((g) => {
          const active = selectedGenre === g.id;
          return (
            <button
              key={`mob-m-${g.id}`}
              type="button"
              onClick={() => setSelectedGenre(g.id)}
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

      {/* LEFT GENRES SIDEBAR (22%, lg+) */}
      <aside className="hidden lg:flex w-[22%] min-w-[220px] h-full border-r border-[#232329] bg-[#0B0B0E] flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto py-3">
          {systemGroups.map((g) => {
            const active = selectedGenre === g.id;
            return (
              <GenreRow
                key={g.id}
                id={`movie-cat-${g.id}`}
                label={g.label}
                count={g.count}
                active={active}
                scope={scope}
                onSelect={() => selectGenreAndFocus(g.id)}
                onRight={() => (filteredMovies[0] ? `movie-card-${filteredMovies[0].id}` : false)}
              />
            );
          })}

          <div className="px-5 pt-3 pb-2 mt-2 border-t border-[#1D1D23] flex items-center justify-between">
            <span className="font-tv-mono text-[11px] uppercase tracking-widest text-[#666672]">
              Genres
            </span>
            <span className="font-tv-mono text-[11px] text-[#666672]">{genreGroups.length}</span>
          </div>

          {genreGroups.map((g) => (
            <GenreRow
              key={g.id}
              id={`movie-cat-${g.id}`}
              label={g.label}
              count={g.count}
              active={selectedGenre === g.id}
              scope={scope}
              onSelect={() => selectGenreAndFocus(g.id)}
              onRight={() => (filteredMovies[0] ? `movie-card-${filteredMovies[0].id}` : false)}
            />
          ))}
        </div>
      </aside>

      {/* RIGHT: FEATURED STRIP + VIRTUALIZED POSTER GRID (78%) */}
      <section className="flex-1 h-full flex flex-col overflow-hidden bg-[#09090B]">
        {/* Featured Movie Bar (Desktop/TV) */}
        {highlighted && (
          <div className="hidden lg:flex px-7 py-4 border-b border-[#1D1D23] bg-[#0C0C0F] items-center justify-between gap-6 shrink-0">
            <div className="min-w-0 flex-1">
              <div className="flex items-center space-x-2 font-tv-mono text-xs text-muted">
                <span className="text-volt">{cleanGroupLabel(highlighted.group, 'movie')}</span>
                {highlighted.year && (
                  <>
                    <span>·</span>
                    <span>{highlighted.year}</span>
                  </>
                )}
                <span>·</span>
                <span>{highlighted.format.toUpperCase()}</span>
              </div>
              <h1 className="font-tv-display text-2xl md:text-3xl text-paper truncate mt-0.5">
                {highlighted.name}
              </h1>
            </div>

            <div className="flex items-center space-x-2.5 shrink-0">
              <BrutalButton
                focusId="movie-hero-play"
                scope={scope}
                variant="volt"
                onPress={() => onPlayMovie(highlighted)}
                className="px-6 py-2.5 text-sm"
              >
                ▶ Play Movie
              </BrutalButton>
              <BrutalButton
                focusId="movie-hero-fav"
                scope={scope}
                variant={favoritesSet.has(highlighted.id) ? 'coral' : 'default'}
                onPress={() => onToggleFavorite(highlighted)}
                className="px-4 py-2.5 text-sm"
              >
                {favoritesSet.has(highlighted.id) ? '★ Saved' : '☆ Save'}
              </BrutalButton>
            </div>
          </div>
        )}

        {/* 60fps Virtualized Responsive Poster Grid (2/3/4 cols) */}
        <div
          ref={gridRef}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          className="flex-1 overflow-y-auto px-3.5 py-4 lg:px-7 lg:py-5"
          style={{ willChange: 'scroll-position' }}
        >
          {filteredMovies.length === 0 ? (
            <div className="h-full flex items-center justify-center font-tv-mono text-sm text-muted">
              No movies in this section
            </div>
          ) : (
            <div style={{ height: `${totalRows * ROW_HEIGHT}px`, position: 'relative', width: '100%' }}>
              {Array.from({ length: Math.max(0, endRow - startRow) }, (_, i) => {
                const rowIdx = startRow + i;
                const rowItems = filteredMovies.slice(rowIdx * cols, rowIdx * cols + cols);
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
                    {rowItems.map((m, cIdx) => (
                      <MovieCard
                        key={m.id}
                        movie={m}
                        cols={cols}
                        rowIndex={rowIdx}
                        colIndex={cIdx}
                        totalItems={filteredMovies.length}
                        isFavorite={favoritesSet.has(m.id)}
                        scope={scope}
                        onHighlight={setHighlighted}
                        onSelect={onPlayMovie}
                        onStepIndex={handleStepIndex}
                        onExitLeft={() => `movie-cat-${selectedGenre}`}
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

interface GenreRowProps {
  id: string;
  label: string;
  count: number;
  active: boolean;
  scope: string;
  onSelect: () => void;
  onRight: () => string | false;
}

const GenreRow: React.FC<GenreRowProps> = React.memo(
  ({ id, label, count, active, scope, onSelect, onRight }) => {
    const { focusProps } = useFocusable({
      id,
      scope,
      group: 'movie-categories',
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

GenreRow.displayName = 'GenreRow';
