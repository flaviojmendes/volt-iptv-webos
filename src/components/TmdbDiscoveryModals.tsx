import React, { useEffect, useMemo, useState } from 'react';
import { Channel, SeriesShow } from '../types/iptv';
import { cleanGroupLabel, normalizeText } from '../utils/catalog';
import { cleanSearchTitle, fetchPersonCredits, PersonCreditsData } from '../services/metadata';
import { BrutalButton } from './BrutalUI';

interface TrailerModalProps {
  isOpen: boolean;
  title: string;
  youtubeKey: string | null;
  onClose: () => void;
}

export const TrailerModal: React.FC<TrailerModalProps> = ({
  isOpen,
  title,
  youtubeKey,
  onClose,
}) => {
  if (!isOpen || !youtubeKey) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-4xl bg-[#0B0B0E] border border-volt overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#232329] flex items-center justify-between">
          <div className="min-w-0 pr-4">
            <div className="font-tv-mono text-[10px] text-volt uppercase tracking-widest">
              Official Trailer · TMDB / YouTube
            </div>
            <div className="font-tv-display text-lg text-paper truncate">{title}</div>
          </div>
          <BrutalButton
            focusId="trailer-modal-close"
            scope="trailer-modal"
            variant="volt"
            onPress={onClose}
            className="px-4 py-1.5 text-xs shrink-0"
          >
            ✕ Close (BACK)
          </BrutalButton>
        </div>

        <div className="relative w-full h-[260px] sm:h-[420px] lg:h-[500px] bg-black">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(
              youtubeKey
            )}?autoplay=1&rel=0&modestbranding=1`}
            title={`${title} Official Trailer`}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      </div>
    </div>
  );
};

interface PersonCreditsModalProps {
  personName: string | null;
  movies: Channel[];
  seriesShows: SeriesShow[];
  onSelectMovie: (movie: Channel) => void;
  onSelectSeries: (show: SeriesShow) => void;
  onClose: () => void;
}

export const PersonCreditsModal: React.FC<PersonCreditsModalProps> = ({
  personName,
  movies,
  seriesShows,
  onSelectMovie,
  onSelectSeries,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<PersonCreditsData | null>(null);

  useEffect(() => {
    if (!personName) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setData(null);
    fetchPersonCredits(personName)
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [personName]);

  const { matchedMovies, matchedSeries } = useMemo(() => {
    if (!data || data.titles.length === 0) {
      return { matchedMovies: [] as Channel[], matchedSeries: [] as SeriesShow[] };
    }

    const movieTargets = new Set<string>();
    const seriesTargets = new Set<string>();
    for (let i = 0; i < data.titles.length; i++) {
      const t = data.titles[i];
      const set = t.mediaType === 'tv' ? seriesTargets : movieTargets;
      if (t.title) set.add(normalizeText(t.title));
      if (t.originalTitle) set.add(normalizeText(t.originalTitle));
    }

    const mOut: Channel[] = [];
    const mSeen = new Set<string>();
    for (let i = 0; i < movies.length && mOut.length < 18; i++) {
      const m = movies[i];
      const norm = normalizeText(cleanSearchTitle(m.name));
      if (movieTargets.has(norm) && !mSeen.has(norm)) {
        mSeen.add(norm);
        mOut.push(m);
      }
    }

    const sOut: SeriesShow[] = [];
    const sSeen = new Set<string>();
    for (let i = 0; i < seriesShows.length && sOut.length < 12; i++) {
      const s = seriesShows[i];
      const norm = normalizeText(cleanSearchTitle(s.title));
      if (seriesTargets.has(norm) && !sSeen.has(norm)) {
        sSeen.add(norm);
        sOut.push(s);
      }
    }

    return { matchedMovies: mOut, matchedSeries: sOut };
  }, [data, movies, seriesShows]);

  if (!personName) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 sm:p-8">
      <div className="w-full max-w-3xl max-h-[85vh] bg-[#111114] border border-[#2C2C35] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#232329] flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-3.5 min-w-0 pr-4">
            {data?.person?.profileUrl && (
              <img
                src={data.person.profileUrl}
                alt={personName}
                className="w-12 h-12 object-cover border border-[#2C2C35] shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="font-tv-mono text-[10px] text-volt uppercase tracking-widest">
                In Your Library · TMDB Filmography
              </div>
              <h2 className="font-tv-display text-xl sm:text-2xl text-paper truncate">
                {data?.person?.name || personName}
              </h2>
            </div>
          </div>

          <BrutalButton
            focusId="person-modal-close"
            scope="person-modal"
            variant="volt"
            onPress={onClose}
            className="px-4 py-1.5 text-xs shrink-0"
          >
            ✕ Close
          </BrutalButton>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading ? (
            <div className="py-10 text-center font-tv-mono text-xs text-volt uppercase tracking-widest">
              Matching titles in your playlist…
            </div>
          ) : matchedMovies.length === 0 && matchedSeries.length === 0 ? (
            <div className="py-10 text-center">
              <div className="font-tv-display text-lg text-paper">
                No titles found in your current playlist
              </div>
              <p className="font-tv-mono text-xs text-muted mt-2">
                TMDB returned {data?.titles.length || 0} credits for {personName}, none of which matched your loaded VOD catalog.
              </p>
            </div>
          ) : (
            <>
              {matchedMovies.length > 0 && (
                <div>
                  <div className="font-tv-mono text-xs text-muted uppercase tracking-wider mb-3">
                    Movies in Your Library ({matchedMovies.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {matchedMovies.map((m) => (
                      <BrutalButton
                        key={`pm-${m.id}`}
                        focusId={`person-movie-${m.id}`}
                        scope="person-modal"
                        variant="default"
                        onPress={() => {
                          onClose();
                          onSelectMovie(m);
                        }}
                        className="w-full p-3 justify-between text-left"
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="font-tv-display text-sm text-paper focus-ink truncate">
                            {m.name}
                          </div>
                          <div className="font-tv-mono text-[11px] text-muted focus-muted truncate">
                            {[m.year, cleanGroupLabel(m.group, 'movie')].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <span className="font-tv-mono text-[10px] text-volt focus-ink uppercase shrink-0">
                          Open →
                        </span>
                      </BrutalButton>
                    ))}
                  </div>
                </div>
              )}

              {matchedSeries.length > 0 && (
                <div>
                  <div className="font-tv-mono text-xs text-muted uppercase tracking-wider mb-3">
                    Series in Your Library ({matchedSeries.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {matchedSeries.map((s) => (
                      <BrutalButton
                        key={`ps-${s.id}`}
                        focusId={`person-series-${s.id}`}
                        scope="person-modal"
                        variant="default"
                        onPress={() => {
                          onClose();
                          onSelectSeries(s);
                        }}
                        className="w-full p-3 justify-between text-left"
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="font-tv-display text-sm text-paper focus-ink truncate">
                            {s.title}
                          </div>
                          <div className="font-tv-mono text-[11px] text-muted focus-muted truncate">
                            {s.seasons.length}S · {s.totalEpisodes} Ep · {s.group}
                          </div>
                        </div>
                        <span className="font-tv-mono text-[10px] text-volt focus-ink uppercase shrink-0">
                          Open →
                        </span>
                      </BrutalButton>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
