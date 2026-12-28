import React, { useState } from 'react';
import { ChatText, Clock, PaperPlaneTilt, Check, WarningCircle } from '@phosphor-icons/react';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Panel, PanelContent } from '../ui/Panel.tsx';
import { Textarea } from '../ui/Field.tsx';
import { DateText, Num } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';

interface PortalTask {
  id: string;
  title: string;
  dueDate?: string;
  status: string;
  clientAction?: 'pending' | 'approved' | 'commented';
  clientComment?: string;
}

interface PortalRequiredActionsProps {
  tasks: PortalTask[];
  onAction: (taskId: string, action: 'approve' | 'comment', comment?: string) => Promise<void>;
}

export const PortalRequiredActions: React.FC<PortalRequiredActionsProps> = ({
  tasks,
  onAction,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const [activeCommentTaskId, setActiveCommentTaskId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [submittingTaskId, setSubmittingTaskId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  if (!tasks || tasks.length === 0) {
    return null;
  }

  const handleApprove = async (taskId: string) => {
    setActionError(null);
    setSubmittingTaskId(taskId);
    try {
      await onAction(
        taskId,
        'approve',
        isFr ? 'Validation et accord confirmés par le client' : 'تمت المصادقة والموافقة من طرف الزبون'
      );
    } catch (err: any) {
      setActionError(
        err?.message ||
          (isFr ? 'Impossible d’enregistrer l’approbation, veuillez réessayer' : 'تعذر تسجيل الموافقة، يرجى المحاولة مجدداً')
      );
    } finally {
      setSubmittingTaskId(null);
    }
  };

  const handleSendComment = async (taskId: string) => {
    if (!commentText.trim()) {
      setActionError(isFr ? 'Veuillez saisir votre remarque avant l’envoi' : 'يرجى كتابة نص الملاحظة قبل الإرسال');
      return;
    }
    setActionError(null);
    setSubmittingTaskId(taskId);
    try {
      await onAction(taskId, 'comment', commentText.trim());
      setActiveCommentTaskId(null);
      setCommentText('');
    } catch (err: any) {
      setActionError(
        err?.message ||
          (isFr ? 'Impossible d’envoyer l’observation, veuillez réessayer' : 'تعذر إرسال الملاحظة، يرجى المحاولة مجدداً')
      );
    } finally {
      setSubmittingTaskId(null);
    }
  };

  return (
    <Panel>
      <PanelContent className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[var(--warn)]" />
            <h3 className="text-sm font-bold text-[var(--ink)]">
              {t.portal.requiredActionsTitle} (<Num value={tasks.length} />)
            </h3>
          </div>
          <span className="text-xs text-[var(--mute)]">
            {isFr
              ? 'Points et validations nécessitant votre retour pour poursuivre'
              : 'مهام وموافقات تتطلب رأيك للمتابعة'}
          </span>
        </div>

        {actionError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)] flex items-center gap-2"
          >
            <WarningCircle className="w-4 h-4 shrink-0" weight="fill" aria-hidden="true" />
            <span>{actionError}</span>
          </div>
        )}

        <div className="space-y-3">
          {tasks.map((task) => {
            const isApproved = task.clientAction === 'approved';
            const isCommented = task.clientAction === 'commented';
            const isSubmitting = submittingTaskId === task.id;
            const isCommenting = activeCommentTaskId === task.id;

            return (
              <div
                key={task.id}
                className="p-3.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] space-y-3 transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-bold text-[var(--ink)]">
                        {localizeSystemText(task.title, lang)}
                      </p>
                      {isApproved && (
                        <Tag variant="ok" withCheck>
                          {isFr ? 'Approuvé' : 'تمت الموافقة'}
                        </Tag>
                      )}
                      {isCommented && (
                        <Tag variant="info">{isFr ? 'Observation envoyée' : 'تم إرسال ملاحظة'}</Tag>
                      )}
                      {!isApproved && !isCommented && (
                        <Tag variant="warn">{isFr ? 'En attente de votre retour' : 'بانتظار ردك'}</Tag>
                      )}
                    </div>
                    {task.dueDate && (
                      <div className="flex items-center gap-1 text-xs text-[var(--mute)]">
                        <Clock className="w-3.5 h-3.5" />
                        <span>{isFr ? 'Échéance souhaitée :' : 'الموعد المقترح:'}</span>
                        <DateText value={task.dueDate} />
                      </div>
                    )}
                  </div>

                  {!isApproved && !isCommented && !isCommenting && (
                    <div className="flex items-center gap-2 pt-2 sm:pt-0 shrink-0">
                      <Button
                        size="sm"
                        variant="primary"
                        loading={isSubmitting}
                        icon={<Check className="w-3.5 h-3.5" />}
                        onClick={() => handleApprove(task.id)}
                      >
                        {isFr ? 'Approuver' : 'موافقة'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={isSubmitting}
                        icon={<ChatText className="w-3.5 h-3.5" />}
                        onClick={() => {
                          setActiveCommentTaskId(task.id);
                          setCommentText('');
                        }}
                      >
                        {isFr ? 'Remarque' : 'ملاحظة'}
                      </Button>
                    </div>
                  )}
                </div>

                {(isApproved || isCommented) && task.clientComment && (
                  <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] text-xs text-[var(--ink)] space-y-1">
                    <span className="text-xs text-[var(--mute)] font-semibold block">
                      {isFr ? 'Votre commentaire enregistré :' : 'تعليقكم المسجل:'}
                    </span>
                    <p className="leading-relaxed">{localizeSystemText(task.clientComment, lang)}</p>
                  </div>
                )}

                {isCommenting && (
                  <div className="pt-2 border-t border-[var(--line)] space-y-2.5">
                    <Textarea
                      rows={2}
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder={
                        isFr
                          ? 'Saisissez votre remarque ou question pour l’équipe technique...'
                          : 'اكتب ملاحظتك أو استفسارك هنا للفريق الهندسي...'
                      }
                      className="resize-none"
                      dir={dir}
                    />
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={isSubmitting}
                        onClick={() => {
                          setActiveCommentTaskId(null);
                          setCommentText('');
                        }}
                      >
                        {t.common.cancel}
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        loading={isSubmitting}
                        disabled={!commentText.trim()}
                        icon={<PaperPlaneTilt className="w-3.5 h-3.5" />}
                        onClick={() => handleSendComment(task.id)}
                      >
                        {isFr ? 'Envoyer la remarque' : 'إرسال الملاحظة'}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </PanelContent>
    </Panel>
  );
};
