// Zero-dependency interactive live emulator preview page served by the Remote Bridge Server.
// Styled after Apple's Xcode Device Hub: streams MJPEG directly from Orca's emulator helper
// (with automatic PNG polling fallback) and adapts controls for iPhone, iPhone Duo, Apple TV, and Android.
import type { AppleOsFamily, Platform } from '../types'

export type PreviewPageOptions = {
  ticket: string
  name: string
  host: string
  platform: Platform
  osFamily?: AppleOsFamily
  hasMjpeg: boolean
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderPreviewHtml(opts: PreviewPageOptions): string {
  const title = `${opts.name} · ${opts.host}`
  const isAndroid = opts.platform === 'android'
  const isTv = opts.osFamily === 'tvos'
  const isFoldable = !isAndroid && !isTv && /\bduo\b|\bfold\b/i.test(opts.name)
  const basePath = `/preview/${encodeURIComponent(opts.ticket)}`
  const configJson = JSON.stringify({
    basePath,
    hasMjpeg: opts.hasMjpeg,
    isAndroid,
    isTv,
    isFoldable,
    name: opts.name
  }).replace(/</g, '\\u003c')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)} — Mobile Launchpad Preview</title>
<style>
  :root {
    color-scheme: dark;
    --dh-stage: #121316;
    --dh-stage-glow: rgba(255, 255, 255, 0.05);
    --dh-chrome: rgba(24, 26, 31, 0.8);
    --dh-glass: rgba(34, 37, 44, 0.78);
    --dh-glass-hover: rgba(255, 255, 255, 0.11);
    --dh-glass-active: rgba(10, 132, 255, 0.22);
    --dh-rim: rgba(255, 255, 255, 0.11);
    --dh-rim-strong: rgba(255, 255, 255, 0.18);
    --dh-divider: rgba(255, 255, 255, 0.12);
    --dh-text: #f2f4f8;
    --dh-muted: #8e96a6;
    --dh-accent: #0a84ff;
    --dh-ok: #30d158;
    --dh-warn: #ff9f0a;
    --dh-err: #ff453a;
    --dh-shadow: 0 24px 60px rgba(0, 0, 0, 0.6), 0 4px 16px rgba(0, 0, 0, 0.35);
  }
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0; padding: 0; height: 100%; width: 100%;
    background: radial-gradient(circle at 50% 42%, var(--dh-stage-glow) 0%, transparent 66%), var(--dh-stage);
    color: var(--dh-text);
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  body { display: flex; flex-direction: column; }

  header {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 9px 14px;
    background: var(--dh-chrome);
    backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
    border-bottom: 1px solid var(--dh-rim); flex-shrink: 0;
  }
  .meta { display: flex; align-items: center; gap: 9px; min-width: 0; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--dh-ok); box-shadow: 0 0 8px rgba(48,209,88,0.55); flex-shrink: 0; }
  .dot.poll { background: var(--dh-warn); box-shadow: none; }
  .dot.err { background: var(--dh-err); box-shadow: none; }
  .title { font-weight: 600; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub { color: var(--dh-muted); font-size: 11.5px; white-space: nowrap; }
  .actions { display: flex; align-items: center; gap: 4px; }

  button {
    appearance: none; border: 1px solid transparent; background: transparent; color: var(--dh-text);
    font: inherit; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    transition: background 120ms ease, color 120ms ease, border-color 120ms ease, transform 90ms ease-out;
  }
  button:active { transform: scale(0.95); }
  button svg { width: 15px; height: 15px; flex-shrink: 0; }
  .icon-btn { width: 30px; height: 30px; border-radius: 7px; color: var(--dh-muted); }
  .icon-btn:hover { background: var(--dh-glass-hover); color: var(--dh-text); }
  .icon-btn.active { background: var(--dh-glass-active); color: var(--dh-accent); border-color: rgba(10,132,255,0.35); }
  .warn-btn { border-color: var(--dh-warn); color: var(--dh-warn); border-radius: 7px; padding: 4px 10px; font-size: 12px; }

  .stage {
    flex: 1; min-height: 0; display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    padding: 14px; position: relative; overflow: hidden; gap: 12px;
  }
  .bezel-wrap {
    flex: 1; min-height: 0; width: 100%;
    display: flex; align-items: center; justify-content: center; position: relative;
  }
  .frame {
    position: relative; display: flex; align-items: center; justify-content: center;
    padding: 3px; border-radius: ${isTv ? '12px' : '24px'};
    background: ${isTv ? 'linear-gradient(180deg, #272a32 0%, #14161b 100%)' : 'linear-gradient(145deg, rgba(255,255,255,0.16), rgba(255,255,255,0.04) 45%, rgba(0,0,0,0.4))'};
    ${isTv ? 'padding-bottom: 10px;' : ''}
    box-shadow: var(--dh-shadow);
  }
  .screen-clip {
    position: relative; border-radius: ${isTv ? '8px' : '21px'}; overflow: hidden; background: #000;
    display: flex; align-items: center; justify-content: center;
  }
  #screen {
    display: block; max-height: calc(100vh - 185px); max-width: calc(100vw - 44px);
    width: auto; height: auto;
    cursor: ${isTv ? 'default' : 'pointer'}; touch-action: none; -webkit-user-drag: none;
  }
  #fold-crease {
    position: absolute; pointer-events: none; opacity: 0; transition: opacity 220ms ease;
    left: 50%; top: 0; bottom: 0; width: 14px; transform: translateX(-50%);
    background: linear-gradient(90deg, transparent, rgba(0,0,0,0.34) 44%, rgba(255,255,255,0.16) 50%, rgba(0,0,0,0.34) 56%, transparent);
  }
  #fold-crease.horizontal {
    left: 0; right: 0; top: 50%; bottom: auto; width: auto; height: 14px; transform: translateY(-50%);
    background: linear-gradient(180deg, transparent, rgba(0,0,0,0.34) 44%, rgba(255,255,255,0.16) 50%, rgba(0,0,0,0.34) 56%, transparent);
  }
  #fold-crease.show { opacity: 1; }
  .ripple {
    position: absolute; width: 28px; height: 28px; border-radius: 50%;
    border: 2px solid rgba(10,132,255,0.95); background: rgba(10,132,255,0.28);
    transform: translate(-50%, -50%) scale(0.35); opacity: 1; pointer-events: none;
    transition: transform 260ms ease-out, opacity 260ms ease-out;
  }
  .ripple.go { transform: translate(-50%, -50%) scale(1.45); opacity: 0; }

  .deck-area { display: flex; flex-direction: column; align-items: center; gap: 8px; flex-shrink: 0; }
  .glass-pill {
    display: flex; align-items: center; gap: 4px; padding: 5px 8px; border-radius: 999px;
    background: var(--dh-glass);
    backdrop-filter: blur(22px) saturate(180%); -webkit-backdrop-filter: blur(22px) saturate(180%);
    border: 1px solid var(--dh-rim);
    box-shadow: 0 8px 24px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.08);
  }
  .glass-pill .sep { width: 1px; height: 16px; background: var(--dh-divider); margin: 0 3px; }
  .deck-btn { height: 30px; min-width: 30px; padding: 0 9px; border-radius: 999px; font-size: 12px; font-weight: 500; }
  .deck-btn.icon-only { width: 30px; padding: 0; }
  .deck-btn:hover { background: var(--dh-glass-hover); }
  .deck-btn.active { background: var(--dh-glass-active); color: var(--dh-accent); border-color: rgba(10,132,255,0.35); }

  .pose-seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 999px; background: rgba(0,0,0,0.25); border: 1px solid var(--dh-rim); }
  .pose-btn { height: 24px; padding: 0 9px; border-radius: 999px; font-size: 11px; font-weight: 500; color: var(--dh-muted); }
  .pose-btn.active { background: var(--dh-accent); color: #fff; }
  .hinge-slider { -webkit-appearance: none; appearance: none; width: 92px; height: 4px; border-radius: 99px; background: var(--dh-divider); cursor: pointer; }
  .hinge-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,0.35); }
  .hinge-deg { font-size: 11px; font-weight: 600; color: var(--dh-muted); font-variant-numeric: tabular-nums; min-width: 30px; text-align: right; }

  .dpad {
    position: relative; width: 78px; height: 78px; border-radius: 50%;
    background: rgba(0,0,0,0.28); border: 1px solid var(--dh-rim-strong); flex-shrink: 0;
  }
  .dpad button { position: absolute; width: 24px; height: 24px; border-radius: 50%; color: var(--dh-muted); padding: 0; }
  .dpad button:hover { background: var(--dh-glass-hover); color: var(--dh-text); }
  .dpad .up { top: 2px; left: 50%; transform: translateX(-50%); }
  .dpad .down { bottom: 2px; left: 50%; transform: translateX(-50%); }
  .dpad .left { left: 2px; top: 50%; transform: translateY(-50%); }
  .dpad .right { right: 2px; top: 50%; transform: translateY(-50%); }
  .dpad .ok { top: 50%; left: 50%; transform: translate(-50%,-50%); width: 28px; height: 28px; background: var(--dh-glass); border: 1px solid var(--dh-rim-strong); color: var(--dh-text); font-size: 10px; font-weight: 600; }
  .tv-actions { display: grid; grid-template-columns: repeat(2, auto); gap: 5px; }

  .kbd-pop {
    display: none; align-items: center; gap: 6px; padding: 5px 6px 5px 12px; border-radius: 999px;
    background: var(--dh-glass); backdrop-filter: blur(22px); border: 1px solid var(--dh-rim-strong);
    width: min(320px, calc(100vw - 32px));
  }
  .kbd-pop.show { display: flex; }
  .kbd-pop input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--dh-text); font: inherit; outline: none; user-select: text; -webkit-user-select: text; }
  .kbd-send { height: 26px; padding: 0 11px; border-radius: 999px; background: var(--dh-accent); color: #fff; font-size: 12px; font-weight: 500; }

  .toast {
    position: absolute; top: 12px; left: 50%; transform: translateX(-50%);
    background: rgba(18, 20, 25, 0.9); border: 1px solid rgba(255,255,255,0.14);
    color: var(--dh-text); padding: 5px 12px; border-radius: 999px; font-size: 12px;
    pointer-events: none; opacity: 0; transition: opacity 160ms; z-index: 20;
  }
  .toast.show { opacity: 1; }
</style>
</head>
<body>
  <header>
    <div class="meta">
      <span id="dot" class="dot"></span>
      <span class="title">${escapeHtml(opts.name)}</span>
      <span id="mode" class="sub">${opts.hasMjpeg ? 'Live MJPEG' : 'Snapshot'} · ${escapeHtml(opts.host)}</span>
    </div>
    <div class="actions">
      <button id="btn-unblock" class="warn-btn" style="display:none">Unlock Touch</button>
      <button id="btn-appearance" class="icon-btn" title="Toggle Light / Dark Appearance">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="5.75"/><path d="M8 2.25A5.75 5.75 0 0 1 8 13.75Z" fill="currentColor" stroke="none"/></svg>
      </button>
      <button id="btn-shot" class="icon-btn" title="Download Screenshot">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.25 5.25A1.5 1.5 0 0 1 3.75 3.75h1.1l.85-1.15a1 1 0 0 1 .8-.4h3a1 1 0 0 1 .8.4l.85 1.15h1.1a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5h-8.5a1.5 1.5 0 0 1-1.5-1.5v-6.5Z"/><circle cx="8" cy="8.5" r="2.35"/></svg>
      </button>
      <button id="btn-reload" class="icon-btn" title="Reconnect stream">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.25 8a5.25 5.25 0 1 1-1.38-3.55"/><path d="M13.25 2.75v2.5h-2.5"/></svg>
      </button>
    </div>
  </header>

  <main class="stage">
    <div id="toast" class="toast"></div>
    <div class="bezel-wrap">
      <div class="frame" id="frame">
        <div class="screen-clip" id="clip">
          <img id="screen" alt="${escapeHtml(opts.name)} screen" draggable="false" />
          <div id="fold-crease"></div>
        </div>
      </div>
    </div>

    <div class="deck-area">
      <form class="kbd-pop" id="kbd-pop">
        <input id="type-input" type="text" placeholder="Type text to device…" autocomplete="off" />
        <button type="submit" class="kbd-send">Send</button>
      </form>

      ${
        isFoldable
          ? `<div class="glass-pill" id="duo-strip">
        <div class="pose-seg">
          <button type="button" class="pose-btn" data-pose="0">Closed</button>
          <button type="button" class="pose-btn" data-pose="120">Book</button>
          <button type="button" class="pose-btn active" data-pose="180">Open</button>
        </div>
        <input id="hinge-slider" class="hinge-slider" type="range" min="0" max="180" step="5" value="180" />
        <span id="hinge-deg" class="hinge-deg">180°</span>
      </div>`
          : ''
      }

      ${
        isTv
          ? `<div class="glass-pill" style="border-radius:18px;padding:6px 12px;gap:10px">
        <div class="dpad">
          <button type="button" class="up" data-btn="up" title="Up (↑)">▲</button>
          <button type="button" class="down" data-btn="down" title="Down (↓)">▼</button>
          <button type="button" class="left" data-btn="left" title="Left (←)">◀</button>
          <button type="button" class="right" data-btn="right" title="Right (→)">▶</button>
          <button type="button" class="ok" data-btn="select" title="Select (Enter)">OK</button>
        </div>
        <div class="tv-actions">
          <button type="button" class="deck-btn" data-btn="menu" title="Back (Esc)">Back</button>
          <button type="button" class="deck-btn" data-btn="home" title="TV / Home">TV</button>
          <button type="button" class="deck-btn" data-btn="play_pause" title="Play / Pause (Space)">Play</button>
          <button type="button" class="deck-btn" data-btn="siri" title="Siri">Siri</button>
          <button type="button" class="deck-btn" style="grid-column:span 2" data-action="keyboard">Keyboard</button>
        </div>
      </div>`
          : isAndroid
            ? `<div class="glass-pill">
        <button type="button" class="deck-btn" data-btn="back">Back</button>
        <button type="button" class="deck-btn" data-btn="home">Home</button>
        <button type="button" class="deck-btn" data-btn="recents">Recents</button>
        <span class="sep"></span>
        <button type="button" class="deck-btn" id="btn-rotate">Rotate</button>
        <button type="button" class="deck-btn" data-btn="power">Power</button>
        <button type="button" class="deck-btn" data-btn="volume_down">Vol−</button>
        <button type="button" class="deck-btn" data-btn="volume_up">Vol+</button>
        <span class="sep"></span>
        <button type="button" class="deck-btn" data-action="keyboard">Keyboard</button>
      </div>`
            : `<div class="glass-pill">
        <button type="button" class="deck-btn" data-btn="home">Home</button>
        <button type="button" class="deck-btn" data-btn="app_switcher">Switcher</button>
        <button type="button" class="deck-btn" id="btn-rotate">Rotate</button>
        <span class="sep"></span>
        <button type="button" class="deck-btn" data-btn="lock">Lock</button>
        <button type="button" class="deck-btn" data-btn="siri">Siri</button>
        <span class="sep"></span>
        <button type="button" class="deck-btn" data-action="keyboard">Keyboard</button>
      </div>`
      }
    </div>
  </main>

<script>
const CFG = ${configJson};
const img = document.getElementById('screen');
const clip = document.getElementById('clip');
const dot = document.getElementById('dot');
const modeEl = document.getElementById('mode');
const toastEl = document.getElementById('toast');
const foldCreaseEl = document.getElementById('fold-crease');
const kbdPopEl = document.getElementById('kbd-pop');
const typeInputEl = document.getElementById('type-input');
const btnAppearance = document.getElementById('btn-appearance');

let pollTimer = null;
let pollInFlight = false;
let orientation = 'portrait';
let appliedRotation = null;
let appearance = 'light';
let hingeAngle = 180;
let toastTimer = null;

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1900);
}

