const form = document.getElementById('download-form');
const urlInput = document.getElementById('url-input');
const formatRadios = document.getElementsByName('format');
const downloadBtn = document.getElementById('download-btn');
const btnText = downloadBtn.querySelector('.btn-text');
const progressContainer = document.getElementById('progress-container');
const progressBar = document.getElementById('progress-bar');
const statusMessage = document.getElementById('status-message');
const statusPercent = document.getElementById('status-percent');
const notificationArea = document.getElementById('notification-area');
const urlTooltip = document.getElementById('url-tooltip');
const videoPreviewContainer = document.getElementById('video-preview-container');
const videoPreviewImg = document.getElementById('video-preview-img');
const videoTitle = document.getElementById('video-title');
const btnLocate = document.getElementById('btn-locate');

const btnClose = document.getElementById('btn-close');
const btnMinimize = document.getElementById('btn-minimize');

let lastFilePath = null;

// Botones de Ventana
btnClose.addEventListener('click', () => {
    window.electronAPI.closeApp();
});
btnMinimize.addEventListener('click', () => {
    window.electronAPI.minimizeApp();
});

// Envío del Formulario
form.addEventListener('submit', (e) => {
    e.preventDefault();
    
    // Obtenemos el ID crudo para verificar nuevamente
    const videoId = getYouTubeID(urlInput.value.trim());
    if (!videoId) return;

    // Forzamos la creación de una URL 100% limpia sin listas de reproducción
    const cleanUrl = `https://www.youtube.com/watch?v=${videoId}`;
    
    // Mostramos la URL limpia reemplazando visualmente lo que haya pegado el usuario
    urlInput.value = cleanUrl;

    let selectedFormat = 'video';
    for (const radio of formatRadios) {
        if (radio.checked) {
            selectedFormat = radio.value;
            break;
        }
    }

    // Reset de UI pre-descarga
    resetUI();
    disableForm(true);
    btnLocate.classList.add('hidden'); // Ocultar boton localizar de descargar previa
    
    // Mostramos la barra de progreso
    progressContainer.classList.remove('hidden');
    statusMessage.textContent = 'Iniciando conexión...';
    
    // Llamada segura a IPC
    window.electronAPI.startDownload({ url: cleanUrl, format: selectedFormat });
});

// Validación en vivo
urlInput.addEventListener('input', () => {
    const url = urlInput.value.trim();
    
    // Si esta vacio, limpiamos todo y salimos
    if (url === '') {
        urlInput.classList.remove('valid', 'invalid');
        urlTooltip.classList.add('hidden');
        hideVideoPreview();
        return;
    }

    const videoId = getYouTubeID(url);
    if (videoId) {
        // Es válido
        urlInput.classList.remove('invalid');
        urlInput.classList.add('valid');
        urlTooltip.classList.add('hidden');
        showVideoPreview(videoId);
    } else {
        // Inválido
        urlInput.classList.remove('valid');
        urlInput.classList.add('invalid');
        urlTooltip.classList.remove('hidden');
        hideVideoPreview();
    }
});

// Escuchador del progreso del backend
window.electronAPI.onDownloadProgress((event, data) => {
    // data = { percent: 45.3, status: 'Downloading...' }
    if (data.percent !== undefined) {
        
        // La barra a veces viene con color en consola. Limpieza si la hay
        let cleanPercent = data.percent;
        if(typeof cleanPercent === 'string') {
            cleanPercent = cleanPercent.replace('%','').trim();
        }
        
        let numericPercent = parseFloat(cleanPercent);
        if(!isNaN(numericPercent)) {
            progressBar.style.width = numericPercent + '%';
            statusPercent.textContent = numericPercent.toFixed(1) + '%';
        }
    }

    if (data.status) {
        statusMessage.textContent = data.status;
    }
});

// Escuchador de Descarga Completada
window.electronAPI.onDownloadComplete((event, result) => {
    disableForm(false);
    progressBar.style.width = '100%';
    statusPercent.textContent = '100%';
    statusMessage.textContent = '¡Completado!';
    
    // Si backend envio una ruta limpia
    if (result && result.filePath) {
        lastFilePath = result.filePath;
    }
    
    // Mostramos boton de abrir en carpeta
    btnLocate.classList.remove('hidden');

    showNotification('¡La descarga ha finalizado exitosamente!', 'success');
});

// Evento localizar
btnLocate.addEventListener('click', () => {
    window.electronAPI.openFileFolder(lastFilePath);
});

// Escuchador de Errores de Descarga
window.electronAPI.onDownloadError((event, errorMsg) => {
    console.error('Download failed with specific error:', errorMsg);
    disableForm(false);
    statusMessage.textContent = 'Hubo un error en la descarga';
    progressBar.style.background = '#EF4444'; // Rojo claro
    
    showNotification(`Error: ${errorMsg}`, 'error');
});

// Logs especificos desde yt-dlp
window.electronAPI.onDownloadLog((event, data) => {
    if (data.type === 'error') {
        console.error('Specific failure (stderr):', data.message);
    } else {
        console.log('yt-dlp log:', data.message);
    }
});


/* Helpers de Interfaz */
function disableForm(disabled) {
    urlInput.disabled = disabled;
    for (const radio of formatRadios) {
        radio.disabled = disabled;
    }
    
    if (disabled) {
        downloadBtn.classList.add('disabled');
        btnText.textContent = 'Procesando...';
        downloadBtn.disabled = true;
    } else {
        downloadBtn.classList.remove('disabled');
        btnText.textContent = 'Iniciar Descarga';
        downloadBtn.disabled = false;
    }
}

function resetUI() {
    progressBar.style.width = '0%';
    progressBar.style.background = ''; // reset color a gradiente original
    statusPercent.textContent = '0%';
    notificationArea.classList.add('hidden');
    notificationArea.className = 'notification hidden';
    notificationArea.textContent = '';
}

function showNotification(msg, type) {
    notificationArea.textContent = msg;
    notificationArea.className = `notification notify-${type}`;
    notificationArea.classList.remove('hidden');
    
    // Opcional: auto-ocultarse despues de 5 segundos
    setTimeout(() => {
        notificationArea.classList.add('hidden');
    }, 5000);
}

// Extraer ID de YouTube de distintos formatos de enlace y limpiarlo de listas
function getYouTubeID(url) {
    // Regex estándar mejorada, soporta watch, youtu.be, shorts y elimina listas
    const regExp = /(?:youtube\.com\/(?:[^\/]+\/.+\/|(?:v|e(?:mbed)?)\/|.*[?&]v=|shorts\/)|youtu\.be\/)([^"&?\/\s]{11})/i;
    const match = url.match(regExp);
    return match ? match[1] : null;
}

async function showVideoPreview(videoId) {
    // Usamos la miniatura oficial de YouTube en lugar de Iframe
    videoPreviewImg.src = `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`;
    
    // Mostramos el contenedor
    videoPreviewContainer.classList.remove('hidden');

    // Intentamos recuperar el título público desde YouTube
    try {
        videoTitle.textContent = "Obteniendo título...";
        // El estandar web gratuito de Oembed de YT proporciona el título en JSON
        const response = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
        if (response.ok) {
            const data = await response.json();
            videoTitle.textContent = data.title;
        } else {
            videoTitle.textContent = `YouTube Video ID: ${videoId}`;
        }
    } catch(err) {
        // Fallback si no hay interne o yt bloquea el fetch
        videoTitle.textContent = `Video ID: ${videoId}`;
    }
}

function hideVideoPreview() {
    videoPreviewImg.src = '';
    videoTitle.textContent = '';
    videoPreviewContainer.classList.add('hidden');
}
