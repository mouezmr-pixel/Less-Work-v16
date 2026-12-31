import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  EnvelopeSimple,
  UserCheck,
  AddressBook,
  Buildings,
  LockKey,
  Database,
  ShieldCheck,
  PlugsConnected,
  UserCircle,
  ChartLineUp,
  ListNumbers,
} from '@phosphor-icons/react';
import { Settings, User, AuditLogRecord } from '../types/index.ts';
import { PageHead } from './ui/PageHead.tsx';
import { Tag } from './ui/Tag.tsx';
import { Num } from './ui/Format.tsx';
import { navigate } from '../router.tsx';
import { UsersListTab } from './settings/UsersListTab.tsx';
import { InvitationsTab } from './settings/InvitationsTab.tsx';
import { AccessRequestsTab } from './settings/AccessRequestsTab.tsx';
import { ClientUsersListSection } from './settings/ClientUsersListSection.tsx';
import { AuthOptionsTab } from './settings/AuthOptionsTab.tsx';
import { PricingSection } from './settings/PricingSection.tsx';
import { WorkshopChaptersSection } from './settings/WorkshopChaptersSection.tsx';
import { McpTab } from './settings/McpTab.tsx';
import { AuditLogTab } from './settings/AuditLogTab.tsx';
import { MyAccountTab } from './settings/MyAccountTab.tsx';
import { StorageAndBackupsTab } from './settings/StorageAndBackupsTab.tsx';
import { MarketingView } from './MarketingView.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

interface SettingsAndUsersViewProps {
  settings: Settings;
  users: User[];
  currentUser: User | null;
  auditLogs?: AuditLogRecord[];
  isLoadingAudit?: boolean;
  initialTab?: string;
  onRefreshSettings: () => void;
  onRefreshUsers: () => void;
  onRefreshAudit?: () => void;
  onResetSeed?: () => void;
  onClearDemo?: () => void;
  onOpenClient?: (id: string) => void;
  onOpenFile?: (id: string) => void;
}

interface NavCategory {
  title: string;
  items: {
    id: string;
    label: string;
    count?: number;
    icon: React.ReactNode;
  }[];
}

