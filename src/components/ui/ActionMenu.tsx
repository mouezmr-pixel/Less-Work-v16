import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { DotsThreeVertical } from '@phosphor-icons/react';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface ActionMenuItem {
  label: string;
  icon?: React.ReactNode;
  onClick: () => void;
  tone?: 'default' | 'danger' | 'success';
  hidden?: boolean;
  separatorBefore?: boolean;
}

export interface ActionMenuProps {
  items: ActionMenuItem[];
  triggerLabel?: string;
  triggerNode?: React.ReactNode;
  className?: string;
  disabled?: boolean;
}

export const ActionMenu: React.FC<ActionMenuProps> = ({
  items,
  triggerLabel,
  triggerNode,
  className = '',
  disabled = false,
}) => {
  const { t, dir } = useLanguage();
  const resolvedTriggerLabel = triggerLabel ?? t.ui.actionMenuDefault;
  const [isOpen, setIsOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);

  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const visibleItems = items.filter((item) => !item.hidden);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(typeof window !== 'undefined' && window.innerWidth < 640);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || isMobile) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuEl = menuRef.current;
    const menuWidth = menuEl ? menuEl.offsetWidth : 224;
    const menuHeight = menuEl ? menuEl.offsetHeight : 160;

    let top = rect.bottom + 4;
    if (window.innerHeight - rect.bottom < menuHeight + 16 && rect.top > menuHeight) {
      top = Math.max(8, rect.top - menuHeight - 4);
    }

    let left = rect.right - menuWidth;
    if (left < 8) left = 8;
    if (left + menuWidth > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - menuWidth - 8);
    }

    setCoords({ top, left });
  }, [isMobile]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, updatePosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'Tab') {
        setIsOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev + 1) % visibleItems.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusedIndex((prev) => (prev - 1 + visibleItems.length) % visibleItems.length);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, visibleItems.length]);

  useEffect(() => {
    if (isOpen && focusedIndex >= 0 && itemRefs.current[focusedIndex]) {
      itemRefs.current[focusedIndex]?.focus();
    }
  }, [isOpen, focusedIndex]);

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled || visibleItems.length === 0) return;
    setIsOpen((prev) => !prev);
    setFocusedIndex(-1);
  };

  const handleItemClick = (e: React.MouseEvent, item: ActionMenuItem) => {
    e.stopPropagation();
    setIsOpen(false);
    triggerRef.current?.focus();
    item.onClick();
  };

  const getToneClasses = (tone?: 'default' | 'danger' | 'success') => {
    if (tone === 'danger') {
      return 'text-[var(--bad)] hover:bg-[var(--bad-bg)]';
    }
    if (tone === 'success') {
      return 'text-[var(--ok)] hover:bg-[var(--ok-bg)]';
    }
    return 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]';
  };

  const renderContent = () => {
    if (!isOpen || visibleItems.length === 0) return null;

    if (isMobile) {
      return createPortal(
        <div className="fixed inset-0 z-[var(--z-modal)] flex flex-col justify-end" dir={dir}>
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
            onClick={() => setIsOpen(false)}
            aria-hidden="true"
          />

          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={resolvedTriggerLabel}
            className="relative z-[var(--z-sticky)] w-full bg-[var(--surface)] border-t border-[var(--line)] rounded-t-2xl shadow-tinted p-3 pb-8 space-y-1"
          >
            <div className="w-10 h-1 bg-[var(--line)] rounded-md mx-auto mb-3" />
            <div className="text-xs font-semibold text-[var(--mute)] px-3 pb-1">
              {resolvedTriggerLabel}
            </div>
            {visibleItems.map((item, idx) => (
              <React.Fragment key={idx}>
                {item.separatorBefore && (
                  <div className="my-1.5 border-t border-[var(--line)]" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  ref={(el) => { itemRefs.current[idx] = el; }}
                  onClick={(e) => handleItemClick(e, item)}
                  className={`w-full min-h-[44px] py-2.5 px-4 rounded-lg text-sm font-medium flex items-center gap-3 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] text-start cursor-pointer ${getToneClasses(
                    item.tone
                  )}`}
                >
                  {item.icon && <span className="w-5 h-5 shrink-0 flex items-center justify-center">{item.icon}</span>}
                  <span>{item.label}</span>
                </button>
              </React.Fragment>
            ))}
          </div>
        </div>,
        document.body
      );
    }

    return createPortal(
      <div
        ref={menuRef}
        id={menuId}
        role="menu"
        aria-label={resolvedTriggerLabel}
        dir={dir}
        style={{
          position: 'fixed',
          top: `${coords.top}px`,
          left: `${coords.left}px`,
        }}
        className="z-[var(--z-modal)] min-w-56 w-max max-w-[calc(100vw-16px)] bg-[var(--surface)] border border-[var(--line)] rounded-xl shadow-tinted py-1.5 text-start"
      >
        {visibleItems.map((item, idx) => (
          <React.Fragment key={idx}>
            {item.separatorBefore && (
              <div className="my-1 border-t border-[var(--line)]" />
            )}
            <button
              type="button"
              role="menuitem"
              ref={(el) => { itemRefs.current[idx] = el; }}
              tabIndex={focusedIndex === idx ? 0 : -1}
              onClick={(e) => handleItemClick(e, item)}
              className={`w-full min-h-[38px] py-2 px-3.5 text-sm font-medium whitespace-nowrap flex items-center gap-2.5 transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] text-start cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand-text)] focus-visible:bg-[var(--surface-subtle)] ${getToneClasses(
                item.tone
              )}`}
            >
              {item.icon && (
                <span className="w-4 h-4 shrink-0 flex items-center justify-center">
                  {item.icon}
                </span>
              )}
              <span>{item.label}</span>
            </button>
          </React.Fragment>
        ))}
      </div>,
      document.body
    );
  };

  const defaultTriggerClasses =
    'w-9 h-9 min-w-[36px] min-h-[36px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] inline-flex items-center justify-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-controls={isOpen ? menuId : undefined}
        aria-label={resolvedTriggerLabel}
        disabled={disabled || visibleItems.length === 0}
        onClick={handleToggle}
        className={className || defaultTriggerClasses}
      >
        {triggerNode || <DotsThreeVertical className="w-4 h-4" weight="regular" />}
      </button>
      {renderContent()}
    </>
  );
};
