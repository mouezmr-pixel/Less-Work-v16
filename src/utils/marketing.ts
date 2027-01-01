import { AcquisitionChannel, Client, FileItem } from '../types/index.ts';
import type { AppLanguage } from '../i18n/types.ts';
import { isCancelledFile, isOfficeAccountEnabled } from './rules.ts';

export const ACQUISITION_CHANNEL_LABELS: Record<AcquisitionChannel, string> = {
  social_media: 'وسائل التواصل الاجتماعي',
  referral: 'توصية / مرسل من طرف',
  website: 'الموقع الإلكتروني / بحث',
  walk_in: 'زيارة مباشرة للمكتب',
  repeat: 'زبون دائم / متكرر',
  other: 'مصدر آخر',
};

export const ACQUISITION_CHANNEL_LABELS_FR: Record<AcquisitionChannel, string> = {
  social_media: 'Réseaux sociaux',
  referral: 'Recommandation / Prescripteur',
  website: 'Site web / Recherche',
  walk_in: 'Visite directe au cabinet',
  repeat: 'Client récurrent',
  other: 'Autre source',
};

export const SOCIAL_PLATFORM_SUGGESTIONS = [
  'Facebook',
  'Instagram',
  'TikTok',
  'YouTube',
  'LinkedIn',
  'Google Maps',
  'الموقع الإلكتروني',
];

export function normalizeReferrerTag(tag?: string | null): string | undefined {
  if (!tag || typeof tag !== 'string') return undefined;
  const cleaned = tag.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned : undefined;
}

export function getAcquisitionChannelLabel(
  channel?: AcquisitionChannel,
  lang: AppLanguage = 'ar'
): string {
  if (!channel) return lang === 'fr' ? 'Non précisé' : 'غير محدد';
  if (lang === 'fr') return ACQUISITION_CHANNEL_LABELS_FR[channel] || channel;
  return ACQUISITION_CHANNEL_LABELS[channel] || channel;
}

export interface ReferrerLeaderboardEntry {
  referrerTag: string;
  clientsCount: number;
  filesCount: number;
  activeFilesCount: number;
  settledFilesCount: number;
  totalApprovedFeesMinor: number | null;
  lastReferralDate: string;
  clients: {
    id: string;
    name: string;
    phone: string;
    createdAt: string;
    filesCount: number;
    files: { id: string; code: string; title: string; status: string }[];
  }[];
}

export interface ChannelBreakdownEntry {
  channel: AcquisitionChannel | 'unspecified';
  label: string;
  clientsCount: number;
  percent: number;
  filesCount: number;
  totalApprovedFeesMinor: number | null;
  platforms: { platform: string; count: number }[];
}

export interface MarketingAnalyticsResult {
  kpis: {
    totalClientsCount: number;
    trackedClientsCount: number;
    referralClientsCount: number;
    topChannel: { channel: string; label: string; count: number } | null;
    totalApprovedContractMinor: number | null;
  };
  referrers: ReferrerLeaderboardEntry[];
  channels: ChannelBreakdownEntry[];
}

/**
 * Pure marketing & referral aggregator.
 * When includeFinance is false, all monetary totals strictly return null.
 */
