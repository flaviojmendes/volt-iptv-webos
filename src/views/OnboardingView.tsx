import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PlaylistMeta, XtreamCredentials } from '../types/iptv';
import { BrutalButton } from '../components/BrutalUI';
import { useFocusable } from '../navigation/SpatialNavigation';
import { buildQrMatrix } from '../utils/qrCode';
import {
  getCompanionBaseUrl,
  getLastSyncedRevision,
  getOrCreateTvDeviceCode,
  resetTvDeviceCode,
  setLastSyncedRevision,
} from '../config/companion';
import { SAMPLE_M3U_TEXT } from '../data/demoStreams';

interface OnboardingViewProps {
  playlists: PlaylistMeta[];
  activePlaylistId: string | null;
  loading: boolean;
  errorMsg: string | null;
  onLoadDemo: () => void;
  onLoadStressTest: () => void;
  onImportM3UUrl: (url: string, name?: string) => void;
  onImportM3UText: (text: string, name?: string) => void;
  onImportXtream: (creds: XtreamCredentials) => void;
  onSelectPlaylist: (id: string) => void;
  onDeletePlaylist: (id: string) => void;
}

type InputTab = 'm3u' | 'xtream' | 'paste';

interface FocusInputProps {
  focusId: string;
  label: string;
  value: string;
  placeholder: string;
  type?: string;
  onChange: (v: string) => void;
}

