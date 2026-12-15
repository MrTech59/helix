import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

const rootElement = document.getElementById('root')!;
const hasPrerenderedHtml =
  rootElement.innerHTML.trim().length > 0 &&
  !rootElement.innerHTML.includes('<!--app-html-->');

if (hasPrerenderedHtml) {
  hydrateRoot(
    rootElement,
    <StrictMode>
      <App />
    </StrictMode>
  );
} else {
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
