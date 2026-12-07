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
    --dh-stage: #111216;
    --dh-stage-glow: rgba(255, 255, 255, 0.038);
    --dh-chrome: rgba(22, 24, 29, 0.86);
    --dh-glass: rgba(32, 35, 42, 0.78);
    --dh-glass-hover: rgba(255, 255, 255, 0.09);
    --dh-glass-active: rgba(10, 132, 255, 0.20);
    --dh-rim: rgba(255, 255, 255, 0.09);
    --dh-rim-strong: rgba(255, 255, 255, 0.16);
    --dh-divider: rgba(255, 255, 255, 0.10);
    --dh-text: #f2f4f8;
    --dh-muted: #8e96a6;
    --dh-accent: #0a84ff;
    --dh-ok: #30d158;
    --dh-warn: #ff9f0a;
    --dh-err: #ff453a;
    --dh-bezel-bg: linear-gradient(160deg, #282b33 0%, #17191f 52%, #111317 100%);
    --dh-screen-outline: rgba(255, 255, 255, 0.10);
    --dh-shadow: 0 28px 68px rgba(0, 0, 0, 0.62), 0 6px 18px rgba(0, 0, 0, 0.34);
  }
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0; padding: 0; height: 100%; width: 100%;
    background: radial-gradient(circle at 50% 44%, var(--dh-stage-glow) 0%, transparent 64%), var(--dh-stage);
    color: var(--dh-text);
    font: 12px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    overflow: hidden;
  }
  body { display: flex; flex-direction: column; }

  header {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    height: 40px; padding: 0 14px;
    background: var(--dh-chrome);
    backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
    border-bottom: 1px solid var(--dh-rim); flex-shrink: 0; z-index: 10;
  }
  .meta { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--dh-ok); box-shadow: 0 0 8px rgba(48,209,88,0.50); flex-shrink: 0; }
  .dot.poll { background: var(--dh-warn); box-shadow: none; }
  .dot.err { background: var(--dh-err); box-shadow: none; }
  .title { font-size: 12.5px; font-weight: 600; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .host-pill {
    font-size: 10.5px; font-weight: 500; color: var(--dh-muted);
    padding: 2px 7px; border-radius: 999px; background: rgba(128, 136, 152, 0.12);
    font-variant-numeric: tabular-nums; white-space: nowrap;
  }
  .actions { display: flex; align-items: center; gap: 3px; }
  .bar-sep { width: 1px; height: 15px; background: var(--dh-divider); margin: 0 4px; flex-shrink: 0; }

  button {
    appearance: none; border: 1px solid transparent; background: transparent; color: var(--dh-text);
    font: inherit; cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    white-space: nowrap;
    transition-property: background-color, color, border-color, transform, opacity;
    transition-duration: 110ms; transition-timing-function: ease-out;
  }
  button:active { transform: scale(0.96); }
  button:focus-visible { outline: 2px solid var(--dh-accent); outline-offset: 1px; }
  button svg { width: 15px; height: 15px; flex-shrink: 0; }
  .icon-btn { width: 28px; height: 28px; padding: 0; border-radius: 7px; color: var(--dh-muted); }
  .icon-btn:hover { background: var(--dh-glass-hover); color: var(--dh-text); }
  .icon-btn.active { background: var(--dh-glass-active); color: var(--dh-accent); border-color: rgba(10,132,255,0.32); }
  .warn-btn { border-color: var(--dh-warn); color: var(--dh-warn); border-radius: 7px; padding: 3px 9px; font-size: 11px; }

  .stage {
    flex: 1; min-height: 0; display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    padding: 16px; position: relative; overflow: hidden;
  }
  .bezel-wrap {
    flex: 1; min-height: 0; width: 100%;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 14px; position: relative;
  }
  .frame {
    position: relative; display: flex; align-items: center; justify-content: center;
    padding: ${isTv ? '6px 6px 13px' : '9px'};
    border-radius: ${isTv ? '14px' : '27px'};
    background: ${isTv ? 'linear-gradient(180deg, #262932 0%, #13151a 100%)' : 'var(--dh-bezel-bg)'};
    box-shadow: 0 0 0 1px rgba(255,255,255,0.11), inset 0 1px 0 rgba(255,255,255,0.10), var(--dh-shadow);
    flex-shrink: 0;
  }
  ${
    isTv
      ? `.frame::after { content: ""; position: absolute; bottom: 5px; left: 50%; transform: translateX(-50%); width: 18px; height: 2px; border-radius: 99px; background: rgba(255,255,255,0.28); }`
      : ''
  }
  .screen-clip {
    position: relative; border-radius: ${isTv ? '8px' : '18px'}; overflow: hidden; background: #000;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 0 0 1px var(--dh-screen-outline);
  }
  #screen {
    display: block; cursor: ${isTv ? 'default' : 'pointer'}; touch-action: none; -webkit-user-drag: none;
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
    position: absolute; width: 26px; height: 26px; border-radius: 50%;
    border: 2px solid rgba(10,132,255,0.95); background: rgba(10,132,255,0.28);
    transform: translate(-50%, -50%) scale(0.35); opacity: 1; pointer-events: none;
    transition-property: transform, opacity; transition-duration: 240ms; transition-timing-function: ease-out;
  }
  .ripple.go { transform: translate(-50%, -50%) scale(1.45); opacity: 0; }

  #duo-strip {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 4px 10px 4px 4px; border-radius: 999px;
    background: var(--dh-glass);
    backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
    border: 1px solid var(--dh-rim);
    box-shadow: 0 6px 20px rgba(0,0,0,0.22), inset 0 1px 0 rgba(255,255,255,0.06);
    flex-shrink: 0;
  }
  .pose-seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 999px; background: rgba(0,0,0,0.22); }
  .pose-btn { height: 22px; padding: 0 9px; border-radius: 999px; font-size: 11px; font-weight: 500; color: var(--dh-muted); }
  .pose-btn:hover { color: var(--dh-text); }
  .pose-btn.active { background: var(--dh-accent); color: #fff; box-shadow: 0 1px 4px rgba(10,132,255,0.36); }
  .hinge-slider { -webkit-appearance: none; appearance: none; width: 88px; height: 4px; border-radius: 99px; background: var(--dh-divider); cursor: pointer; }
  .hinge-slider::-webkit-slider-thumb { -webkit-appearance: none; width: 13px; height: 13px; border-radius: 50%; background: #fff; border: 1px solid rgba(0,0,0,0.20); box-shadow: 0 1px 4px rgba(0,0,0,0.34); }
  .hinge-deg { font-size: 11px; font-weight: 600; color: var(--dh-muted); font-variant-numeric: tabular-nums; min-width: 28px; text-align: right; }

  .kbd-pop {
    display: none; align-items: center; gap: 6px;
    position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
    padding: 5px 6px 5px 12px; border-radius: 999px;
    background: var(--dh-glass); backdrop-filter: blur(22px) saturate(180%);
    border: 1px solid var(--dh-rim-strong); box-shadow: 0 12px 30px rgba(0,0,0,0.38);
    width: min(320px, calc(100% - 24px)); z-index: 15;
  }
  .kbd-pop.show { display: flex; }
  .kbd-pop input { flex: 1; min-width: 0; border: none; background: transparent; color: var(--dh-text); font: inherit; outline: none; user-select: text; -webkit-user-select: text; }
  .kbd-pop input::placeholder { color: var(--dh-muted); }
  .kbd-send { height: 24px; padding: 0 11px; border-radius: 999px; background: var(--dh-accent); color: #fff; font-size: 11px; font-weight: 500; }

  footer {
    display: flex; align-items: center; justify-content: center; gap: 2px; flex-wrap: wrap;
    min-height: 44px; padding: 6px 12px;
    background: var(--dh-chrome);
    backdrop-filter: blur(20px) saturate(180%); -webkit-backdrop-filter: blur(20px) saturate(180%);
    border-top: 1px solid var(--dh-rim); flex-shrink: 0; z-index: 10;
  }
  .deck-btn { height: 29px; padding: 0 9px; border-radius: 7px; color: var(--dh-muted); font-size: 11.5px; font-weight: 500; }
  .deck-btn:hover { background: var(--dh-glass-hover); color: var(--dh-text); }
  .deck-btn.active { background: var(--dh-glass-active); color: var(--dh-accent); border-color: rgba(10,132,255,0.30); }
  .dpad-inline { display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 8px; background: rgba(0,0,0,0.22); border: 1px solid var(--dh-rim); }
  .dpad-inline .deck-btn { height: 26px; width: 26px; padding: 0; }
  .dpad-inline .ok-btn { width: auto; padding: 0 8px; font-size: 10.5px; font-weight: 600; color: var(--dh-text); }

  .toast {
    position: absolute; top: 12px; left: 50%; transform: translateX(-50%) translateY(-4px);
    background: rgba(18, 20, 25, 0.90); backdrop-filter: blur(16px); border: 1px solid rgba(255,255,255,0.14);
    color: var(--dh-text); padding: 4px 12px; border-radius: 999px; font-size: 11px; font-weight: 500;
    pointer-events: none; opacity: 0; transition-property: opacity, transform; transition-duration: 160ms; z-index: 20;
  }
  .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
</style>
</head>
<body>
  <header>
    <div class="meta">
      <span id="dot" class="dot"></span>
      <span class="title">${escapeHtml(opts.name)}</span>
      <span id="mode" class="host-pill">${opts.hasMjpeg ? 'Live MJPEG' : 'Snapshot'} · ${escapeHtml(opts.host)}</span>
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
    <div class="bezel-wrap" id="bezel-wrap">
      <div class="frame" id="frame">
        <div class="screen-clip" id="clip">
          <img id="screen" alt="${escapeHtml(opts.name)} screen" draggable="false" />
          <div id="fold-crease"></div>
        </div>
      </div>

      ${
        isFoldable
          ? `<div id="duo-strip">
        <div class="pose-seg" role="group" aria-label="iPhone Duo Pose">
          <button type="button" class="pose-btn" data-pose="0">Closed</button>
          <button type="button" class="pose-btn" data-pose="120">Book</button>
          <button type="button" class="pose-btn active" data-pose="180">Open</button>
        </div>
        <input id="hinge-slider" class="hinge-slider" type="range" min="0" max="180" step="5" value="180" />
        <span id="hinge-deg" class="hinge-deg">180°</span>
      </div>`
          : ''
      }
    </div>

    <form class="kbd-pop" id="kbd-pop">
      <input id="type-input" type="text" placeholder="Type text to device…" autocomplete="off" />
      <button type="submit" class="kbd-send">Send</button>
    </form>
  </main>

  <footer>
    ${
      isTv
        ? `<div class="dpad-inline">
      <button type="button" class="deck-btn" data-btn="left" title="Left (←)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 4.5 6 8l3.5 3.5"/></svg></button>
      <button type="button" class="deck-btn" data-btn="up" title="Up (↑)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 9.5 8 6l3.5 3.5"/></svg></button>
      <button type="button" class="deck-btn ok-btn" data-btn="select" title="Select (Enter)">OK</button>
      <button type="button" class="deck-btn" data-btn="down" title="Down (↓)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.5 8 10l3.5-3.5"/></svg></button>
      <button type="button" class="deck-btn" data-btn="right" title="Right (→)"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4.5 10 8l-3.5 3.5"/></svg></button>
    </div>
    <span class="bar-sep"></span>
    <button type="button" class="deck-btn" data-btn="menu" title="Back (Esc)">Back</button>
    <button type="button" class="deck-btn" data-btn="home" title="TV / Home">TV</button>
    <button type="button" class="deck-btn" data-btn="play_pause" title="Play / Pause (Space)">Play</button>
    <button type="button" class="deck-btn" data-btn="siri" title="Siri">Siri</button>
    <span class="bar-sep"></span>
    <button type="button" class="deck-btn" data-action="keyboard">Type</button>`
        : isAndroid
          ? `<button type="button" class="deck-btn" data-btn="back">Back</button>
    <button type="button" class="deck-btn" data-btn="home">Home</button>
    <button type="button" class="deck-btn" data-btn="recents">Recents</button>
    <span class="bar-sep"></span>
    <button type="button" class="deck-btn" id="btn-rotate">Rotate</button>
    <button type="button" class="deck-btn" data-btn="power">Power</button>
    <button type="button" class="deck-btn" data-btn="volume_down">Vol−</button>
    <button type="button" class="deck-btn" data-btn="volume_up">Vol+</button>
    <span class="bar-sep"></span>
    <button type="button" class="deck-btn" data-action="keyboard">Type</button>`
          : `<button type="button" class="deck-btn" data-btn="home">Home</button>
    <button type="button" class="deck-btn" data-btn="app_switcher">Switcher</button>
    <button type="button" class="deck-btn" id="btn-rotate">Rotate</button>
    <span class="bar-sep"></span>
    <button type="button" class="deck-btn" data-btn="lock">Lock</button>
    <button type="button" class="deck-btn" data-btn="siri">Siri</button>
    <span class="bar-sep"></span>
    <button type="button" class="deck-btn" data-action="keyboard">Type</button>`
    }
  </footer>

<script>
const CFG = ${configJson};
const img = document.getElementById('screen');
const clip = document.getElementById('clip');
const bezelWrap = document.getElementById('bezel-wrap');
const dot = document.getElementById('dot');
const modeEl = document.getElementById('mode');
const toastEl = document.getElementById('toast');
const foldCreaseEl = document.getElementById('fold-crease');
const kbdPopEl = document.getElementById('kbd-pop');
const typeInputEl = document.getElementById('type-input');
const btnAppearance = document.getElementById('btn-appearance');
const duoStrip = document.getElementById('duo-strip');

let pollTimer = null;
let pollInFlight = false;
let orientation = 'portrait';
let appliedRotationDeg = 0;
let lastNatW = 0;
let lastNatH = 0;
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
  const nw = img.naturalWidth || 390;
  const nh = img.naturalHeight || 844;
  lastNatW = nw;
  lastNatH = nh;
  const canRotate = !CFG.isAndroid && !CFG.isTv;
  const isDuoInner = Boolean(CFG.isFoldable && Math.max(nw, nh) >= 2400);
  if (CFG.isFoldable && img.naturalWidth) {
    if (!isDuoInner && hingeAngle > 15) updateHingeUI(0);
    else if (isDuoInner && hingeAngle <= 15) updateHingeUI(180);
  }
  const baseDeg = canRotate && isDuoInner && nh > nw ? 90 : 0;
  const orientDeg = !canRotate || nh <= nw
    ? 0
    : orientation === 'landscape_left'
      ? 90
      : orientation === 'landscape_right'
        ? 270
        : 0;
  const totalDeg = (baseDeg + orientDeg) % 360;
  appliedRotationDeg = totalDeg;

  const swap = totalDeg === 90 || totalDeg === 270;
  const targetW = swap ? nh : nw;
  const targetH = swap ? nw : nh;
  const duoReserve = duoStrip ? (duoStrip.offsetHeight || 34) + 16 : 0;
  const maxW = Math.max(180, bezelWrap.clientWidth - (CFG.isTv ? 16 : 22));
  const maxH = Math.max(160, bezelWrap.clientHeight - (CFG.isTv ? 24 : 22) - duoReserve);
  const scale = Math.min(maxW / targetW, maxH / targetH);
  const dispW = Math.max(1, Math.floor(targetW * scale));
  const dispH = Math.max(1, Math.floor(targetH * scale));

  clip.style.width = dispW + 'px';
  clip.style.height = dispH + 'px';
  img.style.width = (swap ? dispH : dispW) + 'px';
  img.style.height = (swap ? dispW : dispH) + 'px';
  img.style.transform = totalDeg ? 'rotate(' + totalDeg + 'deg)' : '';
  foldCreaseEl.classList.toggle('horizontal', dispH > dispW);
}
img.addEventListener('load', applyRotationLayout);
window.addEventListener('resize', applyRotationLayout);
// Detect live MJPEG resolution changes when iPhone Duo folds/unfolds between outer & inner displays.
setInterval(() => {
  if (img.naturalWidth && (img.naturalWidth !== lastNatW || img.naturalHeight !== lastNatH)) {
    applyRotationLayout();
  }
}, 250);

function toSensorCoords(vx, vy) {
  let rx = vx;
  let ry = vy;
  if (appliedRotationDeg === 90) { rx = vy; ry = 1 - vx; }
  else if (appliedRotationDeg === 180) { rx = 1 - vx; ry = 1 - vy; }
  else if (appliedRotationDeg === 270) { rx = 1 - vy; ry = vx; }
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
  setTimeout(() => el.remove(), 260);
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