function stopPoll() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

function startPoll() {
  stopPoll();
  dot.className = 'dot poll';
  modeEl.textContent = 'Snapshot · ' + ${JSON.stringify(opts.host)};
  const fetchFrame = () => {
    if (pollInFlight || document.hidden) return;
    pollInFlight = true;
    const next = new Image();
    next.onload = () => { img.src = next.src; pollInFlight = false; applyRotationLayout(); };
    next.onerror = () => { pollInFlight = false; dot.className = 'dot err'; };
    next.src = CFG.basePath + '/frame.png?t=' + Date.now();
  };
  fetchFrame();
  pollTimer = setInterval(fetchFrame, 350);
}

function startStream() {
  stopPoll();
  if (!CFG.hasMjpeg) { startPoll(); return; }
  dot.className = 'dot';
  modeEl.textContent = 'Live MJPEG · ' + ${JSON.stringify(opts.host)};
  img.onerror = () => {
    img.onerror = null;
    toast('MJPEG unavailable, using snapshot polling');
    startPoll();
  };
  img.src = CFG.basePath + '/stream?t=' + Date.now();
}

async function sendInput(payload) {
  try {
    const res = await fetch(CFG.basePath + '/input', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.code === 'emulator_input_blocked') {
        const btn = document.getElementById('btn-unblock');
        if (btn) btn.style.display = 'inline-flex';
        toast('Touch blocked by Xcode Device Hub — click Unlock Touch');
      } else {
        toast(data.error || ('Input failed (' + res.status + ')'));
      }
      return false;
    }
    if (payload.action === 'unblock') {
      const btn = document.getElementById('btn-unblock');
      if (btn) btn.style.display = 'none';
      toast('Touch unlocked — reconnecting…');
      setTimeout(startStream, 600);
    }
    return true;
  } catch (e) {
    toast('Connection lost');
    return false;
  }
}

