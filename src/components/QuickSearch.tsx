import { useEffect, useState } from 'react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { navigate } from '../router.tsx';
import type { FileItem } from '../types/index.ts';

type SearchFile = FileItem & { clientName?: string };
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { Dialog } from './ui/Dialog.tsx';

// أ/إ/آ → ا, ة → ه, ى → ي so typing without hamza still matches
const norm = (s = '') => s.toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');

export function QuickSearch({ files, mobile = false }: { files: SearchFile[]; mobile?: boolean }) {
  const { lang } = useLanguage();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const label = lang === 'fr' ? 'Recherche rapide' : 'بحث سريع';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        setQ('');
        setOpen(true);
      }
    };
    if (mobile) return; // one shortcut listener only
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const words = norm(q).split(/\s+/).filter(Boolean);
  const results = files
    .filter((f) => {
      const text = norm(`${f.code} ${f.title} ${f.clientName ?? ''}`);
      return words.every((w) => text.includes(w));
    })
    .slice(0, 8);
  const go = (id: string) => {
    setOpen(false);
    navigate(`/files/${id}`);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { setQ(''); setOpen(true); }}
        aria-label={label}
        title={`${label} (Ctrl+K)`}
        className={mobile
          ? "no-print md:hidden fixed end-4 top-[calc(6px+env(safe-area-inset-top,0px))] z-[var(--z-overlay)] w-12 h-12 grid place-items-center rounded-full bg-[var(--brand)] text-[var(--brand-ink)] shadow-tinted cursor-pointer"
          : "min-h-[36px] px-3 flex items-center gap-2 rounded-lg border border-[var(--line)] text-xs text-[var(--mute)] cursor-pointer"}
      >
        <MagnifyingGlass size={mobile ? 20 : 16} weight="regular" />
        {!mobile && <span>{label} · Ctrl+K</span>}
      </button>
      {open && (
        <Dialog isOpen onClose={() => setOpen(false)} title={label}>
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && results[0] && go(results[0].id)}
            placeholder={lang === 'fr' ? 'Client, projet ou code' : 'الزبون أو المشروع أو الرمز'}
            aria-label={label}
            className="w-full min-h-[44px] px-3 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
          />
          <ul className="mt-2">
            {results.map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => go(f.id)} className="w-full text-start p-2.5 rounded-lg hover:bg-[var(--surface-subtle)] cursor-pointer">
                  <span className="block font-semibold text-[var(--ink)]">{f.title}</span>
                  <span className="block text-xs text-[var(--mute)]"><bdi>{f.code}</bdi> · {f.clientName}</span>
                </button>
              </li>
            ))}
          </ul>
          {results.length === 0 && <p className="p-2 text-[var(--mute)]">{lang === 'fr' ? 'Aucun résultat' : 'لا نتائج'}</p>}
        </Dialog>
      )}
    </>
  );
}
