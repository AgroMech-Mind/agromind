import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/base.css';
import './app.css';
import { App } from './App';
import { start } from './session';
import { mergeDoubleTaps } from './taps';
import { applyTheme } from './theme';
import { register } from './update';

applyTheme();
createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>);
mergeDoubleTaps();
void start();
void register();
