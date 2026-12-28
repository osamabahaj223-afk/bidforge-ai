'use client';

import React, { useRef } from 'react';
import { cx } from './cx';

export interface TabItem<K extends string> {
  key: K;
  label: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
}

function moveFocus<K extends string>(
  e: React.KeyboardEvent,
  keys: K[],
  current: K,
  onChange: (k: K) => void,
  refs: React.RefObject<Map<string, HTMLButtonElement>>
) {
  const idx = keys.indexOf(current);
  if (idx < 0) return;
  const rtl = typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
  const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
  let next = -1;
  if (e.key === forward || e.key === 'ArrowDown') next = (idx + 1) % keys.length;
  else if (e.key === backward || e.key === 'ArrowUp') next = (idx - 1 + keys.length) % keys.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = keys.length - 1;
  if (next < 0) return;
  e.preventDefault();
  const key = keys[next];
  if (key === undefined) return;
  onChange(key);
  refs.current?.get(key)?.focus();
}

/**
 * Accessible tab list (WAI-ARIA tabs pattern): roving tabindex and arrow-key navigation.
 * Pair each tab with <TabPanel idBase=… tabKey=…>.
 */
export function Tabs<K extends string>({
  idBase,
  label,
  items,
  value,
  onChange,
  className,
}: {
  idBase: string;
  label: string;
  items: Array<TabItem<K>>;
  value: K;
  onChange: (key: K) => void;
  className?: string;
}) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const keys = items.map((i) => i.key);
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cx('flex w-fit max-w-full gap-1 overflow-x-auto p-1 rounded-xl bg-surface-sunken border border-line', className)}
    >
      {items.map((item) => {
        const active = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              if (el) refs.current.set(item.key, el);
              else refs.current.delete(item.key);
            }}
            role="tab"
            type="button"
            id={`${idBase}-tab-${item.key}`}
            aria-selected={active}
            aria-controls={`${idBase}-panel-${item.key}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.key)}
            onKeyDown={(e) => moveFocus(e, keys, value, onChange, refs)}
            className={cx(
              'relative inline-flex items-center gap-2 h-9 px-3.5 text-sm font-medium whitespace-nowrap rounded-lg transition-[background-color,color,box-shadow] duration-150',
              active
                ? 'bg-surface-raised text-slate-950 shadow-card ring-1 ring-inset ring-line-strong [&_svg]:text-brand-700'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/70'
            )}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({
  idBase,
  tabKey,
  active,
  children,
  className,
}: {
  idBase: string;
  tabKey: string;
  active: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  if (!active) return null;
  return (
    <div
      role="tabpanel"
      id={`${idBase}-panel-${tabKey}`}
      aria-labelledby={`${idBase}-tab-${tabKey}`}
      tabIndex={0}
      className={cx('focus-visible:outline-offset-4', className)}
    >
      {children}
    </div>
  );
}

/** Two-to-four mutually exclusive options (radio-group semantics), e.g. Technical / Commercial. */
export function Segmented<K extends string>({
  label,
  options,
  value,
  onChange,
  size = 'md',
  className,
}: {
  label: string;
  options: Array<{ key: K; label: React.ReactNode; icon?: React.ReactNode }>;
  value: K;
  onChange: (key: K) => void;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const refs = useRef(new Map<string, HTMLButtonElement>());
  const keys = options.map((o) => o.key);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cx('inline-flex max-w-full overflow-x-auto p-1 rounded-xl bg-surface-sunken border border-line', className)}
    >
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <button
            key={opt.key}
            ref={(el) => {
              if (el) refs.current.set(opt.key, el);
              else refs.current.delete(opt.key);
            }}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(opt.key)}
            onKeyDown={(e) => moveFocus(e, keys, value, onChange, refs)}
            className={cx(
              'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-150',
              size === 'sm' ? 'h-7 px-2.5 text-[13px]' : 'h-8 px-3.5 text-sm',
              active ? 'bg-surface-raised text-slate-900 shadow-card ring-1 ring-inset ring-line-strong' : 'text-slate-600 hover:text-slate-900'
            )}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
