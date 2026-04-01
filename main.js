const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const os = require('os');
const fs = require('fs');

function createWindow() {
    const win = new BrowserWindow({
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

    win.loadFile('index.html');

    // Si pasamos la bandera --dev, abrimos las herramientas de desarrollo
    if (process.argv.includes('--dev')) {
        win.webContents.openDevTools({ mode: 'detach' });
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

// IPC Handler
ipcMain.on('start-download', (event, { url, format }) => {
    let lastDownloadedFile = null;
    const userDownloads = path.join(os.homedir(), 'Downloads');
    
    // Si la app esta empaquetada (producción), los binarios estaran en process.resourcesPath
    const isPackaged = app.isPackaged;
    const baseBinPath = isPackaged ? process.resourcesPath : __dirname;
    
    // Buscamos yt-dlp.exe
    const ytdlpPath = path.join(baseBinPath, 'yt-dlp.exe');

    // Verificar si yt-dlp existe
    if (!fs.existsSync(ytdlpPath)) {
        console.warn(`[PaoTube] No se encontró yt-dlp.exe en: ${ytdlpPath}`);
    }

    // Argumentos básicos: url, sin playlists, y le decimos de donde tomar explicitamente a FFmpeg
    let args = [url, '--no-playlist', '--ffmpeg-location', baseBinPath];
    
    // Plantilla de salida (Output template) - Guarda en Descargas con el título del video
    args.push('-o', path.join(userDownloads, '%(title)s.%(ext)s'));
    
    // Argumentos según el formato seleccionado
    if (format === 'audio') {
        args.push('--extract-audio');
        args.push('--audio-format', 'mp3');
        args.push('--audio-quality', '0'); // Mejor calidad
    } else {
        // Video MP4 con la mejor calidad disponible - si hay ffmpeg se mezclará
        // Si no hay ffmpeg, yt-dlp intentará descargar la mejor que trae audio y video en uno
        args.push('-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best'); 
    }

    console.log(`[PaoTube] Iniciando descarga:`, ytdlpPath, args.join(' '));

    const ytdlpProcess = spawn(fs.existsSync(ytdlpPath) ? ytdlpPath : 'yt-dlp', args);

    // Leer la salida estándar para extraer el porcentaje y destión de archivo
    ytdlpProcess.stdout.on('data', (data) => {
        const output = data.toString();
        
        // --- Extraer ruta del archivo exacto para poder localizarlo ---
        const lines = output.split('\n');
        for (const line of lines) {
            let match = line.match(/Destination:\s+(.*)$/);
            if (match) lastDownloadedFile = match[1].trim();
            
            match = line.match(/Merging formats into "(.*)"/);
            if (match) lastDownloadedFile = match[1].trim();

            match = line.match(/\[download\] (.*) has already been downloaded/);
            if (match) lastDownloadedFile = match[1].trim();
        }

        // --- Progreso UI ---
        const percentMatch = output.match(/\[download\]\s+([\d\.]+)\%/);
        
        let status = '';
        if (output.includes('[download]')) {
            status = 'Descargando...';
        } else if (output.includes('[ExtractAudio]')) {
            status = 'Procesando audio (Extrayendo)...';
            event.reply('download-progress', { percent: 99, status });
        } else if (output.includes('[Merger]')) {
            status = 'Uniendo video y audio...';
            event.reply('download-progress', { percent: 99, status });
        }
        
        if (percentMatch && percentMatch[1]) {
            const percent = parseFloat(percentMatch[1]);
            event.reply('download-progress', { percent, status });
        } else {
            // Si hay otro tipo de información de estado valiosa, la mandamos (opcional)
        }
    });

    ytdlpProcess.stderr.on('data', (data) => {
        const errorMsg = data.toString();
        console.error(`[PaoTube] yt-dlp stderr: ${errorMsg}`);
        event.reply('download-log', { type: 'error', message: errorMsg });
    });

    ytdlpProcess.on('close', (code) => {
        console.log(`[PaoTube] yt-dlp terminado con código ${code}`);
        if (code === 0) {
            event.reply('download-complete', { filePath: lastDownloadedFile });
        } else {
            event.reply('download-error', `Proceso finalizado con código ${code}. (Revisa si la URL es válida o si te falta FFmpeg).`);
        }
    });

    ytdlpProcess.on('error', (err) => {
        console.error(`[PaoTube] Error al iniciar yt-dlp:`, err);
        event.reply('download-error', `No se pudo encontrar/ejecutar yt-dlp. Asegúrate de tener yt-dlp.exe en la carpeta PaoTube. Detalles: ${err.message}`);
    });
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
