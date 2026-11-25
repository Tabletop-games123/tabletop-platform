import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';

import CodenamesDemo from '../games/codenames';

function RoomRoute() {
  const { code = 'P582I' } = useParams();
  return <CodenamesDemo roomCode={code} />;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/room/P582I" replace />} />
        <Route path="/room/:code" element={<RoomRoute />} />
        <Route path="*" element={<Navigate to="/room/P582I" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