function applyRotationLayout() {
  const isLand = orientation !== 'portrait';
  const needRotate =
    isLand && !CFG.isAndroid && !CFG.isTv &&
    (!img.naturalWidth || img.naturalHeight > img.naturalWidth);
  appliedRotation = needRotate ? orientation : null;
  if (!needRotate) {
    clip.style.width = '';
    clip.style.height = '';
    img.style.width = '';
    img.style.height = '';
    img.style.maxWidth = '';
    img.style.maxHeight = '';
    img.style.transform = '';
    foldCreaseEl.classList.remove('horizontal');
    return;
  }
  const nw = img.naturalWidth || 390;
  const nh = img.naturalHeight || 844;
  const maxW = Math.max(240, window.innerWidth - 56);
  const maxH = Math.max(200, window.innerHeight - 195);
  const scale = Math.min(maxW / nh, maxH / nw);
  const dispW = Math.round(nh * scale);
  const dispH = Math.round(nw * scale);
  clip.style.width = dispW + 'px';
  clip.style.height = dispH + 'px';
  img.style.maxWidth = 'none';
  img.style.maxHeight = 'none';
  img.style.width = dispH + 'px';
  img.style.height = dispW + 'px';
  img.style.transform = orientation === 'landscape_right' ? 'rotate(-90deg)' : 'rotate(90deg)';
  foldCreaseEl.classList.add('horizontal');
}
img.addEventListener('load', applyRotationLayout);
window.addEventListener('resize', applyRotationLayout);

