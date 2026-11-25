import { BrowserRouter, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';

import CodenamesDemo from '../games/codenames';
import { HomePage } from '../pages/HomePage';

function HomeRoute() {
  const navigate = useNavigate();
  return <HomePage onPlay={() => navigate('/room/DEMO')} />;
}

function RoomRoute() {
  const navigate = useNavigate();
  const { code = 'DEMO' } = useParams();
  return <CodenamesDemo roomCode={code} onExit={() => navigate('/')} />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/room/:code" element={<RoomRoute />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
