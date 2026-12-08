import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { XtreamCredentials } from '../types/iptv';
import { BrutalButton } from '../components/BrutalUI';
import { useFocusable, useSpatialNavigation } from '../navigation/SpatialNavigation';
import { buildQrMatrix } from '../utils/qrCode';
import {
  getCompanionBaseUrl,
  getLastSyncedRevision,
  getOrCreateTvDeviceCode,
  setLastSyncedRevision,
} from '../config/companion';

interface WelcomeOnboardingProps {
  loading: boolean;
  errorMsg: string | null;
  liveCount: number;
  movieCount: number;
  seriesShowCount: number;
  activePlaylistName: string | null;
  hasExistingPlaylist: boolean;
  onLoadDemo: () => Promise<boolean>;
  onImportM3UUrl: (url: string, name?: string) => Promise<boolean>;
  onImportM3UText: (text: string, name?: string) => Promise<boolean>;
  onImportM3UFile?: (file: File) => Promise<boolean>;
  onImportXtream: (creds: XtreamCredentials) => Promise<boolean>;
  onComplete: () => void;
}

type Step = 1 | 2 | 3;
type ConnectMode = 'qr' | 'm3u' | 'file' | 'xtream';

interface MinimalInputProps {
  focusId: string;
  label: string;
  value: string;
  placeholder: string;
  type?: string;
  onChange: (v: string) => void;
}

const OnboardingInput: React.FC<MinimalInputProps> = ({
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
    scope: 'onboarding-wizard',
    group: 'wizard-form',
    onEnter: () => inputRef.current?.focus(),
  });

  return (
    <div {...focusProps} className="tv-focusable-frame bg-[#09090B] border border-[#2C2C35] px-4 py-3">
      <label className="block font-tv-mono text-[11px] text-muted uppercase tracking-widest mb-1">
        {label}
      </label>
      <input
        ref={inputRef}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-transparent text-paper font-tv-mono text-sm md:text-base placeholder:text-[#4A4A55] outline-none"
      />
    </div>
  );
};

