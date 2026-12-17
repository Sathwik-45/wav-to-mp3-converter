const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const filePanel = document.getElementById('file-panel');
const fileNameEl = document.getElementById('file-name');
const fileMetaEl = document.getElementById('file-meta');
const sourceAudio = document.getElementById('source-audio');
const clearBtn = document.getElementById('clear-btn');
const bitrateSelect = document.getElementById('bitrate-select');
const convertBtn = document.getElementById('convert-btn');
const errorBanner = document.getElementById('error-banner');
const resultPanel = document.getElementById('result-panel');
const resultMeta = document.getElementById('result-meta');
const resultAudio = document.getElementById('result-audio');
const downloadLink = document.getElementById('download-link');
const serverStatus = document.getElementById('server-status');

let selectedFile = null;
let sourceUrl = null;
let resultUrl = null;

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

function showError(message) {
  errorBanner.textContent = message;
  errorBanner.classList.remove('hidden');
}

function clearError() {
  errorBanner.textContent = '';
  errorBanner.classList.add('hidden');
}

function clearResult() {
  if (resultUrl) {
    URL.revokeObjectURL(resultUrl);
    resultUrl = null;
  }
  resultAudio.removeAttribute('src');
  resultAudio.load();
  resultPanel.classList.add('hidden');
}

function resetSelection() {
  selectedFile = null;
  fileInput.value = '';
  if (sourceUrl) {
    URL.revokeObjectURL(sourceUrl);
    sourceUrl = null;
  }
  sourceAudio.removeAttribute('src');
  sourceAudio.load();
  filePanel.classList.add('hidden');
  clearResult();
  clearError();
}

function selectFile(file) {
  clearError();
  clearResult();

  if (!file) return;
  const isWav = file.name.toLowerCase().endsWith('.wav') ||
    file.type === 'audio/wav' ||
    file.type === 'audio/x-wav';

  if (!isWav) {
    showError('Please select a valid .wav audio file.');
    return;
  }

  selectedFile = file;
  if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  sourceUrl = URL.createObjectURL(file);

  fileNameEl.textContent = file.name;
  fileMetaEl.textContent = `WAV • ${formatBytes(file.size)}`;
  sourceAudio.src = sourceUrl;
  filePanel.classList.remove('hidden');
}

async function checkHealth() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    if (res.ok && data.ffmpeg) {
      serverStatus.textContent = 'FFmpeg Ready';
      serverStatus.classList.add('ready');
    } else {
      serverStatus.textContent = 'FFmpeg Unavailable';
      serverStatus.classList.add('offline');
    }
  } catch {
    serverStatus.textContent = 'Server Offline';
    serverStatus.classList.add('offline');
  }
}

async function convertSelectedFile() {
  if (!selectedFile) return;
  clearError();
  clearResult();

  const bitrate = bitrateSelect.value;
  convertBtn.disabled = true;
  convertBtn.textContent = 'Converting…';

  try {
    const query = new URLSearchParams({
      filename: selectedFile.name,
      bitrate,
    });
    const response = await fetch(`/api/convert?${query.toString()}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
      },
      body: selectedFile,
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || `Conversion failed (${response.status})`);
    }

    const mp3Blob = await response.blob();
    const mp3Name = selectedFile.name.replace(/\.wav$/i, '') + '.mp3';

    resultUrl = URL.createObjectURL(mp3Blob);
    resultAudio.src = resultUrl;
    downloadLink.href = resultUrl;
    downloadLink.download = mp3Name;

    const savings = selectedFile.size > 0
      ? Math.round((1 - mp3Blob.size / selectedFile.size) * 100)
      : 0;
    const savingsText = savings > 0 ? ` • ${savings}% smaller` : '';
    resultMeta.textContent = `${mp3Name} • ${formatBytes(mp3Blob.size)} (${bitrate})${savingsText}`;
    resultPanel.classList.remove('hidden');
  } catch (err) {
    showError(err.message || 'An unexpected error occurred during conversion.');
  } finally {
    convertBtn.disabled = false;
    convertBtn.textContent = 'Convert to MP3';
  }
}

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    fileInput.click();
  }
});

dropzone.addEventListener('dragover', (event) => {
  event.preventDefault();
  dropzone.classList.add('dragover');
});

dropzone.addEventListener('dragleave', () => {
  dropzone.classList.remove('dragover');
});

dropzone.addEventListener('drop', (event) => {
  event.preventDefault();
  dropzone.classList.remove('dragover');
  const [file] = event.dataTransfer.files;
  if (file) selectFile(file);
});

fileInput.addEventListener('change', () => {
  const [file] = fileInput.files;
  if (file) selectFile(file);
});

clearBtn.addEventListener('click', resetSelection);
convertBtn.addEventListener('click', convertSelectedFile);

checkHealth();
