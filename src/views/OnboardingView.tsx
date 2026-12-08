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
import { isUiSoundsEnabled, setUiSoundsEnabled } from '../utils/tvAudio';

interface OnboardingViewProps {
  playlists: PlaylistMeta[];
  activePlaylistId: string | null;
  loading: boolean;
  errorMsg: string | null;
  onImportM3UUrl: (url: string, name?: string) => void;
  onImportM3UText: (text: string, name?: string) => void;
  onImportM3UFile?: (file: File) => Promise<boolean>;
  onImportXtream: (creds: XtreamCredentials) => void;
  onSelectPlaylist: (id: string) => void;
  onDeletePlaylist: (id: string) => void;
  onOpenSetupGuide?: () => void;
  epgXmlUrl?: string | null;
  epgLoading?: boolean;
  onLoadXmltvEpg?: (url: string) => Promise<void>;
  parentalPinSet?: boolean;
  onToggleParentalPin?: () => void;
  dedupeLiveChannels?: boolean;
  onToggleDedupeLive?: () => void;
  hiddenGroups?: string[];
  onUnhideAllGroups?: () => void;
}

type InputTab = 'm3u' | 'file' | 'xtream' | 'paste';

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
    <div {...focusProps} className="tv-focusable-frame tv-focusable-static bg-[#09090B] border border-[#26262E] px-3.5 py-2.5">
      <label className="block font-tv-mono text-[11px] text-muted uppercase tracking-wider mb-1">
        {label}
      </label>
      <input
        ref={inputRef}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-transparent text-paper font-tv-mono text-sm placeholder:text-[#4A4A55] outline-none"
      />
    </div>
  );
};

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  playlists,
  activePlaylistId,
  loading,
  errorMsg,
  onImportM3UUrl,
  onImportM3UText,
  onImportM3UFile,
  onImportXtream,
  onSelectPlaylist,
  onDeletePlaylist,
  onOpenSetupGuide,
  epgXmlUrl = null,
  epgLoading = false,
  onLoadXmltvEpg,
  parentalPinSet = false,
  onToggleParentalPin,
  dedupeLiveChannels = true,
  onToggleDedupeLive,
  hiddenGroups = [],
  onUnhideAllGroups,
}) => {
  const [tab, setTab] = useState<InputTab>('m3u');
  const [uiAudioOn, setUiAudioOn] = useState<boolean>(() => isUiSoundsEnabled());
  const [epgUrlInput, setEpgUrlInput] = useState<string>(epgXmlUrl || '');
  const [m3uName, setM3uName] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uRaw, setM3uRaw] = useState('');
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  useEffect(() => {
    syncWithCloud(false);
    const timer = window.setInterval(() => {
      if (!document.hidden) syncWithCloud(false);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [syncWithCloud]);

  const handleLocalFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFileName(file.name);
    try {
      if (onImportM3UFile) {
        await onImportM3UFile(file);
      } else {
        const text = await file.text();
        const label = file.name.replace(/\.(m3u8?|txt)$/i, '').trim() || 'Uploaded M3U';
        await onImportM3UText(text, label);
      }
    } finally {
      setUploadingFileName(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRefreshPlaylist = (pl: PlaylistMeta) => {
    if (pl.sourceType === 'm3u_url' && pl.url) {
      onImportM3UUrl(pl.url, pl.name);
    } else if (pl.sourceType === 'xtream' && pl.xtreamServer && pl.xtreamUsername && pl.xtreamPassword) {
      onImportXtream({
        serverUrl: pl.xtreamServer,
        username: pl.xtreamUsername,
        password: pl.xtreamPassword,
        playlistName: pl.name,
      });
    }
  };

  return (
    <div className="w-full h-full flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden bg-[#09090B]">
      {/* LEFT (Mobile full width / Desktop 58%): Saved Playlists + Direct Add */}
      <div className="w-full lg:w-[58%] lg:h-full border-b lg:border-b-0 lg:border-r border-[#232329] p-5 lg:p-7 flex flex-col space-y-6 lg:overflow-y-auto shrink-0">
        {/* Header + Actions */}
        <div className="flex flex-wrap items-end justify-between pb-5 border-b border-[#1D1D23]">
          <div className="mr-4 mb-2">
            <div className="font-tv-mono text-xs text-muted uppercase tracking-widest">
              Playlists
            </div>
            <h1 className="font-tv-display text-paper text-2xl md:text-3xl mt-1">
              Manage Sources
            </h1>
          </div>

          <div className="flex flex-wrap items-center space-x-2 mb-1">
            {onOpenSetupGuide && (
              <BrutalButton
                focusId="onboard-guide-btn"
                variant="volt"
                onPress={onOpenSetupGuide}
                className="px-4 py-2 text-xs md:text-sm"
              >
                Setup Guide
              </BrutalButton>
            )}
            <BrutalButton
              focusId="onboard-audio-toggle"
              variant="dark"
              onPress={() => {
                const next = !uiAudioOn;
                setUiAudioOn(next);
                setUiSoundsEnabled(next);
              }}
              className="px-3.5 py-2 text-xs md:text-sm"
            >
              UI Audio · {uiAudioOn ? 'On' : 'Off'}
            </BrutalButton>
          </div>
        </div>

        {/* Saved Playlists */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <span className="font-tv-mono text-xs text-muted uppercase tracking-widest">
              Saved on TV ({playlists.length})
            </span>
          </div>

          {playlists.length === 0 ? (
            <div className="border border-[#1D1D23] bg-[#0D0D10] p-4 font-tv-mono text-xs text-muted">
              No saved playlists yet. Scan the QR code on the right with your phone, paste an M3U URL, or upload an .m3u file.
            </div>
          ) : (
            <div className="border border-[#232329] divide-y divide-[#1D1D23] max-h-[210px] overflow-y-auto">
              {playlists.map((pl) => {
                const isActive = pl.id === activePlaylistId;
                const canRefresh =
                  (pl.sourceType === 'm3u_url' && Boolean(pl.url)) ||
                  (pl.sourceType === 'xtream' && Boolean(pl.xtreamServer));
                return (
                  <div
                    key={pl.id}
                    className={`flex items-center justify-between px-4 py-3 ${
                      isActive ? 'bg-[#141418]' : 'bg-[#0C0C0F]'
                    }`}
                  >
                    <div className="min-w-0 mr-4">
                      <div className="flex items-center space-x-2.5">
                        {isActive && <span className="w-2 h-2 bg-volt shrink-0" />}
                        <span className="font-tv-display text-base text-paper truncate">
                          {pl.name}
                        </span>
                      </div>
                      <div className="font-tv-mono text-xs text-muted mt-0.5">
                        {pl.channelCount.toLocaleString()} channels · {pl.sourceType.replace('_', ' ')}
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      <BrutalButton
                        focusId={`pl-open-${pl.id}`}
                        variant={isActive ? 'volt' : 'default'}
                        onPress={() => onSelectPlaylist(pl.id)}
                        className="px-3.5 py-1.5 text-xs"
                      >
                        {isActive ? 'Watch' : 'Open'}
                      </BrutalButton>
                      {canRefresh && (
                        <BrutalButton
                          focusId={`pl-refresh-${pl.id}`}
                          variant="dark"
                          disabled={loading}
                          onPress={() => handleRefreshPlaylist(pl)}
                          className="px-3 py-1.5 text-xs"
                        >
                          ↻ Reload
                        </BrutalButton>
                      )}
                      <BrutalButton
                        focusId={`pl-del-${pl.id}`}
                        variant="coral"
                        onPress={() => onDeletePlaylist(pl.id)}
                        className="px-3 py-1.5 text-xs"
                      >
                        Remove
                      </BrutalButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Manual Input Form */}
        <div className="pt-2">
          <div className="flex flex-wrap items-center space-x-2 mb-4">
            <BrutalButton
              focusId="tab-m3u"
              variant={tab === 'm3u' ? 'volt' : 'dark'}
              onPress={() => setTab('m3u')}
              className="text-xs md:text-sm py-2 px-3.5"
            >
              M3U URL
            </BrutalButton>
            <BrutalButton
              focusId="tab-file"
              variant={tab === 'file' ? 'volt' : 'dark'}
              onPress={() => setTab('file')}
              className="text-xs md:text-sm py-2 px-3.5"
            >
              Upload .M3U File
            </BrutalButton>
            <BrutalButton
              focusId="tab-xtream"
              variant={tab === 'xtream' ? 'volt' : 'dark'}
              onPress={() => setTab('xtream')}
              className="text-xs md:text-sm py-2 px-3.5"
            >
              Xtream Codes
            </BrutalButton>
            <BrutalButton
              focusId="tab-paste"
              variant={tab === 'paste' ? 'volt' : 'dark'}
              onPress={() => setTab('paste')}
              className="text-xs md:text-sm py-2 px-3.5"
            >
              Raw M3U
            </BrutalButton>
          </div>

          {errorMsg && (
            <div className="mb-4 bg-[#1C1216] border border-[#4C1D2A] px-4 py-2.5 font-tv-mono text-[#FB7185] text-xs">
              {errorMsg}
            </div>
          )}

          {tab === 'm3u' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!loading) onImportM3UUrl(m3uUrl, m3uName);
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <BrutalTextInput
                    focusId="input-m3u-name"
                    label="Label (optional)"
                    value={m3uName}
                    placeholder="Living Room"
                    onChange={setM3uName}
                  />
                </div>
                <div className="sm:col-span-8">
                  <BrutalTextInput
                    focusId="input-m3u-url"
                    label="M3U / M3U8 URL"
                    value={m3uUrl}
                    placeholder="http://provider.com/get.php?username=...&type=m3u_plus"
                    onChange={setM3uUrl}
                  />
                </div>
              </div>
              <div className="flex justify-end pt-1">
                <BrutalButton
                  focusId="submit-m3u-url"
                  variant="volt"
                  disabled={loading}
                  onPress={() => onImportM3UUrl(m3uUrl, m3uName)}
                  className="w-full sm:w-auto px-6 py-2.5 text-sm justify-center"
                >
                  {loading ? 'Loading & Organizing...' : 'Add Playlist'}
                </BrutalButton>
              </div>
            </form>
          )}

          {tab === 'file' && (
            <div className="space-y-3">
              <div className="border border-dashed border-[#3F3F4A] bg-[#0D0D10] p-6 text-center">
                <div className="font-tv-display text-base text-paper">
                  {uploadingFileName
                    ? `Parsing ${uploadingFileName}...`
                    : 'Choose an .m3u or .m3u8 file from your device'}
                </div>
                <p className="font-tv-mono text-xs text-muted mt-1.5">
                  Parsed locally in your browser — supports large playlists (50 MB+ / 300,000+ channels) with zero upload limit.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".m3u,.m3u8,.txt,text/plain,*/*"
                  onChange={handleLocalFileChange}
                  className="hidden"
                />
                <div className="mt-4">
                  <button
                    type="button"
                    disabled={loading || Boolean(uploadingFileName)}
                    onClick={() => fileInputRef.current?.click()}
                    className="bg-volt text-ink px-6 py-2.5 font-tv-display text-sm font-semibold cursor-pointer hover:bg-paper disabled:opacity-40"
                  >
                    {loading || uploadingFileName ? 'Parsing Playlist...' : 'Select .M3U File'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'xtream' && (
            <div className="space-y-3">
              <BrutalTextInput
                focusId="input-xt-server"
                label="Server URL"
                value={xtServer}
                placeholder="http://portal.provider.tv:8080"
                onChange={setXtServer}
              />
              <div className="grid grid-cols-2 gap-3">
                <BrutalTextInput
                  focusId="input-xt-user"
                  label="Username"
                  value={xtUser}
                  placeholder="username"
                  onChange={setXtUser}
                />
                <BrutalTextInput
                  focusId="input-xt-pass"
                  label="Password"
                  type="password"
                  value={xtPass}
                  placeholder="••••••••"
                  onChange={setXtPass}
                />
              </div>
              <div className="flex justify-end pt-1">
                <BrutalButton
                  focusId="submit-xtream"
                  variant="volt"
                  disabled={loading}
                  onPress={() =>
                    onImportXtream({
                      serverUrl: xtServer,
                      username: xtUser,
                      password: xtPass,
                    })
                  }
                  className="px-6 py-2.5 text-sm"
                >
                  {loading ? 'Connecting...' : 'Connect Xtream'}
                </BrutalButton>
              </div>
            </div>
          )}

          {tab === 'paste' && (
            <div className="space-y-3">
              <div className="bg-[#09090B] border border-[#26262E] p-3">
                <label className="block font-tv-mono text-[11px] text-muted uppercase tracking-wider mb-1">
                  Raw #EXTM3U Content
                </label>
                <textarea
                  rows={4}
                  value={m3uRaw}
                  placeholder={'#EXTM3U\n#EXTINF:-1 group-title="Live",Channel Name\nhttp://...'}
                  onChange={(e) => setM3uRaw(e.target.value)}
                  className="w-full bg-transparent text-paper font-tv-mono text-xs placeholder:text-[#4A4A55] outline-none resize-none"
                />
              </div>
              <div className="flex justify-end">
                <BrutalButton
                  focusId="submit-m3u-raw"
                  variant="volt"
                  disabled={loading}
                  onPress={() => onImportM3UText(m3uRaw, 'Pasted M3U')}
                  className="px-6 py-2.5 text-sm"
                >
                  Parse &amp; Save
                </BrutalButton>
              </div>
            </div>
          )}
        </div>

        {/* XMLTV EPG + Parental Control + Library Hygiene Settings */}
        <div className="bg-[#111114] border border-[#232329] p-4 sm:p-5 space-y-4">
          <div className="font-tv-mono text-xs text-muted uppercase tracking-widest">
            EPG Guide &amp; Library Controls
          </div>

          {onLoadXmltvEpg && (
            <div className="space-y-2.5">
              <BrutalTextInput
                focusId="input-epg-xml-url"
                label="XMLTV EPG URL (Real Now & Next Guide)"
                value={epgUrlInput}
                placeholder="https://provider.com/xmltv.php?username=...&password=..."
                onChange={setEpgUrlInput}
              />
              <div className="flex flex-wrap items-center justify-between">
                <span className="font-tv-mono text-[11px] text-[#666672] mb-1">
                  Xtream playlists auto-fetch XMLTV when imported.
                </span>
                <BrutalButton
                  focusId="submit-epg-xml"
                  variant="volt"
                  disabled={epgLoading || !epgUrlInput.trim()}
                  onPress={() => onLoadXmltvEpg(epgUrlInput.trim())}
                  className="px-4 py-1.5 text-xs"
                >
                  {epgLoading ? 'Loading EPG…' : '↻ Load XMLTV Guide'}
                </BrutalButton>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-[#1D1D23] flex flex-wrap items-center space-x-2">
            {onToggleParentalPin && (
              <BrutalButton
                focusId="settings-pin-btn"
                variant={parentalPinSet ? 'coral' : 'dark'}
                onPress={onToggleParentalPin}
                className="px-3.5 py-2 text-xs mb-1.5"
              >
                {parentalPinSet ? '🔒 Parental PIN: Active (Disable)' : '🔓 Set 4-Digit Parental PIN'}
              </BrutalButton>
            )}

            {onToggleDedupeLive && (
              <BrutalButton
                focusId="settings-dedupe-btn"
                variant={dedupeLiveChannels ? 'volt' : 'dark'}
                onPress={onToggleDedupeLive}
                className="px-3.5 py-2 text-xs mb-1.5"
              >
                {dedupeLiveChannels ? '✓ Smart Channel Dedupe: On' : 'Smart Channel Dedupe: Off'}
              </BrutalButton>
            )}

            {hiddenGroups.length > 0 && onUnhideAllGroups && (
              <BrutalButton
                focusId="settings-unhide-btn"
                variant="default"
                onPress={onUnhideAllGroups}
                className="px-3.5 py-2 text-xs mb-1.5"
              >
                Unhide {hiddenGroups.length} Hidden Group{hiddenGroups.length === 1 ? '' : 's'}
              </BrutalButton>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT (Mobile full width / Desktop 42%): CLEAN PHONE QR SYNC PANEL */}
      <div className="w-full lg:w-[42%] lg:h-full bg-[#0C0C0F] p-5 lg:p-7 flex flex-col justify-between lg:overflow-y-auto shrink-0">
        <div>
          <div className="flex items-center justify-between">
            <span className="font-tv-mono text-xs text-muted uppercase tracking-widest">
              Phone Sync
            </span>
            <span className="font-tv-mono text-xs flex items-center text-muted">
              <span
                className={`w-2 h-2 inline-block mr-2 ${
                  relayState === 'receiving'
                    ? 'bg-volt animate-hard-blink'
                    : relayState === 'listening'
                    ? 'bg-volt'
                    : 'bg-[#E11D48]'
                }`}
              />
              {relayState === 'receiving'
                ? 'Syncing...'
                : relayState === 'listening'
                ? 'Connected'
                : 'Offline'}
            </span>
          </div>

          <h2 className="font-tv-display text-2xl md:text-3xl text-paper leading-snug mt-2">
            Add playlists from your phone
          </h2>
          <p className="text-sm text-muted mt-2 leading-relaxed">
            Scan the QR code to paste an M3U link, upload a file, or enter Xtream credentials without typing on the TV.
          </p>

          {/* Clean QR Code + Pairing Code */}
          <div className="mt-6 flex items-center space-x-6 bg-[#111114] border border-[#232329] p-5">
            <div className="bg-paper p-2.5 shrink-0">
              <svg
                width="156"
                height="156"
                viewBox={`-2 -2 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                shapeRendering="crispEdges"
                aria-label="Phone Sync QR Code"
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
                      <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#09090B" />
                    ) : null
                  )
                )}
              </svg>
            </div>

            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <div className="font-tv-mono text-[11px] text-muted uppercase tracking-wider">
                  TV Code
                </div>
                <div className="font-tv-mono font-bold text-3xl text-volt tracking-widest mt-0.5">
                  {pairCode}
                </div>
              </div>
              <div>
                <div className="font-tv-mono text-[11px] text-muted uppercase tracking-wider">
                  Portal URL
                </div>
                <div className="font-tv-mono text-xs text-paper/80 break-all mt-1">
                  {companionBaseUrl.replace(/^https?:\/\//, '')}
                </div>
              </div>
            </div>
          </div>

          {/* Quiet 3-step guide */}
          <div className="mt-5 grid grid-cols-3 gap-3 font-tv-mono text-xs text-muted">
            <div className="border-t border-[#232329] pt-2.5">
              <div className="text-paper font-semibold">01</div>
              <div className="mt-1">Scan QR with phone</div>
            </div>
            <div className="border-t border-[#232329] pt-2.5">
              <div className="text-paper font-semibold">02</div>
              <div className="mt-1">Add M3U or Xtream</div>
            </div>
            <div className="border-t border-[#232329] pt-2.5">
              <div className="text-paper font-semibold">03</div>
              <div className="mt-1">Auto-loads on TV</div>
            </div>
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-[#1D1D23] grid grid-cols-2 gap-3 shrink-0">
          <BrutalButton
            focusId="onboard-sync-now"
            variant="volt"
            disabled={loading}
            onPress={() => syncWithCloud(true)}
            className="py-2.5 justify-center text-xs md:text-sm"
          >
            ↻ Sync Now {syncedCount > 0 ? `(${syncedCount})` : ''}
          </BrutalButton>
          <BrutalButton
            focusId="onboard-new-code"
            variant="dark"
            disabled={loading}
            onPress={() => setPairCode(resetTvDeviceCode())}
            className="py-2.5 justify-center text-xs md:text-sm"
          >
            Reset Code
          </BrutalButton>
        </div>
      </div>
    </div>
  );
};