function toSensorCoords(vx, vy) {
  let rx = vx;
  let ry = vy;
  if (appliedRotation === 'landscape_left') { rx = vy; ry = 1 - vx; }
  else if (appliedRotation === 'landscape_right') { rx = 1 - vy; ry = vx; }
  return {
    x: Number(Math.max(0, Math.min(1, rx)).toFixed(4)),
    y: Number(Math.max(0, Math.min(1, ry)).toFixed(4))
  };
}

function normCoords(ev) {
  const r = clip.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const vx = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
  const vy = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
  const s = toSensorCoords(vx, vy);
  return { x: s.x, y: s.y, vx, vy, px: ev.clientX - r.left, py: ev.clientY - r.top };
}

function showRipple(px, py) {
  const el = document.createElement('div');
  el.className = 'ripple';
  el.style.left = px + 'px';
  el.style.top = py + 'px';
  clip.appendChild(el);
  requestAnimationFrame(() => el.classList.add('go'));
  setTimeout(() => el.remove(), 300);
}

function interpolateSwipe(p1, p2, steps) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      x: Number((p1.x + (p2.x - p1.x) * t).toFixed(4)),
      y: Number((p1.y + (p2.y - p1.y) * t).toFixed(4))
    });
  }
  return pts;
}

let drag = null;
img.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0 || CFG.isTv) return;
  const pt = normCoords(ev);
  if (!pt) return;
  img.setPointerCapture(ev.pointerId);
  drag = { startX: ev.clientX, startY: ev.clientY, points: [{ x: pt.x, y: pt.y }], lastPx: pt.px, lastPy: pt.py };
});
img.addEventListener('pointermove', (ev) => {
  if (!drag) return;
  const pt = normCoords(ev);
  if (!pt) return;
  const last = drag.points[drag.points.length - 1];
  if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 0.015 && drag.points.length < 24) {
    drag.points.push({ x: pt.x, y: pt.y });
  }
  drag.lastPx = pt.px;
  drag.lastPy = pt.py;
});
function finishDrag(ev) {
  if (!drag) return;
  const state = drag;
  drag = null;
  const pt = normCoords(ev);
  const dist = Math.hypot(ev.clientX - state.startX, ev.clientY - state.startY);
  if (dist < 8) {
    const p = pt || { x: state.points[0].x, y: state.points[0].y, px: state.lastPx, py: state.lastPy };
    showRipple(p.px, p.py);
    void sendInput({ action: 'tap', x: p.x, y: p.y });
  } else {
    const endPt = pt ? { x: pt.x, y: pt.y } : state.points[state.points.length - 1];
    const pts = state.points.length >= 8 ? [...state.points, endPt] : interpolateSwipe(state.points[0], endPt, 10);
    void sendInput({ action: 'gesture', points: pts });
  }
}
img.addEventListener('pointerup', finishDrag);
img.addEventListener('pointercancel', () => { drag = null; });

