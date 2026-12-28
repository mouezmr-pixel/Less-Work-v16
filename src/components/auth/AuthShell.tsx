import React from 'react';
import { BrandMark } from '../ui/BrandMark.tsx';
import { ThemeToggle } from '../ui/ThemeToggle.tsx';
import { LanguageToggle } from '../ui/LanguageToggle.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface AuthShellProps {
  title: string;
  subtitle: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export const AuthShell: React.FC<AuthShellProps> = ({
  title,
  subtitle,
  footer,
  children,
}) => {
  const { dir } = useLanguage();

  return (
    <div
      className="min-h-dvh bg-[var(--bg)] text-[var(--ink)] flex flex-col justify-center items-center p-4 sm:p-6 font-sans"
      dir={dir}
    >
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-end gap-2">
          <LanguageToggle />
          <ThemeToggle />
        </div>

        <header className="text-center space-y-2.5">
          <div className="flex justify-center">
            <BrandMark size="lg" variant="solid" />
          </div>
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink)] tracking-tight">
              {title}
            </h1>
            <p className="text-sm text-[var(--mute)] leading-relaxed">
              {subtitle}
            </p>
          </div>
        </header>

        <main>{children}</main>

        {footer && <footer className="text-center">{footer}</footer>}
      </div>
    </div>
  );
};
