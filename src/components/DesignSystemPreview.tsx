import React, { useState } from 'react';
import { DotsThreeVertical, Plus } from '@phosphor-icons/react';
import { Button } from './ui/Button.tsx';
import { Tag } from './ui/Tag.tsx';
import { StatusBadge } from './ui/Badge.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent, PanelFooter } from './ui/Panel.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell, TableSkeleton } from './ui/Table.tsx';
import { Dialog } from './ui/Dialog.tsx';
import { ConfirmDialog } from './ui/ConfirmDialog.tsx';
import { Tabs } from './ui/Tabs.tsx';
import { StatStrip } from './ui/StatStrip.tsx';
import { Breadcrumb } from './ui/Breadcrumb.tsx';
import { PageHead } from './ui/PageHead.tsx';
import { useToast } from './ui/Toast.tsx';
import { Money, Num, Area, DateText, CodeText } from './ui/Format.tsx';
import { WorkshopExpenseForm } from './workshop/WorkshopExpenseForm.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

import { getAlgeriaTodayIso } from '../utils/money';
const SAMPLE_ROWS = [
  { id: 1, code: 'ARCH-2026-001', title: 'فيلا سكنية حي الياسمين', client: 'محمد بلقاسم', amount: 384000, date: '2026-03-15', status: 'in_progress' },
  { id: 2, code: 'ARCH-2026-002', title: 'عمارة تجارية R+4', client: 'سليمان بوزيد', amount: 1250000, date: '2026-02-28', status: 'completed' },
  { id: 3, code: 'ARCH-2026-003', title: 'تسوية رخصة بناء وتعلية', client: 'فاطمة الزهراء', amount: 240000, date: '2026-04-01', status: 'late' },
];

