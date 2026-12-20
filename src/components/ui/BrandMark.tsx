import React from 'react';
import { cx } from './cx';

/**
 * BidForge mark: an eight-point star (two squares turned 45 degrees to each other, the khatam of
 * Najdi doors and seals) holding the B monogram. Decorative by default; pass `title` when it stands alone.
 */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cx('shrink-0', className ?? 'w-8 h-8')}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect x="5" y="5" width="22" height="22" rx="3" className="fill-accent" />
      <rect x="5" y="5" width="22" height="22" rx="3" className="fill-accent" transform="rotate(45 16 16)" />
      <rect
        x="7.2"
        y="7.2"
        width="17.6"
        height="17.6"
        rx="2"
        fill="none"
        className="stroke-on-accent"
        strokeOpacity="0.28"
        strokeWidth="0.8"
        transform="rotate(45 16 16)"
      />
      <path
        className="fill-on-accent"
        fillRule="evenodd"
        d="M11.6 9.6h5.6a3.6 3.6 0 0 1 2.5 6.2 3.9 3.9 0 0 1-2 7.2h-6.1V9.6Zm2.6 2.3v2.9h2.9a1.45 1.45 0 0 0 0-2.9h-2.9Zm0 5.1v3.5h3.4a1.75 1.75 0 0 0 0-3.5h-3.4Z"
      />
    </svg>
  );
}