let wheelLock = false;
img.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  if (wheelLock || CFG.isTv) return;
  const pt = normCoords(ev);
  if (!pt) return;
  wheelLock = true;
  const dy = ev.deltaY > 0 ? -0.32 : 0.32;
  const vy2 = Math.max(0.06, Math.min(0.94, pt.vy + dy));
  const pts = interpolateSwipe(toSensorCoords(pt.vx, pt.vy), toSensorCoords(pt.vx, vy2), 10);
  void sendInput({ action: 'gesture', points: pts })
    .finally(() => setTimeout(() => { wheelLock = false; }, 160));
}, { passive: false });

for (const btn of document.querySelectorAll('[data-btn]')) {
  btn.addEventListener('click', () => {
    const name = btn.getAttribute('data-btn');
    toast(name);
    void sendInput({ action: 'button', name });
  });
}

const rotateBtn = document.getElementById('btn-rotate');
if (rotateBtn) {
  rotateBtn.addEventListener('click', async () => {
    const next = orientation === 'portrait' ? 'landscape_left' : 'portrait';
    toast(next === 'portrait' ? 'Portrait' : 'Landscape');
    const ok = await sendInput({ action: 'rotate', orientation: next });
    if (ok) {
      orientation = next;
      rotateBtn.classList.toggle('active', next !== 'portrait');
      rotateBtn.textContent = next === 'portrait' ? 'Rotate' : 'Portrait';
      applyRotationLayout();
    }
  });
}