export const DesignSystemPreview: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { dir } = useLanguage();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('components');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [openRowMenu, setOpenRowMenu] = useState<number | null>(null);

  const sampleExistingExpenses = [
    { referenceNo: 'REC-4029', amount: 45000, date: getAlgeriaTodayIso() },
    { referenceNo: 'INV-102', amount: 125000, date: '2026-04-01' },
  ];

  return (
    <div className="space-y-6 pb-12" dir={dir}>
      <PageHead
        breadcrumb={
          <Breadcrumb
            items={[
              { label: 'لوحة القيادة', onClick: onBack },
              { label: 'دليل التصميم والمكونات', active: true },
            ]}
          />
        }
        title="الأساس ونظام المكوّنات"
        meta={
          <>
            <Tag variant="info">navy #1b3a6b</Tag>
            <span>IBM Plex Sans Arabic (14.5px)</span>
            <span>·</span>
            <span>رموز الحالة (ok / warn / bad / info)</span>
          </>
        }
        action={
          <Button
            variant="primary"
            icon={<Plus className="w-4 h-4" />}
            onClick={() => toast.success('إجراء رئيسي واحد')}
          >
            إجراء رئيسي
          </Button>
        }
        secondaryActions={
          <Button variant="secondary" onClick={onBack}>
            رجوع
          </Button>
        }
      />

      <StatStrip
        stats={[
          { label: 'الأتعاب المتفق عليها', value: <Money amount={1874000} />, subtext: '3 ملفات نشطة' },
          { label: 'المقبوض الفعلي', value: <Money amount={1250000} />, tag: <Tag variant="ok">66%</Tag> },
          { label: 'المتبقي للتحصيل', value: <Money amount={624000} />, prominent: true },
          { label: 'المساحة المعمارية', value: <Area value={980} />, subtext: 'متوسط 326 م²' },
        ]}
      />

      <Tabs
        tabs={[
          { id: 'components', label: 'المكوّنات المشتركة', count: 8 },
          { id: 'workshop_expense', label: 'مصاريف الورشة (موبايل)' },
          { id: 'tokens', label: 'الرموز والألوان' },
          { id: 'table_view', label: 'الجداول والقوائم' },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'workshop_expense' && (
        <div className="max-w-md mx-auto space-y-4">
          <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg text-xs text-[var(--mute)]">
            نموذج تسجيل المصاريف الميدانية للورشة: حقل مبلغ كبير، شرائح تصنيف سريعة، إرفاق صورة
            الوصل، وتنبيه فوري عند رصد وصل/مبلغ مكرر (جرب إدخال الوصل REC-4029 أو المبلغ 45000 دج).
          </div>
          <WorkshopExpenseForm
            existingExpenses={sampleExistingExpenses}
            workshopFiles={[
              { id: 'wf-1', code: 'WRK-2026-001', title: 'تهيئة وتفصيل أثاث عيادة طبية' },
              { id: 'wf-2', code: 'WRK-2026-002', title: 'أشغال نجارة وهيكل معدني فيلا عين النعجة' },
            ]}
            onSubmit={async (data) => {
              toast.success(`تم تسجيل مصروف ورشة بقيمة ${data.amount} دج بنجاح`);
            }}
          />
        </div>
      )}

      {activeTab === 'tokens' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Panel>
            <PanelHeader>
              <div>
                <PanelTitle>الرموز الطباعية والعزل ثنائي الاتجاه</PanelTitle>
                <PanelDescription>خط IBM Plex Sans Arabic بمقاس أساسي 14.5px</PanelDescription>
              </div>
            </PanelHeader>
            <PanelContent className="space-y-3">
              <p className="text-xs text-[var(--ink)] leading-relaxed">
                عزل كامل للأرقام والرموز في سياق RTL دون التباس:
              </p>
              <div className="flex flex-wrap gap-4 text-xs font-medium pt-1">
                <span>
                  الأتعاب: <Money amount={384000} />
                </span>
                <span>
                  المساحة: <Area value={320} />
                </span>
                <span>
                  الرمز: <CodeText value="ARCH-2026-0081" />
                </span>
                <span>
                  الهاتف:{' '}
                  <span dir="ltr" className="tabular-nums font-mono">
                    0550 12 34 56
                  </span>
                </span>
              </div>
            </PanelContent>
          </Panel>

          <Panel>
            <PanelHeader>
              <div>
                <PanelTitle>شارات الحالة</PanelTitle>
                <PanelDescription>لوحة دلالية تدعم النمطين الفاتح والداكن</PanelDescription>
              </div>
            </PanelHeader>
            <PanelContent className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <Tag variant="ok" withCheck>
                  مقبوض / مكتمل
                </Tag>
                <Tag variant="warn">يحتاج انتباه / مودع</Tag>
                <Tag variant="bad">متأخر / إشعار</Tag>
                <Tag variant="info">قيد الإنجاز</Tag>
                <Tag variant="neutral">مسودة</Tag>
              </div>
              <div className="text-xs text-[var(--mute)]">
                متغيرات CSS الصريحة: --bg, --surface, --line, --ink, --mute, --brand.
              </div>
            </PanelContent>
          </Panel>
        </div>
      )}

      {activeTab === 'components' && (
        <div className="space-y-6">
          <Panel>
            <PanelHeader>
              <div>
                <PanelTitle>الأزرار (Buttons)</PanelTitle>
                <PanelDescription>
                  الزر الرئيسي بلون الكحلي (#1b3a6b) والزر الثانوي بإطار رقيق
                </PanelDescription>
              </div>
            </PanelHeader>
            <PanelContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary">زر رئيسي</Button>
                <Button variant="secondary">زر ثانوي</Button>
                <Button variant="outline">إطار</Button>
                <Button variant="ghost">شفاف</Button>
                <Button variant="danger">حرج</Button>
                <Button variant="primary" loading>
                  جارٍ المعالجة
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <span className="text-xs text-[var(--mute)] me-2">الأحجام:</span>
                <Button size="sm" variant="secondary">
                  صغير (sm)
                </Button>
                <Button size="md" variant="secondary">
                  متوسط (md)
                </Button>
                <Button size="lg" variant="secondary">
                  كبير (lg)
                </Button>
              </div>
            </PanelContent>
          </Panel>

          <Panel>
            <PanelHeader>
              <div>
                <PanelTitle>النوافذ والتنبيهات</PanelTitle>
                <PanelDescription>نافذة منبثقة بإطار 1px وبلا ظلال ثقيلة</PanelDescription>
              </div>
            </PanelHeader>
            <PanelContent>
              <div className="flex flex-wrap gap-3">
                <Button variant="secondary" onClick={() => setIsDialogOpen(true)}>
                  تجربة Dialog
                </Button>
                <Button variant="secondary" onClick={() => setIsConfirmOpen(true)}>
                  تجربة ConfirmDialog مع سبب
                </Button>
                <Button variant="outline" onClick={() => toast.success('تمت العملية بنجاح')}>
                  تنبيه نجاح
                </Button>
                <Button variant="outline" onClick={() => toast.warning('يرجى الانتباه إلى المدخلات')}>
                  تنبيه تحذير
                </Button>
                <Button variant="outline" onClick={() => toast.error('تعذر استكمال الطلب')}>
                  تنبيه خطأ
                </Button>
              </div>
            </PanelContent>
          </Panel>
        </div>
      )}

      {activeTab === 'table_view' && (
        <Panel>
          <PanelHeader>
            <div>
              <PanelTitle>الجدول المشترك</PanelTitle>
              <PanelDescription>
                رأس باهت، مسافات داخلية مريحة، وأعمدة رقمية محاذاة بوضوح
              </PanelDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => setShowSkeleton(!showSkeleton)}>
              {showSkeleton ? 'عرض البيانات' : 'تجربة التحميل (Skeleton)'}
            </Button>
          </PanelHeader>
          <PanelContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>الرمز</TableHead>
                  <TableHead>اسم المشروع</TableHead>
                  <TableHead>الزبون</TableHead>
                  <TableHead align="end">المبلغ المتفق عليه</TableHead>
                  <TableHead>التاريخ</TableHead>
                  <TableHead>الحالة</TableHead>
                  <TableHead align="center">الإجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {showSkeleton ? (
                  <TableSkeleton rows={3} cols={7} />
                ) : (
                  SAMPLE_ROWS.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        <CodeText value={row.code} />
                      </TableCell>
                      <TableCell className="font-semibold">{row.title}</TableCell>
                      <TableCell>{row.client}</TableCell>
                      <TableCell numeric className="font-semibold">
                        <Money amount={row.amount} />
                      </TableCell>
                      <TableCell>
                        <DateText value={row.date} />
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={row.status} />
                      </TableCell>
                      <TableCell align="center">
                        <div className="relative inline-block">
                          <button
                            type="button"
                            onClick={() => setOpenRowMenu(openRowMenu === row.id ? null : row.id)}
                            className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center text-[var(--mute)] hover:text-[var(--ink)] rounded cursor-pointer"
                            aria-label="قائمة المزيد"
                          >
                            <DotsThreeVertical className="w-4 h-4" weight="regular" />
                          </button>
                          {openRowMenu === row.id && (
                            <div className="absolute start-0 top-full mt-1 w-44 bg-[var(--surface)] border border-[var(--line)] rounded-lg shadow-sm z-20 py-1 text-start">
                              <button
                                type="button"
                                className="w-full px-4 py-2 text-xs text-[var(--ink)] hover:bg-[var(--surface-subtle)] text-start cursor-pointer"
                                onClick={() => {
                                  setOpenRowMenu(null);
                                  toast.info(`عرض ${row.code}`);
                                }}
                              >
                                عرض التفاصيل
                              </button>
                              <button
                                type="button"
                                className="w-full px-4 py-2 text-xs text-[var(--bad)] hover:bg-[var(--surface-subtle)] text-start cursor-pointer border-t border-[var(--line)]"
                                onClick={() => {
                                  setOpenRowMenu(null);
                                  setIsConfirmOpen(true);
                                }}
                              >
                                إلغاء بقيد عكسي
                              </button>
                            </div>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </PanelContent>
          <PanelFooter>
            <span className="text-xs text-[var(--mute)]">
              إجمالي السجلات: <Num value={SAMPLE_ROWS.length} />
            </span>
          </PanelFooter>
        </Panel>
      )}

      <Dialog
        isOpen={isDialogOpen}
        onClose={() => setIsDialogOpen(false)}
        title="نافذة تفاعلية"
        description="مبنية بإطار 1px وبلا ظلال ثقيلة."
        footer={
          <>
            <Button variant="secondary" onClick={() => setIsDialogOpen(false)}>
              إغلاق
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setIsDialogOpen(false);
                toast.success('تم الحفظ');
              }}
            >
              حفظ
            </Button>
          </>
        }
      >
        <p className="text-xs text-[var(--ink)] leading-relaxed">
          تلتزم النافذة بمتغيرات التصميم الموحدة وإمكانية الوصول الكاملة.
        </p>
      </Dialog>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        onClose={() => setIsConfirmOpen(false)}
        title="تأكيد إلغاء المعاملة بقيد عكسي"
        message="لا تُحذف العمليات؛ التصحيح يتم دائماً بقيد عكسي مسبب."
        variant="danger"
        confirmText="تأكيد القيد العكسي"
        requireReason={true}
        onConfirm={(reason) => {
          setIsConfirmOpen(false);
          toast.success(`تم تسجيل القيد العكسي: ${reason}`);
        }}
      />
    </div>
  );
};
