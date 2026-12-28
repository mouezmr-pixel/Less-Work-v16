import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { numberToFrenchWordsDZD } from './tafqeetFr.ts';
import {
  formatMoney,
  formatMoneyWithUnit,
  formatMoneyLTR,
  formatArea,
  LRI,
  PDI,
} from './format.ts';
import { ar, getLocalizedServiceName, getLocalizedServiceDescription } from '../i18n/ar.ts';
import { fr } from '../i18n/fr.ts';
import { getAcquisitionChannelLabel } from './marketing.ts';
import { getCloseReasonLabel } from './rules.ts';
import { getPercentageBasisLabel } from './services.ts';
import {
  WORKSHOP_CHAPTER_PRESETS,
  WORKSHOP_CHAPTER_PRESETS_FR,
  WORKER_TRADES,
  getLocalizedChapterTitle,
  getLocalizedUnitLabel,
  getLocalizedCostTypeLabel,
  getLocalizedWorkerTradeLabel,
} from './fund.ts';
import { localizeSystemText } from './localizeSystemText.ts';
import { buildPaymentWhatsAppUrl, getPaymentDueStatus } from './paymentReminders.ts';

function collectLeafKeys(obj: Record<string, any>, prefix = ''): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    const fullKey = prefix ? `${prefix}.${key}` : key;
    const val = obj[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      Object.assign(result, collectLeafKeys(val, fullKey));
    } else {
      result[fullKey] = val;
    }
  }
  return result;
}

