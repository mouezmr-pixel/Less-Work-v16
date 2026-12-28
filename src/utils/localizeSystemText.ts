import type { AppLanguage } from '../i18n/types.ts';

const EXACT_SYSTEM_TEXT_FR: Record<string, string> = {
  // Seeded default tasks
  'استلام الوثائق العقارية والمسح الطبوغرافي من الزبون':
    'Réception des pièces foncières et du levé topographique auprès du client',
  'إعداد المساقط والمقاطع والواجهات المعمارية الأولية':
    'Élaboration des plans, coupes et façades architecturales préliminaires',
  'تجهيز وإيداع ملف رخصة البناء في الشباك الموحد للبلدية':
    'Constitution et dépôt du dossier de permis de construire au guichet unique',
  'متابعة المداولة واستلام قرار رخصة البناء النهائي':
    'Suivi de la commission et retrait de l’arrêté de permis de construire',
  'اجتماع دراسة الاحتياجات والبرنامج المعماري مع الزبون':
    'Réunion d’analyse du programme architectural avec le maître d’ouvrage',
  'تقديم المخطط التمهيدي (APS) والموافقة على التوزيع':
    'Présentation de l’avant-projet sommaire (APS) et validation de l’aménagement',
  'تجهيز ملف التصميم المعماري ومناظير الواجهات':
    'Finalisation du dossier de conception architecturale et vues 3D',
  'إعداد المخططات التنفيذية (APD / Plans d’exécution)':
    'Élaboration des plans d’exécution détaillés (APD)',
  'التنسيق التقني مع مكاتب الهندسة المدنية وCTC':
    'Coordination technique avec les BET génie civil et CTC',
  'زيارات المعاينة الميدانية وإعداد تقارير المتابعة':
    'Visites de chantier et rédaction des comptes-rendus de suivi',
  'الرفع الميداني والقياسات الدقيقة للبناية القائمة (Relevé)':
    'Relevé sur site et métré détaillé de l’ouvrage existant',
  'تشخيص الحالة الإنشائية والمعمارية وتحديد التعديلات':
    'Diagnostic constructif/architectural et définition des modifications',
  'إعداد مخططات الحالة الراهنة والمقترحة للتسوية أو التوسعة':
    'Établissement des plans état des lieux et état projeté (régularisation / extension)',
  'أخذ القياسات الميدانية النهائية للفتحات':
    'Prise de cotes définitives des baies sur chantier',
  'اعتماد عينات الخشب والألوان والإكسسوارات مع الزبون':
    'Validation des échantillons bois, teintes et quincaillerie avec le client',
  'التصنيع في الورشة والتركيب الميداني':
    'Fabrication en atelier et pose sur site',
  'مراجعة مخططات التصنيع وتوريد مقاطع الفولاذ':
    'Vérification des plans de fabrication et approvisionnement acier',
  'القص والتلحيم ومعالجة الصدأ في الورشة':
    'Débitage, soudure et traitement antirouille en atelier',
  'النقل والتركيب الميداني وضبط الشاقولية والتثبيت':
    'Transport, montage sur site, réglage d’aplomb et ancrage',
  'متابعة الشباك الموحد واستلام القرار التقني لرخصة البناء':
    'Suivi guichet unique et retrait de l’avis technique du permis de construire',

  // Seeded quality checklist items
  'مطابقة مخطط الكتلة ومخطط الموقع للدفتر العقاري':
    'Conformité du plan de masse et plan de situation au livret foncier',
  'مراجعة المخططات الهندسية والارتدادات القانونية (POS/PDAU)':
    'Vérification des plans et retraits réglementaires (POS / PDAU)',
  'ختم وتوقيع المخططات من المهندس المعماري المعتمد':
    'Cachet et signature des plans par l’architecte agréé',
  'استلام وصل الإيداع الرسمي من الشباك الموحد للبلدية':
    'Obtention du récépissé de dépôt officiel au guichet unique (APC)',
  'المطابقة النهائية والتسليم للزبون بعد صدور الرخصة':
    'Conformité finale et remise au client après délivrance du permis',
  'مطابقة التوزيع الفضائي لمتطلبات الزبون والمعايير التقنية':
    'Conformité de l’aménagement spatial aux besoins du client et normes techniques',
  'مراجعة التهوية والإنارة الطبيعية والواجهات':
    'Vérification de la ventilation, l’éclairage naturel et des façades',
  'اعتماد النسخة النهائية من التصور المعماري':
    'Validation de la version finale de l’esquisse architecturale',
  'دفتر الشروط والمواصفات الفنية وتفاصيل التنفيذ':
    'Cahier des prescriptions techniques et détails d’exécution',
  'مطابقة المخططات التنفيذية مع ملف رخصة البناء':
    'Conformité des plans d’exécution au dossier de permis de construire',
  'اعتماد تقارير المتابعة الدورية للمشروع':
    'Validation des rapports périodiques de suivi de chantier',
  'دقة مخطط الرفع الميداني مقارنة بالبناية الفعلية':
    'Exactitude du plan de relevé par rapport au bâti existant',
  'مراجعة التعديلات مع القوانين العمرانية السارية':
    'Vérification des modifications vis-à-vis des règles d’urbanisme',
  'ختم وتسليم ملف التدخل للزبون':
    'Signature et remise du dossier d’intervention au client',
  'أخذ المقاسات الميدانية وتدقيق المخططات في الورشة':
    'Prise de mesures sur site et vérification des plans en atelier',
  'مطابقة المواد والصلابة والعزل واعتماد العينة من الزبون':
    'Conformité matériaux/isolation et validation des échantillons par le client',
  'فحص الطلاء النهائي والمفصلات والأقفال':
    'Contrôle de finition peinture, paumelles et serrurerie',
  'محضر الاستلام المؤقت بعد التركيب (PV de Réception)':
    'Procès-verbal de réception provisoire après pose',
  'التأكد من مطابقة مقاطع الفولاذ للمخططات المعتمدة':
    'Conformité des profilés acier aux plans approuvés',
  'فحص اللحام ومعايير السلامة والطلاء المضاد للصدأ':
    'Contrôle des soudures, sécurité et peinture antirouille',
  'معاينة التثبيت الميداني ومحضر الاستلام':
    'Inspection de la pose sur site et procès-verbal de réception',
  'التأكد من رخصة البناء والمخططات الخارجية المستلمة':
    'Vérification du permis de construire et des plans externes remis',

  // Audit log & timeline actions / common descriptions
  'افتتاح الملف وتدوين البيانات الأولية':
    'Ouverture du dossier et saisie des données initiales',
  'فتح ملف جديد':
    'Ouverture d’un nouveau dossier',
  'اعتماد وموافقة رسمية على المقايسة':
    'Validation officielle du devis estimatif',
  'تعديل التقدير المالي للبناء':
    'Révision du budget estimatif des travaux',
  'تسجيل دفعة مالية':
    'Encaissement d’un versement client',
  'رفع وثيقة جديدة':
    'Ajout d’un nouveau document',
  'إنشاء ملحق أتعاب (Avenant)':
    'Création d’un avenant d’honoraires',
  'إنشاء ملحق تعديل الميزانية':
    'Création d’un avenant de révision budgétaire',
  'إنشاء ملحق تعديل طريقة التسعير':
    'Création d’un avenant de tarification',
  'إلغاء وأرشفة الملف':
    'Annulation et archivage du dossier',
  'إغلاق وتسوية الملف':
    'Clôture et solde du dossier',
  'إيداع رخصة البناء بالبلدية':
    'Dépôt du permis de construire à l’APC',
  'تحديث إعدادات المكتب':
    'Mise à jour des paramètres du cabinet',
  'استعادة فصول الأشغال الافتراضية':
    'Réinitialisation des 18 lots de travaux standards',
  'نسخة احتياطية':
    'Sauvegarde système',
  'إضافة زبون جديد':
    'Ajout d’un nouveau client',
  'إضافة عقار للزبون':
    'Ajout d’un bien immobilier client',
  'تجديد رابط الزبون الخاص':
    'Renouvellement du lien portail client',
  'إلغاء رابط الزبون':
    'Révocation du lien portail client',
  'توليد رابط سري جديد':
    'Génération d’un nouveau lien d’accès sécurisé',
  'إبطال صلاحية رابط وضعيتي':
    'Désactivation du lien d’accès portail client',
  'تمت استعادة قائمة فصول الأشغال الـ 18 القياسية':
    'Liste des 18 lots BTP standards restaurée',
  'تحديث إعدادات المكتب والقوالب أو الضريبة':
    'Paramètres du cabinet, modèles ou TVA mis à jour',
  'وصل إيداع ملف رخصة البناء الرسمي (Récépissé de dépôt)':
    'Récépissé officiel de dépôt du permis de construire',
};

