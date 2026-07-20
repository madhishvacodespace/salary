import { app, BrowserWindow, dialog, ipcMain, clipboard, nativeImage } from 'electron';
import { spawn } from 'child_process';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';

import db from './database.js';

let devServer;
let productionServer;
let mainWindow;

const PRODUCTION_PORT = 41234;

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  }
});

function startDevServer() {
    devServer = spawn(
        'npm.cmd',
        ['run', 'dev'],
        {
            shell: true,
        }
    );

    devServer.stdout.on('data', (data) => {
        console.log(data.toString());
    });

    devServer.stderr.on('data', (data) => {
        console.error(data.toString());
    });
}

function getMimeType(ext) {
    const map = {
        css: 'text/css',
        js: 'application/javascript',
        mjs: 'application/javascript',
        json: 'application/json',
        html: 'text/html; charset=utf-8',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        svg: 'image/svg+xml',
        ico: 'image/x-icon',
        webp: 'image/webp',
        woff: 'font/woff',
        woff2: 'font/woff2',
        ttf: 'font/ttf',
        eot: 'application/vnd.ms-fontobject',
        map: 'application/json',
        txt: 'text/plain',
    };
    return map[ext.toLowerCase()] || 'application/octet-stream';
}

async function serveStaticFile(filePath, res) {
    try {
        const stats = await fs.promises.stat(filePath);
        if (!stats.isFile()) return false;

        const ext = path.extname(filePath).slice(1);
        res.writeHead(200, {
            'Content-Type': getMimeType(ext),
            'Content-Length': stats.size,
        });
        const stream = fs.createReadStream(filePath);
        stream.pipe(res);
        return true;
    } catch {
        return false;
    }
}

async function createProductionServer() {
    if (productionServer) return productionServer;

    const appPath = app.getAppPath();
    const distServerPath = path.join(appPath, 'dist', 'server', 'index.js');
    const clientDir = path.join(appPath, 'dist', 'client');
    const { default: serverEntry } = await import(url.pathToFileURL(distServerPath).href);

    const server = createServer(async (req, res) => {
        try {
            if (!req.url) {
                res.writeHead(400);
                res.end('Missing request URL');
                return;
            }

            const host = req.headers.host || '127.0.0.1';
            const requestUrl = new url.URL(req.url, `http://${host}`);
            const pathname = requestUrl.pathname;

            if (pathname === '/logo.png' || pathname.startsWith('/assets/') || pathname.startsWith('/@tanstack-start/')) {
                const assetPath = path.join(clientDir, pathname.replace(/^\//, ''));
                if (await serveStaticFile(assetPath, res)) {
                    return;
                }
            }

            const headers = new Headers();
            for (const [key, value] of Object.entries(req.headers)) {
                if (!value) continue;
                if (Array.isArray(value)) {
                    value.forEach((v) => headers.append(key, v));
                } else {
                    headers.set(key, value);
                }
            }

            const requestInit = {
                method: req.method,
                headers,
            };

            if (req.method !== 'GET' && req.method !== 'HEAD') {
                requestInit.body = req;
            }

            const request = new Request(requestUrl.toString(), requestInit);
            const response = await serverEntry.fetch(request);

            res.writeHead(response.status, Object.fromEntries(response.headers.entries()));

            if (!response.body) {
                res.end();
                return;
            }

            if (response.body instanceof ReadableStream) {
                Readable.fromWeb(response.body).pipe(res);
                return;
            }

            const buffer = Buffer.from(await response.arrayBuffer());
            res.end(buffer);
        } catch (error) {
            console.error(error);
            res.writeHead(500);
            res.end('Internal Server Error');
        }
    });

    productionServer = server;
    return server;
}

function listen(server) {
    return new Promise((resolve, reject) => {
        server.once('error', (err) => {
            const code = err && err.code;
            if (code === 'EADDRINUSE') {
                console.error(`Port ${PRODUCTION_PORT} is already in use. The app requires a stable origin for persistent localStorage.`);
            }
            reject(err);
        });

        server.listen(PRODUCTION_PORT, '127.0.0.1', () => {
            const address = server.address();
            if (!address || typeof address === 'string') {
                reject(new Error('Failed to bind production server'));
                return;
            }
            resolve(address.port);
        });
    });
}

const dbAll = (sql, params = []) => new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
    });
});

const dbGet = (sql, params = []) => new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
        if (err) return reject(err);
        resolve(row);
    });
});

const dbRun = (sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
        if (err) return reject(err);
        resolve(this);
    });
});

