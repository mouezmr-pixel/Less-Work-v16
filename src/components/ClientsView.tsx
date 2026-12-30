import React, { useState, useMemo } from 'react';
import { Client, User } from '../types/index.ts';
import { normalizeReferrerTag } from '../utils/marketing.ts';
import { ClientsListView } from './clients/ClientsListView.tsx';
import { ClientDetailPage } from './clients/ClientDetailPage.tsx';

export interface ClientsViewProps {
  clients: (Client & { propertiesCount: number; filesCount: number })[];
  selectedClientId: string | null;
  onSelectClient: (id: string | null) => void;
  currentUser: User | null;
  onOpenFileDetail: (fileId: string) => void;
  onOpenClientPortal: (token?: string) => void;
  onRefreshClients: () => void;
}

export const ClientsView: React.FC<ClientsViewProps> = ({
  clients,
  selectedClientId,
  onSelectClient,
  currentUser,
  onOpenFileDetail,
  onRefreshClients,
}) => {
  const [recentPortalTokens, setRecentPortalTokens] = useState<Record<string, string>>({});

  const existingReferrers = useMemo(
    () =>
      clients
        .map((c) => normalizeReferrerTag(c.referrerTag))
        .filter((v): v is string => Boolean(v)),
    [clients]
  );

  if (selectedClientId) {
    return (
      <ClientDetailPage
        clientId={selectedClientId}
        currentUser={currentUser}
        initialPortalToken={recentPortalTokens[selectedClientId] || null}
        existingReferrers={existingReferrers}
        onBack={() => onSelectClient(null)}
        onOpenFileDetail={onOpenFileDetail}
        onRefreshClients={onRefreshClients}
      />
    );
  }

  return (
    <ClientsListView
      clients={clients}
      currentUser={currentUser}
      onSelectClient={(id, rawToken) => {
        if (rawToken) {
          setRecentPortalTokens((prev) => ({ ...prev, [id]: rawToken }));
        }
        onSelectClient(id);
      }}
      onRefreshClients={onRefreshClients}
    />
  );
};
