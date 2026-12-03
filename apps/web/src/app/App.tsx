import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';

import CodenamesDemo from '../games/codenames';
import { TooltipProvider } from '../components/ui';
import { Home } from '../network/Home';
import { RoomPage } from '../network/RoomPage';
import { SocialProvider } from '../social/SocialProvider';
import { AuthProvider } from '../auth/AuthProvider';
import '../network/network.css';

const UIKitPage = lazy(() => import('./UIKitPage').then((module) => ({ default: module.UIKitPage })));

function RoomRoute() {
  const { code = '' } = useParams();
  if (code === 'DEMO') {
    return <CodenamesDemo roomCode={code} />;
  }
  return <RoomPage code={code} />;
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
          <Route path="/ui-kit" element={<Suspense fallback={<div className="ui-kit-loading">Загрузка UI-кита…</div>}><UIKitPage /></Suspense>} />
          <Route path="*" element={<Navigate to={isFrontendOnly ? '/room/DEMO' : '/'} replace />} />
          </Routes>
          </SocialProvider>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  );
}
