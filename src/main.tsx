import type {ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {BrowserRouter, HashRouter} from 'react-router-dom';
import {Capacitor} from '@capacitor/core';
import App from './App.tsx';
import './index.css';

function AppRouter({children}: {children: ReactNode}) {
  const useHash =
    Capacitor.isNativePlatform() ||
    (typeof window !== 'undefined' && window.location.protocol === 'file:');

  return useHash ? <HashRouter>{children}</HashRouter> : <BrowserRouter>{children}</BrowserRouter>;
}

createRoot(document.getElementById('root')!).render(
  <AppRouter>
    <App />
  </AppRouter>,
);

