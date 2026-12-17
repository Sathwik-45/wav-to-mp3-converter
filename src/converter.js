const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const ALLOWED_BITRATES = new Set(['128k', '192k', '256k', '320k']);
const DEFAULT_BITRATE = '192k';

/**
 * Normalizes a requested MP3 bitrate against the supported whitelist.
 * @param {string | undefined} bitrate
 * @returns {string}
 */
function normalizeBitrate(bitrate) {
  if (!bitrate) return DEFAULT_BITRATE;
  const candidate = String(bitrate).trim().toLowerCase();
  if (!ALLOWED_BITRATES.has(candidate)) {
    throw new Error(`Unsupported bitrate "${bitrate}". Allowed values: ${Array.from(ALLOWED_BITRATES).join(', ')}.`);
  }
  return candidate;
}

/**
 * Derives a safe download filename stem from an uploaded filename.
 * @param {string | undefined} filename
 * @returns {string}
 */
function sanitizeBaseName(filename) {
  const base = path.basename(String(filename || 'audio.wav')).replace(/\.wav$/i, '');
  const cleaned = base.replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  return cleaned || 'converted';
}

/**
 * Checks whether a buffer begins with a valid RIFF/WAVE header.
 * @param {Buffer} buffer
 * @returns {boolean}
 */
function isWavBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;
  return buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE';
}

/**
 * Extracts the first uploaded file and filename from a multipart/form-data payload.
 * @param {Buffer} body
 * @param {string} contentType
 * @returns {{ filename: string, data: Buffer }}
 */
function parseMultipartFile(body, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!match) {
    throw new Error('Missing multipart boundary.');
  }
  const boundary = match[1] || match[2];
  const boundaryBytes = Buffer.from(`--${boundary}`);
  let pos = body.indexOf(boundaryBytes);

  while (pos !== -1) {
    const partStart = pos + boundaryBytes.length;
    if (body.subarray(partStart, partStart + 2).equals(Buffer.from('--'))) {
      break;
    }

    const headerStart = body.subarray(partStart, partStart + 2).equals(Buffer.from('\r\n'))
      ? partStart + 2
      : partStart;
    const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), headerStart);
    if (headerEnd === -1) break;

    const headersText = body.subarray(headerStart, headerEnd).toString('utf8');
    const nextBoundary = body.indexOf(boundaryBytes, headerEnd + 4);
    if (nextBoundary === -1) break;

    // Multipart parts end with CRLF immediately before the next boundary marker.
    const dataEnd = body.subarray(nextBoundary - 2, nextBoundary).equals(Buffer.from('\r\n'))
      ? nextBoundary - 2
      : nextBoundary;

    const filenameMatch = /filename="([^"]*)"/i.exec(headersText);
    if (filenameMatch) {
      return {
        filename: filenameMatch[1] || 'audio.wav',
        data: body.subarray(headerEnd + 4, dataEnd),
      };
    }

    pos = nextBoundary;
  }

  throw new Error('No file field found in multipart upload.');
}

/**
 * Verifies that FFmpeg is reachable in the runtime environment.
 * @returns {Promise<boolean>}
 */
async function checkFfmpeg() {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Converts a WAV audio buffer into an MP3 buffer using FFmpeg libmp3lame.
 * @param {Buffer} wavBuffer
 * @param {string} [bitrate='192k']
 * @returns {Promise<Buffer>}
 */
async function convertWavToMp3(wavBuffer, bitrate = DEFAULT_BITRATE) {
  if (!isWavBuffer(wavBuffer)) {
    throw new Error('Invalid WAV file: expected a RIFF/WAVE header.');
  }
  const safeBitrate = normalizeBitrate(bitrate);
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wav2mp3-'));
  const inputPath = path.join(tempDir, 'input.wav');
  const outputPath = path.join(tempDir, 'output.mp3');

  try {
    await fs.writeFile(inputPath, wavBuffer);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath, '-vn', '-codec:a', 'libmp3lame', '-b:a', safeBitrate, outputPath],
      { timeout: 120000 }
    );
    return await fs.readFile(outputPath);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

module.exports = {
  ALLOWED_BITRATES,
  DEFAULT_BITRATE,
  checkFfmpeg,
  convertWavToMp3,
  isWavBuffer,
  normalizeBitrate,
  parseMultipartFile,
  sanitizeBaseName,
};