describe('Pre-Deployment Batch 1: i18n Dictionaries, French Tafqeet & Currency Formatting', () => {
  test('numberToFrenchWordsDZD handles 0, singular/plural, 70s/80s/90s, 100s/1000s, millions & decimals accurately', () => {
    assert.equal(numberToFrenchWordsDZD(0), 'zéro dinar algérien');
    assert.equal(numberToFrenchWordsDZD(null), 'zéro dinar algérien');
    assert.equal(numberToFrenchWordsDZD(1), 'un dinar algérien');
    assert.equal(numberToFrenchWordsDZD(2), 'deux dinars algériens');
    assert.equal(numberToFrenchWordsDZD(21), 'vingt et un dinars algériens');
    assert.equal(numberToFrenchWordsDZD(71), 'soixante et onze dinars algériens');
    assert.equal(numberToFrenchWordsDZD(77), 'soixante-dix-sept dinars algériens');
    assert.equal(numberToFrenchWordsDZD(80), 'quatre-vingts dinars algériens');
    assert.equal(numberToFrenchWordsDZD(80000), 'quatre-vingt mille dinars algériens');
    assert.equal(numberToFrenchWordsDZD(95), 'quatre-vingt-quinze dinars algériens');
    assert.equal(numberToFrenchWordsDZD(200), 'deux cents dinars algériens');
    assert.equal(numberToFrenchWordsDZD(205), 'deux cent cinq dinars algériens');
    assert.equal(numberToFrenchWordsDZD(1000), 'mille dinars algériens');
    assert.equal(numberToFrenchWordsDZD(50000), 'cinquante mille dinars algériens');
    assert.equal(numberToFrenchWordsDZD(1000000), 'un million de dinars algériens');
    assert.equal(numberToFrenchWordsDZD(2500000), 'deux millions cinq cent mille dinars algériens');
    assert.equal(
      numberToFrenchWordsDZD(1500.75),
      'mille cinq cents dinars algériens et soixante-quinze centimes'
    );
    assert.equal(numberToFrenchWordsDZD(1.01), 'un dinar algérien et un centime');
    assert.equal(numberToFrenchWordsDZD(-250), 'moins deux cent cinquante dinars algériens');
  });

  test('formatMoney, formatMoneyWithUnit, formatMoneyLTR & formatArea support ar and fr cleanly', () => {
    // Backward compatible Arabic default
    assert.equal(formatMoney(384000), '384,000 دج');
    assert.equal(formatMoney(384000, true, 'ar'), '384,000 دج');
    assert.equal(formatMoney(384000, true, 'fr'), '384,000 DA');

    assert.equal(formatMoneyWithUnit(50000, 'dzd', { lang: 'ar' }), '50,000 دج');
    assert.equal(formatMoneyWithUnit(50000, 'dzd', { lang: 'fr' }), '50,000 DA');
    assert.equal(formatMoneyWithUnit(50000, 'centime', { lang: 'ar' }), '5,000,000 سنتيم');
    assert.equal(formatMoneyWithUnit(50000, 'centime', { lang: 'fr' }), '5,000,000 ctm');
    assert.equal(
      formatMoneyWithUnit(1250, 'dzd', { lang: 'fr', formalDecimals: true }),
      '1,250.00 DA'
    );

    assert.equal(formatMoneyLTR(50000, true, 'ar'), `${LRI}50,000${PDI} دج`);
    assert.equal(formatMoneyLTR(50000, true, 'fr'), `${LRI}50,000${PDI} DA`);

    assert.equal(formatArea(240), '240 م²');
    assert.equal(formatArea(240, 'fr'), '240 m²');
  });

  test('i18n dictionaries ar and fr have 100% key parity and non-empty strings', () => {
    const arLeaves = collectLeafKeys(ar);
    const frLeaves = collectLeafKeys(fr);

    const arKeys = Object.keys(arLeaves).sort();
    const frKeys = Object.keys(frLeaves).sort();

    assert.deepEqual(frKeys, arKeys, 'ar.ts and fr.ts must contain identical translation keys');

    for (const key of arKeys) {
      assert.equal(typeof arLeaves[key], 'string', `ar.${key} must be a string`);
      assert.ok(String(arLeaves[key]).trim().length > 0, `ar.${key} must be non-empty`);
      assert.equal(typeof frLeaves[key], 'string', `fr.${key} must be a string`);
      assert.ok(String(frLeaves[key]).trim().length > 0, `fr.${key} must be non-empty`);
    }
  });

  test('Domain helpers preserve Arabic default and localize cleanly in French', () => {
    assert.equal(getAcquisitionChannelLabel('referral'), 'توصية / مرسل من طرف');
    assert.equal(getAcquisitionChannelLabel('referral', 'fr'), 'Recommandation / Prescripteur');

    assert.equal(getCloseReasonLabel('quote_rejected'), 'عرض سعر مرفوض');
    assert.equal(getCloseReasonLabel('quote_rejected', 'fr'), 'Devis refusé');

    assert.equal(getPercentageBasisLabel('owner_funds_received'), 'أموال المالك المقبوضة');
    assert.equal(getPercentageBasisLabel('owner_funds_received', 'fr'), 'Avances maître d’ouvrage');

    assert.equal(
      getLocalizedServiceName({ id: 'srv-off-1', name: 'رخصة بناء' }, 'fr'),
      'Permis de construire'
    );
    assert.equal(
      getLocalizedServiceName({ id: 'srv-custom', name: 'خدمة مخصصة' }, 'fr'),
      'خدمة مخصصة'
    );
    assert.ok(
      getLocalizedServiceDescription({ id: 'srv-off-1', description: 'ar' }, 'fr')?.includes('guichet unique')
    );
  });
});

