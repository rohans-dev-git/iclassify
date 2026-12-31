import React from 'react';
import ReactDOM from 'react-dom/client';
import { setupIonicReact } from '@ionic/react';

/* Self-hosted variable fonts (only Latin woff2 subsets load via unicode-range) */
import '@fontsource-variable/geist';
import '@fontsource-variable/jetbrains-mono';

/* Minimal Ionic core CSS */
import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';

/* Futuristic Linux tiling theme */
import './theme/variables.css';
import './styles/app.css';
import { App } from './App';

setupIonicReact({ mode: 'md', animated: false });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