export const SettingsAndUsersView: React.FC<SettingsAndUsersViewProps> = ({
  settings,
  users,
  currentUser,
  auditLogs = [],
  isLoadingAudit = false,
  initialTab,
  onRefreshSettings,
  onRefreshUsers,
  onRefreshAudit,
  onResetSeed,
  onClearDemo,
  onOpenClient,
  onOpenFile,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const isManager = currentUser?.role === 'manager';
  const staffUsers = users.filter((u) => u.role !== 'client');
  const clientUsers = users.filter((u) => u.role === 'client');

  const validManagerTabs = [
    'staff',
    'invitations',
    'requests',
    'client_users',
    'pricing',
    'chapters',
    'marketing',
    'auth_options',
    'storage',
    'audit',
    'mcp',
    'my_account',
  ];

  const validStaffTabs = ['marketing', 'mcp', 'my_account'];

  const resolveTab = (requested?: string): string => {
    if (!isManager) {
      if (requested && validStaffTabs.includes(requested)) return requested;
      return 'my_account';
    }
    if (requested && validManagerTabs.includes(requested)) return requested;
    return 'staff';
  };

  const [activeTab, setActiveTab] = useState<string>(() => resolveTab(initialTab));
  const auditRefreshRef = useRef(onRefreshAudit);
  auditRefreshRef.current = onRefreshAudit;
  const prevTabRef = useRef<string | null>(null);

  useEffect(() => {
    setActiveTab(resolveTab(initialTab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab, isManager]);

  const selectedTab = resolveTab(activeTab);

  // Auto-load audit logs whenever manager switches into or opens the audit tab
  useEffect(() => {
    if (isManager && selectedTab === 'audit' && prevTabRef.current !== 'audit') {
      auditRefreshRef.current?.();
    }
    prevTabRef.current = selectedTab;
  }, [isManager, selectedTab]);

  const handleSelectTab = (tabId: string) => {
    setActiveTab(tabId);
    if (tabId === 'staff') {
      navigate('/settings');
    } else if (tabId === 'audit') {
      navigate('/settings/audit');
    } else {
      navigate(`/settings/${tabId}`);
    }
  };

  const categories: NavCategory[] = isManager
    ? [
        {
          title: isFr ? 'Équipe & Accès' : 'الفريق والوصول',
          items: [
            {
              id: 'staff',
              label: t.settings.tabUsers,
              count: staffUsers.length,
              icon: <Users className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'invitations',
              label: t.settings.tabInvitations,
              icon: <EnvelopeSimple className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'requests',
              label: t.settings.tabRequests,
              icon: <UserCheck className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'client_users',
              label: t.settings.clientAccountsTitle,
              count: clientUsers.length,
              icon: <AddressBook className="w-4 h-4 shrink-0" />,
            },
          ],
        },
        {
          title: isFr ? 'Cabinet & Prestations' : 'المكتب والخدمات',
          items: [
            {
              id: 'pricing',
              label: t.settings.tabPricing,
              icon: <Buildings className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'chapters',
              label: t.settings.tabChapters,
              icon: <ListNumbers className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'marketing',
              label: t.settings.tabMarketing,
              icon: <ChartLineUp className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'auth_options',
              label: t.settings.tabAuth,
              icon: <LockKey className="w-4 h-4 shrink-0" />,
            },
          ],
        },
        {
          title: isFr ? 'Système & Sécurité' : 'النظام والأمان',
          items: [
            {
              id: 'storage',
              label: t.settings.tabStorage,
              icon: <Database className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'mcp',
              label: isFr ? 'Connexion IA (MCP)' : 'ربط الذكاء الاصطناعي',
              icon: <PlugsConnected className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'audit',
              label: t.settings.tabAudit,
              icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
            },
          ],
        },
        {
          title: isFr ? 'Profil personnel' : 'الحساب الشخصي',
          items: [
            {
              id: 'my_account',
              label: t.settings.tabMyAccount,
              icon: <UserCircle className="w-4 h-4 shrink-0" />,
            },
          ],
        },
      ]
    : [
        {
          title: isFr ? 'Cabinet & Marketing' : 'المكتب والتسويق',
          items: [
            {
              id: 'mcp',
              label: isFr ? 'Connexion IA (MCP)' : 'ربط الذكاء الاصطناعي',
              icon: <PlugsConnected className="w-4 h-4 shrink-0" />,
            },
            {
              id: 'marketing',
              label: t.settings.tabMarketing,
              icon: <ChartLineUp className="w-4 h-4 shrink-0" />,
            },
          ],
        },
        {
          title: isFr ? 'Profil personnel' : 'الحساب الشخصي',
          items: [
            {
              id: 'my_account',
              label: t.settings.tabMyAccount,
              icon: <UserCircle className="w-4 h-4 shrink-0" />,
            },
          ],
        },
      ];

  const allItems = categories.flatMap((c) => c.items);
  const showNavRail = allItems.length > 1;

  return (
    <div className="space-y-6 text-start" dir={dir}>
      <PageHead
        title={t.settings.title}
        meta={isManager ? t.settings.meta : t.settings.myAccountTitle}
      />

      {/* Mobile horizontal tab bar */}
      {showNavRail && (
        <nav
          aria-label={t.settings.title}
          className="ap-set-mobile lg:hidden flex items-center gap-1.5 overflow-x-auto pb-2 border-b border-[var(--line)]"
        >
          {allItems.map((item) => {
            const isActive = item.id === selectedTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap border transition-colors cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/30'
                    : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {typeof item.count === 'number' && (
                  <Tag variant={isActive ? 'info' : 'neutral'}>
                    <Num value={item.count} />
                  </Tag>
                )}
              </button>
            );
          })}
        </nav>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop categorized navigation rail */}
        {showNavRail && (
          <aside className="hidden lg:block lg:col-span-3 sticky top-6">
            <nav
              aria-label={t.settings.title}
              className="ap-set-nav bg-[var(--surface)] border border-[var(--line)] rounded-xl p-3 space-y-5"
            >
              <div className="ap-profile hidden items-center gap-3">
                <span className="ap-avatar" aria-hidden="true">{currentUser?.displayName?.charAt(0)}</span>
                <span className="font-semibold truncate">{currentUser?.displayName}</span>
              </div>
              {categories.map((cat) => (
                <div key={cat.title} className="space-y-1.5">
                  <div className="px-2.5 text-xs font-bold text-[var(--mute)]">
                    {cat.title}
                  </div>
                  <div className="space-y-0.5">
                    {cat.items.map((item) => {
                      const isActive = item.id === selectedTab;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-id={item.id}
                          onClick={() => handleSelectTab(item.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`w-full min-h-[38px] px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 transition-colors cursor-pointer text-start ${
                            isActive
                              ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                              : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={
                                isActive ? 'text-[var(--brand-text)]' : 'text-[var(--mute)]'
                              }
                            >
                              {item.icon}
                            </span>
                            <span className="truncate">{item.label}</span>
                          </span>
                          {typeof item.count === 'number' && (
                            <Tag variant={isActive ? 'info' : 'neutral'}>
                              <Num value={item.count} />
                            </Tag>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </aside>
        )}

        {/* Active settings section panel */}
        <section className={showNavRail ? 'lg:col-span-9 min-w-0' : 'lg:col-span-12 min-w-0'}>
          {selectedTab === 'staff' && (
            <UsersListTab
              users={users}
              currentUser={currentUser}
              onRefreshUsers={onRefreshUsers}
            />
          )}

          {selectedTab === 'invitations' && <InvitationsTab />}

          {selectedTab === 'requests' && <AccessRequestsTab onApproved={onRefreshUsers} />}

          {selectedTab === 'client_users' && (
            <ClientUsersListSection
              clientUsers={clientUsers}
              onRefresh={onRefreshUsers}
            />
          )}

          {selectedTab === 'auth_options' && (
            <AuthOptionsTab
              settings={settings}
              onRefreshSettings={onRefreshSettings}
            />
          )}

          {selectedTab === 'pricing' && (
            <PricingSection
              settings={settings}
              currentUser={currentUser}
              onRefreshSettings={onRefreshSettings}
            />
          )}

          {selectedTab === 'chapters' && (
            <WorkshopChaptersSection
              settings={settings}
              currentUser={currentUser}
              onRefreshSettings={onRefreshSettings}
            />
          )}

          {selectedTab === 'marketing' && (
            <MarketingView
              currentUser={currentUser}
              onOpenClient={onOpenClient || ((id) => navigate(`/clients/${id}`))}
              onOpenFile={onOpenFile || ((id) => navigate(`/files/${id}`))}
            />
          )}

          {selectedTab === 'storage' && (
            <StorageAndBackupsTab
              onResetSeed={onResetSeed}
              onClearDemo={onClearDemo}
            />
          )}

          {selectedTab === 'mcp' && <McpTab isFr={isFr} />}

          {selectedTab === 'audit' && (
            <AuditLogTab
              logs={auditLogs}
              isLoading={isLoadingAudit}
              onRefresh={onRefreshAudit || (() => {})}
            />
          )}

          {selectedTab === 'my_account' && (
            <MyAccountTab currentUser={currentUser} />
          )}
        </section>
      </div>
    </div>
  );
};
