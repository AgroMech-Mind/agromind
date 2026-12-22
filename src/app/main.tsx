import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import './app.css';
import { App } from './App';
import { start } from './session';
import { register } from './update';

createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>);
void start();
void register();
