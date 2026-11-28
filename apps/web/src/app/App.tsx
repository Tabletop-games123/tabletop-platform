import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';

import CodenamesDemo from '../games/codenames';
import { Home } from '../network/Home';
import { RoomPage } from '../network/RoomPage';
import '../network/network.css';

function RoomRoute() {
  const { code = '' } = useParams();
  if (code === 'DEMO') {
    return <CodenamesDemo roomCode={code} />;
  }
  return <RoomPage code={code} />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/room/:code" element={<RoomRoute />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
