import { render } from 'preact';
import './styles/theme.css';
import './styles/ui.css';
import './controller';
import { App } from './ui/App';
import * as state from './state';

// handy for debugging and for driving the app from the console
(window as any).__astra = state;

render(<App />, document.getElementById('app')!);
