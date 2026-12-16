import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';

const container = document.getElementById('root');

if (!container) {
  throw new Error('GIS Lab 的页面根节点缺失。');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
