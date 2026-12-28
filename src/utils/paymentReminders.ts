import { formatDate, formatMoneyLTR, isolateLTR } from './format.ts';
import type { AppLanguage } from '../i18n/types.ts';

export type PaymentDueStatusKind = 'none' | 'scheduled' | 'upcoming_3d' | 'due_today' | 'overdue';

export interface PaymentDueStatusResult {
  status: PaymentDueStatusKind;
  daysUntil: number | null;
  label: string;
}

function toUtcDayMs(dateStrOrDate: string | Date): number | null {
  if (typeof dateStrOrDate === 'string') {
    const m = dateStrOrDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    }
    const parsed = new Date(dateStrOrDate);
    if (isNaN(parsed.getTime())) return null;
    return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
  }
  return Date.UTC(dateStrOrDate.getFullYear(), dateStrOrDate.getMonth(), dateStrOrDate.getDate());
}

/**
 * Evaluates due-date alert status for remaining balance:
 * - 'none': remaining <= 0 or no dueDate
 * - 'overdue': daysUntil < 0
 * - 'due_today': daysUntil === 0
 * - 'upcoming_3d': 1 <= daysUntil <= 3
 * - 'scheduled': daysUntil > 3
 */
export function getPaymentDueStatus(
  remaining: number,
  dueDate?: string | null,
  today: Date = new Date(),
  lang: AppLanguage = 'ar'
): PaymentDueStatusResult {
  if (!dueDate || remaining <= 0) {
    return { status: 'none', daysUntil: null, label: '' };
  }

  const dueUtc = toUtcDayMs(dueDate);
  const todayUtc = toUtcDayMs(today);
  if (dueUtc === null || todayUtc === null) {
    return { status: 'none', daysUntil: null, label: '' };
  }

  const isFr = lang === 'fr';
  const diffDays = Math.round((dueUtc - todayUtc) / 86_400_000);

  if (diffDays < 0) {
    const lateDays = Math.abs(diffDays);
    return {
      status: 'overdue',
      daysUntil: diffDays,
      label: isFr
        ? `En retard de ${lateDays} ${lateDays === 1 ? 'jour' : 'jours'}`
        : `متأخر بـ ${lateDays} ${lateDays === 1 ? 'يوم' : lateDays <= 10 ? 'أيام' : 'يوماً'}`,
    };
  }

  if (diffDays === 0) {
    return {
      status: 'due_today',
      daysUntil: 0,
      label: isFr ? 'Échéance aujourd’hui' : 'موعد السداد اليوم',
    };
  }

  if (diffDays <= 3) {
    return {
      status: 'upcoming_3d',
      daysUntil: diffDays,
      label: isFr
        ? `Dans ${diffDays} ${diffDays === 1 ? 'jour' : 'jours'}`
        : `يستحق خلال ${diffDays} ${diffDays === 1 ? 'يوم' : 'أيام'}`,
    };
  }

  return {
    status: 'scheduled',
    daysUntil: diffDays,
    label: isFr ? `Prévu le ${formatDate(dueDate)}` : `مجدول ليوم ${formatDate(dueDate)}`,
  };
}

/**
 * Normalizes Algerian (05/06/07/02...) or international phone numbers for WhatsApp wa.me links.
 * Examples:
 * - "0550 12 34 56" -> "213550123456"
 * - "+213 661 22 33 44" -> "213661223344"
 * - "0033 6 12 34 56 78" -> "33612345678"
 */
export function normalizeWhatsAppPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const trimmed = phone.trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  let digits = trimmed.replace(/\D/g, '');
  if (!digits) return null;

  if (hasPlus) {
    return digits.length >= 8 ? digits : null;
  }

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
    return digits.length >= 8 ? digits : null;
  }

  if (digits.startsWith('213') && digits.length >= 11) {
    return digits;
  }

  // Local Algerian mobile/fixed format: 05..., 06..., 07..., 02..., 03..., 04...
  if (digits.startsWith('0') && (digits.length === 9 || digits.length === 10)) {
    return `213${digits.slice(1)}`;
  }

  return digits.length >= 8 ? digits : null;
}

