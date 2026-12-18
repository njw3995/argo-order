import { createRoot } from 'react-dom/client';
import App from './App';
import { loadShared } from '@/src/store';
import './style.css';

loadShared().then(() => createRoot(document.getElementById('root')!).render(<App />));
