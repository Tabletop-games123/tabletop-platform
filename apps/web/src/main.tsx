import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app/App';
import { initColorPalette, initUiTheme, initWordScale } from './styles/theme';
import { initOverlayScrollbars } from './ui/overlayScrollbars';
import './styles/tokens.css';
import './styles/ui-kit-tokens.css';
import './styles/ui-kit.css';
import './styles/global.css';
import './app/demo.css';
import './styles/theme-paper.css';
import './styles/theme-felt.css';
import './styles/scrollbars.css';
import './profile/profile.css';
import './social/social.css';
import './components/ui/ui.css';

initUiTheme();
initColorPalette();
initWordScale();

const root = document.getElementById('root');

if (!root) {
  throw new Error('Root element is missing');
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

initOverlayScrollbars();