const BrutalTextInput: React.FC<FocusInputProps> = ({
  focusId,
  label,
  value,
  placeholder,
  type = 'text',
  onChange,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const { focusProps } = useFocusable({
    id: focusId,
    group: 'onboarding-form',
    onEnter: () => {
      inputRef.current?.focus();
    },
  });

  return (
    <div {...focusProps} className="tv-focusable-frame bg-obsidian border-[3px] border-paper px-3 py-2">
      <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-0.5">
        {label}
      </label>
      <input
        ref={inputRef}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-transparent text-paper font-tv-mono text-sm md:text-base placeholder:text-muted/60 outline-none"
      />
    </div>
  );
};

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  playlists,
  activePlaylistId,
  loading,
  errorMsg,
  onLoadDemo,
  onLoadStressTest,
  onImportM3UUrl,
  onImportM3UText,
  onImportXtream,
  onSelectPlaylist,
  onDeletePlaylist,
}) => {
  const [tab, setTab] = useState<InputTab>('m3u');
  const [m3uName, setM3uName] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uRaw, setM3uRaw] = useState(SAMPLE_M3U_TEXT);

  const [xtServer, setXtServer] = useState('');
  const [xtUser, setXtUser] = useState('');
  const [xtPass, setXtPass] = useState('');

  const [pairCode, setPairCode] = useState<string>(() => getOrCreateTvDeviceCode());
  const companionBaseUrl = useMemo(() => getCompanionBaseUrl(), []);
  const companionUrl = `${companionBaseUrl}/?code=${pairCode}`;
  const qrMatrix = useMemo(() => buildQrMatrix(companionUrl), [companionUrl]);

  const [relayState, setRelayState] = useState<'listening' | 'receiving' | 'offline'>('listening');
  const [syncedCount, setSyncedCount] = useState<number>(0);

  const handlersRef = useRef({ onImportM3UUrl, onImportM3UText, onImportXtream });
  handlersRef.current = { onImportM3UUrl, onImportM3UText, onImportXtream };

  const syncWithCloud = useCallback(
    async (forceLatest = false) => {
      try {
        const res = await fetch(
          `${companionBaseUrl}/api/tv?code=${encodeURIComponent(pairCode)}&role=tv`,
          { cache: 'no-store' }
        );
        if (!res.ok) {
          setRelayState('offline');
          return;
        }
        const data = (await res.json()) as {
          device?: {
            revision: number;
            playlists: Array<{
              id: string;
              type: 'm3u_url' | 'm3u_text' | 'xtream';
              name: string;
              url?: string;
              text?: string;
              serverUrl?: string;
              username?: string;
              password?: string;
            }>;
          };
        };

        const dev = data.device;
        if (!dev) {
          setRelayState('listening');
          return;
        }

        setSyncedCount(dev.playlists.length);
        const lastRev = getLastSyncedRevision();
        const shouldImport =
          dev.playlists.length > 0 && (forceLatest || dev.revision > lastRev);

        if (shouldImport) {
          setRelayState('receiving');
          setLastSyncedRevision(dev.revision);
          const newest = dev.playlists[0];
          if (newest.type === 'm3u_url' && newest.url) {
            handlersRef.current.onImportM3UUrl(newest.url, newest.name);
          } else if (newest.type === 'm3u_text' && newest.text) {
            handlersRef.current.onImportM3UText(newest.text, newest.name);
          } else if (
            newest.type === 'xtream' &&
            newest.serverUrl &&
            newest.username &&
            newest.password
          ) {
            handlersRef.current.onImportXtream({
              serverUrl: newest.serverUrl,
              username: newest.username,
              password: newest.password,
              playlistName: newest.name,
            });
          }
        }
        setRelayState('listening');
      } catch {
        setRelayState('offline');
      }
    },
    [companionBaseUrl, pairCode]
  );

  // Poll persistent TV Device record every 3 seconds while on Playlist Manager
  useEffect(() => {
    syncWithCloud(false);
    const timer = window.setInterval(() => syncWithCloud(false), 3000);
    return () => window.clearInterval(timer);
  }, [syncWithCloud]);

  return (
    <div className="w-full h-full overflow-y-auto brutal-grid-bg p-4 md:p-5">
      <div className="max-w-[1820px] mx-auto grid grid-cols-12 gap-5 h-full">
        {/* LEFT COLUMN (7/12): Instant Launch + M3U / Xtream Input + Saved Playlists */}
        <div className="col-span-12 lg:col-span-7 flex flex-col space-y-4 min-h-0">
          {/* Hero Action Banner */}
          <div className="brutal-panel p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-tv-mono text-xs text-volt font-bold uppercase tracking-widest">
                  ZERO-FRICTION SETUP // LG webOS 4.0–26
                </div>
                <h1
                  className="font-tv-display text-paper leading-none mt-1"
                  style={{ fontSize: 'var(--text-title)' }}
                >
                  PLAYLIST MANAGER
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <BrutalButton
                  focusId="onboard-demo-btn"
                  variant="volt"
                  disabled={loading}
                  onPress={onLoadDemo}
                  className="px-4 py-2.5 text-xs md:text-sm"
                >
                  ▶ DEMO FREE-TO-AIR STREAMS
                </BrutalButton>
                <BrutalButton
                  focusId="onboard-stress-btn"
                  variant="cyan"
                  disabled={loading}
                  onPress={onLoadStressTest}
                  className="px-3.5 py-2.5 text-xs md:text-sm"
                >
                  ⚡ 12,000 CH STRESS TEST
                </BrutalButton>
              </div>
            </div>
          </div>

          {/* Input Mode Selector + Form */}
          <div className="brutal-panel p-4">
            <div className="flex items-center space-x-2.5 mb-3">
              <BrutalButton
                focusId="tab-m3u"
                variant={tab === 'm3u' ? 'volt' : 'dark'}
                onPress={() => setTab('m3u')}
                className="text-sm md:text-base"
              >
                M3U / M3U8 URL
              </BrutalButton>
              <BrutalButton
                focusId="tab-xtream"
                variant={tab === 'xtream' ? 'volt' : 'dark'}
                onPress={() => setTab('xtream')}
                className="text-sm md:text-base"
              >
                XTREAM CODES API
              </BrutalButton>
              <BrutalButton
                focusId="tab-paste"
                variant={tab === 'paste' ? 'volt' : 'dark'}
                onPress={() => setTab('paste')}
                className="text-sm md:text-base"
              >
                PASTE RAW M3U
              </BrutalButton>
            </div>

            {errorMsg && (
              <div className="mb-4 bg-obsidian border-[3px] border-coral p-3 font-tv-mono text-coral text-sm font-bold">
                ERROR // {errorMsg}
              </div>
            )}

            {tab === 'm3u' && (
              <div className="space-y-3">
                <BrutalTextInput
                  focusId="input-m3u-name"
                  label="PLAYLIST LABEL (OPTIONAL)"
                  value={m3uName}
                  placeholder="E.G. LIVING ROOM IPTV"
                  onChange={setM3uName}
                />
                <BrutalTextInput
                  focusId="input-m3u-url"
                  label="M3U / M3U8 REMOTE URL"
                  value={m3uUrl}
                  placeholder="https://example.com/playlist.m3u8"
                  onChange={setM3uUrl}
                />
                <div className="pt-1 flex items-center justify-between">
                  <span className="font-tv-mono text-xs text-muted">
                    SUPPORTS EXTINF, TVG-ID, TVG-LOGO, GROUP-TITLE &amp; 10,000+ STREAMS
                  </span>
                  <BrutalButton
                    focusId="submit-m3u-url"
                    variant="volt"
                    disabled={loading}
                    onPress={() => onImportM3UUrl(m3uUrl, m3uName)}
                    className="px-6 py-3"
                  >
                    {loading ? 'PARSING...' : 'LOAD M3U PLAYLIST'}
                  </BrutalButton>
                </div>
              </div>
            )}

            {tab === 'xtream' && (
              <div className="space-y-3">
                <BrutalTextInput
                  focusId="input-xt-server"
                  label="XTREAM SERVER URL"
                  value={xtServer}
                  placeholder="http://portal.provider.tv:8080"
                  onChange={setXtServer}
                />
                <div className="grid grid-cols-2 gap-3">
                  <BrutalTextInput
                    focusId="input-xt-user"
                    label="USERNAME"
                    value={xtUser}
                    placeholder="username"
                    onChange={setXtUser}
                  />
                  <BrutalTextInput
                    focusId="input-xt-pass"
                    label="PASSWORD"
                    type="password"
                    value={xtPass}
                    placeholder="••••••••"
                    onChange={setXtPass}
                  />
                </div>
                <div className="pt-1 flex items-center justify-between">
                  <span className="font-tv-mono text-xs text-muted">
                    USES PLAYER_API.PHP FOR LIVE TV + VOD CATEGORIES
                  </span>
                  <BrutalButton
                    focusId="submit-xtream"
                    variant="coral"
                    disabled={loading}
                    onPress={() =>
                      onImportXtream({
                        serverUrl: xtServer,
                        username: xtUser,
                        password: xtPass,
                      })
                    }
                    className="px-6 py-3"
                  >
                    {loading ? 'CONNECTING...' : 'CONNECT XTREAM'}
                  </BrutalButton>
                </div>
              </div>
            )}

            {tab === 'paste' && (
              <div className="space-y-3">
                <div className="bg-obsidian border-[3px] border-paper p-3">
                  <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
                    RAW #EXTM3U CONTENT (BYPASSES CORS RESTRICTIONS)
                  </label>
                  <textarea
                    rows={5}
                    value={m3uRaw}
                    onChange={(e) => setM3uRaw(e.target.value)}
                    className="w-full bg-transparent text-paper font-tv-mono text-xs md:text-sm outline-none resize-none"
                  />
                </div>
                <div className="flex justify-end">
                  <BrutalButton
                    focusId="submit-m3u-raw"
                    variant="volt"
                    disabled={loading}
                    onPress={() => onImportM3UText(m3uRaw, 'PASTED M3U')}
                    className="px-6 py-3"
                  >
                    PARSE &amp; SAVE RAW M3U
                  </BrutalButton>
                </div>
              </div>
            )}
          </div>

          {/* Saved Playlists List (IndexedDB) */}
          <div className="brutal-panel p-4 flex-1 min-h-0 flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <span className="font-tv-display text-base text-paper">
                SAVED PLAYLISTS ({playlists.length})
              </span>
              <span className="font-tv-mono text-xs text-muted">
                INDEXEDDB PERSISTENT CACHE
              </span>
            </div>

            {playlists.length === 0 ? (
              <div className="border-2 border-gridline bg-obsidian p-3 font-tv-mono text-xs md:text-sm text-muted">
                NO SAVED PLAYLISTS YET. CLICK &quot;DEMO FREE-TO-AIR STREAMS&quot; ABOVE FOR INSTANT PLAYBACK.
              </div>
            ) : (
              <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                {playlists.map((pl) => {
                  const isActive = pl.id === activePlaylistId;
                  return (
                    <div
                      key={pl.id}
                      className={`flex items-center justify-between p-3 border-[3px] ${
                        isActive ? 'border-volt bg-obsidian' : 'border-gridline bg-panelAlt'
                      }`}
                    >
                      <div className="min-w-0 mr-3">
                        <div className="flex items-center">
                          <span className="font-tv-display text-base text-paper truncate">
                            {pl.name}
                          </span>
                          {isActive && (
                            <span className="ml-2 bg-volt text-ink font-tv-mono font-extrabold text-xs px-2 py-0.5">
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <div className="font-tv-mono text-xs text-muted mt-0.5">
                          {pl.channelCount.toLocaleString()} CHANNELS • {pl.sourceType.toUpperCase()}
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 shrink-0">
                        <BrutalButton
                          focusId={`pl-open-${pl.id}`}
                          variant={isActive ? 'volt' : 'default'}
                          onPress={() => onSelectPlaylist(pl.id)}
                          className="px-3 py-1.5 text-xs md:text-sm"
                        >
                          {isActive ? 'WATCH' : 'LOAD'}
                        </BrutalButton>
                        <BrutalButton
                          focusId={`pl-del-${pl.id}`}
                          variant="coral"
                          onPress={() => onDeletePlaylist(pl.id)}
                          className="px-3 py-1.5 text-xs md:text-sm"
                        >
                          DEL
                        </BrutalButton>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN (5/12): Local Network Companion QR Upload */}
        <div className="col-span-12 lg:col-span-5 flex flex-col min-h-0">
          <div className="brutal-panel p-5 flex-1 flex flex-col justify-between min-h-0">
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="inline-block bg-cyan text-ink font-tv-mono font-extrabold text-xs px-2.5 py-0.5">
                  PHONE COMPANION // ZERO REMOTE TYPING
                </div>
                <div className="font-tv-mono text-xs font-bold flex items-center">
                  <span
                    className={`w-2.5 h-2.5 inline-block mr-1.5 ${
                      relayState === 'receiving'
                        ? 'bg-volt animate-hard-blink'
                        : relayState === 'listening'
                        ? 'bg-volt'
                        : 'bg-coral'
                    }`}
                  />
                  <span className={relayState === 'offline' ? 'text-coral' : 'text-volt'}>
                    {relayState === 'receiving'
                      ? 'RECEIVING...'
                      : relayState === 'listening'
                      ? 'LIVE SYNC READY'
                      : 'RELAY STANDBY'}
                  </span>
                </div>
              </div>
              <h2 className="font-tv-display text-xl md:text-2xl text-paper leading-tight">
                SCAN WITH YOUR PHONE TO PUSH M3U OR XTREAM CREDENTIALS
              </h2>
              <p className="font-tv-mono text-xs md:text-sm text-muted mt-1.5">
                SCAN THIS QR WITH YOUR PHONE CAMERA TO PASTE AN M3U LINK, UPLOAD AN .M3U FILE, OR ENTER XTREAM CODES.
              </p>

              {/* High-Contrast ISO-18004 Scannable QR Code */}
              <div className="mt-4 flex flex-col sm:flex-row items-center gap-4 bg-obsidian border-[3px] border-paper p-4">
                <div className="bg-paper p-2.5 border-4 border-volt shadow-brutal-volt shrink-0">
                  <svg
                    width="148"
                    height="148"
                    viewBox={`-2 -2 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                    shapeRendering="crispEdges"
                    aria-label="Phone Companion Pairing QR Code"
                  >
                    <rect
                      x={-2}
                      y={-2}
                      width={qrMatrix.length + 4}
                      height={qrMatrix.length + 4}
                      fill="#F4F4F0"
                    />
                    {qrMatrix.map((row, r) =>
                      row.map((cell, c) =>
                        cell ? (
                          <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0D0D0D" />
                        ) : null
                      )
                    )}
                  </svg>
                </div>

                <div className="space-y-2.5 min-w-0 flex-1">
                  <div>
                    <div className="font-tv-mono text-xs text-muted uppercase">PAIRING PIN</div>
                    <div className="font-tv-mono font-extrabold text-2xl md:text-3xl text-volt tracking-widest">
                      {pairCode}
                    </div>
                  </div>
                  <div>
                    <div className="font-tv-mono text-xs text-muted uppercase">COMPANION WEB URL</div>
                    <div className="font-tv-mono text-xs text-cyan break-all bg-panel p-2 border-2 border-gridline mt-1">
                      {companionUrl}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3-Step Living Room Guide */}
              <div className="mt-4 grid grid-cols-3 gap-2.5 font-tv-mono text-xs">
                <div className="bg-obsidian border-2 border-paper p-2.5">
                  <div className="text-volt font-extrabold text-sm">01</div>
                  <div className="text-paper mt-0.5">SCAN QR WITH PHONE CAMERA</div>
                </div>
                <div className="bg-obsidian border-2 border-paper p-2.5">
                  <div className="text-volt font-extrabold text-sm">02</div>
                  <div className="text-paper mt-0.5">PASTE M3U, UPLOAD FILE, OR XTREAM</div>
                </div>
                <div className="bg-obsidian border-2 border-paper p-2.5">
                  <div className="text-volt font-extrabold text-sm">03</div>
                  <div className="text-paper mt-0.5">TV AUTO-SYNCS IN 3 SECONDS</div>
                </div>
              </div>
            </div>

            {/* Companion Utility Controls */}
            <div className="mt-4 pt-3 border-t-[3px] border-gridline shrink-0 grid grid-cols-2 gap-2.5">
              <BrutalButton
                focusId="onboard-sync-now"
                variant="volt"
                disabled={loading}
                onPress={() => syncWithCloud(true)}
                className="py-2.5 justify-center text-xs md:text-sm"
              >
                ↻ SYNC NOW {syncedCount > 0 ? `(${syncedCount})` : ''}
              </BrutalButton>
              <BrutalButton
                focusId="onboard-new-code"
                variant="dark"
                disabled={loading}
                onPress={() => setPairCode(resetTvDeviceCode())}
                className="py-2.5 justify-center text-xs md:text-sm"
              >
                ↻ RESET TV CODE
              </BrutalButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
