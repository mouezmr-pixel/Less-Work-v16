import React from 'react';
import { Tag, type TagVariant } from './Tag.tsx';
import type { SettlementStatus } from '../../utils/money.ts';
import { getSettlementLabel } from '../../utils/rules.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

const VARIANTS: Record<SettlementStatus, TagVariant> = {
  client_due: 'warn',
  refund_due: 'info',
  settled: 'ok',
  undefined_fee: 'neutral',
  none: 'neutral',
};

/** Who owes whom on a file, in the same words everywhere. `forClient` addresses the client. */
export const SettlementTag: React.FC<{ status: SettlementStatus; forClient?: boolean }> = ({ status, forClient = false }) => {
  const { lang } = useLanguage();
  return (
    <Tag variant={VARIANTS[status]} withCheck={status === 'settled'}>
      {getSettlementLabel(status, lang, forClient)}
    </Tag>
  );
};
