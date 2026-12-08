import {
  Activity,
  Bell,
  CalendarClock,
  Fish,
  LayoutDashboard,
  LogOut,
  Settings,
  Wifi,
  WifiOff,
} from 'lucide-react';
import * as React from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppRuntime } from '@/app/providers/app-runtime-context';
import { useAuth } from '@/app/providers/auth-context';
import { useSelectedTank } from '@/app/providers/selected-tank-context';
import { IslandActivityIcon } from '@/components/dynamic-island/CompactIsland';
import { DynamicIsland } from '@/components/dynamic-island/DynamicIsland';
import { DynamicIslandProvider } from '@/components/dynamic-island/DynamicIslandProvider';
import { MockModeBanner } from '@/components/feedback/ConnectionBanner';
import {
  DesktopGlassNav,
  MobileGlassTabBar,
  type GlassNavItem,
} from '@/components/liquid-glass/GlassNavigation';
import { GlassPopover } from '@/components/liquid-glass/GlassPopover';
import { GlassToolbar } from '@/components/liquid-glass/GlassToolbar';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { useLatestTelemetry } from '@/hooks/useAquariumQueries';
import { useDynamicIsland } from '@/hooks/useDynamicIsland';
import { useScrollToolbarState } from '@/hooks/useScrollToolbarState';
import { cn } from '@/lib/cn';

const NAV_ITEMS: GlassNavItem[] = [
  { to: '/', label: 'Tổng quan', icon: LayoutDashboard, primaryMobile: true },
  { to: '/monitoring', label: 'Giám sát', icon: Activity, primaryMobile: true },
  { to: '/feeding', label: 'Cho cá ăn', icon: Fish, primaryMobile: true },
  { to: '/schedules', label: 'Lịch cho ăn', icon: CalendarClock, primaryMobile: true },
  { to: '/alerts', label: 'Cảnh báo', icon: Bell, primaryMobile: false },
  { to: '/settings', label: 'Cài đặt', icon: Settings, primaryMobile: false },
];