const duoStrip = document.getElementById('duo-strip');
const hingeSlider = document.getElementById('hinge-slider');
const hingeDeg = document.getElementById('hinge-deg');
function updateHingeUI(deg) {
  hingeAngle = Math.round(Math.max(0, Math.min(180, Number(deg) || 0)));
  if (hingeSlider) hingeSlider.value = String(hingeAngle);
  if (hingeDeg) hingeDeg.textContent = hingeAngle + '°';
  if (duoStrip) {
    for (const b of duoStrip.querySelectorAll('.pose-btn')) {
      const p = Number(b.getAttribute('data-pose'));
      b.classList.toggle('active', (p === 0 && hingeAngle <= 15) || (p === 120 && hingeAngle > 15 && hingeAngle < 165) || (p === 180 && hingeAngle >= 165));
    }
  }
  foldCreaseEl.classList.toggle('show', Boolean(CFG.isFoldable && hingeAngle > 15 && hingeAngle < 165));
}
if (duoStrip && hingeSlider) {
  for (const b of duoStrip.querySelectorAll('.pose-btn')) {
    b.addEventListener('click', async () => {
      const deg = Number(b.getAttribute('data-pose'));
      updateHingeUI(deg);
      toast(deg <= 15 ? 'Closed (0°)' : deg >= 165 ? 'Open (180°)' : 'Folded (' + deg + '°)');
      await sendInput({ action: 'fold', angle: deg });
    });
  }
  hingeSlider.addEventListener('input', () => updateHingeUI(Number(hingeSlider.value)));
  hingeSlider.addEventListener('change', async () => {
    const deg = Number(hingeSlider.value);
    updateHingeUI(deg);
    toast('Hinge ' + deg + '°');
    await sendInput({ action: 'fold', angle: deg });
  });
}