/**
 * Non-destructive display helper: translates standard seeded tasks, checklist labels,
 * and common system-generated audit phrases to authentic French when lang === 'fr',
 * without ever mutating stored database records.
 */
export function localizeSystemText(
  text?: string | null,
  lang: AppLanguage = 'ar'
): string {
  if (!text) return '';
  if (lang !== 'fr') return text;

  const trimmed = text.trim();
  if (EXACT_SYSTEM_TEXT_FR[trimmed]) {
    return EXACT_SYSTEM_TEXT_FR[trimmed];
  }

  // Pattern-based system phrases
  const paymentMatch = trimmed.match(/^تسجيل دفعة بقيمة (.+) للملف (.+)$/);
  if (paymentMatch) {
    return `Encaissement d’un versement de ${paymentMatch[1]} pour le dossier ${paymentMatch[2]}`;
  }

  const createFileMatch = trimmed.match(/^إنشاء الملف (\S+) بقيمة أتعاب (.+)$/);
  if (createFileMatch) {
    const val = createFileMatch[2] === 'نسبة/شهرية' ? 'pourcentage / mensuel' : createFileMatch[2];
    return `Création du dossier ${createFileMatch[1]} — honoraires : ${val}`;
  }

  const cancelFileMatch = trimmed.match(/^تم إلغاء الملف (\S+) \((.+)\)$/);
  if (cancelFileMatch) {
    return `Dossier ${cancelFileMatch[1]} annulé (${cancelFileMatch[2]})`;
  }

  const clientAddMatch = trimmed.match(/^إضافة الزبون: (.+)$/);
  if (clientAddMatch) {
    return `Client ajouté : ${clientAddMatch[1]}`;
  }

  const backupMatch = trimmed.match(/^إنشاء نسخة احتياطية #(.+)$/);
  if (backupMatch) {
    return `Sauvegarde créée #${backupMatch[1]}`;
  }

  return text;
}
