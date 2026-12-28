import React, { useState } from 'react';
import {
  CalendarBlank,
  FolderOpen,
  Kanban,
  UsersThree,
  Hammer,
  Wallet,
  GearSix,
  SignOut,
  List,
  X,
} from '@phosphor-icons/react';
import { User, UserRole } from '../types/index.ts';
import { Link } from '../router.tsx';
import { BrandMark } from './ui/BrandMark.tsx';
import { LanguageToggle } from './ui/LanguageToggle.tsx';
import { ThemeToggle } from './ui/ThemeToggle.tsx';
import { CurrencyToggle } from './ui/CurrencyToggle.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

export interface SidebarProps {
  currentPath: string;
  currentUser: User | null;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentPath,
  currentUser,
  onLogout,
}) => {
  const { t, dir } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const roleLabels: Record<UserRole, string> = {
    manager: t.roles.manager,
    architect: t.roles.architect,
    workshop_lead: t.roles.workshop_lead,
    finance: t.roles.finance,
    viewer: t.roles.viewer,
    client: t.roles.client,
  };

  const navItems = [
    {
      id: 'today',
      path: '/today',
      label: t.nav.today,
      icon: <CalendarBlank className="w-4 h-4 shrink-0" weight="regular" />,
      activeIcon: <CalendarBlank className="w-4 h-4 shrink-0" weight="fill" />,
      allowed: true,
    },
    {
      id: 'files',
      path: '/files',
      label: t.nav.files,
      icon: <FolderOpen className="w-4 h-4 shrink-0" weight="regular" />,
      activeIcon: <FolderOpen className="w-4 h-4 shrink-0" weight="fill" />,
      allowed: true,
    },
    {
      id: 'projects-management',
      path: '/projects-management',
      label: t.nav.projectsManagement,
      icon: <Kanban className="w-4 h-4 shrink-0" weight="regular" />,
      activeIcon: <Kanban className="w-4 h-4 shrink-0" weight="fill" />,
      allowed:
        currentUser?.role === 'manager' ||
        currentUser?.role === 'architect' ||
        currentUser?.role === 'workshop_lead' ||
        currentUser?.role === 'finance',
    },
    {
      id: 'clients',
      path: '/clients',
      label: t.nav.clients,
      icon: <UsersThree className="w-4 h-4 shrink-0" weight="regular" />,
      activeIcon: <UsersThree className="w-4 h-4 shrink-0" weight="fill" />,
      allowed: true,
    },
    {
      id: 'contractors',
      path: '/contractors',
      label: t.nav.contractors,
      icon: <Hammer className="w-4 h-4 shrink-0" weight="regular" />,
      activeIcon: <Hammer className="w-4 h-4 shrink-0" weight="fill" />,
      allowed:
        currentUser?.role === 'manager' ||
        currentUser?.role === 'workshop_lead' ||
        currentUser?.role === 'finance',
    },
    {
      id: 'treasury',
      path: '/treasury',
      label: t.nav.treasury,
      icon: <Wallet className="w-4 h-4 shrink-0" weight="regular" />,
      activeIcon: <Wallet className="w-4 h-4 shrink-0" weight="fill" />,
      allowed: currentUser?.role === 'manager' || currentUser?.role === 'finance',
    },
    {
      id: 'settings',
      path: '/settings',
      label: t.nav.settings,
      icon: <GearSix className="w-4 h-4 shrink-0" weight="regular" />,
      activeIcon: <GearSix className="w-4 h-4 shrink-0" weight="fill" />,
      allowed: currentUser?.role !== 'client',
    },
  ].filter((item) => item.allowed);

  const isActive = (itemPath: string) => {
    if (itemPath === '/today') {
      return currentPath === '/today' || currentPath === '/';
    }
    return currentPath.startsWith(itemPath);
  };

  // Groups follow the redesign; a group with no permitted item is hidden.
  const navGroups = [
    { label: t.nav.groupDaily, ids: ['today', 'files', 'projects-management'] },
    { label: t.nav.groupPartners, ids: ['clients', 'contractors', 'treasury'] },
    { label: t.nav.groupSystem, ids: ['settings'] },
  ]
    .map((g) => ({ label: g.label, items: navItems.filter((i) => g.ids.includes(i.id)) }))
    .filter((g) => g.items.length > 0);

  const primaryItems = navItems.slice(0, 4);
  const moreItems = navItems.slice(4);

  React.useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  return (
    <>
      {/* Mobile: compact top bar (brand only) */}
      <header
        className="md:hidden print:hidden sticky top-0 z-[var(--z-nav)] bg-[var(--surface)]/95 backdrop-blur-sm border-b border-[var(--line)]"
        dir={dir}
      >
        <div className="px-3 py-2 flex items-center gap-2.5 min-w-0">
          <BrandMark size="sm" variant="soft" />
          <div className="min-w-0">
            <span className="text-sm font-bold text-[var(--ink)] block truncate leading-tight">
              {t.brand.name}
            </span>
            {currentUser && (
              <span className="text-xs text-[var(--mute)] block truncate leading-tight">
                {roleLabels[currentUser.role] || currentUser.role}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Mobile: one navigation system — bottom tab bar + "More" sheet */}
      {mobileMenuOpen && (
        <div
          className="md:hidden print:hidden fixed inset-0 z-[var(--z-nav)] bg-black/40"
          aria-hidden="true"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}
      {mobileMenuOpen && (
        <div
          id="mobile-nav-panel"
          role="dialog"
          aria-label={t.nav.more}
          dir={dir}
          className="md:hidden print:hidden fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-[var(--z-nav)] max-h-[70dvh] overflow-y-auto rounded-t-2xl border border-b-0 border-[var(--line)] bg-[var(--surface)] px-4 py-4 space-y-4 shadow-xl"
        >
          {moreItems.length > 0 && (
            <div className="grid grid-cols-1 gap-1.5">
              {moreItems.map((item) => {
                const active = isActive(item.path);
                return (
                  <Link
                    key={item.id}
                    to={item.path}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`min-h-[44px] px-3 rounded-lg text-sm font-semibold flex items-center gap-2.5 ${
                      active
                        ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                        : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    {active ? item.activeIcon : item.icon}
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
            <LanguageToggle />
            <ThemeToggle />
            <CurrencyToggle compact />
          </div>

          {currentUser && (
            <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] min-w-0">
              <p className="text-sm font-bold text-[var(--ink)] truncate">{currentUser.displayName}</p>
              <p className="text-xs text-[var(--mute)] mt-0.5">
                {roleLabels[currentUser.role] || currentUser.role}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onLogout();
            }}
            className="w-full min-h-[44px] px-3 py-2 flex items-center justify-center gap-2 rounded-lg text-sm font-semibold text-[var(--bad)] bg-[var(--bad-bg)] border border-[var(--bad-line)] transition-colors cursor-pointer"
          >
            <SignOut className="w-4 h-4 shrink-0 ltr:rotate-180" weight="regular" />
            <span>{t.nav.logout}</span>
          </button>
        </div>
      )}

      <nav
        aria-label={t.nav.quickNav}
        dir={dir}
        className="ap-tabbar md:hidden print:hidden fixed bottom-0 inset-x-0 z-[var(--z-nav)] bg-[var(--surface)] border-t border-[var(--line)] pb-[env(safe-area-inset-bottom,0px)]"
      >
        <div className="flex items-stretch">
          {primaryItems.map((item) => {
            const active = isActive(item.path);
            return (
              <Link
                key={item.id}
                to={item.path}
                aria-current={active ? 'page' : undefined}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex-1 min-h-[60px] min-w-0 px-1 flex flex-col items-center justify-center gap-0.5 text-xs font-semibold ${
                  active ? 'text-[var(--brand-text)]' : 'text-[var(--mute)]'
                }`}
              >
                {active ? item.activeIcon : item.icon}
                <span className="max-w-full text-center leading-tight line-clamp-2">{item.id.startsWith('projects') && item.label.includes('المشاريع') ? 'المشاريع' : item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-panel"
            aria-label={mobileMenuOpen ? t.nav.closeMenu : t.nav.openMenu}
            className={`flex-1 min-h-[60px] min-w-0 px-1 flex flex-col items-center justify-center gap-0.5 text-xs font-semibold cursor-pointer ${
              mobileMenuOpen || moreItems.some((i) => isActive(i.path))
                ? 'text-[var(--brand-text)]'
                : 'text-[var(--mute)]'
            }`}
          >
            {mobileMenuOpen ? <X className="w-4 h-4 shrink-0" weight="regular" /> : <List className="w-4 h-4 shrink-0" weight="regular" />}
            <span>{t.nav.more}</span>
          </button>
        </div>
      </nav>

      {/* Desktop Fixed Sidebar */}
      <aside className="app-aside hidden md:flex print:hidden flex-col justify-between fixed top-0 start-0 bottom-0 w-60 z-[var(--z-nav)] select-none bg-[var(--surface)] border-e border-[var(--line)]">
        <div>
          <div className="h-16 px-4 flex items-center gap-3 border-b border-[var(--line)]">
            <BrandMark size="md" variant="soft" />
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-bold text-[var(--ink)] truncate tracking-tight">
                {t.brand.name}
              </span>
              <span className="text-xs text-[var(--mute)] truncate">
                {t.brand.subtitle}
              </span>
            </div>
          </div>

          <nav className="p-3 space-y-4" aria-label={t.nav.mainNav}>
            {navGroups.map((group) => (
              <div key={group.label} role="group" aria-label={group.label} className="space-y-1">
                <p className="px-3 pb-1 text-xs font-semibold text-[var(--mute)]">{group.label}</p>
                {group.items.map((item) => {
              const active = isActive(item.path);
              return (
                <Link
                  key={item.id}
                  to={item.path}
                  aria-current={active ? 'page' : undefined}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-semibold transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    active
                      ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                      : 'text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <span className={active ? 'text-[var(--brand-text)]' : 'text-[var(--mute)]'}>
                    {active ? item.activeIcon : item.icon}
                  </span>
                  <span>{item.label}</span>
                </Link>
              );
                })}
              </div>
            ))}
          </nav>
        </div>

        <div className="p-3.5 border-t border-[var(--line)] bg-[var(--surface)] space-y-3">
          {currentUser && (
            <div className="px-2.5 py-2 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
              <p className="text-sm font-bold text-[var(--ink)] truncate">
                {currentUser.displayName}
              </p>
              <p className="text-xs text-[var(--mute)] mt-0.5">
                {roleLabels[currentUser.role] || currentUser.role}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="w-full min-h-[38px] px-3 py-2 flex items-center justify-center gap-2 rounded-lg text-xs font-semibold text-[var(--mute)] hover:text-[var(--bad)] hover:bg-[var(--bad-bg)] hover:border-[var(--bad-line)] border border-[var(--line)] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
          >
            <SignOut className="w-4 h-4 shrink-0 ltr:rotate-180" weight="regular" />
            <span>{t.nav.logout}</span>
          </button>
        </div>
      </aside>
    </>
  );
};
