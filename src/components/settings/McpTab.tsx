import React, { useEffect, useState } from 'react';
import { TOKEN_STORAGE_KEY } from '../../services/api.ts';

type Status = { enabled: boolean; missing: string[]; username: string; readOnly: boolean; tools: { name: string; group: string }[] };

async function call(path: string, method = 'GET') {
  const res = await fetch(path, { method, headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_STORAGE_KEY)}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// [Arabic, French]
const GROUPS: Record<string, [string, string]> = {
  read: ['قراءة', 'Lecture'],
  write: ['إضافة وتعديل', 'Ajout et modification'],
  payments: ['العمليات المالية', 'Opérations financières'],
  delete: ['حذف', 'Suppression'],
  users: ['المستخدمون', 'Utilisateurs'],
  settings: ['الإعدادات والخدمات', 'Paramètres et services'],
};

export const McpTab: React.FC<{ isFr?: boolean }> = ({ isFr = false }) => {
  const t = (ar: string, fr: string) => (isFr ? fr : ar);
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const url = `${window.location.origin}/mcp/MCP_TOKEN`;

  useEffect(() => { call('/api/mcp/status').then(setStatus).catch((e) => setMessage(e.message)); }, []);

  const test = async () => {
    setBusy(true); setMessage('');
    try {
      const { role } = await call('/api/mcp/test', 'POST');
      setMessage(t(`نجح الاختبار. دور حساب MCP: ${role}`, `Test réussi. Rôle du compte MCP : ${role}`));
    } catch (e) { setMessage(`${t('فشل الاختبار', 'Échec du test')}: ${(e as Error).message}`); }
    setBusy(false);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setMessage(t('نُسخ الرابط. ضع رمزك مكان MCP_TOKEN.', 'Lien copié. Remplacez MCP_TOKEN par votre jeton.')); }
    catch { setMessage(t('تعذر النسخ، انسخ الرابط يدوياً.', 'Copie impossible, copiez le lien manuellement.')); }
  };

  return (
    <div className="space-y-4 text-sm">
      <h2 className="text-lg font-bold">{t('ربط الذكاء الاصطناعي (MCP)', 'Connexion IA (MCP)')}</h2>
      <p>{t('يسمح لـ Claude أو ChatGPT بقراءة بيانات المكتب وتنفيذ العمليات بصلاحيات حساب واحد.', 'Permet à Claude ou ChatGPT de lire les données du bureau et d’agir avec les droits d’un seul compte.')}</p>
      {status && (
        <div className="p-4 rounded-xl border border-[var(--line)] space-y-2">
          <p className="font-bold">
            {status.enabled ? `${t('مفعّل — الحساب', 'Activé — compte')}: ${status.username}` : t('غير مفعّل', 'Désactivé')}
            {status.readOnly && ` (${t('قراءة فقط', 'lecture seule')})`}
          </p>
          {!status.enabled && (
            <p>{t('أضف هذه المتغيرات في Render ثم أعد النشر:', 'Ajoutez ces variables sur Render puis redéployez :')} <bdi dir="ltr">{status.missing.join(', ')}</bdi> {t('(رمز MCP_TOKEN من 32 حرفاً على الأقل).', '(MCP_TOKEN : 32 caractères minimum).')}</p>
          )}
          <p>{t('رابط الموصل (عامله ككلمة سر):', 'Lien du connecteur (à traiter comme un mot de passe) :')}</p>
          <code dir="ltr" className="block break-all">{url}</code>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copy} className="px-4 py-2 rounded-full border border-[var(--line)]">{t('نسخ الرابط', 'Copier le lien')}</button>
            <button type="button" onClick={test} disabled={busy || !status.enabled} className="px-4 py-2 rounded-full bg-[var(--accent,#0066cc)] text-white disabled:opacity-50">
              {busy ? t('جارٍ الاختبار…', 'Test en cours…') : t('اختبار الاتصال', 'Tester la connexion')}
            </button>
          </div>
          <p>{t('في Claude: الإعدادات ← Connectors ← Add custom connector، ثم الصق الرابط.', 'Dans Claude : Paramètres → Connectors → Add custom connector, puis collez le lien.')}</p>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {status && (
        <div className="space-y-2">
          <h3 className="font-bold">{t('العمليات المسموحة', 'Opérations autorisées')} ({status.tools.length})</h3>
          {Object.entries(GROUPS).map(([group, [ar, fr]]) => {
            const list = status.tools.filter((x) => x.group === group);
            return (
              <details key={group} className="rounded-xl border border-[var(--line)] p-3">
                <summary>{t(ar, fr)} — {list.length ? list.length : t('غير مفعّلة', 'désactivé')}</summary>
                {list.length
                  ? <p dir="ltr" className="mt-2 break-words">{list.map((x) => x.name).join(', ')}</p>
                  : <p className="mt-2">{t('للتفعيل أضف إلى MCP_ALLOW:', 'Pour activer, ajoutez à MCP_ALLOW :')} <bdi dir="ltr">{group}</bdi></p>}
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
};
