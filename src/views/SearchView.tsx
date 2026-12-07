import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Channel, EpgProgram } from '../types/iptv';
import { getChannelNowNext } from '../data/demoStreams';
import { BrutalButton, ChannelLogoBadge } from '../components/BrutalUI';
import { useSpatialNavigation } from '../navigation/SpatialNavigation';

interface SearchViewProps {
  channels: Channel[];
  epgMap: Record<string, EpgProgram[]>;
  nowMs: number;
  favoritesSet: Set<string>;
  onTuneChannel: (channel: Channel, goFullscreen: boolean) => void;
  scope?: string;
}

type SearchFilter = 'ALL' | 'LIVE' | 'MOVIES' | 'SERIES';

const KEYBOARD_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '-'],
  ['Z', 'X', 'C', 'V', 'B', 'N', 'M', '4K', 'HD', 'TV'],
];

export const SearchView: React.FC<SearchViewProps> = ({
  channels,
  epgMap,
  nowMs,
  favoritesSet,
  onTuneChannel,
  scope = 'root',
}) => {
  const { setFocus } = useSpatialNavigation();
  const [query, setQuery] = useState('');
  const [cursorPos, setCursorPos] = useState(0);
  const [isLowercase, setIsLowercase] = useState(false);
  const [filter, setFilter] = useState<SearchFilter>('ALL');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setFocus('kb-key-A'), 60);
    return () => window.clearTimeout(t);
  }, [setFocus]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched: Array<{ channel: Channel; showTitle: string }> = [];

    for (let i = 0; i < channels.length; i++) {
      const ch = channels[i];
      if (filter === 'LIVE' && ch.kind !== 'live') continue;
      if (filter === 'MOVIES' && ch.kind !== 'movie') continue;
      if (filter === 'SERIES' && ch.kind !== 'series') continue;

      const epg = getChannelNowNext(ch, epgMap, nowMs);
      if (!q) {
        matched.push({ channel: ch, showTitle: epg.current.title });
      } else {
        const hay = `${ch.number} ${ch.name} ${ch.group} ${epg.current.title}`.toLowerCase();
        if (hay.includes(q)) {
          matched.push({ channel: ch, showTitle: epg.current.title });
        }
      }

      if (matched.length >= 60) break;
    }

    return matched;
  }, [channels, epgMap, nowMs, query, filter]);

  const insertAtCursor = (rawKey: string) => {
    const ch = isLowercase ? rawKey.toLowerCase() : rawKey.toUpperCase();
    setQuery((prev) => {
      const clampedPos = Math.min(cursorPos, prev.length);
      const next = (prev.slice(0, clampedPos) + ch + prev.slice(clampedPos)).slice(0, 32);
      setCursorPos(Math.min(next.length, clampedPos + ch.length));
      return next;
    });
  };

  const deleteAtCursor = () => {
    setQuery((prev) => {
      const clampedPos = Math.min(cursorPos, prev.length);
      if (clampedPos === 0) return prev;
      const next = prev.slice(0, clampedPos - 1) + prev.slice(clampedPos);
      setCursorPos(clampedPos - 1);
      return next;
    });
  };

  const moveCursor = (delta: -1 | 1) => {
    setCursorPos((pos) => Math.max(0, Math.min(query.length, pos + delta)));
  };

  return (
    <div className="w-full h-full flex bg-[#09090B] overflow-hidden">
      {/* LEFT (42%): Clean Search Input + 10-Foot Keyboard */}
      <div className="w-[42%] h-full border-r border-[#232329] p-7 flex flex-col justify-between bg-[#0B0B0E] overflow-y-auto">
        <div>
          <div className="font-tv-mono text-xs text-muted uppercase tracking-widest mb-2">
            Search Channels, Groups &amp; Guide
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
              placeholder="Search..."
              className="w-full bg-transparent font-tv-display text-xl text-paper placeholder:text-[#4A4A55] outline-none"
            />
            {query && (
              <span className="font-tv-mono text-xs text-volt ml-3 shrink-0">
                {results.length}
              </span>
            )}
          </div>

          <div className="mt-2 flex items-center justify-between font-tv-mono text-[11px] text-[#666672]">
            <span>{isLowercase ? 'lowercase' : 'UPPERCASE'}</span>
            <span>
              Cursor {Math.min(cursorPos, query.length)}/{query.length}
            </span>
          </div>

          {/* Filter Tabs */}
          <div className="mt-4 grid grid-cols-4 gap-2">
            {(['ALL', 'LIVE', 'MOVIES', 'SERIES'] as SearchFilter[]).map((f) => (
              <BrutalButton
                key={f}
                focusId={`search-filter-${f}`}
                scope={scope}
                variant={filter === f ? 'volt' : 'dark'}
                onPress={() => setFilter(f)}
                className="py-2 text-xs justify-center"
              >
                {f === 'ALL' ? 'All' : f === 'LIVE' ? 'Live' : f === 'MOVIES' ? 'Movies' : 'Series'}
              </BrutalButton>
            ))}
          </div>
        </div>

        {/* Clean Minimalist QWERTY Keyboard */}
        <div className="mt-6 space-y-1.5">
          {KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="grid grid-cols-10 gap-1.5">
              {row.map((keyChar) => {
                const displayChar = isLowercase ? keyChar.toLowerCase() : keyChar;
                return (
                  <BrutalButton
                    key={keyChar}
                    focusId={`kb-key-${keyChar}`}
                    scope={scope}
                    group="osk"
                    variant="default"
                    onPress={() => insertAtCursor(keyChar)}
                    className="px-0 py-3 justify-center font-tv-mono text-sm normal-case"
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
              className="col-span-2 px-1 py-2.5 justify-center font-tv-mono text-xs"
            >
              Clear
            </BrutalButton>
          </div>
        </div>
      </div>

      {/* RIGHT (58%): Clean Instant Results */}
      <div className="w-[58%] h-full flex flex-col bg-[#09090B] overflow-hidden">
        <div className="px-7 py-4 border-b border-[#1D1D23] flex items-center justify-between shrink-0">
          <span className="font-tv-display text-base text-paper">
            {query ? `Results for "${query}"` : 'Quick Access'}
          </span>
          <span className="font-tv-mono text-xs text-muted">
            {results.length} of {channels.length.toLocaleString()}
          </span>
        </div>

        {results.length === 0 ? (
          <div className="flex-1 flex items-center justify-center p-8">
            <div className="text-center max-w-sm">
              <div className="font-tv-display text-xl text-paper">No matching channels</div>
              <p className="text-sm text-muted mt-2">
                Try searching by channel name, group, or channel number.
              </p>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 xl:grid-cols-2 gap-2.5 content-start">
            {results.map(({ channel, showTitle }) => (
              <BrutalButton
                key={channel.id}
                focusId={`search-res-${channel.id}`}
                scope={scope}
                group="search-results"
                variant="default"
                onPress={() => onTuneChannel(channel, true)}
                className="w-full p-3.5 flex items-center justify-between"
              >
                <div className="flex items-center min-w-0 flex-1">
                  <span className="font-tv-mono text-xs text-[#666672] focus-muted w-9 shrink-0">
                    {String(channel.number).padStart(3, '0')}
                  </span>
                  <div className="mr-3 shrink-0">
                    <ChannelLogoBadge channel={channel} size="sm" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-tv-display text-sm md:text-base text-paper focus-ink truncate">
                      {channel.name}
                    </div>
                    <div className="font-tv-mono text-xs text-muted focus-muted truncate mt-0.5">
                      {channel.group} · {showTitle}
                    </div>
                  </div>
                </div>
                {favoritesSet.has(channel.id) && (
                  <span className="ml-2 font-tv-mono text-xs text-volt focus-ink shrink-0">★</span>
                )}
              </BrutalButton>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
