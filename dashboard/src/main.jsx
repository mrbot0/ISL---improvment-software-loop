import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Tips from './components/Tips.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { dressed } from './companyLook.js';
import { ready } from './i18n.js';
import './install.js';
import './index.css';

Promise.all([ready(), dressed()]).then(() => createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ToastProvider>
      <App />
      <Tips />
    </ToastProvider>
  </React.StrictMode>,
));
