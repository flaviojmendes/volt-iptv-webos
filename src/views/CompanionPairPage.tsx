import React, { useMemo, useState } from 'react';
import { getCompanionBaseUrl } from '../config/companion';

type CompanionMode = 'm3u_url' | 'm3u_text' | 'xtream';

export const CompanionPairPage: React.FC = () => {
  const initialCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('code') || '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  }, []);

  const [code, setCode] = useState(initialCode || 'TV-');
  const [mode, setMode] = useState<CompanionMode>('m3u_url');

  const [playlistName, setPlaylistName] = useState('');
  const [m3uUrl, setM3uUrl] = useState('');
  const [m3uText, setM3uText] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');

  const [xtServer, setXtServer] = useState('');
  const [xtUser, setXtUser] = useState('');
  const [xtPass, setXtPass] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{ code: string; label: string } | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3_400_000) {
      setError('M3U file is larger than 3.4 MB. Use an M3U URL instead.');
      return;
    }
    setError(null);
    setUploadedFileName(file.name);
    if (!playlistName) {
      setPlaylistName(file.name.replace(/\.(m3u8?|txt)$/i, '').toUpperCase());
    }
    const reader = new FileReader();
    reader.onload = () => {
      setM3uText(String(reader.result || ''));
    };
    reader.readAsText(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessInfo(null);

    const cleanCode = code.trim().toUpperCase();
    if (cleanCode.length < 4) {
      setError('Enter the pairing code shown on your LG TV (e.g. TV-8492).');
      return;
    }

    const body: Record<string, string | undefined> = {
      code: cleanCode,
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
        setError('Upload an .m3u/.m3u8 file or paste valid #EXTM3U text.');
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
      const apiBase = getCompanionBaseUrl();
      const res = await fetch(`${apiBase}/api/pair`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Server returned HTTP ${res.status}`);
      }

      setSuccessInfo({
        code: cleanCode,
        label: playlistName.trim() || (mode === 'xtream' ? `XTREAM (${xtUser.trim()})` : 'PLAYLIST'),
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to send playlist to TV.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full overflow-y-auto brutal-grid-bg text-paper p-4 sm:p-6 md:p-10 select-text">
      <div className="max-w-xl mx-auto space-y-5 pb-12">
        {/* Header */}
        <header className="brutal-panel p-5 flex items-center justify-between gap-4">
          <div>
            <div className="inline-block bg-volt text-ink border-2 border-paper px-2.5 py-0.5 font-tv-display text-lg">
              VOLT//TV
            </div>
            <h1 className="font-tv-display text-2xl sm:text-3xl text-paper mt-2 leading-tight">
              PHONE COMPANION
            </h1>
            <p className="font-tv-mono text-xs text-muted mt-1">
              PUSH YOUR M3U OR XTREAM PLAYLIST STRAIGHT TO YOUR LG SMART TV
            </p>
          </div>
          <a
            href="/"
            className="shrink-0 bg-obsidian border-[3px] border-paper px-3 py-2 font-tv-mono font-bold text-xs text-cyan hover:bg-cyan hover:text-ink transition-colors"
          >
            WEB PLAYER →
          </a>
        </header>

        {/* Success Banner */}
        {successInfo && (
          <div className="bg-volt text-ink border-4 border-paper shadow-brutal-lg p-5">
            <div className="font-tv-mono font-extrabold text-xs uppercase tracking-wider">
              ✓ TRANSFER QUEUED // AUTO-EXPIRES ON PICKUP
            </div>
            <div className="font-tv-display text-2xl mt-1">
              SENT TO TV ({successInfo.code})
            </div>
            <p className="font-tv-mono text-xs sm:text-sm font-bold mt-2">
              LOOK AT YOUR LG TV — &quot;{successInfo.label}&quot; WILL AUTO-LOAD WITHIN 3 SECONDS AND DELETE ITSELF FROM OUR RELAY IMMEDIATELY.
            </p>
          </div>
        )}

        {/* Main Pairing Form */}
        <form onSubmit={handleSubmit} className="brutal-panel p-5 space-y-4">
          {/* TV Pairing Code */}
          <div className="bg-obsidian border-[3px] border-volt p-3.5">
            <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
              LG TV PAIRING CODE
            </label>
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
              placeholder="TV-8492"
              className="w-full bg-transparent text-volt font-tv-mono font-extrabold text-2xl tracking-widest outline-none"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>

          {/* Mode Tabs */}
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
                className={`py-2.5 px-2 border-[3px] font-tv-display text-xs sm:text-sm cursor-pointer transition-colors ${
                  mode === t.id
                    ? 'bg-volt text-ink border-paper shadow-brutal-sm'
                    : 'bg-obsidian text-paper border-gridline hover:border-paper'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Playlist Label */}
          <div className="bg-obsidian border-[3px] border-paper p-3">
            <label className="block font-tv-mono text-xs text-cyan font-bold uppercase mb-1">
              PLAYLIST NAME (OPTIONAL)
            </label>
            <input
              type="text"
              value={playlistName}
              onChange={(e) => setPlaylistName(e.target.value)}
              placeholder="E.G. LIVING ROOM TV"
              className="w-full bg-transparent text-paper font-tv-mono text-sm sm:text-base outline-none"
            />
          </div>

          {/* Mode-Specific Inputs */}
          {mode === 'm3u_url' && (
            <div className="bg-obsidian border-[3px] border-paper p-3">
              <label className="block font-tv-mono text-xs text-volt font-bold uppercase mb-1">
                M3U / M3U8 PLAYLIST URL
              </label>
              <input
                type="url"
                value={m3uUrl}
                onChange={(e) => setM3uUrl(e.target.value)}
                placeholder="https://provider.com/get.php?type=m3u_plus"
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
                    ? `LOADED: ${uploadedFileName}`
                    : 'TAP TO CHOOSE .M3U / .M3U8 FILE'}
                </span>
                <span className="font-tv-mono text-xs text-muted block mt-1">
                  MAX 3.4 MB • PARSED LOCALLY ON YOUR LG TV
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
                  SERVER URL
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

          {error && (
            <div className="bg-obsidian border-[3px] border-coral p-3 font-tv-mono text-coral text-xs sm:text-sm font-bold">
              ERROR // {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-volt text-ink border-[3px] border-paper shadow-brutal py-4 font-tv-display text-lg uppercase tracking-wider cursor-pointer hover:translate-x-[-2px] hover:translate-y-[-2px] transition-transform disabled:opacity-50"
          >
            {submitting ? 'SENDING TO TV...' : '⚡ SEND PLAYLIST TO LG TV'}
          </button>
        </form>

        {/* Privacy Note */}
        <div className="border-2 border-gridline bg-obsidian/90 p-4 font-tv-mono text-xs text-muted space-y-1">
          <div className="text-paper font-bold">EPHEMERAL ZERO-ACCOUNT RELAY</div>
          <div>
            • NO LOGIN OR ACCOUNT REQUIRED. YOUR PLAYLIST IS HELD TEMPORARILY FOR 10 MINUTES AND DELETED IMMEDIATELY ONCE YOUR TV PICKS IT UP.
          </div>
          <div>
            • ALL CHANNELS ARE STORED LOCALLY INSIDE YOUR LG TV&apos;S INDEXEDDB.
          </div>
        </div>
      </div>
    </div>
  );
};
