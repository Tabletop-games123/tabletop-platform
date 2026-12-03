import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import type { DiceSides } from '@tabletop/shared';

const playedAnimationIds = new Set<string>();
const FRESH_ANIMATION_WINDOW_MS = 2500;

function shouldAnimateMessage(id: string, ts: number): boolean {
  if (playedAnimationIds.has(id)) {
    return false;
  }
  playedAnimationIds.add(id);
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return false;
  }
  return Math.abs(Date.now() - ts) < FRESH_ANIMATION_WINDOW_MS;
}

function DiceShape({ sides }: { sides: DiceSides }) {
  switch (sides) {
    case 4:
      return (
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <polygon points="18,4 33,30 3,30" />
        </svg>
      );
    case 6:
      return (
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <rect x="5" y="5" width="26" height="26" rx="6" />
        </svg>
      );
    case 8:
      return (
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <polygon points="18,3 33,18 18,33 3,18" />
        </svg>
      );
    case 10:
      return (
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <polygon points="18,2 31,12 25,24 18,34 11,24 5,12" />
          <path
            d="M18 2 V34 M5 12 L18 18 L31 12 M11 24 L18 18 L25 24"
            fill="none"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 12:
      return (
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <polygon points="18,3 32,13 27,31 9,31 4,13" />
        </svg>
      );
    case 20:
      return (
        <svg viewBox="0 0 36 36" aria-hidden="true">
          <polygon points="18,3 31,10.5 31,25.5 18,33 5,25.5 5,10.5" />
        </svg>
      );
  }
}

export function DiceRollView({
  id,
  ts,
  sides,
  results,
  total,
}: {
  id: string;
  ts: number;
  sides: DiceSides;
  results: readonly number[];
  total: number;
}) {
  const [rolling, setRolling] = useState(() => shouldAnimateMessage(id, ts));
  const [preview, setPreview] = useState<readonly number[]>(results);

  useEffect(() => {
    if (!rolling) {
      return undefined;
    }
    const interval = window.setInterval(() => {
      setPreview(results.map(() => Math.floor(Math.random() * sides) + 1));
    }, 55);
    const done = window.setTimeout(() => {
      window.clearInterval(interval);
      setPreview(results);
      setRolling(false);
    }, 520);
    return () => {
      window.clearInterval(interval);
      window.clearTimeout(done);
    };
  }, [rolling, results, sides]);

  const shown = rolling ? preview : results;
  const label = results.length > 1 ? `${results.length}×d${sides}` : `d${sides}`;

  return (
    <div className={`tt-chat__rng tt-chat__rng--dice${rolling ? ' is-rolling' : ''}`}>
      <div className="tt-chat__dice-list">
        {shown.map((value, index) => {
          const isCritMax = !rolling && sides === 20 && value === 20;
          const isCritMin = !rolling && sides === 20 && value === 1;
          return (
            <span
              key={index}
              className={`tt-chat__die${isCritMax ? ' is-crit-max' : ''}${isCritMin ? ' is-crit-min' : ''}`}
              style={{ '--die-index': index } as CSSProperties}
            >
              <DiceShape sides={sides} />
              <span className="tt-chat__die-value">{value}</span>
            </span>
          );
        })}
      </div>
      <div className="tt-chat__rng-meta">
        <span className="tt-chat__rng-badge">{label}</span>
        {results.length > 1 && !rolling && (
          <strong className="tt-chat__rng-total">= {total}</strong>
        )}
      </div>
    </div>
  );
}

export function CoinFlipView({
  id,
  ts,
  result,
}: {
  id: string;
  ts: number;
  result: 'heads' | 'tails';
}) {
  const [flipping, setFlipping] = useState(() => shouldAnimateMessage(id, ts));

  useEffect(() => {
    if (!flipping) {
      return undefined;
    }
    const done = window.setTimeout(() => {
      setFlipping(false);
    }, 760);
    return () => window.clearTimeout(done);
  }, [flipping]);

  const label = result === 'heads' ? 'Орёл' : 'Решка';

  return (
    <div className={`tt-chat__rng tt-chat__rng--coin${flipping ? ' is-flipping' : ''}`}>
      <span className={`tt-chat__coin${flipping ? ' is-flipping' : ''}`} aria-hidden="true">
        <span
          className={`tt-chat__coin-inner is-${result}`}
          style={{
            '--coin-angle': `${result === 'heads' ? 0 : 180}deg`,
            '--coin-spin-end': `${result === 'heads' ? 1080 : 900}deg`,
          } as CSSProperties}
        >
          <span className="tt-chat__coin-face tt-chat__coin-face--heads">
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="15.5" className="tt-chat__coin-ring" />
              <circle cx="18" cy="18" r="13" className="tt-chat__coin-inner-ring" />
              <path d="M9 15 L11.5 10.5 L15 14 L18 8.5 L21 14 L24.5 10.5 L27 15 L26 25 H10 Z" />
              <path d="M10 27 H26" />
            </svg>
          </span>
          <span className="tt-chat__coin-face tt-chat__coin-face--tails">
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="15.5" className="tt-chat__coin-ring" />
              <circle cx="18" cy="18" r="13" className="tt-chat__coin-inner-ring" />
              <path d="M18 7.5 L26 10.8 V18 C26 23 22 26 18 28 C14 26 10 23 10 18 V10.8 Z" />
              <text x="18" y="21.5" textAnchor="middle" fontSize="10" fontWeight="700">1</text>
            </svg>
          </span>
        </span>
      </span>
      <span className="tt-chat__coin-label">{flipping ? 'Бросок…' : label}</span>
    </div>
  );
}