export const WelcomeOnboarding: React.FC<WelcomeOnboardingProps> = ({
  loading,
  errorMsg,
  liveCount,
  movieCount,
  seriesShowCount,
  activePlaylistName,
  hasExistingPlaylist,
  onLoadDemo,
  onImportM3UUrl,
  onImportM3UText,
  onImportM3UFile,
  onImportXtream,
  onComplete,
}) => {
  const { setFocus } = useSpatialNavigation();
  const [step, setStep] = useState<Step>(1);
  const [connectMode, setConnectMode] = useState<ConnectMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024 ? 'm3u' : 'qr'
  );

  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uName, setM3uName] = useState('');
  const [xtServer, setXtServer] = useState('');
  const [xtUser, setXtUser] = useState('');
  const [xtPass, setXtPass] = useState('');
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pairCode] = useState<string>(() => getOrCreateTvDeviceCode());
  const companionBaseUrl = useMemo(() => getCompanionBaseUrl(), []);
  const companionUrl = `${companionBaseUrl}/?code=${pairCode}`;
  const qrMatrix = useMemo(() => buildQrMatrix(companionUrl), [companionUrl]);

  const [syncStatus, setSyncStatus] = useState<'listening' | 'receiving' | 'offline'>('listening');

  const handlersRef = useRef({ onImportM3UUrl, onImportM3UText, onImportXtream });
  handlersRef.current = { onImportM3UUrl, onImportM3UText, onImportXtream };

  // Focus primary CTA whenever step changes
  useEffect(() => {
    const target =
      step === 1
        ? 'wiz-connect-btn'
        : step === 2
        ? connectMode === 'qr'
          ? 'wiz-sync-now'
          : connectMode === 'm3u'
          ? 'wiz-m3u-url'
          : 'wiz-xt-server'
        : 'wiz-start-watching';
    const t = window.setTimeout(() => setFocus(target, { scroll: false }), 70);
    return () => window.clearTimeout(t);
  }, [step, connectMode, setFocus]);

  // Live phone sync polling on Step 2
  const pollPhoneSync = useCallback(
    async (forceLatest = false) => {
      try {
        const res = await fetch(
          `${companionBaseUrl}/api/tv?code=${encodeURIComponent(pairCode)}&role=tv`,
          { cache: 'no-store' }
        );
        if (!res.ok) {
          setSyncStatus('offline');
          return;
        }
        const data = await res.json();
        const dev = data?.device;
        if (!dev) {
          setSyncStatus('listening');
          return;
        }

        const lastRev = getLastSyncedRevision();
        const shouldImport =
          Array.isArray(dev.playlists) &&
          dev.playlists.length > 0 &&
          (forceLatest || dev.revision > lastRev);

        if (shouldImport) {
          setSyncStatus('receiving');
          setLastSyncedRevision(dev.revision);
          const newest = dev.playlists[0];
          let ok = false;
          if (newest.type === 'm3u_url' && newest.url) {
            ok = await handlersRef.current.onImportM3UUrl(newest.url, newest.name);
          } else if (newest.type === 'm3u_text' && newest.text) {
            ok = await handlersRef.current.onImportM3UText(newest.text, newest.name);
          } else if (
            newest.type === 'xtream' &&
            newest.serverUrl &&
            newest.username &&
            newest.password
          ) {
            ok = await handlersRef.current.onImportXtream({
              serverUrl: newest.serverUrl,
              username: newest.username,
              password: newest.password,
              playlistName: newest.name,
            });
          }
          setSyncStatus('listening');
          if (ok) {
            setStep(3);
          }
          return;
        }
        setSyncStatus('listening');
      } catch {
        setSyncStatus('offline');
      }
    },
    [companionBaseUrl, pairCode]
  );

  useEffect(() => {
    if (step !== 2) return;
    pollPhoneSync(false);
    const id = window.setInterval(() => {
      if (!document.hidden) pollPhoneSync(false);
    }, 5000);
    return () => window.clearInterval(id);
  }, [step, pollPhoneSync]);

  const handleTryDemo = async () => {
    const ok = await onLoadDemo();
    if (ok) setStep(3);
  };

  const handleM3uSubmit = async () => {
    const ok = await onImportM3UUrl(m3uUrl, m3uName);
    if (ok) setStep(3);
  };

  const handleLocalFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFileName(file.name);
    try {
      let ok = false;
      if (onImportM3UFile) {
        ok = await onImportM3UFile(file);
      } else {
        const text = await file.text();
        const label = file.name.replace(/\.(m3u8?|txt)$/i, '').trim() || 'Uploaded M3U';
        ok = await onImportM3UText(text, label);
      }
      if (ok) setStep(3);
    } finally {
      setUploadingFileName(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleXtreamSubmit = async () => {
    const ok = await onImportXtream({
      serverUrl: xtServer,
      username: xtUser,
      password: xtPass,
    });
    if (ok) setStep(3);
  };

  const stepsMeta = [
    { num: 1 as Step, label: '01  Welcome' },
    { num: 2 as Step, label: '02  Connect Playlist' },
    { num: 3 as Step, label: '03  Ready' },
  ];

  return (
    <div className="fixed inset-0 z-40 bg-[#09090B] text-paper flex flex-col overflow-hidden select-none">
      {/* Minimalist Architectural Top Progress Rail */}
      <header className="h-14 lg:h-16 px-4 lg:px-10 border-b border-[#232329] flex items-center justify-between shrink-0">
        <div className="flex items-center space-x-2.5">
          <span className="w-2.5 h-2.5 bg-volt inline-block" />
          <span className="font-tv-display text-base lg:text-lg font-bold tracking-tight">VOLT</span>
        </div>

        <div className="flex items-center space-x-3 sm:space-x-8 font-tv-mono text-[11px] lg:text-xs">
          {stepsMeta.map((s) => {
            const active = step === s.num;
            const done = step > s.num;
            return (
              <div
                key={s.num}
                className={`pb-1 border-b-2 transition-colors ${
                  active
                    ? 'border-volt text-paper font-semibold'
                    : done
                    ? 'border-[#3F3F4A] text-muted'
                    : 'border-transparent text-[#52525B]'
                }`}
              >
                {s.label}
              </div>
            );
          })}
        </div>

        <div className="flex items-center">
          {hasExistingPlaylist && (
            <BrutalButton
              focusId="wiz-skip-btn"
              scope="onboarding-wizard"
              variant="ghost"
              onPress={onComplete}
              className="px-3 py-1.5 text-xs text-muted"
            >
              Skip →
            </BrutalButton>
          )}
        </div>
      </header>

      {/* Main Stage */}
      <main className="flex-1 min-h-0 flex items-start lg:items-center justify-center p-5 sm:p-8 lg:p-10 overflow-y-auto">
        {/* ================= STEP 1: WELCOME ================= */}
        {step === 1 && (
          <div className="w-full max-w-4xl py-4">
            <div className="font-tv-mono text-xs text-volt uppercase tracking-[0.2em]">
              LG webOS &amp; Web Media Engine
            </div>

            <h1 className="font-tv-display text-3xl sm:text-5xl md:text-6xl text-paper leading-[1.08] tracking-tight mt-3">
              Television, stripped to essentials.
            </h1>

            <p className="text-base sm:text-lg md:text-xl text-muted mt-4 max-w-2xl leading-relaxed">
              Bring your own M3U or Xtream playlist. VOLT automatically separates Live TV, Movies, and Series into clean seasons and instant search.
            </p>

            {/* 3-Column Swiss Spec Strip */}
            <div className="mt-7 lg:mt-10 grid grid-cols-1 sm:grid-cols-3 border-t border-b border-[#232329] divide-y sm:divide-y-0 sm:divide-x divide-[#232329]">
              <div className="py-4 sm:py-5 sm:pr-6">
                <div className="font-tv-mono text-xs text-volt">01</div>
                <div className="font-tv-display text-base text-paper mt-1">
                  Live · Movies · Series
                </div>
                <div className="text-xs text-muted mt-1 leading-relaxed">
                  Clean live channel groups, movie posters, and episodes grouped by season.
                </div>
              </div>
              <div className="py-4 sm:py-5 sm:px-6">
                <div className="font-tv-mono text-xs text-volt">02</div>
                <div className="font-tv-display text-base text-paper mt-1">
                  Zero Remote Typing
                </div>
                <div className="text-xs text-muted mt-1 leading-relaxed">
                  Scan a QR code with your phone to send any M3U URL, file, or Xtream login.
                </div>
              </div>
              <div className="py-4 sm:py-5 sm:pl-6">
                <div className="font-tv-mono text-xs text-volt">03</div>
                <div className="font-tv-display text-base text-paper mt-1">
                  Native 4K Playback
                </div>
                <div className="text-xs text-muted mt-1 leading-relaxed">
                  Hardware webOS streaming, multi-audio &amp; captions, and 10ms instant search.
                </div>
              </div>
            </div>

            {/* Primary 10-Foot Actions */}
            <div className="mt-10 flex flex-wrap items-center gap-4">
              <BrutalButton
                focusId="wiz-connect-btn"
                scope="onboarding-wizard"
                variant="volt"
                disabled={loading}
                onPress={() => setStep(2)}
                className="px-8 py-4 text-base"
              >
                Connect My Playlist →
              </BrutalButton>

              <BrutalButton
                focusId="wiz-demo-btn"
                scope="onboarding-wizard"
                variant="default"
                disabled={loading}
                onPress={handleTryDemo}
                className="px-7 py-4 text-base"
              >
                {loading ? 'Loading Demo...' : 'Try Free-to-Air Demo'}
              </BrutalButton>
            </div>
          </div>
        )}

        {/* ================= STEP 2: CONNECT PLAYLIST ================= */}
        {step === 2 && (
          <div className="w-full max-w-5xl">
            <div className="flex flex-wrap items-end justify-between gap-4 pb-6 border-b border-[#232329]">
              <div>
                <div className="font-tv-mono text-xs text-volt uppercase tracking-[0.2em]">
                  Step 02 · Connect Source
                </div>
                <h2 className="font-tv-display text-2xl sm:text-3xl md:text-4xl text-paper mt-1">
                  {connectMode === 'qr'
                    ? 'Scan with your phone'
                    : connectMode === 'm3u'
                    ? 'Enter your M3U playlist URL'
                    : connectMode === 'file'
                    ? 'Upload an .M3U file'
                    : 'Connect Xtream Codes'}
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <BrutalButton
                  focusId="wiz-mode-qr"
                  scope="onboarding-wizard"
                  variant={connectMode === 'qr' ? 'volt' : 'dark'}
                  onPress={() => setConnectMode('qr')}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  Phone QR
                </BrutalButton>
                <BrutalButton
                  focusId="wiz-mode-m3u"
                  scope="onboarding-wizard"
                  variant={connectMode === 'm3u' ? 'volt' : 'dark'}
                  onPress={() => setConnectMode('m3u')}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  M3U URL
                </BrutalButton>
                <BrutalButton
                  focusId="wiz-mode-file"
                  scope="onboarding-wizard"
                  variant={connectMode === 'file' ? 'volt' : 'dark'}
                  onPress={() => setConnectMode('file')}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  Upload .M3U
                </BrutalButton>
                <BrutalButton
                  focusId="wiz-mode-xtream"
                  scope="onboarding-wizard"
                  variant={connectMode === 'xtream' ? 'volt' : 'dark'}
                  onPress={() => setConnectMode('xtream')}
                  className="px-3.5 py-2 text-xs md:text-sm"
                >
                  Xtream API
                </BrutalButton>
              </div>
            </div>

            {errorMsg && (
              <div className="mt-5 bg-[#1C1216] border border-[#4C1D2A] px-4 py-3 font-tv-mono text-xs text-[#FB7185]">
                {errorMsg}
              </div>
            )}

            {connectMode === 'qr' && (
              <div className="mt-8 grid grid-cols-12 gap-8 items-center">
                {/* Giant High-Contrast Scannable QR */}
                <div className="col-span-12 md:col-span-5 flex justify-center">
                  <div className="bg-paper p-4 border border-[#2C2C35]">
                    <svg
                      width="220"
                      height="220"
                      viewBox={`-2 -2 ${qrMatrix.length + 4} ${qrMatrix.length + 4}`}
                      shapeRendering="crispEdges"
                      aria-label="Pair TV QR Code"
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
                </div>

                {/* Pairing PIN + Live Status */}
                <div className="col-span-12 md:col-span-7 space-y-6">
                  <div>
                    <div className="font-tv-mono text-xs text-muted uppercase tracking-widest">
                      Your TV Code
                    </div>
                    <div className="font-tv-mono font-bold text-5xl text-volt tracking-[0.16em] mt-1">
                      {pairCode}
                    </div>
                    <div className="font-tv-mono text-xs text-muted mt-2">
                      Or open <span className="text-paper">{companionBaseUrl.replace(/^https?:\/\//, '')}</span> on your phone or laptop
                    </div>
                  </div>

                  <div className="flex items-center space-x-3 py-3 px-4 bg-[#111114] border border-[#232329] font-tv-mono text-xs">
                    <span
                      className={`w-2.5 h-2.5 inline-block ${
                        loading || syncStatus === 'receiving'
                          ? 'bg-volt animate-hard-blink'
                          : syncStatus === 'listening'
                          ? 'bg-volt'
                          : 'bg-[#E11D48]'
                      }`}
                    />
                    <span className="text-paper">
                      {loading || syncStatus === 'receiving'
                        ? 'Receiving playlist & organizing Live TV, Movies & Series...'
                        : syncStatus === 'listening'
                        ? 'Listening live — this screen advances automatically when you send a playlist'
                        : 'Waiting for connection — press Sync Now to retry'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <BrutalButton
                      focusId="wiz-sync-now"
                      scope="onboarding-wizard"
                      variant="volt"
                      disabled={loading}
                      onPress={() => pollPhoneSync(true)}
                      className="px-6 py-3 text-sm"
                    >
                      {loading ? 'Syncing...' : '↻ Sync Now'}
                    </BrutalButton>
                    <BrutalButton
                      focusId="wiz-step2-demo"
                      scope="onboarding-wizard"
                      variant="default"
                      disabled={loading}
                      onPress={handleTryDemo}
                      className="px-5 py-3 text-sm"
                    >
                      Try Demo Instead
                    </BrutalButton>
                    <BrutalButton
                      focusId="wiz-step2-back"
                      scope="onboarding-wizard"
                      variant="dark"
                      disabled={loading}
                      onPress={() => setStep(1)}
                      className="px-5 py-3 text-sm"
                    >
                      ← Back
                    </BrutalButton>
                  </div>
                </div>
              </div>
            )}

            {connectMode === 'm3u' && (
              <div className="mt-8 max-w-2xl space-y-4">
                <OnboardingInput
                  focusId="wiz-m3u-name"
                  label="Playlist Name (optional)"
                  value={m3uName}
                  placeholder="Living Room IPTV"
                  onChange={setM3uName}
                />
                <OnboardingInput
                  focusId="wiz-m3u-url"
                  label="M3U / M3U8 URL"
                  value={m3uUrl}
                  placeholder="http://provider.com/get.php?username=...&type=m3u_plus"
                  onChange={setM3uUrl}
                />
                <div className="flex items-center gap-3 pt-2">
                  <BrutalButton
                    focusId="wiz-m3u-submit"
                    scope="onboarding-wizard"
                    variant="volt"
                    disabled={loading}
                    onPress={handleM3uSubmit}
                    className="px-7 py-3 text-sm"
                  >
                    {loading ? 'Importing & Organizing...' : 'Import Playlist →'}
                  </BrutalButton>
                  <BrutalButton
                    focusId="wiz-m3u-back"
                    scope="onboarding-wizard"
                    variant="dark"
                    onPress={() => setConnectMode('qr')}
                    className="px-5 py-3 text-sm"
                  >
                    ← Back to QR
                  </BrutalButton>
                </div>
              </div>
            )}

            {connectMode === 'file' && (
              <div className="mt-8 max-w-2xl space-y-4">
                <div className="border border-dashed border-[#3F3F4A] bg-[#111114] p-7 text-center">
                  <div className="font-tv-display text-lg text-paper">
                    {uploadingFileName
                      ? `Parsing ${uploadingFileName}...`
                      : 'Select an .m3u or .m3u8 file from your phone or computer'}
                  </div>
                  <p className="font-tv-mono text-xs text-muted mt-2">
                    Parsed locally in your browser — works with massive playlists (50 MB+ / 300,000+ channels) with zero upload limit.
                  </p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".m3u,.m3u8,.txt,text/plain,*/*"
                    onChange={handleLocalFileUpload}
                    className="hidden"
                  />
                  <div className="mt-5 flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      disabled={loading || Boolean(uploadingFileName)}
                      onClick={() => fileInputRef.current?.click()}
                      className="bg-volt text-ink px-7 py-3 font-tv-display text-sm font-semibold cursor-pointer hover:bg-paper disabled:opacity-40"
                    >
                      {loading || uploadingFileName ? 'Importing & Organizing...' : 'Choose .M3U File'}
                    </button>
                    <BrutalButton
                      focusId="wiz-file-back"
                      scope="onboarding-wizard"
                      variant="dark"
                      onPress={() => setConnectMode('qr')}
                      className="px-5 py-3 text-sm"
                    >
                      ← Back
                    </BrutalButton>
                  </div>
                </div>
              </div>
            )}

            {connectMode === 'xtream' && (
              <div className="mt-8 max-w-2xl space-y-4">
                <OnboardingInput
                  focusId="wiz-xt-server"
                  label="Server URL"
                  value={xtServer}
                  placeholder="http://portal.provider.tv:8080"
                  onChange={setXtServer}
                />
                <div className="grid grid-cols-2 gap-4">
                  <OnboardingInput
                    focusId="wiz-xt-user"
                    label="Username"
                    value={xtUser}
                    placeholder="username"
                    onChange={setXtUser}
                  />
                  <OnboardingInput
                    focusId="wiz-xt-pass"
                    label="Password"
                    type="password"
                    value={xtPass}
                    placeholder="••••••••"
                    onChange={setXtPass}
                  />
                </div>
                <div className="flex items-center gap-3 pt-2">
                  <BrutalButton
                    focusId="wiz-xt-submit"
                    scope="onboarding-wizard"
                    variant="volt"
                    disabled={loading}
                    onPress={handleXtreamSubmit}
                    className="px-7 py-3 text-sm"
                  >
                    {loading ? 'Connecting...' : 'Connect Xtream →'}
                  </BrutalButton>
                  <BrutalButton
                    focusId="wiz-xt-back"
                    scope="onboarding-wizard"
                    variant="dark"
                    onPress={() => setConnectMode('qr')}
                    className="px-5 py-3 text-sm"
                  >
                    ← Back to QR
                  </BrutalButton>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= STEP 3: READY TO WATCH ================= */}
        {step === 3 && (
          <div className="w-full max-w-4xl">
            <div className="font-tv-mono text-xs text-volt uppercase tracking-[0.2em]">
              Step 03 · Setup Complete
            </div>

            <h2 className="font-tv-display text-4xl md:text-5xl text-paper mt-3 leading-tight">
              Your library is ready.
            </h2>
            {activePlaylistName && (
              <p className="font-tv-mono text-sm text-muted mt-2">
                Active source: <span className="text-paper">{activePlaylistName}</span>
              </p>
            )}

            {/* Real Organized Counts */}
            <div className="mt-8 grid grid-cols-3 border border-[#232329] bg-[#111114] divide-x divide-[#232329]">
              <div className="p-6">
                <div className="font-tv-mono text-xs text-muted uppercase tracking-wider">
                  Live Channels
                </div>
                <div className="font-tv-mono font-bold text-3xl text-paper mt-1">
                  {liveCount.toLocaleString()}
                </div>
              </div>
              <div className="p-6">
                <div className="font-tv-mono text-xs text-muted uppercase tracking-wider">
                  Movies
                </div>
                <div className="font-tv-mono font-bold text-3xl text-paper mt-1">
                  {movieCount.toLocaleString()}
                </div>
              </div>
              <div className="p-6">
                <div className="font-tv-mono text-xs text-muted uppercase tracking-wider">
                  TV Series
                </div>
                <div className="font-tv-mono font-bold text-3xl text-paper mt-1">
                  {seriesShowCount.toLocaleString()}
                </div>
              </div>
            </div>

            {/* Concise 4-Key Remote Cheat Sheet */}
            <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3 font-tv-mono text-xs">
              <div className="border border-[#1D1D23] bg-[#0D0D10] p-4">
                <div className="text-volt font-semibold">D-Pad · OK</div>
                <div className="text-muted mt-1">Browse groups &amp; play fullscreen</div>
              </div>
              <div className="border border-[#1D1D23] bg-[#0D0D10] p-4">
                <div className="text-volt font-semibold">Back (×1 / ×2)</div>
                <div className="text-muted mt-1">Top tabs first, then exit app</div>
              </div>
              <div className="border border-[#1D1D23] bg-[#0D0D10] p-4">
                <div className="text-volt font-semibold">CH ± · 0–9</div>
                <div className="text-muted mt-1">Instant channel zapping</div>
              </div>
              <div className="border border-[#1D1D23] bg-[#0D0D10] p-4">
                <div className="text-volt font-semibold">Yellow · Blue</div>
                <div className="text-muted mt-1">Audio/Subs &amp; Instant Search</div>
              </div>
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-3">
              <BrutalButton
                focusId="wiz-start-watching"
                scope="onboarding-wizard"
                variant="volt"
                onPress={onComplete}
                className="px-10 py-4 text-base"
              >
                Start Watching →
              </BrutalButton>
              <BrutalButton
                focusId="wiz-add-own-list"
                scope="onboarding-wizard"
                variant="default"
                onPress={() => setStep(2)}
                className="px-6 py-4 text-base"
              >
                Add My Own Playlist
              </BrutalButton>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
