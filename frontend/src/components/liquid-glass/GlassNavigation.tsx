import { Menu, X } from 'lucide-react';
import * as React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@/lib/cn';
import { GlassSurface } from './GlassSurface';
import {
  LiquidGlassSelectionIndicator,
  type SelectionItemRect,
} from './LiquidGlassSelectionIndicator';

export interface GlassNavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  primaryMobile?: boolean;
}

/**
 * Desktop sidebar navigation with pointer-tracking Liquid Glass selection lens.
 * Supports click, keyboard, and vertical press-and-drag across items.
 */
export function DesktopGlassNav({ items }: { items: GlassNavItem[] }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const navRef = React.useRef<HTMLElement | null>(null);
  const linkRefs = React.useRef<Record<string, HTMLAnchorElement | null>>({});
  const [rects, setRects] = React.useState<SelectionItemRect[]>([]);
  const [previewKey, setPreviewKey] = React.useState<string | null>(null);

  const activePath = React.useMemo(() => {
    const match = items.find((i) => (i.to === '/' ? pathname === '/' : pathname.startsWith(i.to)));
    return match?.to ?? null;
  }, [items, pathname]);

  const measureAll = React.useCallback(() => {
    const next: SelectionItemRect[] = [];
    for (const item of items) {
      const el = linkRefs.current[item.to];
      if (el) {
        next.push({
          key: item.to,
          start: el.offsetTop,
          size: el.offsetHeight,
        });
      }
    }
    setRects(next);
  }, [items]);

  React.useLayoutEffect(() => {
    measureAll();
  }, [measureAll, pathname]);

  React.useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !navRef.current) return;
    const ro = new ResizeObserver(() => measureAll());
    ro.observe(navRef.current);
    return () => ro.disconnect();
  }, [measureAll]);

  const effectiveKey = previewKey ?? activePath;

  return (
    <nav ref={navRef} className="relative flex-1 px-3 py-4">
      <LiquidGlassSelectionIndicator
        orientation="vertical"
        activeKey={activePath}
        items={rects}
        containerRef={navRef}
        onPreviewChange={setPreviewKey}
        onCommitSelect={(key) => navigate(key)}
      >
        <div className="space-y-1">
          {items.map((item) => {
            const Icon = item.icon;
            const isHighlighted = effectiveKey === item.to;
            return (
              <NavLink
                key={item.to}
                ref={(el) => {
                  linkRefs.current[item.to] = el;
                }}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'relative z-10 flex min-h-[44px] items-center gap-3 rounded-[14px] px-3 py-2 text-[15px] transition-colors',
                    isActive || isHighlighted
                      ? 'font-semibold text-[var(--text-primary)]'
                      : 'font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
                  )
                }
              >
                <Icon
                  className={cn(
                    'h-[18px] w-[18px] shrink-0 transition-colors',
                    isHighlighted ? 'text-[var(--brand-primary)]' : 'text-current',
                  )}
                  aria-hidden={true}
                />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </LiquidGlassSelectionIndicator>
    </nav>
  );
}

/**
 * Mobile floating Liquid Glass capsule tab bar with horizontal pointer-tracking glass lens.
 */
export function MobileGlassTabBar({
  items,
  mobileMenuOpen,
  onToggleMenu,
  onSelectTab,
}: {
  items: GlassNavItem[];
  mobileMenuOpen: boolean;
  onToggleMenu: () => void;
  onSelectTab: () => void;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const primaryItems = React.useMemo(() => items.filter((i) => i.primaryMobile), [items]);
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const itemRefs = React.useRef<Record<string, HTMLElement | null>>({});
  const [rects, setRects] = React.useState<SelectionItemRect[]>([]);
  const [previewKey, setPreviewKey] = React.useState<string | null>(null);

  const activeKey = React.useMemo(() => {
    if (mobileMenuOpen) return '__more__';
    const match = primaryItems.find((i) =>
      i.to === '/' ? pathname === '/' : pathname.startsWith(i.to),
    );
    return match?.to ?? '__more__';
  }, [mobileMenuOpen, primaryItems, pathname]);

  const measureAll = React.useCallback(() => {
    const next: SelectionItemRect[] = [];
    for (const item of primaryItems) {
      const el = itemRefs.current[item.to];
      if (el) {
        next.push({
          key: item.to,
          start: el.offsetLeft,
          size: el.offsetWidth,
        });
      }
    }
    const moreEl = itemRefs.current.__more__;
    if (moreEl) {
      next.push({
        key: '__more__',
        start: moreEl.offsetLeft,
        size: moreEl.offsetWidth,
      });
    }
    setRects(next);
  }, [primaryItems]);

  React.useLayoutEffect(() => {
    measureAll();
  }, [measureAll, pathname, mobileMenuOpen]);

  React.useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !gridRef.current) return;
    const ro = new ResizeObserver(() => measureAll());
    ro.observe(gridRef.current);
    return () => ro.disconnect();
  }, [measureAll]);

  const handleCommit = React.useCallback(
    (key: string) => {
      if (key === '__more__') {
        onToggleMenu();
      } else {
        onSelectTab();
        navigate(key);
      }
    },
    [navigate, onSelectTab, onToggleMenu],
  );

  const effectiveKey = previewKey ?? activeKey;

  return (
    <nav
      aria-label="Điều hướng di động"
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-2 pb-safe lg:hidden pointer-events-none"
    >
      <GlassSurface
        variant="regular"
        intensity="enhanced"
        shape="capsule"
        optical
        className="pointer-events-auto mx-auto max-w-md p-1.5"
      >
        <LiquidGlassSelectionIndicator
          orientation="horizontal"
          activeKey={activeKey}
          items={rects}
          containerRef={gridRef}
          onPreviewChange={setPreviewKey}
          onCommitSelect={handleCommit}
        >
          <div ref={gridRef} className="relative grid grid-cols-5 items-center">
            {primaryItems.map((item) => {
              const Icon = item.icon;
              const isHighlighted = effectiveKey === item.to;
              return (
                <NavLink
                  key={item.to}
                  ref={(el) => {
                    itemRefs.current[item.to] = el;
                  }}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={onSelectTab}
                  className={({ isActive }) =>
                    cn(
                      'relative z-10 flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-[11px] transition-colors',
                      (isActive && !mobileMenuOpen) || isHighlighted
                        ? 'font-semibold text-[var(--brand-primary)]'
                        : 'font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]',
                    )
                  }
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden={true} />
                  <span className="truncate max-w-full">{item.label}</span>
                </NavLink>
              );
            })}

            <button
              ref={(el) => {
                itemRefs.current.__more__ = el;
              }}
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-label="Mở menu thêm"
              onClick={onToggleMenu}
              className={cn(
                'relative z-10 flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 text-[11px] cursor-pointer transition-colors',
                mobileMenuOpen || effectiveKey === '__more__'
                  ? 'font-semibold text-[var(--brand-primary)]'
                  : 'font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]',
              )}
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5 shrink-0" aria-hidden={true} />
              ) : (
                <Menu className="h-5 w-5 shrink-0" aria-hidden={true} />
              )}
              <span>Thêm</span>
            </button>
          </div>
        </LiquidGlassSelectionIndicator>
      </GlassSurface>
    </nav>
  );
}
