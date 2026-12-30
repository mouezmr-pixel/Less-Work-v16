import React from 'react';
import { Tag, TagVariant } from './Tag.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export type BadgeVariant = 'neutral' | 'attention' | 'late' | 'success' | 'info' | 'ok' | 'warn' | 'bad';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  icon?: React.ReactNode;
  withCheck?: boolean;
  children: React.ReactNode;
}

const mapVariantToTag = (variant: BadgeVariant): TagVariant => {
  switch (variant) {
    case 'success':
    case 'ok':
      return 'ok';
    case 'attention':
    case 'warn':
      return 'warn';
    case 'late':
    case 'bad':
      return 'bad';
    case 'info':
      return 'info';
    default:
      return 'neutral';
  }
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  icon,
  withCheck = false,
  children,
  className = '',
  ...props
}) => {
  return (
    <Tag
      variant={mapVariantToTag(variant)}
      icon={icon}
      withCheck={withCheck}
      className={className}
      {...props}
    >
      {children}
    </Tag>
  );
};

export interface StatusBadgeProps {
  status:
    | 'new'
    | 'preparing'
    | 'in_progress'
    | 'waiting_client'
    | 'waiting_authority'
    | 'blocked'
    | 'quality_review'
    | 'delivered'
    | 'closed'
    | 'draft'
    | 'permit_submitted'
    | 'completed'
    | 'cancelled'
    | 'paid'
    | 'pending'
    | 'late'
    | string;
  label?: string;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, label, className = '' }) => {
  const { t } = useLanguage();
  switch (status) {
    case 'new':
      return (
        <Badge variant="info" className={className}>
          {label || t.badges.new}
        </Badge>
      );
    case 'preparing':
      return (
        <Badge variant="neutral" className={className}>
          {label || t.badges.preparing}
        </Badge>
      );
    case 'in_progress':
      return (
        <Badge variant="info" className={className}>
          {label || t.badges.in_progress}
        </Badge>
      );
    case 'waiting_client':
      return (
        <Badge variant="warn" className={className}>
          {label || t.badges.waiting_client}
        </Badge>
      );
    case 'waiting_authority':
    case 'permit_submitted':
      return (
        <Badge variant="warn" className={className}>
          {label || (status === 'permit_submitted' ? t.badges.permit_submitted : t.badges.waiting_authority)}
        </Badge>
      );
    case 'blocked':
      return (
        <Badge variant="bad" className={className}>
          {label || t.badges.blocked}
        </Badge>
      );
    case 'quality_review':
      return (
        <Badge variant="info" className={className}>
          {label || t.badges.quality_review}
        </Badge>
      );
    case 'delivered':
    case 'completed':
    case 'paid':
      return (
        <Badge variant="ok" withCheck className={className}>
          {label || (status === 'paid' ? t.badges.paid : status === 'delivered' ? t.badges.delivered : t.badges.completed)}
        </Badge>
      );
    case 'closed':
      return (
        <Badge variant="neutral" withCheck className={className}>
          {label || t.badges.closed}
        </Badge>
      );
    case 'disputed':
      return (
        <Badge variant="bad" className={className}>
          {label || t.badges.disputed}
        </Badge>
      );
    case 'draft':
      return (
        <Badge variant="neutral" className={className}>
          {label || t.badges.draft}
        </Badge>
      );
    case 'cancelled':
      return (
        <Badge variant="neutral" className={className}>
          {label || t.badges.cancelled}
        </Badge>
      );
    case 'late':
      return (
        <Badge variant="bad" className={className}>
          {label || t.badges.late}
        </Badge>
      );
    case 'attention':
    case 'pending':
      return (
        <Badge variant="warn" className={className}>
          {label || t.badges.attention}
        </Badge>
      );
    default:
      return (
        <Badge variant="neutral" className={className}>
          {label || status}
        </Badge>
      );
  }
};
