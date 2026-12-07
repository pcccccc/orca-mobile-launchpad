// Zero-dependency interactive live emulator preview page served by the Remote Bridge Server.
// Streams MJPEG directly from Orca's emulator helper (with automatic PNG polling fallback for
// tvOS / non-streaming devices) and forwards clicks, drags, wheel scroll, typing and buttons.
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
  const basePath = `/preview/${encodeURIComponent(opts.ticket)}`
  const configJson = JSON.stringify({
    basePath,
    hasMjpeg: opts.hasMjpeg,
    isAndroid,
    isTv,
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
    --bg: #0e1014;
    --surface: #171a21;
    --surface-hover: #212631;
    --border: rgba(255,255,255,0.10);
    --text: #eef1f6;
    --muted: #8b94a5;
    --accent: #3b82f6;
    --ok: #22c55e;
    --warn: #f59e0b;
  }
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0; padding: 0; height: 100%; width: 100%;
    background: var(--bg); color: var(--text);
    font: 13px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
    overflow: hidden;
  }
  body { display: flex; flex-direction: column; }
  header {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 8px 12px; border-bottom: 1px solid var(--border); background: var(--surface);
    flex-shrink: 0;
  }
  .title { display: flex; align-items: center; gap: 8px; min-width: 0; }
  .dot {
    width: 8px; height: 8px; border-radius: 50%; background: var(--ok);
    box-shadow: 0 0 8px rgba(34,197,94,0.6); flex-shrink: 0;
  }
  .dot.poll { background: var(--warn); box-shadow: 0 0 8px rgba(245,158,11,0.5); }
  .dot.err { background: #ef4444; box-shadow: none; }
  .name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .meta { color: var(--muted); font-size: 12px; white-space: nowrap; }
  .stage {
    flex: 1; min-height: 0; display: flex; align-items: center; justify-content: center;
    padding: 14px; position: relative; overflow: hidden;
  }
  .frame {
    position: relative; max-width: 100%; max-height: 100%;
    display: flex; align-items: center; justify-content: center;
    border-radius: ${isTv ? '12px' : '22px'};
    overflow: hidden;
    background: #000;
    box-shadow: 0 18px 50px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.14);
  }
  #screen {
    display: block; max-width: 100%; max-height: calc(100vh - 118px);
    width: auto; height: auto; object-fit: contain;
    cursor: pointer; touch-action: none; -webkit-user-drag: none;
  }
  .ripple {
    position: absolute; width: 28px; height: 28px; border-radius: 50%;
    border: 2px solid rgba(59,130,246,0.9); background: rgba(59,130,246,0.25);
    transform: translate(-50%, -50%) scale(0.4); opacity: 1; pointer-events: none;
    transition: transform 260ms ease-out, opacity 260ms ease-out;
  }
  .ripple.go { transform: translate(-50%, -50%) scale(1.4); opacity: 0; }
  footer {
    display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 6px;
    padding: 8px 12px; border-top: 1px solid var(--border); background: var(--surface);
    flex-shrink: 0;
  }
  button {
    appearance: none; border: 1px solid var(--border); background: transparent; color: var(--text);
    padding: 5px 10px; border-radius: 7px; font: inherit; cursor: pointer;
    display: inline-flex; align-items: center; gap: 5px;
  }
  button:hover { background: var(--surface-hover); }
  button:active { transform: scale(0.97); }
  .type-form { display: inline-flex; align-items: center; gap: 4px; }
  .type-form input {
    background: var(--bg); color: var(--text); border: 1px solid var(--border);
    border-radius: 7px; padding: 5px 8px; font: inherit; width: 140px;
    user-select: text; -webkit-user-select: text;
  }
  .type-form input:focus { outline: 1px solid var(--accent); border-color: var(--accent); }
  .status-msg {
    position: absolute; bottom: 12px; left: 50%; transform: translateX(-50%);
    background: rgba(14,16,20,0.86); border: 1px solid var(--border);
    color: var(--muted); padding: 4px 10px; border-radius: 999px; font-size: 11px;
    pointer-events: none; opacity: 0; transition: opacity 180ms;
  }
  .status-msg.show { opacity: 1; }