btnAppearance.addEventListener('click', async () => {
  const next = appearance === 'dark' ? 'light' : 'dark';
  toast(next === 'dark' ? 'Dark Appearance' : 'Light Appearance');
  const ok = await sendInput({ action: 'appearance', style: next });
  if (ok) {
    appearance = next;
    btnAppearance.classList.toggle('active', next === 'dark');
  }
});

document.getElementById('btn-shot').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = CFG.basePath + '/frame.png?t=' + Date.now();
  a.download = CFG.name.replace(/[^a-zA-Z0-9_-]+/g, '-') + '.png';
  a.click();
  toast('Downloading screenshot…');
});

for (const btn of document.querySelectorAll('[data-action="keyboard"]')) {
  btn.addEventListener('click', () => {
    const show = !kbdPopEl.classList.contains('show');
    kbdPopEl.classList.toggle('show', show);
    btn.classList.toggle('active', show);
    if (show) typeInputEl.focus();
  });
}
kbdPopEl.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const text = typeInputEl.value;
  if (!text) return;
  typeInputEl.value = '';
  toast('Sent text');
  void sendInput({ action: 'type', text });
});
typeInputEl.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') kbdPopEl.classList.remove('show');
});

window.addEventListener('keydown', (ev) => {
  if (!CFG.isTv || document.activeElement === typeInputEl) return;
  const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'select', Escape: 'menu', ' ': 'play_pause' };
  const btn = map[ev.key];
  if (!btn) return;
  ev.preventDefault();
  toast(btn);
  void sendInput({ action: 'button', name: btn });
});

document.getElementById('btn-reload').addEventListener('click', () => { toast('Reconnecting…'); startStream(); });
const unblockBtn = document.getElementById('btn-unblock');
if (unblockBtn) {
  unblockBtn.addEventListener('click', () => { toast('Unlocking touch input…'); void sendInput({ action: 'unblock' }); });
}
startStream();
</script>
</body>
</html>`
}
