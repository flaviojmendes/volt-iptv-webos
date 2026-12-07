import React from 'react';

export const PrivacyPolicyPage: React.FC = () => {
  return (
    <div className="min-h-screen w-full overflow-y-auto brutal-grid-bg text-paper p-4 sm:p-6 md:p-10 select-text">
      <div className="max-w-3xl mx-auto space-y-5 pb-14">
        <header className="brutal-panel p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-block bg-volt text-ink border-2 border-paper px-3 py-0.5 font-tv-display text-lg">
              VOLT//TV
            </div>
            <h1 className="font-tv-display text-2xl sm:text-4xl text-paper mt-3 leading-none">
              PRIVACY POLICY
            </h1>
            <p className="font-tv-mono text-xs text-muted mt-2">
              APPLICATION: VOLT // IPTV (COM.VOLT.IPTV.PLAYER) • EFFECTIVE DATE: DECEMBER 2026
            </p>
          </div>
          <a
            href="/"
            className="bg-obsidian border-[3px] border-paper px-4 py-2 font-tv-mono font-bold text-xs text-cyan hover:bg-cyan hover:text-ink transition-colors"
          >
            ← TV SYNC PORTAL
          </a>
        </header>

        <article className="brutal-panel p-6 space-y-6 font-tv-mono text-xs sm:text-sm leading-relaxed text-paper">
          <section className="space-y-2">
            <h2 className="font-tv-display text-lg text-volt">1. OVERVIEW &amp; NO PERSONAL DATA COLLECTION</h2>
            <p className="text-muted">
              VOLT // IPTV (&quot;the App&quot;) is a standalone IPTV media player for LG webOS Smart TVs paired with an optional web-based TV Playlist Sync Portal. We do not require account registration, sign-in, names, email addresses, payment details, or advertising identifiers. We do not sell, rent, or share user data with third parties, and the App contains no third-party advertisements or behavioral tracking SDKs.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-tv-display text-lg text-volt">2. ON-DEVICE STORAGE (LG SMART TV)</h2>
            <p className="text-muted">
              All playlists, channel lists, Electronic Program Guide (EPG) schedules, favorites, recent watch history, and player preferences (such as aspect ratio) are stored locally on your LG Smart TV using standard browser storage (<code className="text-paper">IndexedDB</code> and <code className="text-paper">localStorage</code>). You can delete any playlist inside the App at any time, or remove all local data by uninstalling the App from your TV.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-tv-display text-lg text-volt">3. OPTIONAL TV PLAYLIST SYNC PORTAL</h2>
            <p className="text-muted">
              To avoid typing long playlist URLs with a TV remote, your TV generates a random, anonymous Device Code (for example, <code className="text-paper">VOLT-8K2P</code>). If you choose to use the Sync Portal at <code className="text-paper">https://volt-iptv-webos-5yoo.vercel.app</code>, the portal stores only that anonymous Device Code, an optional user-chosen TV label, and the playlist URL, uploaded M3U file, or Xtream Codes configuration you submit so your TV can retrieve it.
            </p>
            <p className="text-muted">
              You remain in full control of synced data: you can delete individual playlists or press <strong className="text-paper">CLEAR ALL</strong> in the Sync Portal at any time, or generate a brand-new anonymous Device Code on your TV via <strong className="text-paper">RESET TV CODE</strong>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-tv-display text-lg text-volt">4. THIRD-PARTY STREAM PROVIDERS</h2>
            <p className="text-muted">
              VOLT // IPTV is a bring-your-own-playlist media player. When you play a live or on-demand stream from a playlist you provide (or from the built-in legal free-to-air demo streams), your TV connects directly to the third-party media server hosting that stream. Those external servers may log standard technical connection metadata (such as IP address and user agent) under their own privacy policies. VOLT // IPTV does not host, control, or provide copyrighted television content.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-tv-display text-lg text-volt">5. CHILDREN&apos;S PRIVACY</h2>
            <p className="text-muted">
              The App does not knowingly collect personal information from anyone, including children under the age of 13 (or the applicable age of digital consent in your jurisdiction).
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-tv-display text-lg text-volt">6. CHANGES &amp; CONTACT</h2>
            <p className="text-muted">
              We may update this Privacy Policy from time to time to reflect app improvements or legal requirements. If you have questions or data deletion requests, contact the developer at{' '}
              <a href="mailto:flaviojmendes@gmail.com" className="text-volt underline">
                flaviojmendes@gmail.com
              </a>
              .
            </p>
          </section>
        </article>
      </div>
    </div>
  );
};
