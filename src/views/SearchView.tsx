import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Channel, EpgProgram, SeriesShow } from '../types/iptv';
import { getChannelNowNext } from '../utils/epg';
import {
  runRankedSearch,
  SearchIndexEntry,
  SearchResultItem,
} from '../utils/catalog';
import { BrutalButton, ChannelLogoBadge } from '../components/BrutalUI';
import { useSpatialNavigation } from '../navigation/SpatialNavigation';

interface SearchViewProps {
  searchIndex: SearchIndexEntry[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  quickTopics: string[];
  onTuneChannel: (channel: Channel, goFullscreen: boolean) => void;
  onOpenSeriesShow: (show: SeriesShow) => void;
  onCastToTv?: (channel: Channel) => void;
  scope?: string;
}

type SearchFilter = 'ALL' | 'LIVE' | 'MOVIES' | 'SERIES';

const RECENT_KEY = 'volt_recent_searches_v1';

const KEYBOARD_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '-'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', '4K', 'HD', 'TV'],
];

function loadRecentSearches(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (clean.length < 2) return loadRecentSearches();
  const prev = loadRecentSearches().filter((t) => t.toLowerCase() !== clean.toLowerCase());
  const next = [clean, ...prev].slice(0, 8);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export const SearchView: React.FC<SearchViewProps> = ({
  searchIndex,
  epgMap,
  nowMs,
  favoritesSet,
  quickTopics,
  onTuneChannel,
  onOpenSeriesShow,
  onCastToTv,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [query, setQuery] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [isLowercase, setIsLowercase] = useState(false);
  const [filter, setFilter] = useState<SearchFilter>('ALL');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => loadRecentSearches());
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setFocus('kb-key-A', { scroll: false }), 60);
    return () => window.clearTimeout(t);
  }, [setFocus]);

  const deferredQuery = useDeferredValue(query);
  const { items: results, counts } = useMemo(
    () => runRankedSearch(searchIndex, deferredQuery, filter, 60),
    [searchIndex, deferredQuery, filter]
  );

  const insertAtCursor = useCallback(
    (rawKey: string) => {
      const ch = isLowercase ? rawKey.toLowerCase() : rawKey.toUpperCase();
      setQuery((prev) => {
        const clampedPos = Math.min(cursorPos, prev.length);
        const next = (prev.slice(0, clampedPos) + ch + prev.slice(clampedPos)).slice(0, 36);
        setCursorPos(Math.min(next.length, clampedPos + ch.length));
        return next;
      });
    },
    [cursorPos, isLowercase]
  );

  const deleteAtCursor = useCallback(() => {
    setQuery((prev) => {
      const clampedPos = Math.min(cursorPos, prev.length);
      if (clampedPos === 0) return prev;
      const next = prev.slice(0, clampedPos - 1) + prev.slice(clampedPos);
      setCursorPos(clampedPos - 1);
      return next;
    });
  }, [cursorPos]);

  const moveCursor = useCallback(
    (delta: -1 | 1) => {
      setCursorPos((pos) => Math.max(0, Math.min(query.length, pos + delta)));
    },
    [query.length]
  );

  const applyQuickTerm = useCallback(
    (term: string) => {
      setQuery(term);
      setCursorPos(term.length);
    },
    []
  );

  const handleActivateResult = useCallback(
    (item: SearchResultItem) => {
      if (query.trim().length >= 2) {
        setRecentSearches(saveRecentSearch(query));
      }
      if (item.kind === 'series') {
        onOpenSeriesShow(item.show);
      } else {
        onTuneChannel(item.channel, true);
      }
    },
    [query, onOpenSeriesShow, onTuneChannel]
  );

  const firstResultFocusId = results[0] ? `search-res-${results[0].id}` : null;

  const filterTabs: Array<{ id: SearchFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'All', count: counts.all },
    { id: 'LIVE', label: 'Live', count: counts.live },
    { id: 'MOVIES', label: 'Movies', count: counts.movies },
    { id: 'SERIES', label: 'Series', count: counts.series },
  ];

  return (
    <div className="w-full h-full flex flex-col lg:flex-row bg-[#09090B] overflow-hidden">
      {/* LEFT (Mobile full width top bar / Desktop 42%): Smart Input + Filter Tabs + TV OSK */}
      <div className="w-full lg:w-[42%] lg:h-full border-b lg:border-b-0 lg:border-r border-[#232329] p-4 lg:p-6 flex flex-col justify-between bg-[#0B0B0E] shrink-0 lg:overflow-y-auto">
        <div>
          <div className="flex items-center justify-between font-tv-mono text-[11px] text-muted uppercase tracking-widest mb-2">
            <span>Search Live · Movies · Series</span>
            <span>{searchIndex.length.toLocaleString()} indexed</span>
          </div>

          <div className="bg-[#09090B] border border-[#2C2C35] px-4 py-3 flex items-center justify-between">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setCursorPos(e.target.selectionStart ?? e.target.value.length);
              }}
              onSelect={(e) => {
                setCursorPos((e.target as HTMLInputElement).selectionStart ?? query.length);
              }}
              placeholder="Title, show, group, or channel #..."
              className="w-full bg-transparent font-tv-display text-lg md:text-xl text-paper placeholder:text-[#4A4A55] outline-none"
            />
            {query && (
              <span className="font-tv-mono text-xs text-volt ml-3 shrink-0">
                {counts.all.toLocaleString()}
              </span>
            )}
          </div>

          <div className="mt-1.5 flex items-center justify-between font-tv-mono text-[11px] text-[#666672]">
            <span>Accent-insensitive · Multi-word</span>
            <span>
              {isLowercase ? 'abc' : 'ABC'} · {Math.min(cursorPos, query.length)}/{query.length}
            </span>
          </div>

          {/* Filter Tabs with Live Counts */}
          <div className="mt-3.5 grid grid-cols-4 gap-1.5">
            {filterTabs.map((f) => (
              <BrutalButton
                key={f.id}
                focusId={`search-filter-${f.id}`}
                scope={scope}
                variant={filter === f.id ? 'volt' : 'dark'}
                onPress={() => setFilter(f.id)}
                className="py-2 px-1.5 text-xs justify-center"
              >
                <span>{f.label}</span>
                <span className="font-tv-mono text-[10px] opacity-70 ml-1">
                  {f.count >= 1000 ? `${(f.count / 1000).toFixed(1)}k` : f.count}
                </span>
              </BrutalButton>
            ))}
          </div>
        </div>

        {/* Clean 10-Foot QWERTY Keyboard (Desktop / TV only; mobile uses native touch keyboard) */}
        <div className="hidden lg:block mt-5 space-y-1.5">
          {KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="grid grid-cols-10 gap-1.5">
              {row.map((keyChar, cIdx) => {
                const displayChar = isLowercase ? keyChar.toLowerCase() : keyChar;
                const isRightEdge = cIdx === row.length - 1;
                return (
                  <BrutalButton
                    key={keyChar}
                    focusId={`kb-key-${keyChar}`}
                    scope={scope}
                    group="osk"
                    variant="default"
                    onPress={() => insertAtCursor(keyChar)}
                    onArrow={(dir) => {
                      if (dir === 'RIGHT' && isRightEdge && firstResultFocusId) {
                        return firstResultFocusId;
                      }
                      return false;
                    }}
                    className="px-0 py-2.5 justify-center font-tv-mono text-sm normal-case"
                  >
                    {displayChar}
                  </BrutalButton>
                );
              })}
            </div>
          ))}

          <div className="grid grid-cols-12 gap-1.5 pt-1">
            <BrutalButton
              focusId="kb-key-SHIFT"
              scope={scope}
              group="osk"
              variant="dark"
              onPress={() => setIsLowercase((v) => !v)}
              className="col-span-2 px-1 py-2.5 justify-center font-tv-mono text-xs"
            >
              {isLowercase ? 'abc' : 'ABC'}
            </BrutalButton>
            <BrutalButton
              focusId="kb-key-CUR-LEFT"
              scope={scope}
              group="osk"
              variant="dark"
              onPress={() => moveCursor(-1)}
              className="col-span-1 px-0 py-2.5 justify-center text-xs"
            >
              ◀
            </BrutalButton>
            <BrutalButton
              focusId="kb-key-CUR-RIGHT"
              scope={scope}
              group="osk"
              variant="dark"
              onPress={() => moveCursor(1)}
              className="col-span-1 px-0 py-2.5 justify-center text-xs"
            >
              ▶
            </BrutalButton>
            <BrutalButton
              focusId="kb-key-SPACE"
              scope={scope}
              group="osk"
              variant="default"
              onPress={() => insertAtCursor(' ')}
              className="col-span-4 py-2.5 justify-center font-tv-mono text-xs"
            >
              Space
            </BrutalButton>
            <BrutalButton
              focusId="kb-key-BACK"
              scope={scope}
              group="osk"
              variant="coral"
              onPress={deleteAtCursor}
              className="col-span-2 px-1 py-2.5 justify-center font-tv-mono text-xs"
            >
              Del
            </BrutalButton>
            <BrutalButton
              focusId="kb-key-CLEAR"
              scope={scope}
              group="osk"
              variant="dark"
              onPress={() => {
                setQuery('');
                setCursorPos(0);
              }}
              onArrow={(dir) => {
                if (dir === 'RIGHT' && firstResultFocusId) return firstResultFocusId;
                return false;
              }}
              className="col-span-2 px-1 py-2.5 justify-center font-tv-mono text-xs"
            >
              Clear
            </BrutalButton>
          </div>
        </div>
      </div>

      {/* RIGHT (Mobile flex-1 / Desktop 58%): Quick Chips / Recent + Ranked Unified Results */}
      <div className="flex-1 lg:flex-none lg:w-[58%] min-h-0 lg:h-full flex flex-col bg-[#09090B] overflow-hidden">
        <div className="px-4 lg:px-7 py-3 lg:py-3.5 border-b border-[#1D1D23] flex items-center justify-between shrink-0">
          <span className="font-tv-display text-base text-paper truncate pr-3">
            {query ? `Matches for "${query}"` : 'Discover & Quick Search'}
          </span>
          <span className="font-tv-mono text-xs text-muted shrink-0">
            Showing {results.length} of{' '}
            {(filter === 'ALL'
              ? counts.all
              : filter === 'LIVE'
              ? counts.live
              : filter === 'MOVIES'
              ? counts.movies
              : counts.series
            ).toLocaleString()}
          </span>
        </div>

        {/* Recent Searches & Quick Topic Shortcuts when query is empty */}
        {!query && (recentSearches.length > 0 || quickTopics.length > 0) && (
          <div className="px-4 lg:px-7 py-3 border-b border-[#1A1A20] bg-[#0B0B0E] space-y-2.5 shrink-0">
            {recentSearches.length > 0 && (
              <div className="flex items-center flex-wrap space-x-1.5">
                <span className="font-tv-mono text-[11px] text-[#666672] uppercase mr-2">
                  Recent
                </span>
                {recentSearches.map((term, i) => (
                  <BrutalButton
                    key={`rec-${term}`}
                    focusId={`search-recent-${i}`}
                    scope={scope}
                    group="search-chips"
                    variant="dark"
                    onPress={() => applyQuickTerm(term)}
                    className="px-3 py-1 text-xs"
                  >
                    {term}
                  </BrutalButton>
                ))}
              </div>
            )}

            {quickTopics.length > 0 && (
              <div className="flex items-center flex-wrap space-x-1.5">
                <span className="font-tv-mono text-[11px] text-[#666672] uppercase mr-2">
                  Topics
                </span>
                {quickTopics.slice(0, 8).map((topic, i) => (
                  <BrutalButton
                    key={`topic-${topic}`}
                    focusId={`search-topic-${i}`}
                    scope={scope}
                    group="search-chips"
                    variant="default"
                    onPress={() => applyQuickTerm(topic)}
                    className="px-3 py-1 text-xs"
                  >
                    {topic}
                  </BrutalButton>
                ))}
              </div>
            )}
          </div>
        )}

        {results.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-sm">
              <div className="font-tv-display text-xl text-paper">No matching titles</div>
              <p className="text-sm text-muted mt-2">
                Try a different word, remove accents, or switch the filter to All.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 lg:p-6 grid grid-cols-1 xl:grid-cols-2 gap-2.5 content-start">
            {results.map((item) => {
              if (item.kind === 'series') {
                const show = item.show;
                return (
                  <BrutalButton
                    key={item.id}
                    focusId={`search-res-${item.id}`}
                    scope={scope}
                    group="search-results"
                    variant="default"
                    onPress={() => handleActivateResult(item)}
                    className="w-full p-3.5 flex items-center justify-between"
                  >
                    <div className="flex items-center min-w-0 flex-1 pr-2">
                      <div className="mr-3 shrink-0">
                        <ChannelLogoBadge channel={show.firstChannel} size="sm" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-tv-display text-sm md:text-base text-paper focus-ink truncate">
                          {show.title}
                        </div>
                        <div className="font-tv-mono text-xs text-muted focus-muted truncate mt-0.5">
                          {show.group} · {show.seasons.length}S · {show.totalEpisodes} Ep
                        </div>
                      </div>
                    </div>
                    <span className="font-tv-mono text-[10px] uppercase tracking-wider border border-[#2C2C35] text-volt focus-badge-invert px-2 py-0.5 shrink-0">
                      Series
                    </span>
                  </BrutalButton>
                );
              }

              const ch = item.channel;
              const isLive = item.kind === 'live';
              const epg = isLive ? getChannelNowNext(ch, epgMap, nowMs) : null;

              return (
                <BrutalButton
                  key={item.id}
                  focusId={`search-res-${item.id}`}
                  scope={scope}
                  group="search-results"
                  variant="default"
                  onPress={() => handleActivateResult(item)}
                  className="w-full p-3.5 flex items-center justify-between"
                >
                  <div className="flex items-center min-w-0 flex-1 pr-2">
                    <div className="mr-3 shrink-0">
                      <ChannelLogoBadge channel={ch} size="sm" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-tv-display text-sm md:text-base text-paper focus-ink truncate">
                        {ch.name}
                      </div>
                      <div className="font-tv-mono text-xs text-muted focus-muted truncate mt-0.5">
                        {item.group}
                        {isLive && epg ? ` · ${epg.current.title}` : ch.year ? ` · ${ch.year}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2 shrink-0">
                    {onCastToTv && (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onCastToTv(ch);
                        }}
                        className="font-tv-mono text-[10px] uppercase border border-volt/60 text-volt hover:bg-volt hover:text-ink px-2 py-0.5 cursor-pointer"
                      >
                        📺 TV
                      </span>
                    )}
                    {favoritesSet.has(ch.id) && (
                      <span className="font-tv-mono text-xs text-volt focus-ink">★</span>
                    )}
                    <span className="font-tv-mono text-[10px] uppercase tracking-wider border border-[#2C2C35] text-muted focus-badge-invert px-2 py-0.5">
                      {isLive ? 'Live' : 'Movie'}
                    </span>
                  </div>
                </BrutalButton>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