export function computeMarketingAnalytics(
  clients: Client[],
  files: FileItem[],
  includeFinance: boolean
): MarketingAnalyticsResult {
  const safeClients = Array.isArray(clients) ? clients : [];
  const safeFiles = Array.isArray(files) ? files : [];

  const filesByClient = new Map<string, FileItem[]>();
  for (const f of safeFiles) {
    const arr = filesByClient.get(f.clientId) || [];
    arr.push(f);
    filesByClient.set(f.clientId, arr);
  }

  let trackedClientsCount = 0;
  let referralClientsCount = 0;
  let totalApprovedContractMinor = 0;

  const referrerMap = new Map<string, ReferrerLeaderboardEntry>();
  const channelMap = new Map<AcquisitionChannel | 'unspecified', {
    clientsCount: number;
    filesCount: number;
    feesMinor: number;
    platformMap: Map<string, number>;
  }>();

  for (const c of safeClients) {
    const normalizedRef = normalizeReferrerTag(c.referrerTag);
    const channel: AcquisitionChannel | 'unspecified' =
      c.acquisitionChannel || (normalizedRef ? 'referral' : 'unspecified');

    if (c.acquisitionChannel || normalizedRef) {
      trackedClientsCount++;
    }
    if (normalizedRef || c.acquisitionChannel === 'referral') {
      referralClientsCount++;
    }

    const clientFiles = filesByClient.get(c.id) || [];
    let clientApprovedFees = 0;
    let clientActiveFiles = 0;
    let clientSettledFiles = 0;

    for (const f of clientFiles) {
      if (isCancelledFile(f)) continue; // neither active nor settled, and its fee will never be billed
      if (f.status === 'closed') clientSettledFiles++;
      else clientActiveFiles++;

      if (isOfficeAccountEnabled(f) && f.quoteStatus === 'accepted' && typeof f.fee_total === 'number' && f.fee_total > 0) {
        clientApprovedFees += f.fee_total;
      }
    }

    if (c.acquisitionChannel || normalizedRef) {
      totalApprovedContractMinor += clientApprovedFees;
    }

    // Channel aggregation
    let chEntry = channelMap.get(channel);
    if (!chEntry) {
      chEntry = {
        clientsCount: 0,
        filesCount: 0,
        feesMinor: 0,
        platformMap: new Map<string, number>(),
      };
      channelMap.set(channel, chEntry);
    }
    chEntry.clientsCount++;
    chEntry.filesCount += clientFiles.length;
    chEntry.feesMinor += clientApprovedFees;
    if (c.acquisitionPlatform && c.acquisitionPlatform.trim()) {
      const plat = c.acquisitionPlatform.trim();
      chEntry.platformMap.set(plat, (chEntry.platformMap.get(plat) || 0) + 1);
    }

    // Referrer aggregation
    if (normalizedRef) {
      let refEntry = referrerMap.get(normalizedRef);
      if (!refEntry) {
        refEntry = {
          referrerTag: normalizedRef,
          clientsCount: 0,
          filesCount: 0,
          activeFilesCount: 0,
          settledFilesCount: 0,
          totalApprovedFeesMinor: includeFinance ? 0 : null,
          lastReferralDate: c.createdAt,
          clients: [],
        };
        referrerMap.set(normalizedRef, refEntry);
      }

      refEntry.clientsCount++;
      refEntry.filesCount += clientFiles.length;
      refEntry.activeFilesCount += clientActiveFiles;
      refEntry.settledFilesCount += clientSettledFiles;
      if (includeFinance && refEntry.totalApprovedFeesMinor !== null) {
        refEntry.totalApprovedFeesMinor += clientApprovedFees;
      }
      if (new Date(c.createdAt).getTime() > new Date(refEntry.lastReferralDate).getTime()) {
        refEntry.lastReferralDate = c.createdAt;
      }
      refEntry.clients.push({
        id: c.id,
        name: c.name,
        phone: c.phone,
        createdAt: c.createdAt,
        filesCount: clientFiles.length,
        files: clientFiles.map((f) => ({
          id: f.id,
          code: f.code,
          title: f.title,
          status: f.status,
        })),
      });
    }
  }

  const referrers = Array.from(referrerMap.values()).sort(
    (a, b) =>
      b.clientsCount - a.clientsCount ||
      b.filesCount - a.filesCount ||
      (b.totalApprovedFeesMinor || 0) - (a.totalApprovedFeesMinor || 0)
  );

  const totalClientsCount = safeClients.length;
  const channels: ChannelBreakdownEntry[] = Array.from(channelMap.entries())
    .map(([ch, val]) => ({
      channel: ch,
      label: ch === 'unspecified' ? 'غير مصنف بعد' : getAcquisitionChannelLabel(ch),
      clientsCount: val.clientsCount,
      percent: totalClientsCount > 0 ? Math.round((val.clientsCount / totalClientsCount) * 100) : 0,
      filesCount: val.filesCount,
      totalApprovedFeesMinor: includeFinance ? val.feesMinor : null,
      platforms: Array.from(val.platformMap.entries())
        .map(([platform, count]) => ({ platform, count }))
        .sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.clientsCount - a.clientsCount);

  const topTrackedChannel = channels.find((c) => c.channel !== 'unspecified') || null;

  return {
    kpis: {
      totalClientsCount,
      trackedClientsCount,
      referralClientsCount,
      topChannel: topTrackedChannel
        ? {
            channel: topTrackedChannel.channel,
            label: topTrackedChannel.label,
            count: topTrackedChannel.clientsCount,
          }
        : null,
      totalApprovedContractMinor: includeFinance ? totalApprovedContractMinor : null,
    },
    referrers,
    channels,
  };
}