</style>
</head>
<body>
  <header>
    <div class="title">
      <span id="dot" class="dot${opts.hasMjpeg ? '' : ' poll'}"></span>
      <span class="name">${escapeHtml(opts.name)}</span>
      <span class="meta" id="mode">${opts.hasMjpeg ? 'Live MJPEG' : 'Snapshot'} · ${escapeHtml(opts.host)}</span>
    </div>
    <div style="display:flex;gap:6px">
      <button id="btn-unblock" style="display:none;border-color:var(--warn);color:var(--warn)" title="Unlock touch input blocked by Xcode Device Hub">Unlock Touch</button>
      <button id="btn-snap" title="Download PNG screenshot">Screenshot</button>
      <button id="btn-reconnect" title="Reconnect stream">Reconnect</button>
    </div>
  </header>

  <main class="stage">
    <div class="frame" id="frame">
      <img id="screen" alt="${escapeHtml(opts.name)} live screen" draggable="false" />
    </div>
    <div id="toast" class="status-msg"></div>
  </main>

  <footer>
    <button data-btn="home">Home</button>
    ${isAndroid ? '<button data-btn="back">Back</button><button data-btn="recents">Recents</button>' : '<button data-btn="app_switcher">Switcher</button>'}
    ${isTv ? '' : '<button id="btn-rotate">Rotate</button>'}
    <form class="type-form" id="type-form">
      <input id="type-input" type="text" placeholder="Type text…" autocomplete="off" />
      <button type="submit">Send</button>
    </form>
  </footer>

<script>
const CFG = ${configJson};
const img = document.getElementById('screen');
const frame = document.getElementById('frame');
const dot = document.getElementById('dot');
const modeEl = document.getElementById('mode');
const toastEl = document.getElementById('toast');
let pollTimer = null;
let pollInFlight = false;
let orientation = 'portrait';
let appliedRotation = null;
let toastTimer = null;

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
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
    next.onload = () => { img.src = next.src; pollInFlight = false; };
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
    isLand &&
    !CFG.isAndroid &&
    (!img.naturalWidth || img.naturalHeight > img.naturalWidth);
  appliedRotation = needRotate ? orientation : null;
  if (!needRotate) {
    frame.style.width = '';
    frame.style.height = '';
    img.style.width = '';
    img.style.height = '';
    img.style.maxWidth = '';
    img.style.maxHeight = '';
    img.style.transform = '';
    return;
  }
  const nw = img.naturalWidth || 390;
  const nh = img.naturalHeight || 844;
  const maxW = Math.max(240, window.innerWidth - 48);
  const maxH = Math.max(200, window.innerHeight - 130);
  // After 90deg rotation, display width is nh and display height is nw.
  const scale = Math.min(maxW / nh, maxH / nw);
  const dispW = Math.round(nh * scale);
  const dispH = Math.round(nw * scale);
  frame.style.width = dispW + 'px';
  frame.style.height = dispH + 'px';
  img.style.maxWidth = 'none';
  img.style.maxHeight = 'none';
  img.style.width = dispH + 'px';
  img.style.height = dispW + 'px';
  img.style.transform = orientation === 'landscape_right' ? 'rotate(-90deg)' : 'rotate(90deg)';
}
img.addEventListener('load', applyRotationLayout);
window.addEventListener('resize', applyRotationLayout);

function toSensorCoords(vx, vy) {
  let rx = vx;
  let ry = vy;
  if (appliedRotation === 'landscape_left') {
    rx = vy;
    ry = 1 - vx;
  } else if (appliedRotation === 'landscape_right') {
    rx = 1 - vy;
    ry = vx;
  }
  return {
    x: Number(Math.max(0, Math.min(1, rx)).toFixed(4)),
    y: Number(Math.max(0, Math.min(1, ry)).toFixed(4))
  };
}

function normCoords(ev) {
  const r = frame.getBoundingClientRect();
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
  frame.appendChild(el);
  requestAnimationFrame(() => el.classList.add('go'));
  setTimeout(() => el.remove(), 300);
}

let drag = null;
img.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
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
  if (wheelLock) return;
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
    toast(next === 'portrait' ? 'Rotating to Portrait…' : 'Rotating to Landscape…');
    const ok = await sendInput({ action: 'rotate', orientation: next });
    if (ok) {
      orientation = next;
      rotateBtn.textContent = next === 'portrait' ? 'Rotate' : 'Portrait';
      applyRotationLayout();
      toast(next === 'portrait' ? 'Portrait' : 'Landscape');
    }
  });
}

document.getElementById('type-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const input = document.getElementById('type-input');
  const text = input.value;
  if (!text) return;
  input.value = '';
  toast('Sent text');
  void sendInput({ action: 'type', text });
});

document.getElementById('btn-unblock').addEventListener('click', () => {
  toast('Unlocking touch input…');
  void sendInput({ action: 'unblock' });
});

document.getElementById('btn-reconnect').addEventListener('click', () => {
  toast('Reconnecting…');
  startStream();
});

document.getElementById('btn-snap').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = CFG.basePath + '/frame.png?t=' + Date.now();
  a.download = (CFG.name || 'device').replace(/[^a-z0-9_-]+/gi, '_') + '.png';
  a.click();
});

startStream();
</script>
</body>
</html>`
}
