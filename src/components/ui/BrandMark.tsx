import React from 'react';
import { cx } from './cx';

/** BidForge monogram. Decorative by default; pass `title` when it stands alone. */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cx('shrink-0', className ?? 'w-7 h-7')}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <linearGradient id="bf-mark" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--color-accent)" />
          <stop offset="1" stopColor="var(--color-accent-2)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#bf-mark)" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="8.5" fill="none" stroke="#ffffff" strokeOpacity="0.25" />
      <path
        className="fill-on-accent"
        fillRule="evenodd"
        d="M10 7.5h7.6a4.6 4.6 0 0 1 3.2 7.9A5 5 0 0 1 18.2 24.5H10v-17Zm3.4 3v3.7h3.8a1.85 1.85 0 0 0 0-3.7h-3.8Zm0 6.6v4.4h4.5a2.2 2.2 0 0 0 0-4.4h-4.5Z"
      />
    </svg>
  );
}
