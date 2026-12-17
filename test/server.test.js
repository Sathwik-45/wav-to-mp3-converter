const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('../server');

/**
 * Generates a valid 16-bit mono PCM WAV buffer containing a sine tone.
 * @param {number} durationSeconds
 * @param {number} sampleRate
 * @returns {Buffer}
 */
function createTestWavBuffer(durationSeconds = 0.5, sampleRate = 22050) {
  const numSamples = Math.floor(durationSeconds * sampleRate);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(1, 22);  // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buffer.writeUInt16LE(2, 32);  // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 16000);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }

  return buffer;
}

/**
 * Checks for an ID3v2 header or MPEG audio frame sync bytes.
 * @param {Buffer} buf
 * @returns {boolean}
 */
function looksLikeMp3(buf) {
  if (buf.length < 4) return false;
  if (buf.subarray(0, 3).toString('ascii') === 'ID3') return true;
  return buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
}

describe('WAV to MP3 Converter Server', () => {
  let server;
  let baseUrl;

  before(async () => {
    server = createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves the web UI on GET /', async () => {
    const res = await fetch(`${baseUrl}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const html = await res.text();
    assert.match(html, /WAV to MP3 Converter/);
  });

  it('reports FFmpeg availability on GET /api/health', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.deepEqual(data, { ok: true, ffmpeg: true });
  });

  it('converts raw WAV bytes to downloadable MP3 on POST /api/convert', async () => {
    const wav = createTestWavBuffer();
    const res = await fetch(`${baseUrl}/api/convert?filename=tone.wav&bitrate=192k`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: wav,
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'audio/mpeg');
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="tone.mp3"');

    const mp3 = Buffer.from(await res.arrayBuffer());
    assert.ok(mp3.length > 500, 'Expected non-trivial MP3 output');
    assert.ok(looksLikeMp3(mp3), 'Expected valid MP3 header or frame sync');
  });

  it('converts multipart/form-data WAV uploads to MP3', async () => {
    const wav = createTestWavBuffer();
    const form = new FormData();
    form.append('file', new Blob([wav], { type: 'audio/wav' }), 'upload-test.wav');

    const res = await fetch(`${baseUrl}/api/convert?bitrate=128k`, {
      method: 'POST',
      body: form,
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-disposition'), 'attachment; filename="upload-test.mp3"');
    const mp3 = Buffer.from(await res.arrayBuffer());
    assert.ok(looksLikeMp3(mp3));
  });

  it('rejects non-WAV payloads with 400', async () => {
    const res = await fetch(`${baseUrl}/api/convert?filename=bad.wav`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: Buffer.from('not a wav file'),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /Invalid WAV/i);
  });

  it('rejects unsupported bitrates with 400', async () => {
    const wav = createTestWavBuffer(0.1);
    const res = await fetch(`${baseUrl}/api/convert?filename=tone.wav&bitrate=999k`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: wav,
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /Unsupported bitrate/i);
  });

  it('blocks path traversal on static routes', async () => {
    const res = await fetch(`${baseUrl}/..%2fpackage.json`);
    assert.ok(res.status === 403 || res.status === 404);
  });
});
