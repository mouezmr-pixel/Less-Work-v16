import React, { useEffect, useState } from 'react';
import { TOKEN_STORAGE_KEY } from '../../services/api.ts';

type Status = { enabled: boolean; missing: string[]; username: string; tools: { name: string; group: string }[] };

async function call(path: string, method = 'GET') {
  const res = await fetch(path, { method, headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_STORAGE_KEY)}` } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const GROUPS: Record<string, string> = { read: 'قراءة', write: 'إضافة وتعديل', delete: 'حذف', payments: 'دفعات', users: 'مستخدمون', settings: 'إعدادات' };

export const McpTab: React.FC = () => {
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const url = `${window.location.origin}/mcp`;

  useEffect(() => { call('/api/mcp/status').then(setStatus).catch((e) => setMessage(e.message)); }, []);

  const test = async () => {
    setBusy(true); setMessage('');
    try { await call('/api/mcp/test', 'POST'); setMessage('نجح الاختبار: حساب MCP يسجل الدخول ويقرأ البيانات.'); }
    catch (e) { setMessage(`فشل الاختبار: ${(e as Error).message}`); }
    setBusy(false);
  };

  return (
    <div className="space-y-4 text-sm">
      <h2 className="text-lg font-bold">ربط الذكاء الاصطناعي (MCP)</h2>
      <p>يسمح لـ Claude أو ChatGPT بقراءة بيانات المكتب وتنفيذ عمليات محددة بصلاحيات حساب واحد.</p>
      {status && (
        <div className="p-4 rounded-xl border border-[var(--line)] space-y-2">
          <p className="font-bold">{status.enabled ? `مفعّل — الحساب: ${status.username}` : 'غير مفعّل'}</p>
          {!status.enabled && <p>أضف هذه المتغيرات في Render ثم أعد النشر: <bdi dir="ltr">{status.missing.join(', ')}</bdi> (رمز MCP_TOKEN من 32 حرفاً على الأقل).</p>}
          <p>عنوان الموصل:</p>
          <code dir="ltr" className="block break-all">{url}</code>\n          <p>أضف ترويسة المصادقة التالية في إعدادات عميل MCP، ولا تضع الرمز داخل الرابط:</p>\n          <code dir="ltr" className="block break-all">Authorization: Bearer YOUR_MCP_TOKEN</code>
          <button type="button" onClick={test} disabled={busy || !status.enabled} className="px-4 py-2 rounded-full bg-[var(--accent,#0066cc)] text-white disabled:opacity-50">
            {busy ? 'جارٍ الاختبار…' : 'اختبار الاتصال'}
          </button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {status && (
        <div>
          <h3 className="font-bold">العمليات المسموحة ({status.tools.length})</h3>
          <ul>{status.tools.map((t) => <li key={t.name}><bdi dir="ltr">{t.name}</bdi> — {GROUPS[t.group]}</li>)}</ul>
        </div>
      )}
    </div>
  );
};
