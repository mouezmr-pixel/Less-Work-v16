import { useState, useEffect, useCallback, useRef } from 'react';
import {
  api,
  getStoredUser,
  setStoredUser,
  getStoredToken,
  setStoredToken,
} from '../services/api.ts';
import { User, Client, Settings, AuditLogRecord } from '../types/index.ts';
import { useRoute, navigate } from '../router.tsx';

export function useAppData(toast: {
  success: (m: string) => void;
  error: (m: string) => void;
  info: (m: string) => void;
}) {
  const route = useRoute();
  const routeNameRef = useRef(route.name);
  routeNameRef.current = route.name;

  const toastRef = useRef(toast);
  toastRef.current = toast;

  const [hasManager, setHasManager] = useState<boolean | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(() => getStoredUser());
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);

  // Selected file detail
  const [selectedFileData, setSelectedFileData] = useState<any | null>(null);
  const [isLoadingFileDetail, setIsLoadingFileDetail] = useState(false);

  // App data cache
  const [isLoadingAppData, setIsLoadingAppData] = useState(false);
  const [appDataError, setAppDataError] = useState<string | null>(null);
  const [dashboardOverview, setDashboardOverview] = useState<any | null>(null);
  const [filesList, setFilesList] = useState<any[]>([]);
  const [clientsList, setClientsList] = useState<
    (Client & { propertiesCount: number; filesCount: number })[]
  >([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [isLoadingAuditLogs, setIsLoadingAuditLogs] = useState(false);
  const [storageStatus, setStorageStatus] = useState<{
    type: 'postgres' | 'file';
    isPersistent: boolean;
    isProduction: boolean;
    showWarningBanner: boolean;
  } | null>(null);

  // Confirmation dialog state
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    variant?: 'primary' | 'danger';
    onConfirm: () => void;
  }>({ isOpen: false, title: '', message: '', variant: 'primary', onConfirm: () => {} });

  const loadAppData = useCallback(async () => {
    setIsLoadingAppData(true);
    setAppDataError(null);
    try {
      const [dash, files, clients, sett, stStatus] = await Promise.all([
        api.getDashboardOverview(),
        api.getFiles(),
        api.getClients(),
        api.getSettings(),
        api.getStorageStatus().catch(() => null),
      ]);
      setDashboardOverview(dash);
      setFilesList(files);
      setClientsList(clients);
      setSettings(sett);
      if (stStatus) setStorageStatus(stStatus);
    } catch (err: any) {
      console.error('Failed loading app data:', err);
      setAppDataError(err?.message || 'تعذر تحميل بيانات لوحة المتابعة من الخادم');
    } finally {
      setIsLoadingAppData(false);
    }
  }, []);

  const refreshUsersOnly = useCallback(async (roleOverride?: string) => {
    const role = roleOverride || currentUser?.role;
    if (role === 'manager') {
      const users = await api.getUsers().catch(() => []);
      setAllUsers(users);
    } else if (role && role !== 'client') {
      const assignable = await api.getAssignableUsers().catch(() => []);
      setAllUsers(assignable as any);
    }
  }, [currentUser?.role]);

  const checkAuthAndInit = useCallback(async () => {
    try {
      setIsLoadingAuth(true);
      const status = await api.getAuthStatus();
      setHasManager(status.hasManager);

      if (!status.hasManager) {
        setIsLoadingAuth(false);
        return;
      }

      const activeToken = getStoredToken();
      const publicRoutes = ['login', 'portal', 'request-access', 'invite', 'reset-password', 'setup'];

      if (!activeToken) {
        setCurrentUser(null);
        setStoredUser(null);
        setIsLoadingAuth(false);
        if (
          !publicRoutes.includes(routeNameRef.current) &&
          !window.location.pathname.startsWith('/portal/')
        ) {
          navigate('/login');
        }
        return;
      }

      try {
        const me = await api.getMe();
        setCurrentUser(me);
        setStoredUser(me);

        if (me.role !== 'client') {
          await Promise.all([
            refreshUsersOnly(me.role),
            loadAppData(),
          ]);
        }
      } catch {
        api.logout().catch(() => {});
        setCurrentUser(null);
        setStoredUser(null);
        setStoredToken(null);
        if (
          !publicRoutes.includes(routeNameRef.current) &&
          !window.location.pathname.startsWith('/portal/')
        ) {
          navigate('/login');
        }
      }
    } catch (err) {
      console.error('Failed to init auth status:', err);
    } finally {
      setIsLoadingAuth(false);
    }
  }, [loadAppData, refreshUsersOnly]);

  // Run initial auth & workspace check ONCE on mount (never re-fetch all data on every hash navigation)
  useEffect(() => {
    checkAuthAndInit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handleSessionExpired = () => {
      setCurrentUser(null);
      setSelectedFileData(null);
      toastRef.current.info('انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً');
      navigate('/login');
    };
    window.addEventListener('auth:session-expired', handleSessionExpired);
    return () => window.removeEventListener('auth:session-expired', handleSessionExpired);
  }, []);

  // Protect private routes when logged out without re-fetching auth
  useEffect(() => {
    if (isLoadingAuth || hasManager === null || !hasManager) return;
    const publicRoutes = ['login', 'portal', 'request-access', 'invite', 'reset-password', 'setup'];
    if (
      !currentUser &&
      !publicRoutes.includes(route.name) &&
      !window.location.pathname.startsWith('/portal/')
    ) {
      navigate('/login');
    }
  }, [route.name, currentUser, isLoadingAuth, hasManager]);

  // Fetch file details when entering/switching file-detail or print routes
  useEffect(() => {
    if (
      (route.name === 'file-detail' ||
        route.name === 'payment-receipt-print' ||
        route.name === 'workshop-report-print') &&
      route.params.id
    ) {
      const fid = route.params.id;
      setSelectedFileData((prev: any) => (prev?.file?.id === fid ? prev : null));
      setIsLoadingFileDetail(true);
      api
        .getFile(fid)
        .then((data) => setSelectedFileData(data))
        .catch((err: any) => {
          toastRef.current.error(err.message || 'خطأ في تحميل تفاصيل الملف');
          navigate('/files');
        })
        .finally(() => setIsLoadingFileDetail(false));
    }
  }, [route.name, route.params.id]);

  const refreshAuditLogs = useCallback(async () => {
    if (currentUser?.role !== 'manager') return;
    setIsLoadingAuditLogs(true);
    try {
      const logs = await api.getAuditLogs();
      setAuditLogs(logs);
    } catch (err) {
      console.error('Failed loading audit logs:', err);
    } finally {
      setIsLoadingAuditLogs(false);
    }
  }, [currentUser?.role]);

  useEffect(() => {
    if (route.name === 'settings-audit' && currentUser?.role === 'manager') {
      refreshAuditLogs();
    }
  }, [route.name, currentUser?.role, refreshAuditLogs]);

  useEffect(() => {
    if (currentUser && route.name === 'login') {
      navigate(currentUser.role === 'client' ? '/me' : '/today');
    }
  }, [currentUser, route.name]);

  const handleLoginSuccess = (user: User) => {
    setCurrentUser(user);
    if (user.role === 'client') {
      navigate('/me');
    } else {
      loadAppData();
      refreshUsersOnly(user.role);
      navigate('/today');
    }
    toastRef.current.success(`مرحباً بك ${user.displayName}`);
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch (err) {
      console.error('Logout error:', err);
    } finally {
      setCurrentUser(null);
      setStoredUser(null);
      setStoredToken(null);
      setSelectedFileData(null);
      setAllUsers([]);
      setFilesList([]);
      setClientsList([]);
      setAuditLogs([]);
      navigate('/login');
      toastRef.current.info('تم تسجيل الخروج بنجاح');
    }
  };

  const refreshFileDetail = useCallback(async (explicitFileId?: string) => {
    const fid = explicitFileId || route.params.id;
    await Promise.all([
      fid
        ? api.getFile(fid).then(setSelectedFileData).catch(console.error)
        : Promise.resolve(),
      loadAppData(),
    ]);
  }, [route.params.id, loadAppData]);

  const handleResetSeed = () => {
    setConfirmState({
      isOpen: true,
      title: 'استعادة البيانات النموذجية',
      message: 'سيتم استبدال كل بيانات المكتب الحالية (الملفات، الزبائن، الدفعات) بالبيانات النموذجية، مع بقاء حسابك. تؤخذ نسخة احتياطية قبل ذلك.',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await api.resetSeed();
          await checkAuthAndInit();
          toastRef.current.success('تمت استعادة البيانات النموذجية بنجاح');
        } catch (err: any) {
          toastRef.current.error(err.message || 'فشلت عملية الاستعادة');
        } finally {
          setConfirmState((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const handleClearDemo = () => {
    setConfirmState({
      isOpen: true,
      title: 'تصفير البيانات التجريبية',
      message: 'تحذير خطير: سيتم مسح جميع البيانات (الملفات، الزبائن، الدفعات، السجل) وجميع المستخدمين بمن فيهم حساب المسير، ثم يُطلب إنشاء مسير جديد. تؤخذ نسخة احتياطية قبل المسح.',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await api.clearDemo();
          await checkAuthAndInit();
          toastRef.current.success('تم تصفير البيانات التجريبية بنجاح');
        } catch (err: any) {
          toastRef.current.error(err.message || 'فشلت عملية التصفير');
        } finally {
          setConfirmState((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  return {
    route,
    hasManager,
    setHasManager,
    currentUser,
    setCurrentUser,
    allUsers,
    isLoadingAuth,
    isLoadingAppData,
    appDataError,
    selectedFileData,
    setSelectedFileData,
    isLoadingFileDetail,
    dashboardOverview,
    filesList,
    clientsList,
    settings,
    storageStatus,
    auditLogs,
    isLoadingAuditLogs,
    confirmState,
    setConfirmState,
    handleResetSeed,
    handleClearDemo,
    loadAppData,
    refreshUsersOnly,
    checkAuthAndInit,
    handleLoginSuccess,
    handleLogout,
    refreshFileDetail,
    refreshAuditLogs,
  };
}
