# WAV to MP3 Converter

A lightweight, dependency-free Node.js + FFmpeg web app for uploading `.wav` audio files, converting them to `.mp3`, previewing the result in the browser, and downloading the converted file.

## Prerequisites

- **Node.js** v20+ (`node -v`)
- **FFmpeg** installed and available on `PATH` (`ffmpeg -version`)

## Quick Start

```bash
cd wav-to-mp3-converter
npm start
```

Then open http://localhost:3000 in your browser.

## Features

- Drag-and-drop or file picker upload for `.wav` files (up to 100 MB)
- Configurable MP3 bitrate (`128k`, `192k`, `256k`, `320k`)
- Built-in audio preview player for both source WAV and converted MP3
- File size comparison and one-click MP3 download
- Automated test suite (`npm test`)

## API

- `GET /api/health` — Checks server and `ffmpeg` availability
- `POST /api/convert?filename=audio.wav&bitrate=192k` — Accepts raw `.wav` binary (`application/octet-stream` or `audio/wav`) or `multipart/form-data` with a `file` field, returns the converted `.mp3` stream with `Content-Disposition: attachment`.
