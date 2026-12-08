import { BrowserWindow, screen, type Display } from 'electron';
import { CHANNELS } from '../ipc/channels';
import { screenSelectionSchema, type ScreenRegion } from '../../shared/screenshot';
import { foregroundWindow, restoreForeground } from '../platform/win32/focus';
import { screenCaptureError } from '../services/screenshot';
import { loadRenderer, preloadPath, secureWindow } from './security';

export function selectScreenRegion(display: Display, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve(null);
  const previous = foregroundWindow();
  const win = new BrowserWindow({
    ...display.bounds,
    title: 'Capture screen region',
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      additionalArguments: ['--littlellm-screen-selector'],
    },
  });
  secureWindow(win);
  win.setAlwaysOnTop(true, 'screen-saver');
  return new Promise<ScreenRegion | null>((resolve, reject) => {
    let finished = false;
    const finish = (region: ScreenRegion | null, failed = false) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', cancel);
      screen.off('display-removed', displayChanged);
      screen.off('display-metrics-changed', displayChanged);
      if (!win.isDestroyed()) win.destroy();
      if (!region) restoreForeground(previous);
      if (failed) reject(screenCaptureError());
      else resolve(region);
    };
    const cancel = () => finish(null);
    const displayChanged = (_event: unknown, changed: Display) => {
      if (changed.id === display.id) cancel();
    };
    signal.addEventListener('abort', cancel, { once: true });
    screen.on('display-removed', displayChanged);
    screen.on('display-metrics-changed', displayChanged);
    win.on('closed', cancel);
    win.on('blur', cancel);
    win.webContents.on('render-process-gone', () => finish(null, true));
    win.webContents.on('before-input-event', (event, input) => {
      if (input.type === 'keyDown' && input.key === 'Escape') {
        event.preventDefault();
        cancel();
      }
    });
    win.webContents.ipc.on(CHANNELS.screenSelection, (event, payload: unknown) => {
      if (event.senderFrame !== win.webContents.mainFrame) return;
      const parsed = screenSelectionSchema.safeParse(payload);
      if (parsed.success) finish(parsed.data);
    });
    void loadRenderer(win, 'screen-selector').then(
      () => {
        if (!win.isDestroyed()) {
          win.show();
          win.focus();
        }
      },
      () => finish(null, true),
    );
  });
}
