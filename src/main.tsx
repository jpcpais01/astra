import { effect } from '@preact/signals';
import { render } from 'preact';
import './app/astra.css';
import { App } from './app/App';
import { start } from './app/model';
import { route } from './app/route';
import { applyPalette, palette } from './app/theme';

effect(() => applyPalette(palette.value));
route();
start();
render(<App />, document.getElementById('app')!);
