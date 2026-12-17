const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { URL } = require('node:url');
const {
  checkFfmpeg,
  convertWavToMp3,
  parseMultipartFile,
  sanitizeBaseName,
} = require('./src/converter');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

/**
 * Sends a JSON response with the given status code.
 * @param {http.ServerResponse} res
 * @param {number} statusCode
 * @param {unknown} payload
 */
function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

/**
 * Reads an incoming request stream up to maxBytes.
 * @param {http.IncomingMessage} req
 * @param {number} maxBytes
 * @returns {Promise<Buffer>}
 */
function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error(`File exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`);
        err.statusCode = 413;
        req.destroy();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });

    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

/**
 * Serves static assets from the public directory.
 * @param {string} pathname
 * @param {http.ServerResponse} res
 */
async function serveStatic(pathname, res) {
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relativePath);

  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  try {
    const content = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Content-Length': content.length,
    });
    res.end(content);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    sendJson(res, 500, { error: 'Failed to read static asset' });
  }
}

/**
 * Handles WAV upload and MP3 conversion requests.
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {URL} requestUrl
 */
async function handleConvert(req, res, requestUrl) {
  try {
    const rawBody = await readRequestBody(req, MAX_UPLOAD_BYTES);
    if (rawBody.length === 0) {
      sendJson(res, 400, { error: 'Empty request body. Please upload a .wav file.' });
      return;
    }

    const contentType = String(req.headers['content-type'] || '');
    let wavBuffer = rawBody;
    let filename = requestUrl.searchParams.get('filename') || 'audio.wav';

    if (contentType.toLowerCase().includes('multipart/form-data')) {
      const parsed = parseMultipartFile(rawBody, contentType);
      wavBuffer = parsed.data;
      if (parsed.filename) {
        filename = parsed.filename;
      }
    }

    const bitrate = requestUrl.searchParams.get('bitrate') || '192k';
    const mp3Buffer = await convertWavToMp3(wavBuffer, bitrate);
    const safeName = `${sanitizeBaseName(filename)}.mp3`;

    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Content-Length': mp3Buffer.length,
      'Content-Disposition': `attachment; filename="${safeName}"`,
      'X-Original-Size': String(wavBuffer.length),
      'X-Converted-Size': String(mp3Buffer.length),
    });
    res.end(mp3Buffer);
  } catch (err) {
    const status = err.statusCode || (err.message && (
      err.message.includes('Invalid WAV') ||
      err.message.includes('Unsupported bitrate') ||
      err.message.includes('multipart') ||
      err.message.includes('No file')
    ) ? 400 : 500);
    sendJson(res, status, { error: err.message || 'Conversion failed.' });
  }
}

/**
 * Creates the HTTP server instance.
 * @returns {http.Server}
 */
function createServer() {
  return http.createServer(async (req, res) => {
    const requestUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && requestUrl.pathname === '/api/health') {
      const ffmpegAvailable = await checkFfmpeg();
      sendJson(res, ffmpegAvailable ? 200 : 503, {
        ok: ffmpegAvailable,
        ffmpeg: ffmpegAvailable,
      });
      return;
    }

    if (req.method === 'POST' && requestUrl.pathname === '/api/convert') {
      await handleConvert(req, res, requestUrl);
      return;
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(requestUrl.pathname, res);
      return;
    }

    sendJson(res, 405, { error: 'Method not allowed' });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = createServer();
  server.listen(port, () => {
    console.log(`WAV to MP3 Converter running at http://localhost:${port}`);
  });
}

module.exports = { createServer };
