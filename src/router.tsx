import React, { useState, useEffect, useCallback } from 'react';

export interface RouteMatch {
  path: string;
  name:
    | 'login'
    | 'setup'
    | 'invite'
    | 'request-access'
    | 'reset-password'
    | 'today'
    | 'files'
    | 'projects-management'
    | 'file-detail'
    | 'payment-receipt-print'
    | 'fund-receipt-print'
    | 'workshop-report-print'
    | 'contractors'
    | 'contractor-detail'
    | 'contractor-print'
    | 'treasury'
    | 'clients'
    | 'client-detail'
    | 'marketing'
    | 'settings'
    | 'settings-users'
    | 'settings-audit'
    | 'me'
    | 'portal'
    | 'design'
    | 'unknown';
  params: {
    id?: string;
    tab?: string;
    paymentId?: string;
    token?: string;
  };
}

/**
 * Normalizes raw hash into clean path, e.g. "#/files/123/tasks" -> "/files/123/tasks"
 */
export function getHashPath(): string {
  const hash = window.location.hash || '';
  if (!hash || hash === '#' || hash === '#/') {
    return '/today';
  }
  const clean = hash.startsWith('#') ? hash.slice(1) : hash;
  return clean.startsWith('/') ? clean : `/${clean}`;
}

/**
 * Parses current path into route match and params
 */
export function matchRoute(path: string): RouteMatch {
  const segments = path.split('/').filter(Boolean);

  if (segments.length === 0) {
    return { path: '/today', name: 'today', params: {} };
  }

  const [first, second, third, fourth, fifth] = segments;

  if (first === 'login') {
    return { path, name: 'login', params: {} };
  }

  if (first === 'setup') {
    return { path, name: 'setup', params: {} };
  }

  if (first === 'invite') {
    return { path, name: 'invite', params: { token: second } };
  }

  if (first === 'request-access') {
    return { path, name: 'request-access', params: {} };
  }

  if (first === 'reset-password') {
    return { path, name: 'reset-password', params: { token: second } };
  }

  if (first === 'today') {
    return { path, name: 'today', params: {} };
  }

  if (first === 'files') {
    if (!second) {
      return { path, name: 'files', params: {} };
    }
    if (third === 'payments' && fourth && fifth === 'print') {
      return {
        path,
        name: 'payment-receipt-print',
        params: { id: second, paymentId: fourth },
      };
    }
    if (third === 'fund' && fourth === 'receipt' && fifth) {
      return {
        path,
        name: 'fund-receipt-print',
        params: { id: second, paymentId: fifth },
      };
    }
    if (third === 'workshop-report' && fourth === 'print') {
      return {
        path,
        name: 'workshop-report-print',
        params: { id: second },
      };
    }
    return {
      path,
      name: 'file-detail',
      params: { id: second, tab: third },
    };
  }

  if (first === 'projects-management') {
    return { path, name: 'projects-management', params: {} };
  }

  if (first === 'contractors') {
    if (!second) {
      return { path, name: 'contractors', params: {} };
    }
    if (third === 'print') {
      return { path, name: 'contractor-print', params: { id: second } };
    }
    return { path, name: 'contractor-detail', params: { id: second } };
  }

  if (first === 'marketing') {
    return { path, name: 'marketing', params: {} };
  }

  if (first === 'treasury') {
    return { path, name: 'treasury', params: {} };
  }

  if (first === 'clients') {
    if (!second) {
      return { path, name: 'clients', params: {} };
    }
    return {
      path,
      name: 'client-detail',
      params: { id: second },
    };
  }

  if (first === 'settings') {
    if (second === 'users') {
      return { path, name: 'settings-users', params: { tab: 'staff' } };
    }
    if (second === 'audit') {
      return { path, name: 'settings-audit', params: { tab: 'audit' } };
    }
    return { path, name: 'settings', params: { tab: second } };
  }

  if (first === 'me') {
    const fileId = second === 'files' ? third : second;
    return {
      path,
      name: 'me',
      params: { id: fileId },
    };
  }

  if (first === 'portal') {
    return {
      path,
      name: 'portal',
      params: { token: second },
    };
  }

  if (first === 'design') {
    return { path, name: 'design', params: {} };
  }

  return { path, name: 'unknown', params: {} };
}

/**
 * Programmatic navigation helper
 */
export function navigate(to: string): void {
  const clean = to.startsWith('#') ? to.slice(1) : to;
  const target = clean.startsWith('/') ? clean : `/${clean}`;
  if (window.location.hash !== `#${target}`) {
    window.location.hash = `#${target}`;
  }
}

/**
 * Hook to subscribe to hash route changes
 */
export function useRoute(): RouteMatch {
  const [currentPath, setCurrentPath] = useState<string>(() => getHashPath());

  useEffect(() => {
    const handleHashChange = () => {
      setCurrentPath(getHashPath());
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  return matchRoute(currentPath);
}

/**
 * Declarative Link component using hash navigation
 */
export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  children: React.ReactNode;
}

export const Link: React.FC<LinkProps> = ({ to, children, className = '', onClick, ...props }) => {
  const clean = to.startsWith('#') ? to.slice(1) : to;
  const href = `#${clean.startsWith('/') ? clean : `/${clean}`}`;

  const handleClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>) => {
      if (onClick) onClick(e);
      if (!e.defaultPrevented && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        navigate(to);
      }
    },
    [to, onClick]
  );

  return (
    <a href={href} onClick={handleClick} className={className} {...props}>
      {children}
    </a>
  );
};
