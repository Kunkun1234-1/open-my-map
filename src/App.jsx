import { lazy, Suspense, useEffect, useState } from 'react';
import MapLibrary from './components/MapLibrary.jsx';
import MapEditor from './components/MapEditor.jsx';
import PublicView from './components/PublicView.jsx';
import LoginPage from './components/LoginPage.jsx';
import PasswordRecoveryPage from './components/PasswordRecoveryPage.jsx';
import ProfilePage from './components/ProfilePage.jsx';
import { AuthProvider, useAuth } from './auth.jsx';
import { I18nProvider, useI18n } from './i18n/index.jsx';
import { initializeNavigation, navigate } from './navigation.js';

export { navigate } from './navigation.js';

export const PUBLIC_PREVIEW = import.meta.env.MODE === 'public-preview';
export const ADMIN_ENABLED = !PUBLIC_PREVIEW || import.meta.env.VITE_ENABLE_ADMIN === '1';
const AdminConsole = ADMIN_ENABLED ? lazy(() => import('./components/AdminConsole.jsx')) : null;

function parseRoute(pathname) {
  const editorMatch = pathname.match(/^\/maps\/(\d+)/);
  const publicMatch = pathname.match(/^\/view\/([^/]+)/);
  if (ADMIN_ENABLED && pathname.startsWith('/admin')) return { page: 'admin' };
  if (pathname === '/login') return { page: 'login' };
  if (pathname === '/forgot-password') return { page: 'forgot' };
  if (pathname === '/reset-password') {
    return { page: 'reset', token: new URLSearchParams(window.location.hash.slice(1)).get('token') };
  }
  if (pathname === '/me') return { page: 'me' };
  if (editorMatch) return { page: 'editor', mapId: Number(editorMatch[1]) };
  if (publicMatch) return { page: 'public', token: publicMatch[1] };
  return { page: 'library' };
}

function Router() {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  const { user, loading } = useAuth();
  const { t } = useI18n();

  useEffect(() => { initializeNavigation(); }, []);

  useEffect(() => {
    const onRoute = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onRoute);
    return () => window.removeEventListener('popstate', onRoute);
  }, []);

  const isPublic = ['public', 'login', 'forgot', 'reset'].includes(route.page);
  useEffect(() => {
    if (!loading && !user && !isPublic) {
      navigate('/login', { replace: true });
    }
  }, [loading, user, isPublic]);

  if (route.page === 'forgot') return <PasswordRecoveryPage key="forgot" />;
  if (route.page === 'reset') return <PasswordRecoveryPage key={'reset-' + (route.token || '')} reset token={route.token} />;
  if (route.page === 'login') return <LoginPage />;
  if (route.page === 'me') return <ProfilePage />;
  if (route.page === 'admin' && AdminConsole) {
    if (PUBLIC_PREVIEW && loading) return <div className="loading-state">{t('common.loading')}</div>;
    if (PUBLIC_PREVIEW && !user) return <LoginPage />;
    if (PUBLIC_PREVIEW && user.role !== 'admin') return <div className="loading-state" role="alert">{t('admin.accessDenied')}</div>;
    return <Suspense fallback={<div className="loading-state">{t('common.loading')}</div>}><AdminConsole /></Suspense>;
  }
  if (route.page === 'public') return <PublicView token={route.token} />;
  if (loading) return <div className="loading-state">{t('common.loading')}</div>;
  if (!user) return <LoginPage />;
  if (route.page === 'editor') return <MapEditor key={route.mapId} mapId={route.mapId} />;
  return <MapLibrary />;
}

export default function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <Router />
      </AuthProvider>
    </I18nProvider>
  );
}
