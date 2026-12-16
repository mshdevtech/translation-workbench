import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';
import { TooltipHost } from './tooltip.tsx';
import { UpdateHost } from './updates.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <TooltipHost />
    <UpdateHost />
  </StrictMode>,
);