describe('Pre-Deployment Batch 2: BTP Chapters FR, Units, System Text & Reminders', () => {
  test('getLocalizedChapterTitle translates all 18 standard chapters in FR and preserves custom titles', () => {
    assert.equal(WORKSHOP_CHAPTER_PRESETS.length, 18);
    for (const preset of WORKSHOP_CHAPTER_PRESETS) {
      assert.equal(getLocalizedChapterTitle(preset.code, preset.name, 'ar'), preset.name);
      const frTitle = getLocalizedChapterTitle(preset.code, preset.name, 'fr');
      assert.equal(frTitle, WORKSHOP_CHAPTER_PRESETS_FR[preset.code]);
      assert.ok(frTitle.length > 3);
    }

    // Custom user-edited title for a standard code or custom code 19 is preserved verbatim in FR
    assert.equal(
      getLocalizedChapterTitle('01', 'هدم خاص بالطابق الأرضي فقط', 'fr'),
      'هدم خاص بالطابق الأرضي فقط'
    );
    assert.equal(
      getLocalizedChapterTitle('19', 'Énergie solaire photovoltaïque', 'fr'),
      'Énergie solaire photovoltaïque'
    );
  });

  test('getLocalizedUnitLabel, getLocalizedCostTypeLabel & getLocalizedWorkerTradeLabel cover AR & FR', () => {
    assert.equal(getLocalizedUnitLabel('ج', 'ar'), 'ج');
    assert.equal(getLocalizedUnitLabel('ج', 'fr'), 'F (Forfait)');
    assert.equal(getLocalizedUnitLabel('م²', 'fr'), 'm²');
    assert.equal(getLocalizedUnitLabel('م.ط', 'fr'), 'ml');
    assert.equal(getLocalizedUnitLabel('وحدة', 'fr'), 'U');
    assert.equal(getLocalizedUnitLabel('يوم', 'fr'), 'Jour');

    assert.equal(getLocalizedCostTypeLabel('labor', 'ar'), 'يد عاملة');
    assert.equal(getLocalizedCostTypeLabel('labor', 'fr'), 'Main-d’œuvre');
    assert.equal(getLocalizedCostTypeLabel('materials', 'ar'), 'سلعة ومواد');
    assert.equal(getLocalizedCostTypeLabel('materials', 'fr'), 'Fournitures & Matériaux');

    for (const trade of WORKER_TRADES) {
      assert.ok(getLocalizedWorkerTradeLabel(trade, 'ar').length > 0);
      assert.ok(getLocalizedWorkerTradeLabel(trade, 'fr').length > 0);
      assert.notEqual(
        getLocalizedWorkerTradeLabel(trade, 'ar'),
        getLocalizedWorkerTradeLabel(trade, 'fr')
      );
    }
  });

  test('localizeSystemText translates exact seeded items & patterned audit phrases without mutating AR', () => {
    const seededTask = 'تجهيز وإيداع ملف رخصة البناء في الشباك الموحد للبلدية';
    assert.equal(localizeSystemText(seededTask, 'ar'), seededTask);
    assert.equal(
      localizeSystemText(seededTask, 'fr'),
      'Constitution et dépôt du dossier de permis de construire au guichet unique'
    );

    const paymentAudit = 'تسجيل دفعة بقيمة 50,000 دج للملف ARCH-2026-001';
    assert.equal(localizeSystemText(paymentAudit, 'ar'), paymentAudit);
    assert.equal(
      localizeSystemText(paymentAudit, 'fr'),
      'Encaissement d’un versement de 50,000 دج pour le dossier ARCH-2026-001'
    );

    assert.equal(
      localizeSystemText('نص مخصص من المستخدم', 'fr'),
      'نص مخصص من المستخدم'
    );
  });

  test('buildPaymentWhatsAppUrl and getPaymentDueStatus support both AR and FR cleanly', () => {
    const fixedToday = new Date('2026-05-10T10:00:00Z');
    const dueAr = getPaymentDueStatus(45000, '2026-05-08', fixedToday, 'ar');
    const dueFr = getPaymentDueStatus(45000, '2026-05-08', fixedToday, 'fr');
    assert.equal(dueAr.status, 'overdue');
    assert.equal(dueFr.status, 'overdue');
    assert.ok(dueAr.label.includes('متأخر'));
    assert.ok(dueFr.label.includes('En retard de 2 jours'));

    const urlAr = buildPaymentWhatsAppUrl({
      phone: '0550 12 34 56',
      clientName: 'كريم بن علي',
      projectTitle: 'فيلا الياسمين',
      fileCode: 'ARCH-2026-001',
      remainingAmount: 45000,
      dueDate: '2026-05-08',
      dueStatus: 'overdue',
      lang: 'ar',
    });
    const urlFr = buildPaymentWhatsAppUrl({
      phone: '0550 12 34 56',
      clientName: 'Karim Benali',
      projectTitle: 'Villa El Yasmine',
      fileCode: 'ARCH-2026-001',
      remainingAmount: 45000,
      dueDate: '2026-05-08',
      dueStatus: 'overdue',
      lang: 'fr',
    });

    assert.ok(urlAr && urlAr.startsWith('https://wa.me/213550123456?text='));
    assert.ok(urlFr && urlFr.startsWith('https://wa.me/213550123456?text='));
    assert.ok(decodeURIComponent(urlAr).includes('السلام عليكم'));
    assert.ok(decodeURIComponent(urlFr).includes('Bonjour M./Mme Karim Benali'));
    assert.ok(decodeURIComponent(urlFr).includes('DA'));
  });
});
