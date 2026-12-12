#!/usr/bin/env node
// 語音轉短影音 worker (GitHub Actions, .github/workflows/short-video.yml).
// Claims queued jobs from the studio function, cuts the picked sentences out of the voice,
// draws a cover plus one broll card per sentence (video/broll, the broll skill's library) with
// the spoken words as subtitles, and uploads video.mp4 + cover.jpg. Up to SV_MAX_JOBS per run.
//
//   SV_API=https://…/functions/v1/line-oa-kit-studio SV_WORKER_KEY=… node video/sv-render.mjs
//   node video/sv-render.mjs --local job.json voice.m4a out/     (no network: for trying a plan)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { COVER, FPS, timeline } from './sv-plan.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIB = path.join(HERE, 'broll', 'lib');
const PAGE = fs.readFileSync(path.join(HERE, 'broll', 'index.html'));
const HANZI = path.join(HERE, 'node_modules', 'hanzi-writer-data');
const W = 1080, H = 1920;

function run(cmd, args) {
  return new Promise((ok, no) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err = (err + d).slice(-3000)));
    p.on('close', (c) => (c === 0 ? ok() : no(new Error(`${cmd} 失敗: ${err.slice(-400)}`))));
  });
}

async function cutVoice(src, clips, out) {
  const parts = clips.filter((c) => c.a !== undefined);
  const f = parts.map((c, k) => `[0:a]atrim=${c.a.toFixed(3)}:${c.b.toFixed(3)},asetpts=PTS-STARTPTS,afade=t=in:d=0.04,afade=t=out:st=${(c.b - c.a - 0.05).toFixed(3)}:d=0.05[s${k}]`);
  f.push(`${parts.map((_, k) => `[s${k}]`).join('')}concat=n=${parts.length}:v=0:a=1,adelay=${Math.round(COVER * 1000)}:all=1,loudnorm=I=-14:TP=-1.5:LRA=11[a]`);
  await run('ffmpeg', ['-y', '-i', src, '-filter_complex', f.join(';'), '-map', '[a]', '-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '160k', out]);
}

function serve(clips) {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const m = p.match(/^\/c\/(\d+)\/(card\.json)?$/);
    if (m) {
      const c = clips[Number(m[1])];
      if (!c) return (res.writeHead(404), res.end());
      res.writeHead(200, { 'content-type': m[2] ? 'application/json' : 'text/html; charset=utf-8' });
      return res.end(m[2] ? JSON.stringify(c.card) : PAGE);
    }
    if (p.startsWith('/hanzi/')) {
      const f = path.join(HANZI, path.basename(p));
      res.writeHead(200, { 'content-type': 'application/json' });
      return /^.\.json$/u.test(path.basename(p)) && fs.existsSync(f) ? fs.createReadStream(f).pipe(res) : res.end('null');
    }
    const f = path.resolve(LIB, p.replace(/^\/lib\//, ''));
    if (!p.startsWith('/lib/') || !f.startsWith(LIB) || !fs.existsSync(f)) return (res.writeHead(404), res.end());
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

async function launch() {
  const exe = process.env.CHROME_PATH;
  for (const o of [exe ? { executablePath: exe } : null, { channel: 'chrome' }, {}].filter(Boolean)) {
    try {
      return await chromium.launch({ ...o, headless: true, args: ['--disable-gpu'] });
    } catch { /* next */ }
  }
  throw new Error('找不到 Chrome');
}

/** Draws every card into one mp4 with the cut voice, and the cover as cover.jpg. */
export async function render(job, src, dir) {
  const { clips, total } = timeline(job);
  const voice = path.join(dir, 'voice.m4a'), video = path.join(dir, 'video.mp4'), cover = path.join(dir, 'cover.jpg');
  await cutVoice(src, clips, voice);
  const server = await serve(clips);
  const base = `http://127.0.0.1:${server.address().port}/c/`;
  const browser = await launch();
  const ff = spawn('ffmpeg', ['-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-i', voice,
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'copy', '-t', total.toFixed(3), '-movflags', '+faststart', video], { stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  ff.stderr.on('data', (d) => (err = (err + d).slice(-3000)));
  const closed = new Promise((ok) => ff.on('close', ok));
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    let bad = '';
    page.on('pageerror', (e) => (bad = e.message));
    for (const [n, c] of clips.entries()) {
      await page.goto(base + n + '/');
      await page.waitForFunction('window.READY === true', null, { timeout: 60000 });
      if (bad) throw new Error('畫面錯誤: ' + bad);
      if (n === 0) {
        await page.evaluate((t) => window.render(t), Math.max(0, c.card.dur - 0.4));
        await page.screenshot({ path: cover, type: 'jpeg', quality: 82 });
      }
      for (let i = 0; i < c.frames; i++) {
        await page.evaluate((t) => window.render(t), i / FPS);
        const buf = await page.screenshot({ type: 'jpeg', quality: 92 });
        if (!ff.stdin.write(buf)) await new Promise((ok) => ff.stdin.once('drain', ok));
      }
      console.log(`card ${n + 1}/${clips.length} ${c.card.type} ${c.frames}f`);
    }
  } finally {
    ff.stdin.end();
    await browser.close();
    server.close();
  }
  if ((await closed) !== 0) throw new Error('ffmpeg 失敗: ' + err.slice(-400));
  return { video, cover, total };
}

// ── Talking to the studio function ──
async function api(body) {
  const r = await fetch(process.env.SV_API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-sv-key': process.env.SV_WORKER_KEY },
    body: JSON.stringify({ action: 'sv_worker', ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'api ' + r.status);
  return j;
}
async function put(url, file, type) {
  const r = await fetch(url, { method: 'PUT', headers: { 'content-type': type, 'x-upsert': 'true' }, body: fs.readFileSync(file) });
  if (!r.ok) throw new Error(`上傳失敗 ${r.status}`);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv[0] === '--local') {
    const job = JSON.parse(fs.readFileSync(argv[1], 'utf8'));
    fs.mkdirSync(argv[3], { recursive: true });
    console.log(await render(job, argv[2], argv[3]));
    return;
  }
  if (!process.env.SV_API || !process.env.SV_WORKER_KEY) throw new Error('缺少 SV_API / SV_WORKER_KEY');
  const max = Number(process.env.SV_MAX_JOBS) || 3;
  for (let n = 0; n < max; n++) {
    let got = await api({ op: 'claim' });
    if (!got.job && got.retry) got = await api({ op: 'claim' });
    const job = got.job;
    if (!job) break;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-'));
    console.log(`job ${n + 1}: ${job.segs.length} sentences, style ${job.style}`);
    try {
      const a = await fetch(job.audioUrl);
      if (!a.ok) throw new Error('下載語音失敗');
      const src = path.join(dir, 'source');
      fs.writeFileSync(src, Buffer.from(await a.arrayBuffer()));
      const out = await render(job, src, dir);
      await put(job.videoUpload, out.video, 'video/mp4');
      await put(job.coverUpload, out.cover, 'image/jpeg');
      await api({ op: 'done', id: job.id });
      console.log(`done ${out.total.toFixed(1)}s`);
    } catch (e) {
      console.error('failed:', e.message);
      await api({ op: 'fail', id: job.id, error: e.message }).catch(() => {});
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => (console.error(e.message), process.exit(1)));
