import { execFile } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { app, BrowserWindow, dialog, ipcMain, Menu, net, shell, utilityProcess, type UtilityProcess } from 'electron';
import { newerVersion } from './update.ts';

// Fixed, because the narrator and overlay settings live in the origin's localStorage.
const PORT = 27317;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const ZOOMS = [0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];

let window: BrowserWindow | undefined;
let server: UtilityProcess | undefined;
let quitting = false;
let zoom = 1;
let zoomFile: string | undefined;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    quitting = true;
    server?.kill();
  });
  app.whenReady().then(start).catch(fail);
}

async function start() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: process.platform === 'darwin' ? 'appMenu' : 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { label: 'Actual Size', accelerator: 'CommandOrControl+0', click: () => stepZoom(0) },
        { label: 'Zoom In', accelerator: 'CommandOrControl+Plus', click: () => stepZoom(1) },
        { label: 'Zoom In', accelerator: 'CommandOrControl+=', click: () => stepZoom(1), visible: false },
        { label: 'Zoom Out', accelerator: 'CommandOrControl+-', click: () => stepZoom(-1) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Documentation', click: () => openExternal('https://open.chessame.net/docs') },
        { label: 'Tutorials', click: () => openExternal('https://open.chessame.net/tutorials') },
        { type: 'separator' },
        { label: 'About Open Chessame', click: () => window?.webContents.send('about') },
      ],
    },
  ]));
  ipcMain.handle('zoom', (_event, step?: number) => {
    if (typeof step === 'number') stepZoom(step);
    return zoom;
  });
  const update = newerVersion(app.getVersion(), net.fetch);
  ipcMain.handle('update', () => update);
  if (!(await portFree())) throw new Error(`Another program is using port ${PORT}, which Open Chessame needs. Close it and open Open Chessame again.`);

  const data = process.env.CHESSAME_DATA ?? app.getPath('userData');
  mkdirSync(data, { recursive: true });
  loadZoom(join(data, 'window.json'));

  mkdirSync(app.getPath('logs'), { recursive: true });
  const logFile = join(app.getPath('logs'), 'server.log');
  const log = createWriteStream(logFile);
  server = utilityProcess.fork(join(import.meta.dirname, 'server.ts'), [], {
    serviceName: 'Open Chessame server',
    stdio: 'pipe',
    env: {
      ...process.env,
      ...(process.platform !== 'win32' && { PATH: await shellPath() }),
      HOST: '127.0.0.1',
      PORT: String(PORT),
      ORIGIN,
      CHESSAME_DATA: data,
      CHESSAME_RESOURCES: process.env.CHESSAME_RESOURCES ?? (app.isPackaged ? process.resourcesPath : app.getAppPath()),
    },
  });
  for (const output of [server.stdout, server.stderr]) {
    output?.pipe(log);
    if (!app.isPackaged) output?.pipe(process.stdout);
  }
  server.on('message', (message) => {
    if (message !== 'signed-in' || !window) return;
    if (window.isMinimized()) window.restore();
    app.focus({ steal: true });
    window.focus();
  });
  server.on('exit', (code) => {
    if (!quitting) fail(new Error(`The server stopped with code ${code}. Its log is ${logFile}.`));
  });
  await answering();
  if (quitting) return;

  window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 540,
    title: 'Open Chessame',
    backgroundColor: '#0a1316',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: join(import.meta.dirname, 'preload.cjs'), zoomFactor: zoom },
  });
  window.once('ready-to-show', () => window?.show());
  window.webContents.on('did-finish-load', showZoom);
  window.webContents.on('zoom-changed', (_event, direction) => stepZoom(direction === 'in' ? 1 : -1));
  const outside = (url: string) => new URL(url).origin !== ORIGIN;
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (outside(url)) openExternal(url);
    else window?.loadURL(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, url) => {
    if (!outside(url)) return;
    event.preventDefault();
    openExternal(url);
  });
  await window.loadURL(ORIGIN);
}

function fail(error: Error) {
  if (quitting) return;
  quitting = true;
  dialog.showErrorBox('Open Chessame stopped', error.message);
  app.quit();
}

function loadZoom(file: string) {
  zoomFile = file;
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8')).zoom;
    if (ZOOMS.includes(saved)) zoom = saved;
  } catch {}
}

/** Steps through ZOOMS by the sign of `step`; 0 goes back to actual size. */
function stepZoom(step: number) {
  const at = ZOOMS.indexOf(zoom);
  zoom = step === 0 ? 1 : ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, at + Math.sign(step)))];
  showZoom();
  if (zoomFile) writeFileSync(zoomFile, JSON.stringify({ zoom }));
}

function showZoom() {
  window?.webContents.setZoomFactor(zoom);
  window?.webContents.send('zoom', zoom);
}

function openExternal(url: string) {
  if (/^(https?|mailto):/.test(url)) shell.openExternal(url);
}

function portFree(): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
      .once('error', () => resolve(false))
      .listen(PORT, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
}

async function answering() {
  for (const end = Date.now() + 60_000; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) {
    if (quitting) return;
    try {
      if ((await fetch(`${ORIGIN}/robots.txt`)).ok) return;
    } catch {}
  }
  throw new Error('The server did not start within a minute.');
}

/** Apps opened from the Finder or a desktop launcher get a bare PATH, without the AI coach's commands. */
async function shellPath(): Promise<string> {
  const current = process.env.PATH ?? '';
  try {
    const { stdout } = await promisify(execFile)(process.env.SHELL || userInfo().shell || '/bin/sh', ['-ilc', 'command env'], {
      timeout: 5000,
      env: { ...process.env, DISABLE_AUTO_UPDATE: 'true' },
    });
    const login = stdout.split('\n').findLast((line) => line.startsWith('PATH='))?.slice(5) ?? '';
    return [...new Set([...login.split(':'), ...current.split(':')])].filter(Boolean).join(':');
  } catch {
    return current;
  }
}
