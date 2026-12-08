const { app, BrowserWindow, dialog, ipcMain, protocol, net, Menu, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL, fileURLToPath } = require('node:url');

const ROOT = __dirname;
const USER_AGENT = 'LeitorPDF/0.1 (desktop app)';

// Os arquivos do app são servidos por app:// para que módulos ES e o worker
// do pdf.js carreguem sem as restrições de file://.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

let win = null;

function pdfFromArgv(argv, cwd) {
  const arg = argv.slice(1).find((a) => !a.startsWith('-') && a.toLowerCase().endsWith('.pdf'));
  if (!arg) return null;
  // Gerenciadores de arquivos podem passar file:///caminho/arquivo.pdf
  if (arg.startsWith('file://')) {
    try { return fileURLToPath(arg); } catch { return null; }
  }
  return path.resolve(cwd, arg);
}

let initialPdf = pdfFromArgv(process.argv, process.cwd());

async function readPdf(filePath) {
  if (typeof filePath !== 'string' || !filePath.toLowerCase().endsWith('.pdf')) {
    throw new Error('Arquivo não é um PDF');
  }
  const data = await fs.readFile(filePath);
  return { path: filePath, name: path.basename(filePath), data };
}

const DICT_URLS = {
  wiki: (w) =>
    'https://pt.wiktionary.org/w/api.php?action=query&format=json&prop=extracts' +
    '&explaintext=1&exsectionformat=wiki&redirects=1&titles=' + encodeURIComponent(w),
  da: (w) => 'https://api.dicionario-aberto.net/word/' + encodeURIComponent(w),
  near: (w) => 'https://api.dicionario-aberto.net/near/' + encodeURIComponent(w),
};

const dictCache = new Map();
let wikiQueue = Promise.resolve();

function dictFetch(source, word) {
  const build = DICT_URLS[source];
  if (!build || typeof word !== 'string' || !word || word.length > 80) {
    return Promise.reject(new Error('Consulta inválida'));
  }
  const key = source + ':' + word;
  if (dictCache.has(key)) return dictCache.get(key);

  const url = build(word);
  let request;
  if (source === 'wiki') {
    // O Wikcionário limita rajadas: uma requisição por vez.
    request = wikiQueue.then(() => fetchJson(url));
    wikiQueue = request.catch(() => {});
  } else {
    request = fetchJson(url);
  }
  dictCache.set(key, request);
  request.catch(() => dictCache.delete(key));
  return request;
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 900,
    title: 'Leitor PDF',
    backgroundColor: '#2b2b2b',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) e.preventDefault();
  });

  win.loadURL('app://leitor/src/index.html');
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  const send = (channel) => () => win && win.webContents.send(channel);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'Arquivo',
      submenu: [
        { label: 'Abrir PDF…', accelerator: 'CmdOrCtrl+O', click: send('menu:open') },
        { type: 'separator' },
        { label: 'Sair', role: 'quit' },
      ],
    },
    {
      label: 'Ver',
      submenu: [
        { label: 'Aumentar zoom', accelerator: 'CmdOrCtrl+=', click: send('menu:zoom-in') },
        { label: 'Diminuir zoom', accelerator: 'CmdOrCtrl+-', click: send('menu:zoom-out') },
        { label: 'Ajustar à largura', accelerator: 'CmdOrCtrl+0', click: send('menu:zoom-fit') },
        { type: 'separator' },
        { label: 'Tela cheia', role: 'togglefullscreen' },
        { label: 'Ferramentas de desenvolvedor', role: 'toggleDevTools' },
      ],
    },
  ]));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv, cwd) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const file = pdfFromArgv(argv, cwd);
    if (file) win.webContents.send('open-path', file);
  });

  app.whenReady().then(() => {
    protocol.handle('app', (req) => {
      const { pathname } = new URL(req.url);
      const file = path.normalize(path.join(ROOT, decodeURIComponent(pathname)));
      if (!file.startsWith(ROOT + path.sep)) {
        return new Response('Proibido', { status: 403 });
      }
      return net.fetch(pathToFileURL(file).toString());
    });

    ipcMain.handle('pdf:pick', async () => {
      const r = await dialog.showOpenDialog(win, {
        title: 'Abrir PDF',
        properties: ['openFile'],
        filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (r.canceled || !r.filePaths[0]) return null;
      return readPdf(r.filePaths[0]);
    });
    ipcMain.handle('pdf:read', (_e, filePath) => readPdf(filePath));
    ipcMain.handle('pdf:initial', () => {
      const p = initialPdf;
      initialPdf = null;
      return p;
    });
    ipcMain.handle('dict:fetch', (_e, source, word) => dictFetch(source, word));

    buildMenu();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
}
