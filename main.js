const { app, BrowserWindow, ipcMain, shell, dialog, session } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const os = require('os');
const fs = require('fs');

let mainWindow;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 600,
        height: 650,
        // Eliminamos el frame genérico para una estética más premium
        frame: false,
        titleBarStyle: 'hidden',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true
        },
        // Modo oscuro nativo
        backgroundColor: '#0A0A0F',
        icon: path.join(__dirname, 'paotube.ico')
    });

    mainWindow.loadFile('index.html');

    // Si pasamos la bandera --dev, abrimos las herramientas de desarrollo
    if (process.argv.includes('--dev')) {
        mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
}

app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

function convertCookiesToNetscape(cookies) {
    let output = '# Netscape HTTP Cookie File\n';
    output += '# This file was generated automatically by PaoTube\n\n';

    for (const cookie of cookies) {
        const domain = cookie.domain;
        const flag = domain.startsWith('.') ? 'TRUE' : 'FALSE';
        const path = cookie.path || '/';
        const secure = cookie.secure ? 'TRUE' : 'FALSE';
        
        // Manejar el formato de fecha de Electron (expirationDate) y de Chrome CDP (expires)
        const expiresVal = cookie.expirationDate || cookie.expires;
        const expires = expiresVal ? Math.round(expiresVal) : 0;
        
        const name = cookie.name;
        const value = cookie.value;

        output += `${domain}\t${flag}\t${path}\t${secure}\t${expires}\t${name}\t${value}\n`;
    }

    return output;
}

// IPC Handlers de Sincronización de Cookies
ipcMain.handle('check-sync-status', async () => {
    const backupDir = path.join(app.getPath('userData'), 'chrome_backup');
    const hasCookiesFile = fs.existsSync(path.join(backupDir, 'cookies.txt'));
    return { hasChromeSync: hasCookiesFile, hasCookiesFile };
});

ipcMain.handle('sync-chrome', async () => {
    const backupDir = path.join(app.getPath('userData'), 'chrome_backup');
    fs.mkdirSync(backupDir, { recursive: true });
    const cookiesDest = path.join(backupDir, 'cookies.txt');

    // Iniciar ventana modal nativa para que el usuario inicie sesión de YouTube de manera segura
    return new Promise((resolve, reject) => {
        const loginWin = new BrowserWindow({
            width: 850,
            height: 650,
            parent: mainWindow,
            modal: true,
            title: 'Sincronizar cuenta de YouTube',
            backgroundColor: '#0F0F15',
            icon: path.join(__dirname, 'paotube.ico'),
            autoHideMenuBar: true,
            webPreferences: {
                nodeIntegration: false,
                contextIsolation: true
            }
        });

        // Forzar carga de inicio de sesión seguro de Google / YouTube
        loginWin.loadURL('https://accounts.google.com/ServiceLogin?service=youtube&passive=true&continue=https://www.youtube.com/');

        const checkInterval = setInterval(async () => {
            if (loginWin.isDestroyed()) {
                clearInterval(checkInterval);
                return;
            }

            try {
                // Leer todas las cookies de la sesión activa de YouTube
                const cookiesList = await session.defaultSession.cookies.get({ domain: '.youtube.com' });
                
                // SID es la cookie primordial de la sesión
                const hasLogin = cookiesList.some(c => c.name === 'SID');

                if (hasLogin) {
                    clearInterval(checkInterval);

                    // Adquirir también cookies globales de google.com para asegurar la integridad de la sesión en descargas privadas
                    const googleCookies = await session.defaultSession.cookies.get({ domain: '.google.com' });
                    const allCookies = [...cookiesList, ...googleCookies];

                    // Convertir a Netscape y escribir el archivo de cookies
                    const netscapeContent = convertCookiesToNetscape(allCookies);
                    fs.writeFileSync(cookiesDest, netscapeContent);

                    // Cierre automático tras detectar éxito
                    setTimeout(() => {
                        if (!loginWin.isDestroyed()) {
                            loginWin.close();
                        }
                        resolve(true);
                    }, 1000);
                }
            } catch (err) {
                console.error('[PaoTube] Error al monitorear sesión:', err);
            }
        }, 1200);

        loginWin.on('closed', () => {
            clearInterval(checkInterval);
            // Validar si existe sesión previa
            session.defaultSession.cookies.get({ domain: '.youtube.com' })
                .then((cookiesList) => {
                    const hasLogin = cookiesList.some(c => c.name === 'SID');
                    if (hasLogin) {
                        resolve(true);
                    } else {
                        reject(new Error('Sincronización cancelada por el usuario.'));
                    }
                })
                .catch(() => {
                    reject(new Error('Sincronización cancelada.'));
                });
        });
    });
});

