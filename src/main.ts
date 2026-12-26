import { GameApp } from './app/gameApp.js';
import { initApp } from './app/mount.js';

const app = new GameApp();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initApp(app), app.events({ once: true }));
} else {
  initApp(app);
}
if (import.meta.hot) import.meta.hot.dispose(() => app.dispose());
