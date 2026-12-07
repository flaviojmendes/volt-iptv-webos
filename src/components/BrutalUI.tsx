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
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

interface BrutalButtonProps {
  focusId: string;
  scope?: string;
  group?: string;
  onPress: () => void;
  onFocus?: () => void;
  onArrow?: (dir: Direction) => boolean | string | void;
  variant?: 'default' | 'volt' | 'coral' | 'cyan' | 'dark';
  active?: boolean;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const BrutalButton: React.FC<BrutalButtonProps> = ({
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
    active && variant === 'default'
      ? 'bg-panelAlt text-volt border-[3px] border-volt shadow-brutal-sm'
      : variant === 'volt'
      ? 'bg-volt text-ink border-[3px] border-paper shadow-brutal'
      : variant === 'coral'
      ? 'bg-coral text-ink border-[3px] border-paper shadow-brutal'
      : variant === 'cyan'
      ? 'bg-cyan text-ink border-[3px] border-paper shadow-brutal'
      : variant === 'dark'
      ? 'bg-obsidian text-paper border-[3px] border-paper shadow-brutal-sm'
      : 'bg-panel text-paper border-[3px] border-paper shadow-brutal-sm';

  return (
    <button
      type="button"
      disabled={disabled}
      {...focusProps}
      className={`tv-focusable font-tv-display uppercase tracking-wider px-4 py-2.5 text-left inline-flex items-center justify-center whitespace-nowrap ${resolvedVariant} ${
        disabled ? 'opacity-40 cursor-not-allowed' : ''
      } ${className}`}
    >
      {children}
    </button>
  );
};

interface ChannelLogoProps {
  channel: Channel;
  size?: 'sm' | 'md' | 'lg';
}

export const ChannelLogoBadge: React.FC<ChannelLogoProps> = ({ channel, size = 'md' }) => {
  const [imgFailed, setImgFailed] = useState(false);

  const initials = channel.name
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
      ? 'w-16 h-16 text-xl'
      : 'w-12 h-12 text-sm';

  const accentBar =
    channel.kind === 'movie'
      ? 'bg-coral'
      : channel.kind === 'series'
      ? 'bg-cyan'
      : 'bg-volt';

  return (
    <div
      className={`${sizeClass} shrink-0 bg-obsidian border-2 border-paper flex flex-col items-center justify-center relative overflow-hidden focus-badge-invert`}
    >
      <div className={`absolute top-0 left-0 right-0 h-1 ${accentBar}`} />
      {channel.logo && !imgFailed ? (
        <img
          src={channel.logo}
          alt={channel.name}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain p-1 grayscale contrast-125"
          loading="lazy"
        />
      ) : (
        <span className="font-tv-display font-black tracking-tighter leading-none">
          {initials}
        </span>
      )}
    </div>
  );
};