// IPC Handler de Descarga
ipcMain.on('start-download', (event, { url, format }) => {
    const userDownloads = path.join(os.homedir(), 'Downloads');
    const isPackaged = app.isPackaged;
    const baseBinPath = isPackaged ? process.resourcesPath : __dirname;
    const ytdlpExe = path.join(baseBinPath, 'yt-dlp.exe');
    const ytdlpBin = fs.existsSync(ytdlpExe) ? ytdlpExe : 'yt-dlp';

    if (!fs.existsSync(ytdlpExe)) {
        console.warn(`[PaoTube] No se encontró yt-dlp.exe en: ${ytdlpExe}`);
    }

    // Construye los args según si usamos cookies o no
    function buildArgs(withCookies) {
        // Habilitamos explícitamente el runtime de node para resolver los n-challenges / signature solving
        const args = [url, '--no-playlist', '--ffmpeg-location', baseBinPath, '--js-runtimes', 'node'];
        if (withCookies) {
            const backupDir = path.join(app.getPath('userData'), 'chrome_backup');
            const cookiesFile = path.join(backupDir, 'cookies.txt');

            if (fs.existsSync(cookiesFile)) {
                console.log('[PaoTube] Usando cookies de la sesión sincronizada:', cookiesFile);
                args.push('--cookies', cookiesFile);
            } else {
                console.log('[PaoTube] No hay sesión de cookies sincronizada.');
            }
        }
        args.push('-o', path.join(userDownloads, '%(title)s.%(ext)s'));
        if (format === 'audio') {
            args.push('--extract-audio', '--audio-format', 'mp3', '--audio-quality', '0');
        } else {
            args.push('-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best');
        }
        return args;
    }

    // Lanza yt-dlp.
    function runDownload(withCookies) {
        let lastDownloadedFile = null;

        const args = buildArgs(withCookies);
        console.log(`[PaoTube] Iniciando descarga${withCookies ? ' (con cookies)' : ' (sin cookies)'}:`, ytdlpBin, args.join(' '));

        const proc = spawn(ytdlpBin, args);

        proc.stdout.on('data', (data) => {
            const output = data.toString();

            // Extraer ruta del archivo descargado
            for (const line of output.split('\n')) {
                let match = line.match(/Destination:\s+(.*)$/);
                if (match) lastDownloadedFile = match[1].trim();

                match = line.match(/Merging formats into "(.*)"/);
                if (match) lastDownloadedFile = match[1].trim();

                match = line.match(/\[download\] (.*) has already been downloaded/);
                if (match) lastDownloadedFile = match[1].trim();
            }

            // Progreso UI
            const percentMatch = output.match(/\[download\]\s+([\d\.]+)\%/);
            let status = '';
            if (output.includes('[download]'))          status = 'Descargando...';
            else if (output.includes('[ExtractAudio]')) { status = 'Procesando audio (Extrayendo)...'; event.reply('download-progress', { percent: 99, status }); }
            else if (output.includes('[Merger]'))       { status = 'Uniendo video y audio...';          event.reply('download-progress', { percent: 99, status }); }

            if (percentMatch?.[1]) {
                event.reply('download-progress', { percent: parseFloat(percentMatch[1]), status });
            }
        });

        proc.stderr.on('data', (data) => {
            const msg = data.toString();
            console.error(`[PaoTube] yt-dlp stderr: ${msg}`);
            event.reply('download-log', { type: 'error', message: msg });
        });

        proc.on('close', (code) => {
            console.log(`[PaoTube] yt-dlp terminado con código ${code}`);

            if (code === 0) {
                event.reply('download-complete', { filePath: lastDownloadedFile });
            } else {
                event.reply('download-error', `Proceso finalizado con código ${code}. (Revisa si la URL es válida o si te falta FFmpeg).`);
            }
        });

        proc.on('error', (err) => {
            console.error(`[PaoTube] Error al iniciar yt-dlp:`, err);
            event.reply('download-error', `No se pudo encontrar/ejecutar yt-dlp. Asegúrate de tener yt-dlp.exe en la carpeta PaoTube. Detalles: ${err.message}`);
        });
    }

    // Arrancar la descarga con cookies
    runDownload(true);
});

// Handler para abrir la carpeta
ipcMain.on('open-file-folder', (event, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
        shell.showItemInFolder(filePath);
    } else {
        const userDownloads = path.join(os.homedir(), 'Downloads');
        shell.openPath(userDownloads);
    }
});

// Handlers de botones de ventana
ipcMain.on('window-close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.close();
});

ipcMain.on('window-minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) win.minimize();
});
