import React, { useEffect, useState } from 'react';
import { TOKEN_STORAGE_KEY } from '../../services/api.ts';
import { TOOL_LABELS } from './mcpLabels.ts';
import { formatDateTime } from '../../utils/format.ts';

type Connection = { name: string; lastSeenAt: string };
type Tool = { name: string; group: string; on: boolean };
type Member = { id: string; name: string; role: string; disabled: boolean; enabled: boolean; groups: string[]; maxGroups: string[]; connections: Connection[] };
type Status = {
  on: boolean;
  readOnly: boolean;
  me: { enabled: boolean; hasLink: boolean; tools: string[]; connections: Connection[] };
  catalog: Tool[];
  service?: { configured: boolean; missing: string[]; username: string; connections: Connection[] };
  users?: Member[];
};

async function call(path: string, method = 'GET', body?: unknown) {
  const res = await fetch(path, {
    method,
    headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_STORAGE_KEY)}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// [Arabic, French]
const GROUPS: Record<string, [string, string]> = {
  read: ['قراءة البيانات', 'Lecture'],
  write: ['إضافة وتعديل', 'Ajout et modification'],
  payments: ['العمليات المالية', 'Opérations financières'],
  delete: ['الحذف والإلغاء', 'Suppression'],
  users: ['حسابات المستخدمين', 'Comptes utilisateurs'],
  settings: ['الإعدادات والخدمات', 'Paramètres et services'],
};

const DAY = 24 * 60 * 60 * 1000;
const ROLES: Record<string, [string, string]> = { manager: ['مسير', 'Gérant'], architect: ['مهندس معماري', 'Architecte'], workshop_lead: ['مسؤول الورشة', 'Chef de chantier'], finance: ['المالية', 'Finance'], viewer: ['مشاهدة فقط', 'Lecture seule'] };

const Dot: React.FC<{ on: boolean }> = ({ on }) => (
  <span aria-hidden className={`inline-block w-2 h-2 rounded-full shrink-0 ${on ? 'bg-[var(--ok)]' : 'bg-[var(--line)]'}`} />
);

const Switch: React.FC<{ on: boolean; label: string; disabled?: boolean; onClick: () => void }> = ({ on, label, disabled, onClick }) => (
  <button
    type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick}
    className={`flex w-11 h-6 p-0.5 rounded-full shrink-0 transition-colors disabled:opacity-40 ${on ? 'bg-[var(--ok)] justify-end' : 'bg-[var(--line)] justify-start'}`}
  >
    <span className="w-5 h-5 rounded-full bg-white shadow" />
  </button>
);

const panel = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)] divide-y divide-[var(--line)]';
const pill = 'px-4 py-2 rounded-full border border-[var(--line)] disabled:opacity-50';
const card = 'rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4';

