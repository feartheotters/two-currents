import { createRoot } from 'react-dom/client';
import { installDebug } from './app/debug';
import { bootGame } from './app/game';
import { useUi } from './app/store';
import './index.css';
import { App } from './ui/App';

const canvas = document.getElementById('world');
const root = document.getElementById('root');
if (canvas instanceof HTMLCanvasElement && root) {
  createRoot(root).render(<App />);
  const fail = (reason: unknown): void => useUi.setState({ bootError: reason instanceof Error ? reason.message : String(reason) });
  bootGame(canvas).then(installDebug).catch(fail);
  // Anything that goes wrong before the world is up is shown, not swallowed.
  window.addEventListener('error', (event) => !useUi.getState().ready && fail(event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => !useUi.getState().ready && fail(event.reason));
}