ipcMain.handle('db-list', async (_, key) => {
    const rows = await dbAll('SELECT value FROM app_data WHERE key = ? ORDER BY rowid DESC', [key]);
    return rows.map((row) => JSON.parse(row.value));
});

ipcMain.handle('db-get', async (_, key, id) => {
    const row = await dbGet('SELECT value FROM app_data WHERE key = ? AND id = ?', [key, id]);
    return row ? JSON.parse(row.value) : null;
});

ipcMain.handle('db-save', async (_, key, item) => {
    const value = JSON.stringify(item);
    await dbRun(
        'INSERT INTO app_data (key, id, value) VALUES (?, ?, ?) ON CONFLICT(key, id) DO UPDATE SET value = excluded.value',
        [key, item.id, value]
    );
    return item;
});

ipcMain.handle('db-remove', async (_, key, id) => {
    await dbRun('DELETE FROM app_data WHERE key = ? AND id = ?', [key, id]);
    return true;
});

ipcMain.handle('db-replace-all', async (_, key, items) => {
    await dbRun('BEGIN TRANSACTION');
    try {
        await dbRun('DELETE FROM app_data WHERE key = ?', [key]);
        for (const item of items) {
            await dbRun('INSERT INTO app_data (key, id, value) VALUES (?, ?, ?)', [key, item.id, JSON.stringify(item)]);
        }
        await dbRun('COMMIT');
    } catch (error) {
        await dbRun('ROLLBACK');
        throw error;
    }
    return true;
});

ipcMain.handle('save-file', async (_, filename, data) => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    if (!win) return { saved: false };

    const { canceled, filePath } = await dialog.showSaveDialog(win, {
        defaultPath: filename,
        buttonLabel: 'Save',
    });

    if (canceled || !filePath) {
        return { saved: false };
    }

    await fs.promises.writeFile(filePath, Buffer.from(data));
    return { saved: true, filePath };
});

ipcMain.handle('clipboard-write-image', async (_, data) => {
    const image = nativeImage.createFromBuffer(Buffer.from(data));
    clipboard.writeImage(image);
    return true;
});

ipcMain.handle('generate-pdf', async (_, filename) => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    if (!win) return { success: false, error: 'No window' };

    try {
        const pdfData = await win.webContents.printToPDF({
            landscape: false,
            pageSize: 'A4',
            margins: { top: 0, bottom: 0, left: 0, right: 0 }
        });
        
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
            defaultPath: filename,
            filters: [{ name: 'PDF Files', extensions: ['pdf'] }],
            buttonLabel: 'Save',
        });

        if (canceled || !filePath) {
            return { success: false, error: 'Cancelled' };
        }

        await fs.promises.writeFile(filePath, pdfData);
        return { success: true, filePath };
    } catch (error) {
        return { success: false, error: error.message };
    }
});

ipcMain.handle('capture-bill', async (_, bounds) => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    if (!win) return null;

    try {
        const captureBounds = bounds && typeof bounds === 'object'
            ? {
                x: Number(bounds.x) || 0,
                y: Number(bounds.y) || 0,
                width: Number(bounds.width) || 0,
                height: Number(bounds.height) || 0,
            }
            : undefined;

        const image = captureBounds && captureBounds.width > 0 && captureBounds.height > 0
            ? await win.webContents.capturePage(captureBounds)
            : await win.webContents.capturePage();
        return image.toPNG();
    } catch (error) {
        console.error('Capture error:', error);
        return null;
    }
});

async function createWindow() {
    const appPath = app.isPackaged ? app.getAppPath() : process.cwd();
    const iconPath = path.join(appPath, 'build', 'icon-new.ico');

    const win = new BrowserWindow({
        width: 1400,
        height: 900,
        autoHideMenuBar: true,
        icon: iconPath,
        webPreferences: {
            preload: path.join(appPath, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
        },
    });

    mainWindow = win;

    if (app.isPackaged) {
        const server = await createProductionServer();
        const port = await listen(server);
        await win.loadURL(`http://127.0.0.1:${port}`);
        return;
    }

    startDevServer();

    // Wait for Vite dev server
    setTimeout(() => {
        win.loadURL('http://localhost:8080');
    }, 8000);
}

app.whenReady().then(() => {
    createWindow();
});

app.on('window-all-closed', () => {
    if (devServer) {
        devServer.kill();
    }

    if (productionServer) {
        productionServer.close();
    }

    if (process.platform !== 'darwin') {
        app.quit();
    }
});