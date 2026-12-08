import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { getCompanionBaseUrl } from '../config/companion';

type SyncInputMode = 'm3u_url' | 'm3u_text' | 'xtream';

interface SyncedPlaylistEntry {
  id: string;
  type: 'm3u_url' | 'm3u_text' | 'xtream';
  name: string;
  url?: string;
  text?: string;
  serverUrl?: string;
  username?: string;
  password?: string;
  createdAt: number;
}

interface TvDeviceRecord {
  code: string;
  label: string;
  revision: number;
  tvLastSeenAt: number | null;
  updatedAt: number;
  playlists: SyncedPlaylistEntry[];
}

interface SavedTvBookmark {
  code: string;
  label: string;
}

const LS_SAVED_TVS = 'volt_portal_saved_tvs_v1';

function loadSavedTvs(): SavedTvBookmark[] {
  try {
    const raw = localStorage.getItem(LS_SAVED_TVS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTvBookmarks(list: SavedTvBookmark[]) {
  try {
    localStorage.setItem(LS_SAVED_TVS, JSON.stringify(list.slice(0, 10)));
  } catch {
    // ignore
  }
}

function formatAgo(ts: number | null): string {
  if (!ts) return 'NEVER SEEN YET';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'JUST NOW';
  if (diffSec < 60) return `${diffSec}S AGO`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}M AGO`;
  const diffHr = Math.floor(diffMin / 60);
  return `${diffHr}H AGO`;
}

export const CompanionPairPage: React.FC = () => {
  const apiBase = useMemo(() => getCompanionBaseUrl(), []);

  const initialCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = (params.get('code') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (fromQuery.length >= 4) return fromQuery;
    const saved = loadSavedTvs();
    return saved[0]?.code || '';
  }, []);

  const [savedTvs, setSavedTvs] = useState<SavedTvBookmark[]>(() => loadSavedTvs());
  const [codeInput, setCodeInput] = useState(initialCode || 'VOLT-');
  const [activeCode, setActiveCode] = useState<string>(initialCode);

  const [device, setDevice] = useState<TvDeviceRecord | null>(null);
  const [storageMode, setStorageMode] = useState<'redis' | 'runtime-cache' | null>(null);
  const [loadingDevice, setLoadingDevice] = useState(false);

  const [renaming, setRenaming] = useState(false);
  const [labelDraft, setLabelDraft] = useState('');

  const [mode, setMode] = useState<SyncInputMode>('m3u_url');
  const [playlistName, setPlaylistName] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uText, setM3uText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [xtServer, setXtServer] = useState('');
  const [xtUser, setXtUser] = useState('');
  const [xtPass, setXtPass] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [sendingCmd, setSendingCmd] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const handleSendRemoteCommand = async (
    action: 'play_pause' | 'ch_up' | 'ch_down' | 'mute'
  ) => {
    if (!activeCode) return;
    setSendingCmd(action);
    setError(null);
    try {
      const res = await fetch(`${apiBase}/api/tv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: activeCode,
          action: 'remote_command',
          command: { action },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Command failed');
      setBanner(`SENT "${action.replace('_', ' ').toUpperCase()}" TO ${device?.label || activeCode}`);
    } catch (err: any) {
      setError(err?.message || 'Could not send remote command');
    } finally {
      setSendingCmd(null);
    }
  };

  const rememberTv = useCallback((code: string, label: string) => {
    setSavedTvs((prev) => {
      const next = [{ code, label }, ...prev.filter((t) => t.code !== code)].slice(0, 8);
      saveTvBookmarks(next);
      return next;
    });
  }, []);

  const fetchDeviceState = useCallback(
    async (targetCode: string, silent = false) => {
      if (!targetCode || targetCode.length < 4) return;
      if (!silent) setLoadingDevice(true);
      try {
        const res = await fetch(
          `${apiBase}/api/tv?code=${encodeURIComponent(targetCode)}&role=web`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        setDevice(data.device);
        setStorageMode(data.storageMode || null);
        setLabelDraft(data.device.label);
        rememberTv(data.device.code, data.device.label);
      } catch (err: any) {
        if (!silent) setError(err?.message || 'Could not reach sync server.');
      } finally {
        if (!silent) setLoadingDevice(false);
      }
    },
    [apiBase, rememberTv]
  );

  // Fetch & poll active TV state every 5s to keep online heartbeat fresh (pauses when tab hidden)
  useEffect(() => {
    if (!activeCode || activeCode.length < 4) return;
    fetchDeviceState(activeCode, false);
    const id = window.setInterval(() => {
      if (!document.hidden) fetchDeviceState(activeCode, true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [activeCode, fetchDeviceState]);

  const handleConnectCode = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBanner(null);
    const clean = codeInput.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (clean.length < 4) {
      setError('Enter the TV Device Code shown on your LG TV (e.g. VOLT-8K2P).');
      return;
    }
    setActiveCode(clean);
    const nextUrl = `${window.location.pathname}?code=${encodeURIComponent(clean)}`;
    window.history.replaceState({}, '', nextUrl);
  };

  const handleSaveLabel = async () => {
    if (!activeCode || !labelDraft.trim()) return;
    setError(null);
    try {
      const res = await fetch(`${apiBase}/api/tv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: activeCode,
          action: 'rename',
          label: labelDraft.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Rename failed');
      setDevice(data.device);
      rememberTv(data.device.code, data.device.label);
      setRenaming(false);
      setBanner(`RENAMED TV TO "${data.device.label}"`);
    } catch (err: any) {
      setError(err?.message || 'Failed to rename TV');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3_400_000) {
      setError('M3U file exceeds 3.4 MB. Use an M3U URL instead.');
      return;
    }
    setError(null);
    setUploadedFileName(file.name);
    if (!playlistName) {
      setPlaylistName(file.name.replace(/\.(m3u8?|txt)$/i, '').toUpperCase());
    }
    const reader = new FileReader();
    reader.onload = () => setM3uText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleAddPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBanner(null);

    const targetCode = (activeCode || codeInput).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (targetCode.length < 4) {
      setError('Connect a valid LG TV Device Code first (e.g. VOLT-8K2P).');
      return;
    }

    const body: Record<string, string | undefined> = {
      code: targetCode,
      action: 'add_playlist',
      type: mode,
      name: playlistName.trim() || undefined,
    };

    if (mode === 'm3u_url') {
      if (!/^https?:\/\//i.test(m3uUrl.trim())) {
        setError('M3U URL must start with http:// or https://');
        return;
      }
      body.url = m3uUrl.trim();
    } else if (mode === 'm3u_text') {
      if (m3uText.trim().length < 10) {
        setError('Upload an .m3u/.m3u8 file or paste valid #EXTM3U content.');
        return;
      }
      body.text = m3uText;
    } else {
      if (!/^https?:\/\//i.test(xtServer.trim())) {
        setError('Xtream Server URL must start with http:// or https://');
        return;
      }
      if (!xtUser.trim() || !xtPass.trim()) {
        setError('Enter both Xtream username and password.');
        return;
      }
      body.serverUrl = xtServer.trim();
      body.username = xtUser.trim();
      body.password = xtPass.trim();
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${apiBase}/api/tv`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);

      setActiveCode(targetCode);
      setCodeInput(targetCode);
      setDevice(data.device);
      setStorageMode(data.storageMode || null);
      rememberTv(data.device.code, data.device.label);

      setPlaylistName('');
      setM3uUrl('');
      setM3uText('');
      setUploadedFileName('');
      setXtServer('');
      setXtUser('');
      setXtPass('');
      setBanner(`SYNCED "${data.added.name}" TO ${data.device.label} — YOUR LG TV WILL LOAD IT AUTOMATICALLY!`);
    } catch (err: any) {
      setError(err?.message || 'Failed to sync playlist.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    if (!activeCode) return;
    setError(null);
    setBanner(null);
    try {
      const res = await fetch(
        `${apiBase}/api/tv?code=${encodeURIComponent(activeCode)}&playlistId=${encodeURIComponent(
          playlistId
        )}`,
        { method: 'DELETE' }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to delete playlist');
      setDevice(data.device);
      setBanner('PLAYLIST REMOVED FROM TV SYNC QUEUE');
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  const isTvOnline = Boolean(
    device?.tvLastSeenAt && Date.now() - device.tvLastSeenAt < 45_000
  );

  return (
    <div className="min-h-screen w-full overflow-y-auto brutal-grid-bg text-paper p-4 sm:p-6 md:p-10 select-text">
      <div className="max-w-2xl mx-auto space-y-5 pb-14">
        {/* Brand Header */}
        <header className="brutal-panel p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center space-x-2.5">
              <span className="w-2.5 h-2.5 bg-volt inline-block" />
              <span className="font-tv-display text-lg font-bold tracking-tight text-paper">
                VOLT // TV SYNC
              </span>
            </div>

            <div className="flex items-center gap-2.5">
              {storageMode && (
                <span
                  className={`font-tv-mono text-[11px] px-2.5 py-1 border ${
                    storageMode === 'redis'
                      ? 'bg-[#09090B] border-volt/50 text-volt'
                      : 'bg-[#09090B] border-[#2C2C35] text-muted'
                  }`}
                >
                  {storageMode === 'redis' ? '● Redis Connected' : '● Cache Relay'}
                </span>
              )}
              <a
                href={activeCode ? `/watch?code=${encodeURIComponent(activeCode)}` : '/watch'}
                className="bg-volt text-ink px-4 py-1.5 font-tv-display text-xs sm:text-sm font-semibold hover:bg-paper transition-colors inline-flex items-center"
              >
                ▶ Open Web Player
              </a>
            </div>
          </div>

          <h1 className="font-tv-display text-2xl sm:text-3xl text-paper mt-4 leading-tight">
            LG TV Playlist Sync Portal
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1.5 leading-relaxed">
            Pair your LG Smart TV by its Device Code to push M3U links, .m3u files, or Xtream credentials without typing on your remote — or{' '}
            <a
              href={activeCode ? `/watch?code=${encodeURIComponent(activeCode)}` : '/watch'}
              className="text-volt underline underline-offset-4 hover:text-paper"
            >
              watch directly in the Web Player
            </a>
            .
          </p>
        </header>

        {/* Saved TVs Quick Switcher + Connect Form */}
        <section className="brutal-panel p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-tv-display text-base text-volt">1. SELECT OR PAIR YOUR LG TV</span>
            <span className="font-tv-mono text-xs text-muted">FIND CODE ON TV → PLAYLISTS</span>
          </div>

          {savedTvs.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {savedTvs.map((tv) => {
                const isSelected = tv.code === activeCode;
                return (
                  <button
                    key={tv.code}
                    type="button"
                    onClick={() => {
                      setCodeInput(tv.code);
                      setActiveCode(tv.code);
                      setError(null);
                      setBanner(null);
                    }}
                    className={`px-3 py-1.5 border-[3px] font-tv-mono text-xs font-extrabold cursor-pointer ${
                      isSelected
                        ? 'bg-volt text-ink border-paper shadow-brutal-sm'
                        : 'bg-obsidian text-paper border-gridline hover:border-paper'
                    }`}
                  >
                    {tv.label} [{tv.code}]
                  </button>
                );
              })}
            </div>
          )}

          <form onSubmit={handleConnectCode} className="flex flex-col sm:flex-row gap-2.5">
            <div className="flex-1 bg-obsidian border-[3px] border-volt px-3.5 py-2.5">
              <label className="block font-tv-mono text-[11px] text-volt font-bold uppercase">
                TV DEVICE CODE
              </label>
              <input
                type="text"
                value={codeInput}
                onChange={(e) =>
                  setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))
                }
                placeholder="VOLT-8K2P"
                className="w-full bg-transparent text-volt font-tv-mono font-extrabold text-xl tracking-widest outline-none"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <button
              type="submit"
              disabled={loadingDevice}
              className="bg-cyan text-ink border-[3px] border-paper shadow-brutal-sm px-6 py-3 font-tv-display text-sm uppercase cursor-pointer hover:translate-x-[-2px] hover:translate-y-[-2px] transition-transform"
            >
              {loadingDevice ? 'CHECKING...' : 'CONNECT TV'}
            </button>
          </form>

          {/* Connected TV Status Card */}
          {device && activeCode && (
            <div className="bg-obsidian border-[3px] border-paper p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                {renaming ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={labelDraft}
                      onChange={(e) => setLabelDraft(e.target.value)}
                      placeholder="Living Room LG OLED"
                      className="flex-1 bg-panel border-2 border-volt px-2.5 py-1 text-paper font-tv-mono text-sm outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveLabel}
                      className="bg-volt text-ink px-3 py-1 font-tv-display text-xs border-2 border-paper cursor-pointer"
                    >
                      SAVE
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenaming(false)}
                      className="bg-panel text-muted px-2.5 py-1 font-tv-mono text-xs border-2 border-gridline cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-tv-display text-lg text-paper truncate">
                      {device.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setLabelDraft(device.label);
                        setRenaming(true);
                      }}
                      className="font-tv-mono text-[11px] text-cyan underline cursor-pointer"
                    >
                      RENAME
                    </button>
                  </div>
                )}

                <div className="font-tv-mono text-xs mt-1 flex flex-wrap items-center gap-3">
                  <span className={isTvOnline ? 'text-volt font-bold' : 'text-muted'}>
                    {isTvOnline
                      ? `● TV ONLINE (${formatAgo(device.tvLastSeenAt)})`
                      : `○ TV STANDBY (${formatAgo(device.tvLastSeenAt)})`}
                  </span>
                  <span className="text-muted">REV #{device.revision}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => fetchDeviceState(activeCode, false)}
                className="shrink-0 bg-panel border-2 border-paper px-3 py-1.5 font-tv-mono text-xs font-bold text-paper hover:border-volt hover:text-volt cursor-pointer"
              >
                ↻ REFRESH
              </button>
            </div>
          )}

          {/* Companion Remote Control & Search-to-Cast Bar */}
          {device && activeCode && (
            <div className="bg-[#0B0B0E] border border-[#26262E] p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-tv-mono text-[11px] text-volt uppercase tracking-widest">
                  📺 TV Remote &amp; Cast
                </span>
                <a
                  href={`/watch?code=${encodeURIComponent(activeCode)}&view=search`}
                  className="bg-volt text-ink px-3 py-1 font-tv-display text-xs font-semibold hover:bg-paper transition-colors"
                >
                  🔍 Search &amp; Play on TV →
                </a>
              </div>
              <div className="grid grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={Boolean(sendingCmd)}
                  onClick={() => handleSendRemoteCommand('ch_down')}
                  className="bg-[#141418] border border-[#2C2C35] hover:border-volt text-paper py-2 font-tv-mono text-xs cursor-pointer"
                >
                  ▼ CH −
                </button>
                <button
                  type="button"
                  disabled={Boolean(sendingCmd)}
                  onClick={() => handleSendRemoteCommand('play_pause')}
                  className="bg-[#141418] border border-[#2C2C35] hover:border-volt text-paper py-2 font-tv-mono text-xs cursor-pointer"
                >
                  ▶ / ❚❚
                </button>
                <button
                  type="button"
                  disabled={Boolean(sendingCmd)}
                  onClick={() => handleSendRemoteCommand('mute')}
                  className="bg-[#141418] border border-[#2C2C35] hover:border-volt text-paper py-2 font-tv-mono text-xs cursor-pointer"
                >
                  🔇 Mute
                </button>
                <button
                  type="button"
                  disabled={Boolean(sendingCmd)}
                  onClick={() => handleSendRemoteCommand('ch_up')}
                  className="bg-[#141418] border border-[#2C2C35] hover:border-volt text-paper py-2 font-tv-mono text-xs cursor-pointer"
                >
                  ▲ CH +
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Feedback Banners */}
        {banner && (
          <div className="bg-volt text-ink border-4 border-paper shadow-brutal p-4 font-tv-mono text-xs sm:text-sm font-extrabold">
            ✓ {banner}
          </div>
        )}
        {error && (
          <div className="bg-obsidian border-4 border-coral shadow-brutal-coral p-4 font-tv-mono text-xs sm:text-sm text-coral font-bold">
            ERROR // {error}
          </div>
        )}

        {/* 2. Push New Playlist Form */}
        <form onSubmit={handleAddPlaylist} className="brutal-panel p-5 space-y-4">
          <div className="font-tv-display text-base text-volt">
            2. ADD &amp; SYNC PLAYLIST TO TV
          </div>

          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'm3u_url', label: 'M3U URL' },
                { id: 'm3u_text', label: '.M3U FILE' },
                { id: 'xtream', label: 'XTREAM' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMode(t.id);
                  setError(null);
                }}
                className={`py-2.5 px-2 border-[3px] font-tv-display text-xs sm:text-sm cursor-pointer ${
                  mode === t.id
                    ? 'bg-volt text-ink border-paper shadow-brutal-sm'
                    : 'bg-obsidian text-paper border-gridline hover:border-paper'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="bg-obsidian border-[3px] border-paper p-3">
            <label className="block font-tv-mono text-xs text-cyan font-bold uppercase mb-1">
              PLAYLIST LABEL (OPTIONAL)
            </label>
            <input
              type="text"
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="E.G. SPORTS & LIVE TV"
              className="w-full bg-transparent text-paper font-tv-mono text-sm sm:text-base outline-none"
            />
          </div>

          {mode === 'm3u_url' && (
            <div className="bg-obsidian border-[3px] border-paper p-3">
              <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
                M3U / M3U8 URL
              </label>
              <input
                type="url"
                value={m3uUrl}
                onChange={(e) => setM3uUrl(e.target.value)}
                placeholder="https://provider.com/playlist.m3u8"
                className="w-full bg-transparent text-paper font-tv-mono text-sm sm:text-base outline-none"
                autoCorrect="off"
                autoCapitalize="none"
              />
            </div>
          )}

          {mode === 'm3u_text' && (
            <div className="space-y-3">
              <label className="block bg-obsidian border-[3px] border-cyan p-4 text-center cursor-pointer hover:bg-panelAlt">
                <span className="font-tv-display text-sm text-cyan block">
                  {uploadedFileName
                    ? `READY: ${uploadedFileName}`
                    : 'TAP TO UPLOAD .M3U / .M3U8 FILE'}
                </span>
                <span className="font-tv-mono text-xs text-muted block mt-1">
                  MAX 3.4 MB • SYNCED DIRECTLY TO YOUR LG TV
                </span>
                <input
                  type="file"
                  accept=".m3u,.m3u8,text/plain"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              <div className="bg-obsidian border-[3px] border-paper p-3">
                <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
                  OR PASTE RAW #EXTM3U CONTENT
                </label>
                <textarea
                  rows={5}
                  value={m3uText}
                  onChange={(e) => setM3uText(e.target.value)}
                  placeholder={'#EXTM3U\n#EXTINF:-1 group-title="NEWS",Channel Name\nhttps://...'}
                  className="w-full bg-transparent text-paper font-tv-mono text-xs outline-none resize-y"
                />
              </div>
            </div>
          )}

          {mode === 'xtream' && (
            <div className="space-y-3">
              <div className="bg-obsidian border-[3px] border-paper p-3">
                <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
                  XTREAM SERVER URL
                </label>
                <input
                  type="url"
                  value={xtServer}
                  onChange={(e) => setXtServer(e.target.value)}
                  placeholder="http://portal.provider.tv:8080"
                  className="w-full bg-transparent text-paper font-tv-mono text-sm sm:text-base outline-none"
                  autoCorrect="off"
                  autoCapitalize="none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="bg-obsidian border-[3px] border-paper p-3">
                  <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
                    USERNAME
                  </label>
                  <input
                    type="text"
                    value={xtUser}
                    onChange={(e) => setXtUser(e.target.value)}
                    placeholder="username"
                    className="w-full bg-transparent text-paper font-tv-mono text-sm sm:text-base outline-none"
                    autoCorrect="off"
                    autoCapitalize="none"
                  />
                </div>
                <div className="bg-obsidian border-[3px] border-paper p-3">
                  <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
                    PASSWORD
                  </label>
                  <input
                    type="password"
                    value={xtPass}
                    onChange={(e) => setXtPass(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-transparent text-paper font-tv-mono text-sm sm:text-base outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-volt text-ink border-[3px] border-paper shadow-brutal py-4 font-tv-display text-lg uppercase tracking-wider cursor-pointer hover:translate-x-[-2px] hover:translate-y-[-2px] transition-transform disabled:opacity-50"
          >
            {submitting ? 'SYNCING TO TV...' : '⚡ SAVE & SYNC TO LG TV'}
          </button>
        </form>

        {/* 3. Saved Playlists Assigned to This TV */}
        {device && (
          <section className="brutal-panel p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-tv-display text-base text-paper">
                3. SYNCED PLAYLISTS ON THIS TV ({device.playlists.length})
              </span>
              {device.playlists.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleDeletePlaylist('all')}
                  className="font-tv-mono text-xs text-coral font-bold underline cursor-pointer"
                >
                  CLEAR ALL
                </button>
              )}
            </div>

            {device.playlists.length === 0 ? (
              <div className="bg-obsidian border-2 border-gridline p-4 font-tv-mono text-xs text-muted">
                NO PLAYLISTS SYNCED TO {device.code} YET. ADD ONE ABOVE AND YOUR LG TV WILL PULL IT AUTOMATICALLY.
              </div>
            ) : (
              <div className="space-y-2.5">
                {device.playlists.map((pl) => (
                  <div
                    key={pl.id}
                    className="bg-obsidian border-[3px] border-paper p-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="bg-cyan text-ink font-tv-mono font-extrabold text-[11px] px-1.5 py-0.5 shrink-0">
                          {pl.type.toUpperCase()}
                        </span>
                        <span className="font-tv-display text-sm sm:text-base text-paper truncate">
                          {pl.name}
                        </span>
                      </div>
                      <div className="font-tv-mono text-xs text-muted truncate mt-1">
                        {pl.url || pl.serverUrl || `${pl.text?.length || 0} BYTES RAW M3U`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeletePlaylist(pl.id)}
                      className="shrink-0 bg-coral text-ink border-2 border-paper px-3 py-1.5 font-tv-display text-xs cursor-pointer"
                    >
                      DEL
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Footer Info */}
        <footer className="border-2 border-gridline bg-obsidian/90 p-4 font-tv-mono text-xs text-muted space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-paper font-bold">DEDICATED VOLT // LG webOS TV SYNC PORTAL</span>
            <a href="/privacy" className="text-volt underline shrink-0">
              PRIVACY POLICY
            </a>
          </div>
          <div>
            • THIS WEB APP IS EXCLUSIVELY FOR PAIRING AND SYNCING PLAYLISTS TO YOUR LG SMART TV.
          </div>
          {storageMode === 'runtime-cache' && (
            <div className="text-cyan">
              • TIP: ATTACH UPSTASH REDIS IN VERCEL STORAGE FOR PERMANENT MULTI-MONTH TV DEVICE PERSISTENCE (CURRENTLY USING 24H VERCEL RUNTIME CACHE).
            </div>
          )}
        </footer>
      </div>
    </div>
  );
};