export const McpTab: React.FC<{ isFr?: boolean }> = ({ isFr = false }) => {
  const t = (ar: string, fr: string) => (isFr ? fr : ar);
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');

  const load = () => call('/api/mcp/status').then(setStatus).catch((e) => setMessage(e.message));
  useEffect(() => { load(); }, []);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setMessage('');
    try { await work(); } catch (e) { setMessage((e as Error).message); }
    await load();
    setBusy(false);
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setMessage(t('نُسخ الرابط.', 'Lien copié.')); }
    catch { setMessage(t('تعذر النسخ، انسخ الرابط يدوياً.', 'Copie impossible, copiez le lien manuellement.')); }
  };

  if (!status) return <p role="status" className="text-sm">{message || t('جارٍ التحميل…', 'Chargement…')}</p>;

  const { catalog, me, service, users } = status;
  const isManager = Boolean(users);
  const allowed = catalog.filter((x) => x.on).map((x) => x.name);
  const setAllowed = (names: string[]) => run(() => call('/api/mcp/policy', 'PUT', { allowed: names }));
  const setMember = (m: Member, enabled: boolean, groups: string[]) => run(() => call(`/api/mcp/users/${m.id}`, 'PUT', { enabled, groups }));

  const connections = [
    ...(service?.connections ?? []).map((c) => ({ ...c, owner: service!.username || t('حساب الخدمة', 'Compte de service') })),
    ...(users ? users.flatMap((u) => u.connections.map((c) => ({ ...c, owner: u.name }))) : me.connections.map((c) => ({ ...c, owner: t('أنت', 'Vous') }))),
  ].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));

  return (
    <div className="space-y-6 text-sm">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><Dot on={status.on} />{t('ربط الذكاء الاصطناعي (MCP)', 'Connexion IA (MCP)')}</h2>
          <p className="text-[var(--ink)] opacity-70">
            {status.on ? t('يمكن لـ Claude أو ChatGPT العمل على بيانات المكتب ضمن الصلاحيات أدناه.', 'Claude ou ChatGPT peuvent agir dans les limites ci-dessous.') : t('الربط متوقف لجميع الحسابات.', 'La connexion est coupée pour tous les comptes.')}
            {status.readOnly && ` ${t('الخادم في وضع القراءة فقط.', 'Serveur en lecture seule.')}`}
          </p>
        </div>
        {isManager && <Switch on={status.on} disabled={busy} label={t('تشغيل الربط', 'Activer la connexion')} onClick={() => run(() => call('/api/mcp/policy', 'PUT', { on: !status.on }))} />}
      </header>

      {message && <p role="status" className="rounded-xl border border-[var(--line)] p-3">{message}</p>}

      <section className="space-y-2">
        <h3 className="font-bold">{t('الأدوات المربوطة', 'Outils connectés')}</h3>
        <div className={panel}>
          {connections.length === 0 && <p className="p-3 opacity-70">{t('لم تتصل أي أداة بعد. أنشئ رابطك وأضفه في Claude أو ChatGPT.', 'Aucun outil connecté. Créez votre lien et ajoutez-le dans Claude ou ChatGPT.')}</p>}
          {connections.map((c) => (
            <div key={c.owner + c.name} className="flex items-center gap-3 p-3">
              <Dot on={status.on && Date.now() - Date.parse(c.lastSeenAt) < DAY} />
              <bdi className="font-medium">{c.name}</bdi>
              <span className="opacity-70">{c.owner}</span>
              <span className="ms-auto opacity-70" dir="ltr">{formatDateTime(c.lastSeenAt)}</span>
            </div>
          ))}
        </div>
        <p className="text-xs opacity-60">{t('النقطة الخضراء: اتصال خلال آخر 24 ساعة.', 'Point vert : activité durant les dernières 24 h.')}</p>
      </section>

      <section className="space-y-2">
        <h3 className="font-bold">{t('رابطي الشخصي', 'Mon lien personnel')}</h3>
        <div className={`${card} space-y-3`}>
          {!me.enabled ? (
            <p>{isManager ? t('فعّل حسابك في قائمة «صلاحيات الحسابات» أسفل الصفحة.', 'Activez votre compte dans « Accès des comptes » plus bas.') : t('اطلب من صاحب المكتب تفعيل الربط لحسابك.', 'Demandez au responsable d’activer la connexion pour votre compte.')}</p>
          ) : (
            <>
              <p>{me.hasLink ? t('لديك رابط فعّال. إنشاء رابط جديد يلغي القديم.', 'Vous avez un lien actif. Un nouveau lien annule l’ancien.') : t('أنشئ رابطاً ثم الصقه في Claude: الإعدادات ← Connectors ← Add custom connector.', 'Créez un lien puis collez-le dans Claude : Paramètres → Connectors.')}</p>
              {link && (
                <>
                  <code dir="ltr" className="block break-all">{link}</code>
                  <p className="font-medium">{t('يظهر مرة واحدة فقط. عامله ككلمة سر.', 'Affiché une seule fois. Traitez-le comme un mot de passe.')}</p>
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} className={pill} onClick={() => run(async () => setLink(window.location.origin + (await call('/api/mcp/me/link', 'POST')).path))}>{t('إنشاء رابط', 'Créer un lien')}</button>
                {link && <button type="button" className={pill} onClick={copy}>{t('نسخ الرابط', 'Copier')}</button>}
                {me.hasLink && <button type="button" disabled={busy} className={`${pill} text-red-600`} onClick={() => run(async () => { await call('/api/mcp/me/link', 'DELETE'); setLink(''); })}>{t('إلغاء الرابط', 'Révoquer')}</button>}
              </div>
            </>
          )}
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="font-bold">{isManager ? t('العمليات المسموحة في المكتب', 'Opérations autorisées au bureau') : t('ما يمكن لحسابك تنفيذه', 'Ce que votre compte peut faire')} ({allowed.length})</h3>
        <div className={panel}>
          {Object.entries(GROUPS).map(([group, [ar, fr]]) => {
            const list = catalog.filter((x) => x.group === group);
            if (!list.length) return null;
            const count = list.filter((x) => x.on).length;
            const names = list.map((x) => x.name);
            return (
              <div key={group} className="flex items-start gap-3 p-3">
                <details className="flex-1 min-w-0">
                  <summary className="cursor-pointer flex items-center gap-2"><Dot on={count > 0} /><span className="font-medium">{t(ar, fr)}</span><span className="opacity-60" dir="ltr">{count}/{list.length}</span></summary>
                  <ul className="mt-2 grid sm:grid-cols-2 gap-x-6">
                    {list.map((x) => (
                      <li key={x.name} className="flex items-center gap-2 py-1.5">
                        <Dot on={x.on} />
                        <span className="flex-1 min-w-0" title={x.name}>{TOOL_LABELS[x.name]?.[isFr ? 1 : 0] ?? x.name}</span>
                        {isManager && <Switch on={x.on} disabled={busy} label={x.name} onClick={() => setAllowed(x.on ? allowed.filter((n) => n !== x.name) : [...allowed, x.name])} />}
                      </li>
                    ))}
                  </ul>
                </details>
                {isManager && <Switch on={count > 0} disabled={busy} label={t(ar, fr)} onClick={() => setAllowed(count ? allowed.filter((n) => !names.includes(n)) : [...allowed, ...names])} />}
              </div>
            );
          })}
        </div>
      </section>

      {users && (
        <section className="space-y-2">
          <h3 className="font-bold">{t('صلاحيات الحسابات', 'Accès des comptes')}</h3>
          <div className={panel}>
            {users.map((m) => (
              <div key={m.id} className="p-3 space-y-2">
                <div className="flex items-center gap-3">
                  <Dot on={m.enabled && !m.disabled && status.on} />
                  <span className="font-medium">{m.name}</span>
                  <span className="opacity-60">{ROLES[m.role] ? t(...ROLES[m.role]) : m.role}</span>
                  <span className="ms-auto">
                    <Switch on={m.enabled} disabled={busy || m.disabled} label={m.name} onClick={() => setMember(m, !m.enabled, m.groups)} />
                  </span>
                </div>
                {m.enabled && (
                  <div className="flex flex-wrap gap-2">
                    {m.maxGroups.map((g) => {
                      const on = m.groups.includes(g);
                      return (
                        <button key={g} type="button" aria-pressed={on} disabled={busy} onClick={() => setMember(m, true, on ? m.groups.filter((x) => x !== g) : [...m.groups, g])}
                          className={`px-3 py-1 rounded-full border text-xs ${on ? 'border-[var(--ok)] bg-[var(--ok-bg)] text-[var(--ok)]' : 'border-[var(--line)] opacity-70'}`}>
                          {t(...GROUPS[g])}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="text-xs opacity-60">{t('إيقاف حساب يلغي رابطه. صلاحيات الدور في التطبيق تبقى سارية فوق هذه الاختيارات.', 'Désactiver un compte annule son lien. Les droits du rôle restent appliqués.')}</p>
        </section>
      )}

      {service && (
        <details className={card}>
          <summary className="cursor-pointer font-medium">{t('متقدم: حساب الخدمة (متغيرات Render)', 'Avancé : compte de service (variables Render)')}</summary>
          <div className="pt-3 space-y-2">
            {service.configured ? <p>{t('مفعّل بالحساب', 'Actif avec le compte')}: <bdi>{service.username}</bdi></p> : <p>{t('غير مُعدّ. المتغيرات الناقصة:', 'Non configuré. Variables manquantes :')} <bdi dir="ltr">{service.missing.join(', ')}</bdi></p>}
            <code dir="ltr" className="block break-all">{window.location.origin}/mcp/MCP_TOKEN</code>
            <button type="button" disabled={busy || !service.configured} className={pill} onClick={() => run(async () => { await call('/api/mcp/test', 'POST'); setMessage(t('نجح الاختبار.', 'Test réussi.')); })}>{t('اختبار الاتصال', 'Tester la connexion')}</button>
          </div>
        </details>
      )}
    </div>
  );
};
