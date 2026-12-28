import React from 'react';
import { WarningCircle, ArrowsClockwise } from '@phosphor-icons/react';
import { Button } from './Button.tsx';
import { ar } from '../../i18n/ar.ts';
import { fr } from '../../i18n/fr.ts';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

function getActiveDict() {
  if (typeof document !== 'undefined' && document.documentElement?.lang === 'fr') {
    return { dict: fr, dir: 'ltr' as const };
  }
  return { dict: ar, dir: 'rtl' as const };
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const { dict } = getActiveDict();
    return {
      hasError: true,
      errorMessage: error?.message || dict.ui.errorBoundaryFallback,
    };
  }

  render() {
    if (this.state.hasError) {
      const { dict, dir } = getActiveDict();
      return (
        <div
          className="min-h-dvh bg-[var(--bg)] text-[var(--ink)] flex items-center justify-center p-4"
          dir={dir}
        >
          <div className="max-w-md w-full bg-[var(--surface)] border border-[var(--line)] rounded-xl p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] flex items-center justify-center mx-auto">
              <WarningCircle className="w-6 h-6" weight="regular" />
            </div>
            <div className="space-y-1">
              <h1 className="text-lg font-bold text-[var(--ink)]">{dict.ui.errorBoundaryTitle}</h1>
              <p className="text-sm text-[var(--mute)] leading-relaxed">
                {this.state.errorMessage}
              </p>
            </div>
            <Button
              variant="primary"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.reload();
              }}
              icon={<ArrowsClockwise className="w-4 h-4" weight="regular" />}
            >
              {dict.ui.errorBoundaryReload}
            </Button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