function BrandMark() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="text-[var(--brand-primary)] shrink-0"
    >
      <path
        d="M12 2.5C12 2.5 5.5 10.2 5.5 14.5C5.5 18.09 8.41 21 12 21C15.59 21 18.5 18.09 18.5 14.5C18.5 10.2 12 2.5 12 2.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 14.8C9.6 14.1 10.8 14.1 12 14.8C13.2 15.5 14.4 15.5 15.5 14.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function AppShellInner() {
  const { config } = useAppRuntime();
  const { user, logout } = useAuth();
  const { selectedTankId, setSelectedTankId, availableTanks } = useSelectedTank();
  const { data: latest, isLoading: latestLoading } = useLatestTelemetry(selectedTankId);
  const { primary, isExpanded: isIslandExpanded, expand: expandIsland } = useDynamicIsland();
  const { presentation: toolbarPresentation, isCollapsed: isToolbarCollapsed } =
    useScrollToolbarState();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  const collapsedSummaryText = React.useMemo(() => {
    if (!primary) return 'Đang kết nối...';
    if (primary.kind === 'schedule' && primary.metricText && !primary.title.includes(primary.metricText)) {
      return `${primary.title} ${primary.metricText}`;
    }
    if (primary.metricText && primary.priority >= 60) {
      return `${primary.title} · ${primary.metricText}`;
    }
    return primary.title;
  }, [primary]);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {config.mode === 'mock' && <MockModeBanner />}

      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Điều hướng chính"
          className="hidden lg:flex lg:w-[240px] lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--border-default)] lg:bg-[var(--bg-surface)]"
        >
          <div className="flex h-16 items-center gap-2.5 border-b border-[var(--border-default)] px-5">
            <BrandMark />
            <span className="font-heading text-base font-bold tracking-tight text-[var(--text-primary)]">
              Elevated
            </span>
          </div>

          <DesktopGlassNav items={NAV_ITEMS} />

          <div className="border-t border-[var(--border-default)] p-4">
            <div className="mb-3 truncate text-xs text-[var(--text-muted)]" title={user?.email ?? ''}>
              {user?.email ?? 'Chưa đăng nhập'}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-[15px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Đăng xuất</span>
            </button>
          </div>
        </aside>

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Scroll-Adaptive Liquid Glass Toolbar -> Dynamic Island */}
          <GlassToolbar
            toolbarPresentation={toolbarPresentation}
            isIslandExpanded={isIslandExpanded}
            left={
              <div className="flex items-center gap-2.5">
                <div className="flex items-center gap-2 lg:hidden">
                  <BrandMark />
                  <span className="hidden min-[360px]:inline font-heading text-sm font-bold text-[var(--text-primary)]">
                    Elevated
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="tank-selector" className="sr-only">
                    Chọn bể cá
                  </label>
                  {availableTanks.length > 1 ? (
                    <select
                      id="tank-selector"
                      value={selectedTankId}
                      onChange={(e) => setSelectedTankId(e.target.value)}
                      className="min-h-[36px] rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-measurement text-xs font-medium text-[var(--text-primary)]"
                    >
                      {availableTanks.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1 font-measurement text-xs font-medium text-[var(--text-primary)]">
                      {selectedTankId}
                    </span>
                  )}
                </div>
              </div>
            }
            center={<DynamicIsland />}
            right={
              <div className="flex items-center gap-3">
                {config.mode === 'emulator' && (
                  <StatusBadge tone="neutral" label="Emulator" className="hidden sm:inline-flex" />
                )}

                {latestLoading ? (
                  <span className="text-xs text-[var(--text-muted)]">Đang kiểm tra ESP32...</span>
                ) : latest?.device_online ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-healthy)] whitespace-nowrap">
                    <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      <span className="hidden min-[360px]:inline">ESP32 </span>Trực tuyến
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-offline)] whitespace-nowrap">
                    <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      <span className="hidden min-[360px]:inline">ESP32 </span>Ngoại tuyến
                    </span>
                  </span>
                )}
              </div>
            }
            collapsedContent={
              <button
                type="button"
                onClick={expandIsland}
                data-testid="collapsed-toolbar-island"
                aria-label={`Dynamic Island: ${selectedTankId}, ${collapsedSummaryText}. Nhấn để mở rộng.`}
                className="flex h-full w-full items-center justify-between gap-2.5 px-4 text-[13px] font-medium text-[var(--island-text)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 shrink-0">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'h-2 w-2 rounded-full',
                      latest?.device_online ? 'bg-[#30d158]' : 'bg-[#ff453a]',
                    )}
                  />
                  <span className="font-measurement font-semibold">{selectedTankId}</span>
                </span>
                <span className="h-3.5 w-px bg-white/20 shrink-0" aria-hidden="true" />
                <span className="flex min-w-0 items-center gap-1.5 truncate">
                  <IslandActivityIcon activity={primary} className="h-3.5 w-3.5" />
                  <span className="truncate">{collapsedSummaryText}</span>
                </span>
              </button>
            }
          />

          {/* Mobile Safe-Area Dynamic Island Strip (< md, only when toolbar is expanded) */}
          {!isToolbarCollapsed && (
            <div
              className="flex justify-center px-3 pt-1.5 md:hidden"
              style={{ paddingTop: 'max(0.375rem, env(safe-area-inset-top, 0px))' }}
            >
              <DynamicIsland />
            </div>
          )}

          {/* Page Content (shell & Dynamic Island stay mounted across route transitions) */}
          <main
            key={pathname}
            className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-5 pb-28 lg:px-8 lg:py-7 lg:pb-10"
          >
            <Outlet />
          </main>
        </div>
      </div>

      {/* Mobile Floating Liquid Glass Tab Bar */}
      <MobileGlassTabBar
        items={NAV_ITEMS}
        mobileMenuOpen={mobileMenuOpen}
        onToggleMenu={() => setMobileMenuOpen((v) => !v)}
        onSelectTab={() => setMobileMenuOpen(false)}
      />

      {/* Mobile Secondary Menu Glass Popover */}
      <GlassPopover
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        ariaLabel="Menu phụ"
        className="fixed inset-x-3 bottom-[76px] lg:hidden"
      >
        <div className="space-y-1">
          {NAV_ITEMS.filter((i) => !i.primaryMobile).map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-[44px] items-center gap-3 rounded-xl px-3 py-2 text-[15px] font-medium',
                    isActive
                      ? 'bg-[var(--bg-subtle)] font-semibold text-[var(--brand-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]',
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
          <div className="my-2 border-t border-[var(--border-default)]" />
          <div className="px-3 py-1 text-xs text-[var(--text-muted)]">
            {user?.email ?? 'Chưa đăng nhập'}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-[15px] font-medium text-[var(--status-critical)] hover:bg-rose-500/10 cursor-pointer"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </GlassPopover>
    </div>
  );
}

export function AppShell() {
  return (
    <DynamicIslandProvider>
      <AppShellInner />
    </DynamicIslandProvider>
  );
}