export interface WhatsAppReminderParams {
  phone?: string | null;
  clientName?: string;
  projectTitle?: string;
  fileCode?: string;
  remainingAmount: number;
  dueDate?: string | null;
  dueStatus?: PaymentDueStatusKind;
  officeName?: string;
  portalUrl?: string;
  lang?: AppLanguage;
}

/**
 * Builds a pre-filled Arabic or French WhatsApp reminder link (https://wa.me/...).
 */
export function buildPaymentWhatsAppUrl(params: WhatsAppReminderParams): string | null {
  const normalizedPhone = normalizeWhatsAppPhone(params.phone);
  if (!normalizedPhone) return null;

  const isFr = params.lang === 'fr';
  const amountText = formatMoneyLTR(params.remainingAmount, true, isFr ? 'fr' : 'ar');
  const projectLabel = params.projectTitle
    ? `${params.projectTitle}${params.fileCode ? ` (${isolateLTR(params.fileCode)})` : ''}`
    : params.fileCode
    ? isolateLTR(params.fileCode)
    : isFr
    ? 'votre projet'
    : 'مشروعكم';
  const dateText = params.dueDate ? isolateLTR(formatDate(params.dueDate)) : '';

  if (isFr) {
    const clientGreeting = params.clientName ? `M./Mme ${params.clientName}` : 'Cher(e) client(e)';
    const opener = `Bonjour ${clientGreeting},`;
    let bodyLine = '';
    if (params.dueStatus === 'upcoming_3d') {
      bodyLine = `Rappel d’échéance : le solde restant du dossier « ${projectLabel} » d’un montant de ${amountText} arrive à échéance le ${dateText}.`;
    } else if (params.dueStatus === 'due_today') {
      bodyLine = `Rappel d’échéance ce jour (${dateText}) : nous vous rappelons le règlement du solde restant pour le dossier « ${projectLabel} » d’un montant de ${amountText}.`;
    } else if (params.dueStatus === 'overdue') {
      bodyLine = `Rappel d’échéance dépassée : merci de bien vouloir procéder au règlement du solde restant du dossier « ${projectLabel} » (${amountText}), arrivé à échéance le ${dateText}.`;
    } else {
      bodyLine = `Rappel concernant le solde restant du dossier « ${projectLabel} » d’un montant de ${amountText}${
        dateText ? ` (échéance prévue le ${dateText})` : ''
      }.`;
    }
    const lines = [opener, bodyLine];
    if (params.portalUrl) {
      lines.push(`Consultez l’avancement de votre dossier sur votre portail client : ${params.portalUrl}`);
    }
    lines.push(`Cordialement — ${params.officeName || 'Less Work'}`);
    return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  const clientGreeting = params.clientName ? `السيد(ة) ${params.clientName}` : 'زبوننا الكريم';
  const opener = `السلام عليكم ${clientGreeting}،`;
  let bodyLine = '';

  if (params.dueStatus === 'upcoming_3d') {
    bodyLine = `تذكير ودي قبل موعد الاستحقاق: نحيطكم علماً بأن القسط المتبقي الخاص بملف «${projectLabel}» وقيمته ${amountText} يستحق يوم ${dateText}.`;
  } else if (params.dueStatus === 'due_today') {
    bodyLine = `تذكير بموعد تسديد القسط المستحق اليوم (${dateText}): نود تذكيركم بموعد سداد الرصيد المتبقي لملف «${projectLabel}» وقدره ${amountText}.`;
  } else if (params.dueStatus === 'overdue') {
    bodyLine = `تذكير بمتأخرات مالية: نرجو منكم التكرم بتسوية الرصيد المتبقي الخاص بملف «${projectLabel}» وقيمته ${amountText} والذي كان مستحقاً بتاريخ ${dateText}.`;
  } else {
    bodyLine = `تذكير ودي بشأن الرصيد المتبقي لملف «${projectLabel}» وقيمته ${amountText}${
      dateText ? ` (الموعد المجدول: ${dateText})` : ''
    }.`;
  }

  const lines = [opener, bodyLine];
  if (params.portalUrl) {
    lines.push(`يمكنكم متابعة تفاصيل ملفكم عبر بوابة وضعيتي: ${params.portalUrl}`);
  }
  lines.push(`شكراً لتعاونكم — ${params.officeName || 'Less Work'}`);

  const message = lines.join('\n');
  return `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(message)}`;
}
