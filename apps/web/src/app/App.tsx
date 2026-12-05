import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';

import { TooltipProvider } from '../components/ui';
import { Home } from '../network/Home';
import { SocialProvider } from '../social/SocialProvider';
import { AuthProvider } from '../auth/AuthProvider';
import { useAuth } from '../auth/AuthProvider';
import '../network/network.css';

const CodenamesDemo = lazy(() => import('../games/codenames'));
const HatDemo = lazy(() => import('../games/hat'));
const RoomPage = lazy(() => import('../network/RoomPage').then((m) => ({ default: m.RoomPage })));
const AdminPage = lazy(() => import('../pages/AdminPage'));

function AdminRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="ui-kit-loading">Проверяем доступ…</div>;
  }
  if (user?.isAdmin !== true) {
    return <Navigate to="/" replace />;
  }
  return <Suspense fallback={<div className="ui-kit-loading">Загрузка админки…</div>}><AdminPage /></Suspense>;
}

function RoomRoute() {
  const { code = '' } = useParams();
  if (code === 'DEMO') {
    return <Suspense fallback={<div className="ui-kit-loading">Загрузка игры…</div>}><CodenamesDemo roomCode={code} /></Suspense>;
  }
  if (code === 'HAT-DEMO') {
    return <Suspense fallback={<div className="ui-kit-loading">Загрузка игры…</div>}><HatDemo roomCode={code} /></Suspense>;
  }
  return <Suspense fallback={<div className="ui-kit-loading">Загрузка комнаты…</div>}><RoomPage code={code} /></Suspense>;
}

const isFrontendOnly = import.meta.env.MODE === 'frontend';

export function App() {
  return (
    <TooltipProvider>
      <BrowserRouter>
        <AuthProvider>
          <SocialProvider>
          <Routes>
          <Route
            path="/"
            element={isFrontendOnly ? <Navigate to="/room/DEMO" replace /> : <Home />}
          />
          <Route path="/room/:code" element={<RoomRoute />} />
          <Route path="/admin" element={<AdminRoute />} />
          <Route path="*" element={<Navigate to={isFrontendOnly ? '/room/DEMO' : '/'} replace />} />
          </Routes>
          </SocialProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  );
}
