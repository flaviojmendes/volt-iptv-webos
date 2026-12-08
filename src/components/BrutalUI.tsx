import React, { useState } from 'react';
import { Direction, useFocusable } from '../navigation/SpatialNavigation';
import { Channel } from '../types/iptv';

export function formatClockTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatFullClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

interface BrutalButtonProps {
  focusId: string;
  scope?: string;
  group?: string;
  onPress: () => void;
  onFocus?: () => void;
  onArrow?: (dir: Direction) => boolean | string | void;
  variant?: 'default' | 'volt' | 'coral' | 'cyan' | 'dark' | 'ghost';
  active?: boolean;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const BrutalButton: React.FC<BrutalButtonProps> = React.memo(({
  focusId,
  scope = 'root',
  group,
  onPress,
  onFocus,
  onArrow,
  variant = 'default',
  active = false,
  disabled = false,
  className = '',
  children,
}) => {
  const { focusProps } = useFocusable({
    id: focusId,
    scope,
    group,
    disabled,
    onEnter: onPress,
    onFocus,
    onArrow,
  });

  const resolvedVariant =
    variant === 'ghost'
      ? active
        ? 'bg-[#18181D] text-paper border border-transparent'
        : 'bg-transparent text-muted border border-transparent hover:text-paper'
      : active && variant === 'default'
      ? 'bg-[#1D1D22] text-paper border border-[#3F3F4A]'
      : variant === 'volt'
      ? 'bg-paper text-ink border border-paper font-semibold'
      : variant === 'coral'
      ? 'bg-[#1C1216] text-[#FB7185] border border-[#4C1D2A]'
      : variant === 'cyan'
      ? 'bg-[#14171D] text-paper border border-[#2D3340]'
      : variant === 'dark'
      ? 'bg-[#0E0E11] text-muted border border-[#232329]'
      : 'bg-[#141418] text-paper border border-[#26262E]';

  return (
    <button
      type="button"
      disabled={disabled}
      {...focusProps}
      className={`tv-focusable font-tv-display px-4 py-2.5 text-left inline-flex items-center justify-center whitespace-nowrap ${resolvedVariant} ${
        disabled ? 'opacity-40 cursor-not-allowed' : ''
      } ${className}`}
    >
      {children}
    </button>
  );
});

BrutalButton.displayName = 'BrutalButton';

interface ChannelLogoProps {
  channel: Channel;
  size?: 'sm' | 'md' | 'lg';
}

export const ChannelLogoBadge: React.FC<ChannelLogoProps> = React.memo(({ channel, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  const initials =
    channel.name
      .replace(/[^A-Z0-9 ]/gi, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'TV';

  const sizeClass =
    size === 'sm'
      ? 'w-10 h-10 text-xs'
      : size === 'lg'
      ? 'w-14 h-14 text-lg'
      : 'w-11 h-11 text-sm';

  return (
    <div
      className={`${sizeClass} shrink-0 bg-[#18181D] border border-[#26262E] flex items-center justify-center relative overflow-hidden focus-badge-invert`}
    >
      {channel.logo && !imgFailed ? (
        <img
          src={channel.logo}
          alt={channel.name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-1"
          loading="lazy"
          decoding="async"
        />
      ) : (
        <span className="font-tv-mono font-semibold text-muted focus-ink tracking-tight leading-none">
          {initials}
        </span>
      )}
    </div>
  );
});

ChannelLogoBadge.displayName = 'ChannelLogoBadge';
