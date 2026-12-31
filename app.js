'use strict';

// MeterPair (抄錶雙影帳) UI controller — 100% local, zero OCR, zero uploads.

const el = id => document.getElementById(id);
const langStorageKey = 'meter-pair.language';
const prefStorageKey = 'meter-pair.prefs.v1';

// Global defensive error banner so users never face a silent white screen.
const showErrorBanner = () => {
  const b = el('errorBanner');
  if (b) b.hidden = false;
};
window.addEventListener('error', showErrorBanner);
window.addEventListener('unhandledrejection', showErrorBanner);

// Safe localStorage helpers
function loadPrefs() {
  try {
    const raw = localStorage.getItem(prefStorageKey);
    if (!raw) return { schemaVersion: 1, lastRoomId: '', redMaskOn: true, stripOn: true, stripOpacity: 0.9 };
    const p = JSON.parse(raw);
    return {
      schemaVersion: 1,
      lastRoomId: typeof p.lastRoomId === 'string' ? p.lastRoomId : '',
      redMaskOn: p.redMaskOn !== false,
      stripOn: p.stripOn !== false,
      stripOpacity: Number.isFinite(Number(p.stripOpacity)) ? Number(p.stripOpacity) : 0.9
    };
  } catch {
    return { schemaVersion: 1, lastRoomId: '', redMaskOn: true, stripOn: true, stripOpacity: 0.9 };
  }
}
function savePrefs() {
  try {
    localStorage.setItem(prefStorageKey, JSON.stringify(prefs));
  } catch {}
}

// Language setup (follows languages.md exact priority)
const languageSelect = el('language');
let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
try { choice ||= matchLanguage(localStorage.getItem(langStorageKey)); } catch {}
el('version').textContent = RELEASE;
languageSelect.add(new Option('', 'auto'));
for (const [code, text] of Object.entries(messages)) languageSelect.add(new Option(text.name, code));

const currentLang = () => document.documentElement.lang || 'en';
const t = key => messages[currentLang()]?.[key] ?? messages.en[key] ?? key;

// Render short rich text containing **bold** segments safely via DOM nodes (zero innerHTML risk).
function renderRichText(node, rawText) {
  node.replaceChildren();
  const parts = String(rawText || '').split(/(\*\*[^*]+\*\*)/g);
  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const strong = document.createElement('strong');
      strong.textContent = part.slice(2, -2);
      node.append(strong);
    } else if (part) {
      node.append(document.createTextNode(part));
    }
  }
}

// App State
let prefs = loadPrefs();
let rooms = [];
let activeRoomId = '';
let activeReadings = []; // sorted newest-first
let feedMode = 'demo';   // 'camera' | 'demo' | 'photo'
let mediaStream = null;
let fillLightOn = false;
let demoReading = 1389.2;
let demoGlare = true;
let demoAnimId = 0;
let demoStartMs = performance.now();

let uploadedImg = null;
let photoZoom = 1;
let photoPanX = 0;
let photoPanY = 0;
let isDraggingPhoto = false;
let dragStartX = 0;
let dragStartY = 0;

let capturedStripDataUrl = '';
let loadedHistoricalPair = null; // when viewing a saved reading from History tab
let savedRecordId = null; // tracks active saved record id to prevent duplicate saves
let hasUnsavedWork = () => Boolean(capturedStripDataUrl && !savedRecordId && !loadedHistoricalPair);
let pendingImportData = null;
let editingRoomId = null;
let toastTimer = 0;
let undoHandler = null;
let cardRenderToken = 0;

function activeRoom() {
  return rooms.find(r => r.id === activeRoomId) || rooms[0] || null;
}
function meterLabelOf(type) {
  return t(type === 'water' ? 'water' : type === 'gas' ? 'gas' : 'electric');
}
function previousRecord() {
  if (loadedHistoricalPair) {
    return {
      date: loadedHistoricalPair.prevDate || '',
      readingStr: loadedHistoricalPair.prevReadingStr || '',
      readingVal: loadedHistoricalPair.prevReadingStr ? Number(loadedHistoricalPair.prevReadingStr) : null,
      stripDataUrl: loadedHistoricalPair.prevStripDataUrl || ''
    };
  }
  return activeReadings[0] || null;
}

// Toast with optional Undo — Top Layer popover="manual" + active <dialog> fallback so Undo is never obscured (R098)
function syncToastHost() {
  const toast = el('toast');
  if (!toast || typeof toast.showPopover === 'function') return;
  const openDialogs = [...document.querySelectorAll('dialog[open]')];
  const host = openDialogs.length ? openDialogs[openDialogs.length - 1] : document.body;
  if (toast.parentElement !== host) host.append(toast);
}
function hideToast() {
  const toast = el('toast');
  if (!toast) return;
  try { if (toast.matches(':popover-open')) toast.hidePopover(); } catch {}
  toast.hidden = true;
}
function showToast(message, onUndo = null) {
  clearTimeout(toastTimer);
  const toast = el('toast');
  syncToastHost();
  el('toastText').textContent = message;
  undoHandler = onUndo;
  el('toastUndoBtn').hidden = !onUndo;
  toast.hidden = false;
  try {
    if (typeof toast.showPopover === 'function') {
      if (toast.matches(':popover-open')) toast.hidePopover();
      toast.showPopover();
    }
  } catch {}
  toastTimer = setTimeout(() => {
    hideToast();
    undoHandler = null;
  }, onUndo ? 6000 : 2400);
}
el('toastUndoBtn').onclick = async () => {
  const fn = undoHandler;
  undoHandler = null;
  clearTimeout(toastTimer);
  hideToast();
  if (fn) await fn();
};
for (const dlgId of ['manageDialog', 'helpDialog']) {
  el(dlgId)?.addEventListener('close', () => {
    const toast = el('toast');
    if (toast && toast.parentElement !== document.body) document.body.append(toast);
  });
}

// Translation
function translate() {
  const code = choice || detectLanguage(navigator.languages, navigator.language);
  const pack = messages[code];
  document.documentElement.lang = code;
  document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
  document.title = pack.appTitle;
  languageSelect.options[0].textContent = pack.auto;
  languageSelect.value = choice || 'auto';

  for (const id of ['language', 'help', 'close']) {
    const node = el(id);
    if (node) node.setAttribute('aria-label', pack[id]);
  }
  el('closeManage').setAttribute('aria-label', pack.close);
  if (el('closeCopyDialog')) el('closeCopyDialog').setAttribute('aria-label', pack.close);
  if (el('closeConfirmReplace')) el('closeConfirmReplace').setAttribute('aria-label', pack.close);
  el('otherAppsLink').setAttribute('aria-label', pack.otherAppsLabel || pack.otherApps);
  el('roomSelect').setAttribute('aria-label', pack.roomName);

  for (const node of document.querySelectorAll('[data-text]')) {
    const k = node.dataset.text;
    if (pack[k] !== undefined) node.textContent = pack[k];
  }
  for (const node of document.querySelectorAll('[data-rich]')) {
    renderRichText(node, pack[node.dataset.rich]);
  }
  for (const node of document.querySelectorAll('[data-placeholder]')) {
    node.setAttribute('placeholder', pack[node.dataset.placeholder] || '');
  }

  updateModeButtons();
  updateStorageStatus();
  renderRoomsSelect();
  renderOverlay();
  updateCalcAndCard();
  if (el('manageDialog').open) {
    renderRoomsList();
    renderRecordsList();
  }
}

languageSelect.onchange = () => {
  choice = matchLanguage(languageSelect.value);
  try {
    if (choice) localStorage.setItem(langStorageKey, choice);
    else localStorage.removeItem(langStorageKey);
  } catch {}
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  translate();
};
window.addEventListener('languagechange', () => { if (!choice) translate(); });

// Seed one realistic Taiwan demo room on very first launch so users & automated tests see the full workflow in 1 second.
async function seedDemoIfEmpty() {
  const existing = await MeterDB.listRooms();
  if (existing.length > 0) return existing;

  const sampleRoom = await MeterDB.putRoom({
    id: 'demo_301_electric',
    name: t('sampleRoomName'),
    type: 'electric',
    unit: 'kWh',
    currency: 'NT$',
    rate: 5.0,
    intDigits: 5,
    hasRedDecimal: true,
    redMaskOn: true,
    rounding: 'round',
    note: t('sampleNote'),
    isDemo: true
  });
  const prevReading = 1234.5;
  const prevStrip = MeterCore.makeDemoStripDataUrl(prevReading, sampleRoom);
  await MeterDB.putReading({
    id: 'demo_rec_baseline',
    roomId: sampleRoom.id,
    date: MeterCore.daysAgoISO(30),
    readingStr: '1234.5',
    readingVal: prevReading,
    prevReadingStr: '',
    prevDate: '',
    prevStripDataUrl: '',
    usageVal: 0,
    rate: 5.0,
    currency: 'NT$',
    amount: 0,
    meterReset: false,
    note: '',
    stripDataUrl: prevStrip
  });
  return [sampleRoom];
}

// Feed & Camera Management
function stopCamera() {
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      try { track.stop(); } catch {}
    }
    mediaStream = null;
  }
  el('cameraVideo').srcObject = null;
}

function stopDemoLoop() {
  if (demoAnimId) {
    cancelAnimationFrame(demoAnimId);
    demoAnimId = 0;
  }
}

function startDemoLoop() {
  stopDemoLoop();
  const canvas = el('stageCanvas');
  const room = activeRoom();
  const prefersReduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const drawFrame = now => {
    if (feedMode !== 'demo') return;
    const elapsed = (now - demoStartMs) / 1000;
    MeterCore.drawDemoMeter(canvas, {
      reading: demoReading,
      type: room?.type || 'electric',
      intDigits: room?.intDigits || 5,
      hasRedDecimal: room?.hasRedDecimal !== false,
      glare: demoGlare,
      time: prefersReduced ? 0 : elapsed
    });
    if (!prefersReduced) demoAnimId = requestAnimationFrame(drawFrame);
  };
  drawFrame(performance.now());
}

function drawUploadedPhoto() {
  if (!uploadedImg) return;
  const canvas = el('stageCanvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#1b211e';
  ctx.fillRect(0, 0, w, h);

  const ir = uploadedImg.width / uploadedImg.height;
  const dr = w / h;
  let baseW = w;
  let baseH = h;
  if (ir > dr) baseH = w / ir;
  else baseW = h * ir;

  const drawW = baseW * photoZoom;
  const drawH = baseH * photoZoom;
  const dx = (w - drawW) / 2 + photoPanX;
  const dy = (h - drawH) / 2 + photoPanY;
  ctx.drawImage(uploadedImg, dx, dy, drawW, drawH);
}

async function setFeedMode(mode) {
  stopDemoLoop();
  if (mode !== 'camera') stopCamera();
  feedMode = mode;

  const video = el('cameraVideo');
  const canvas = el('stageCanvas');
  const status = el('feedStatus');

  el('demoControls').hidden = mode !== 'demo';
  el('photoControls').hidden = mode !== 'photo';
  el('viewfinder').classList.toggle('is-demo', mode === 'demo');
  canvas.classList.toggle('is-draggable', mode === 'photo');

  if (mode === 'demo') {
    video.hidden = true;
    canvas.hidden = false;
    status.textContent = t('demoBadge');
    startDemoLoop();
  } else if (mode === 'photo') {
    video.hidden = true;
    canvas.hidden = false;
    status.textContent = '';
    drawUploadedPhoto();
  } else if (mode === 'camera') {
    video.hidden = false;
    canvas.hidden = true;
    status.textContent = t('camStarting');
    if (!navigator.mediaDevices?.getUserMedia) {
      await setFeedMode('demo');
      status.textContent = t('camUnavailable');
      return;
    }
    try {
      mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
        audio: false
      });
      video.srcObject = mediaStream;
      await video.play();
      status.textContent = '';
    } catch {
      await setFeedMode('demo');
      status.textContent = t('camUnavailable');
    }
  }
  updateModeButtons();
}

function updateModeButtons() {
  el('modeToggleBtn').textContent = feedMode === 'camera' ? t('modeDemo') : t('modeCamera');
  el('fillLightBtn').textContent = fillLightOn ? t('fillLightOn') : t('fillLight');
  el('fillLightBtn').classList.toggle('is-on', fillLightOn);
  el('redMaskBtn').classList.toggle('is-on', prefs.redMaskOn);
  el('stripToggleBtn').classList.toggle('is-on', prefs.stripOn);
  el('glareBtn').classList.toggle('is-on', demoGlare);
}

// Overlay (previous-period crop strip + red 0.1 digit mask)
function renderOverlay() {
  const room = activeRoom();
  const intDigits = room?.intDigits || 5;
  const hasRed = room?.hasRedDecimal !== false;
  const showMask = hasRed && prefs.redMaskOn;

  const ticks = el('digitTicks');
  ticks.replaceChildren();
  for (let i = 0; i < intDigits; i++) ticks.append(document.createElement('span'));
  const redMask = el('redMask');
  redMask.hidden = !showMask;
  if (showMask) {
    redMask.style.flex = `0 0 ${100 / (intDigits + 1)}%`;
  }

  const prev = previousRecord();
  const overlay = el('prevStripOverlay');
  if (prefs.stripOn && prev?.stripDataUrl) {
    el('prevStripImg').src = prev.stripDataUrl;
    el('prevStripLabel').textContent = `${t('prevLabel')} ${prev.date || ''} · ${prev.readingStr} ${room?.unit || ''}`;
    overlay.style.opacity = '0.88';
    overlay.hidden = false;
  } else if (prefs.stripOn && !prev && room) {
    overlay.hidden = true;
    if (feedMode === 'camera') el('feedStatus').textContent = t('baselinePrompt');
  } else {
    overlay.hidden = true;
  }
}

// Room selection & meta sync
function renderRoomsSelect() {
  const sel = el('roomSelect');
  sel.replaceChildren();
  for (const r of rooms) {
    const opt = new Option(`${r.name}`, r.id);
    sel.add(opt);
  }
  const room = activeRoom();
  if (room) {
    sel.value = room.id;
    el('roomMeta').textContent = `${meterLabelOf(room.type)} · ${room.currency} ${MeterCore.formatReading(room.rate)}/${room.unit}`;
  } else {
    el('roomMeta').textContent = '';
  }
}

async function selectRoom(roomId) {
  activeRoomId = roomId;
  prefs.lastRoomId = roomId;
  savePrefs();
  loadedHistoricalPair = null;
  savedRecordId = null;
  capturedStripDataUrl = '';
  activeReadings = await MeterDB.listReadings(roomId);

  const room = activeRoom();
  if (room) {
    el('rateInput').value = String(room.rate);
    el('cardNote').value = room.note || '';
    const latest = activeReadings[0];
    if (latest) {
      // Pre-set demo meter reading slightly ahead of last saved reading so one tap tests cleanly
      demoReading = Math.round((latest.readingVal + 154.7) * 10) / 10;
      el('currentReading').value = '';
    } else {
      demoReading = 1234.5;
      el('currentReading').value = '';
    }
  }
  el('readingDate').value = MeterCore.todayISO();
  el('meterResetCheck').checked = false;

  renderRoomsSelect();
  renderOverlay();
  if (feedMode === 'demo') startDemoLoop();
  await updateCalcAndCard();
}

// Extract exact alignment-box strip from camera video or stage canvas
function captureAlignStrip() {
  const srcW = feedMode === 'camera' ? el('cameraVideo').videoWidth : el('stageCanvas').width;
  const srcH = feedMode === 'camera' ? el('cameraVideo').videoHeight : el('stageCanvas').height;
  if (!srcW || !srcH) return '';

  // Match .viewfinder aspect-ratio (4/3 object-fit:cover) and .align-box (left:13%, right:13%, top:35.5%, height:23%)
  const vr = 4 / 3;
  const ir = srcW / srcH;
  let cropX = 0, cropY = 0, cropW = srcW, cropH = srcH;
  if (ir > vr) {
    cropW = srcH * vr;
    cropX = (srcW - cropW) / 2;
  } else {
    cropH = srcW / vr;
    cropY = (srcH - cropH) / 2;
  }
  const sx = cropX + cropW * 0.13;
  const sy = cropY + cropH * 0.355;
  const sw = cropW * 0.74;
  const sh = cropH * 0.23;

  const out = document.createElement('canvas');
  out.width = 760;
  out.height = Math.round(760 * (sh / sw));
  const ctx = out.getContext('2d');
  const sourceEl = feedMode === 'camera' ? el('cameraVideo') : el('stageCanvas');
  ctx.drawImage(sourceEl, sx, sy, sw, sh, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.82);
}

// Build current card payload
function currentCardPayload() {
  const room = activeRoom();
  if (!room) return null;
  const prev = previousRecord();
  const currRaw = el('currentReading').value.trim();
  const rateVal = Number(el('rateInput').value);
  const meterReset = el('meterResetCheck').checked;
  const calc = currRaw
    ? MeterCore.computeBill({
        prevReading: prev?.readingStr ?? '',
        currReading: currRaw,
        rate: Number.isFinite(rateVal) ? rateVal : room.rate,
        rounding: room.rounding,
        meterReset
      })
    : { valid: false, reason: 'empty' };

  return {
    room,
    calc,
    payload: {
      roomName: room.name,
      meterType: room.type,
      meterLabel: meterLabelOf(room.type),
      unit: room.unit,
      currency: room.currency,
      intDigits: room.intDigits || 5,
      redMaskOn: room.hasRedDecimal !== false && prefs.redMaskOn,
      rounding: room.rounding || 'round',
      rate: Number.isFinite(rateVal) && rateVal >= 0 ? rateVal : room.rate,
      prevDate: prev?.date || '',
      prevReadingStr: prev?.readingStr || '',
      prevStripDataUrl: prev?.stripDataUrl || '',
      currDate: el('readingDate').value || MeterCore.todayISO(),
      currReadingStr: calc.valid ? MeterCore.formatReading(calc.currValue) : currRaw,
      currStripDataUrl: loadedHistoricalPair ? loadedHistoricalPair.stripDataUrl : capturedStripDataUrl,
      usage: calc.valid ? calc.usage : null,
      amount: calc.valid ? calc.amount : null,
      meterReset: calc.valid ? Boolean(calc.meterReset) : meterReset,
      note: el('cardNote').value || ''
    }
  };
}

async function updateCalcAndCard() {
  const state = currentCardPayload();
  if (!state) return;
  const { calc, payload, room } = state;

  el('prevReadingHint').textContent = payload.prevReadingStr
    ? `(${t('prevLabel')}: ${payload.prevReadingStr} ${room.unit})`
    : `(${t('baselineShort')})`;

  const warn = el('readingWarning');
  const prevParsed = payload.prevReadingStr ? MeterCore.parseReading(payload.prevReadingStr) : null;
  const currParsed = MeterCore.parseReading(el('currentReading').value.trim());
  const isLower = Boolean(prevParsed && currParsed && currParsed.scaled < prevParsed.scaled);
  const resetChecked = el('meterResetCheck').checked;
  warn.hidden = !(isLower || resetChecked);
  const warnText = warn.querySelector('p');
  if (warnText) warnText.hidden = !isLower || resetChecked;

  if (calc.valid && !calc.isBaseline) {
    el('usageOut').textContent = `${MeterCore.formatReading(calc.usage)} ${room.unit}`;
    el('amountOut').textContent = MeterCore.formatAmount(calc.amount, room.currency, room.rounding);
  } else if (calc.valid && calc.isBaseline) {
    el('usageOut').textContent = t('baselineShort');
    el('amountOut').textContent = '—';
  } else {
    el('usageOut').textContent = '—';
    el('amountOut').textContent = '—';
  }

  const token = ++cardRenderToken;
  const labels = {
    prevTag: t('prevLabel'),
    currTag: t('currLabel'),
    usageTag: t('usageLabel'),
    rateTag: t('rate'),
    totalTag: t('totalLabel'),
    noteTag: t('noteCardLabel'),
    baselineTag: t('baselineTag'),
    baselineShort: t('baselineShort'),
    baselineHint: t('baselineHint'),
    noPhoto: t('noPhoto'),
    verifyHint: t('verifyHint'),
    brandTag: 'MeterPair',
    localTag: t('localTag'),
    resetBadge: t('resetBadge')
  };
  const offscreen = document.createElement('canvas');
  await MeterCore.renderEvidenceCard(offscreen, payload, labels);
  if (token !== cardRenderToken) return;
  const target = el('cardCanvas');
  target.width = offscreen.width;
  target.height = offscreen.height;
  const tctx = target.getContext('2d');
  tctx.clearRect(0, 0, target.width, target.height);
  tctx.drawImage(offscreen, 0, 0);
}

// Primary shutter action
el('captureBtn').onclick = async () => {
  const strip = captureAlignStrip();
  if (!strip) {
    showToast(t('captureFirst'));
    return;
  }
  loadedHistoricalPair = null;
  savedRecordId = null;
  capturedStripDataUrl = strip;

  // In Demo mode, auto-fill the reading matching the simulated meter dial for effortless 1-tap verification!
  if (feedMode === 'demo') {
    el('currentReading').value = MeterCore.formatReading(demoReading, activeRoom()?.hasRedDecimal === false ? 0 : 1);
  }
  el('readingDate').value = MeterCore.todayISO();
  el('cardPreviewBox')?.classList.remove('is-expanded');
  el('appRoot').classList.add('show-card');
  await updateCalcAndCard();
  if (matchMedia('(max-width: 919px)').matches) el('currentReading').focus({ preventScroll: false });
};

el('cardPreviewBox')?.addEventListener('click', () => {
  if (matchMedia('(max-width: 919px)').matches) {
    el('cardPreviewBox').classList.toggle('is-expanded');
  }
});

el('jumpCardBtn').onclick = () => {
  el('appRoot').classList.add('show-card');
  updateCalcAndCard();
};
el('backToCamBtn').onclick = () => {
  el('appRoot').classList.remove('show-card');
};

// White-frame screen fill light (+ opportunistic Android hardware torch)
async function toggleFillLight() {
  fillLightOn = !fillLightOn;
  document.body.classList.toggle('fill-light-on', fillLightOn);
  if (mediaStream) {
    const track = mediaStream.getVideoTracks()[0];
    if (track?.getCapabilities && track.applyConstraints) {
      try {
        const caps = track.getCapabilities();
        if (caps.torch) await track.applyConstraints({ advanced: [{ torch: fillLightOn }] });
      } catch {}
    }
  }
  updateModeButtons();
}
el('fillLightBtn').onclick = toggleFillLight;

// Mode toggles
el('modeToggleBtn').onclick = () => setFeedMode(feedMode === 'camera' ? 'demo' : 'camera');
el('redMaskBtn').onclick = () => {
  prefs.redMaskOn = !prefs.redMaskOn;
  savePrefs();
  updateModeButtons();
  renderOverlay();
  updateCalcAndCard();
};
el('stripToggleBtn').onclick = () => {
  prefs.stripOn = !prefs.stripOn;
  savePrefs();
  updateModeButtons();
  renderOverlay();
};

// Demo meter quick sample step
function nudgeDemo(delta) {
  demoReading = Math.max(0, Math.round((demoReading + delta) * 10) / 10);
  if (feedMode === 'demo') startDemoLoop();
}
el('demoNextBtn').onclick = () => nudgeDemo(15.4);
el('glareBtn').onclick = () => {
  demoGlare = !demoGlare;
  updateModeButtons();
  if (feedMode === 'demo') startDemoLoop();
};

// System Camera / Photo Upload fallback (solves iOS WebRTC flash limit)
el('photoBtn').onclick = () => el('photoInput').click();
el('photoInput').onchange = e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      uploadedImg = img;
      photoZoom = 1;
      photoPanX = 0;
      photoPanY = 0;
      el('photoZoom').value = '1';
      setFeedMode('photo');
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
};
el('photoZoom').oninput = e => {
  photoZoom = Number(e.target.value);
  drawUploadedPhoto();
};
el('photoResetBtn').onclick = () => {
  photoZoom = 1;
  photoPanX = 0;
  photoPanY = 0;
  el('photoZoom').value = '1';
  drawUploadedPhoto();
};

// Drag-to-pan + 2-finger pinch-to-zoom on uploaded photo
const stageCanvas = el('stageCanvas');
const activePointers = new Map();
let pinchStartDist = 0;
let pinchStartZoom = 1;

function pointerDistance(p1, p2) {
  return Math.hypot(p2.x - p1.x, p2.y - p1.y);
}

stageCanvas.addEventListener('pointerdown', e => {
  if (feedMode !== 'photo' || !uploadedImg) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  stageCanvas.setPointerCapture(e.pointerId);
  if (activePointers.size === 1) {
    isDraggingPhoto = true;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
  } else if (activePointers.size === 2) {
    isDraggingPhoto = false;
    const [p1, p2] = [...activePointers.values()];
    pinchStartDist = pointerDistance(p1, p2) || 1;
    pinchStartZoom = photoZoom;
  }
});
stageCanvas.addEventListener('pointermove', e => {
  if (feedMode !== 'photo' || !activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size >= 2) {
    const [p1, p2] = [...activePointers.values()];
    const dist = pointerDistance(p1, p2);
    if (pinchStartDist > 0) {
      photoZoom = Math.min(3.5, Math.max(1, Math.round(pinchStartZoom * (dist / pinchStartDist) * 20) / 20));
      el('photoZoom').value = String(photoZoom);
      drawUploadedPhoto();
    }
    return;
  }
  if (!isDraggingPhoto) return;
  const rect = stageCanvas.getBoundingClientRect();
  const scaleX = stageCanvas.width / (rect.width || 1);
  const scaleY = stageCanvas.height / (rect.height || 1);
  photoPanX += (e.clientX - dragStartX) * scaleX;
  photoPanY += (e.clientY - dragStartY) * scaleY;
  dragStartX = e.clientX;
  dragStartY = e.clientY;
  drawUploadedPhoto();
});
const stopDrag = e => {
  activePointers.delete(e.pointerId);
  if (activePointers.size === 1) {
    const [remaining] = [...activePointers.values()];
    isDraggingPhoto = true;
    dragStartX = remaining.x;
    dragStartY = remaining.y;
  } else {
    isDraggingPhoto = false;
  }
};
stageCanvas.addEventListener('pointerup', stopDrag);
stageCanvas.addEventListener('pointercancel', stopDrag);

// Live inputs update card
el('roomSelect').onchange = e => selectRoom(e.target.value);
el('readingDate').onchange = () => updateCalcAndCard();
el('currentReading').oninput = () => updateCalcAndCard();
el('rateInput').oninput = () => updateCalcAndCard();
el('meterResetCheck').onchange = () => updateCalcAndCard();
el('cardNote').oninput = () => updateCalcAndCard();

// Card export helpers
function cardFilename() {
  const room = activeRoom();
  const safeName = (room?.name || 'room').replace(/[^A-Za-z0-9\u4e00-\u9fff_-]+/g, '-').slice(0, 20);
  const date = el('readingDate').value || MeterCore.todayISO();
  return `meter-pair-${safeName}-${date}.png`;
}
function canvasToPngBlob() {
  return new Promise(resolve => el('cardCanvas').toBlob(blob => resolve(blob), 'image/png'));
}
async function downloadCardPng() {
  const blob = await canvasToPngBlob();
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = cardFilename();
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(t('downloadedToast'));
}

let billPending = false;
async function saveCurrentRecord(options = {}) {
  if (billPending) return { ok: false };
  billPending = true;
  try {
    return await verifyAndSaveBill(options);
  } catch {
    showToast(t('checkFailed'));
    return { ok: false };
  } finally {
    billPending = false;
  }
}

async function verifyAndSaveBill({ silent = false, checkOnly = false } = {}) {
  const state = currentCardPayload();
  if (!state) return { ok: false };
  if (!state.calc.valid) {
    if (!silent) showToast(state.calc.reason === 'negative_usage' ? t('negWarning') : t('invalidReading'));
    return { ok: false, reason: state.calc.reason };
  }
  const { room, calc, payload } = state;
  const isUpdate = Boolean(savedRecordId);
  const expected = isUpdate ? loadedHistoricalPair : activeReadings[0];
  const result = await MeterDB.checkBill(room, expected, {
    ...(isUpdate ? { id: savedRecordId } : {}),
    roomId: room.id,
    date: payload.currDate,
    readingStr: payload.currReadingStr,
    readingVal: calc.currValue,
    prevReadingStr: payload.prevReadingStr,
    prevDate: payload.prevDate,
    prevStripDataUrl: payload.prevStripDataUrl,
    usageVal: calc.usage ?? 0,
    rate: payload.rate,
    currency: payload.currency,
    amount: calc.amount ?? 0,
    meterReset: Boolean(calc.meterReset),
    note: payload.note.trim(),
    stripDataUrl: capturedStripDataUrl || payload.currStripDataUrl || ''
  }, !checkOnly);
  if (activeRoom() !== room || JSON.stringify(currentCardPayload()?.payload) !== JSON.stringify(payload)) {
    showToast(t('checkFailed'));
    return { ok: false };
  }
  if (!result.ok) {
    if (!isUpdate && result.reason === 'changed' && result.sorted.length) {
      activeReadings = result.sorted;
      renderOverlay();
      await updateCalcAndCard();
      showToast(t('newReading'));
    } else {
      showToast(t(result.reason === 'date' ? 'checkDate' : 'checkFailed'));
    }
    return result;
  }
  if (checkOnly) return result;
  const { saved } = result;
  if (result.updated) Object.assign(room, result.updated);
  savedRecordId = saved.id;
  loadedHistoricalPair = saved;
  capturedStripDataUrl = '';
  activeReadings = await MeterDB.listReadings(room.id);
  renderRoomsSelect();
  renderOverlay();
  await updateCalcAndCard();
  if (!silent) showToast(isUpdate ? t('savedUpdatedToast') : t('savedToast'));
  return { ok: true, saved, isUpdate };
}

el('saveRecordBtn').onclick = () => saveCurrentRecord({ silent: false });

el('downloadCardBtn').onclick = async () => {
  if (!(await saveCurrentRecord({ silent: true })).ok) return;
  await downloadCardPng();
};

el('shareCardBtn').onclick = async () => {
  // Auto-save valid reading first so next period's overlay strip is never lost
  if (!(await saveCurrentRecord({ silent: true })).ok) return;
  const blob = await canvasToPngBlob();
  if (!blob) return;
  const filename = cardFilename();
  const state = currentCardPayload();
  const text = state ? MeterCore.formatSummaryText(state.payload, {
    prevTag: t('prevLabel'), currTag: t('currLabel'), usageTag: t('usageLabel'),
    totalTag: t('totalLabel'), noteTag: t('noteCardLabel'), baselineTag: t('baselineTag'),
    resetBadge: t('resetBadge'), brandTag: 'MeterPair', localTag: t('localTag')
  }) : '';

  try {
    if (navigator.canShare && typeof File === 'function') {
      const file = new File([blob], filename, { type: 'image/png' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'MeterPair', text });
        return;
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
  }
  // Fallback 1: Clipboard image write (desktop Chrome/Edge/Safari)
  if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast(t('copyImgToast'));
      return;
    } catch {}
  }
  // Fallback 2: Download PNG
  await downloadCardPng();
  showToast(t('shareFallbackToast'));
};

el('copyTextBtn').onclick = async () => {
  if (!(await saveCurrentRecord({ checkOnly: true })).ok) return;
  const state = currentCardPayload();
  if (!state) return;
  const text = MeterCore.formatSummaryText(state.payload, {
    prevTag: t('prevLabel'), currTag: t('currLabel'), usageTag: t('usageLabel'),
    totalTag: t('totalLabel'), noteTag: t('noteCardLabel'), baselineTag: t('baselineTag'),
    resetBadge: t('resetBadge'), brandTag: 'MeterPair', localTag: t('localTag')
  });
  try {
    await navigator.clipboard.writeText(text);
    showToast(t('copiedToast'));
  } catch {
    const dlg = el('copyDialog');
    const ta = el('copyDialogText');
    if (dlg && ta) {
      ta.value = text;
      if (typeof dlg.showModal === 'function' && !dlg.open) dlg.showModal();
      else dlg.setAttribute('open', '');
      ta.focus({ preventScroll: true });
      ta.select();
    }
  }
};
if (el('closeCopyDialog')) el('closeCopyDialog').onclick = () => el('copyDialog')?.close?.();
if (el('copyDialog')) {
  el('copyDialog').addEventListener('click', e => {
    if (e.target === el('copyDialog')) el('copyDialog').close?.();
  });
}

// Manage Dialog (Rooms / Records / Backup)
function switchTab(tab) {
  const map = { rooms: ['tabRooms', 'paneRooms'], records: ['tabRecords', 'paneRecords'], backup: ['tabBackup', 'paneBackup'] };
  for (const [key, [btnId, paneId]] of Object.entries(map)) {
    const active = key === tab;
    el(btnId).classList.toggle('is-active', active);
    el(btnId).setAttribute('aria-selected', String(active));
    el(paneId).hidden = !active;
  }
  if (tab === 'rooms') renderRoomsList();
  if (tab === 'records') renderRecordsList();
  if (tab === 'backup') updateStorageStatus();
}

function openManageDialog(tab = 'rooms', openNewRoom = false) {
  switchTab(tab);
  el('manageDialog').showModal();
  if (openNewRoom) openRoomForm(null);
  else el('roomForm').hidden = true;
}

el('manageBtn').onclick = () => openManageDialog('rooms');
el('addRoomBtn').onclick = () => openManageDialog('rooms', true);
el('closeManage').onclick = () => el('manageDialog').close();
el('tabRooms').onclick = () => switchTab('rooms');
el('tabRecords').onclick = () => switchTab('records');
el('tabBackup').onclick = () => switchTab('backup');

function openRoomForm(room) {
  editingRoomId = room?.id || null;
  el('roomFormTitle').textContent = room ? t('editRoom') : t('newRoom');
  el('roomName').value = room?.name || '';
  el('roomType').value = room?.type || 'electric';
  el('roomIntDigits').value = String(room?.intDigits || 5);
  el('roomCurrency').value = room?.currency || 'NT$';
  el('roomRate').value = String(room?.rate ?? 5);
  el('roomHasRed').checked = room ? room.hasRedDecimal !== false : true;
  el('roomRounding').value = room?.rounding || 'round';
  el('roomNoteInput').value = room?.note || '';
  if (el('roomAdvanced')) el('roomAdvanced').open = false;
  el('roomForm').hidden = false;
  el('roomName').focus();
}

el('roomType').onchange = e => {
  if (editingRoomId) return;
  const p = MeterCore.METER_PRESETS[e.target.value];
  if (p) {
    el('roomIntDigits').value = String(p.intDigits);
    el('roomRate').value = String(p.defaultRate);
    el('roomHasRed').checked = p.hasRedDecimal;
  }
};
el('newRoomBtn').onclick = () => openRoomForm(null);
el('roomCancelBtn').onclick = () => { el('roomForm').hidden = true; };

el('roomSaveBtn').onclick = async () => {
  const name = el('roomName').value.trim();
  if (!name) { el('roomName').focus(); return; }
  const type = el('roomType').value;
  const preset = MeterCore.METER_PRESETS[type] || MeterCore.METER_PRESETS.electric;
  const rateVal = Number(el('roomRate').value);
  const existing = editingRoomId ? rooms.find(r => r.id === editingRoomId) : null;
  const saved = await MeterDB.putRoom({
    ...(existing || {}),
    id: editingRoomId || undefined,
    name,
    type,
    unit: preset.unit,
    currency: el('roomCurrency').value.trim() || 'NT$',
    rate: Number.isFinite(rateVal) && rateVal >= 0 ? rateVal : preset.defaultRate,
    intDigits: Number(el('roomIntDigits').value) || 5,
    hasRedDecimal: el('roomHasRed').checked,
    redMaskOn: el('roomHasRed').checked,
    rounding: el('roomRounding').value === 'exact' ? 'exact' : 'round',
    note: el('roomNoteInput').value.trim(),
    isDemo: false
  });
  rooms = await MeterDB.listRooms();
  el('roomForm').hidden = true;
  await selectRoom(saved.id);
  renderRoomsList();
};

function renderRoomsList() {
  const ul = el('roomsList');
  ul.replaceChildren();
  for (const r of rooms) {
    const li = document.createElement('li');
    li.className = 'item-card';
    const top = document.createElement('div');
    top.className = 'item-card-top';
    const title = document.createElement('span');
    title.className = 'item-card-title';
    title.textContent = r.name;
    const meta = document.createElement('span');
    meta.className = 'item-card-meta';
    meta.textContent = `${meterLabelOf(r.type)} · ${r.currency} ${MeterCore.formatReading(r.rate)}/${r.unit}`;
    top.append(title, meta);

    const actions = document.createElement('div');
    actions.className = 'item-card-actions';
    const useBtn = document.createElement('button');
    useBtn.type = 'button';
    useBtn.className = r.id === activeRoomId ? 'btn-chip btn-toggle is-on' : 'btn-chip';
    useBtn.textContent = t('use');
    useBtn.onclick = async () => { await selectRoom(r.id); el('manageDialog').close(); };

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn-chip';
    editBtn.textContent = t('edit');
    editBtn.onclick = () => openRoomForm(r);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-chip';
    delBtn.textContent = t('delete');
    delBtn.disabled = rooms.length <= 1;
    delBtn.onclick = async () => {
      const backupRoom = { ...r };
      const backupReadings = (await MeterDB.listReadings(r.id)).map(rec => ({ ...rec }));
      const wasActive = activeRoomId === r.id;
      await MeterDB.deleteRoom(r.id);
      rooms = await MeterDB.listRooms();
      if (wasActive) await selectRoom(rooms[0]?.id || '');
      else renderRoomsSelect();
      renderRoomsList();
      showToast(t('roomDeletedUndo'), async () => {
        await MeterDB.putRoom(backupRoom);
        for (const rec of backupReadings) await MeterDB.putReading(rec);
        rooms = await MeterDB.listRooms();
        if (wasActive) await selectRoom(backupRoom.id);
        else renderRoomsSelect();
        renderRoomsList();
      });
    };
    actions.append(useBtn, editBtn, delBtn);
    li.append(top, actions);
    ul.append(li);
  }
}

function renderRecordsList() {
  const room = activeRoom();
  el('recordsRoomLabel').textContent = room ? `${room.name} · ${meterLabelOf(room.type)}` : '';
  const ul = el('recordsList');
  ul.replaceChildren();
  if (!activeReadings.length) {
    const empty = document.createElement('li');
    empty.className = 'muted-label';
    empty.textContent = t('emptyRecords');
    ul.append(empty);
    return;
  }
  for (const rec of activeReadings) {
    const li = document.createElement('li');
    li.className = 'item-card';
    const top = document.createElement('div');
    top.className = 'item-card-top';
    const title = document.createElement('span');
    title.className = 'item-card-title';
    title.textContent = `${rec.date} · ${rec.readingStr} ${room?.unit || ''}`;
    const meta = document.createElement('span');
    meta.className = 'item-card-meta';
    meta.textContent = rec.prevReadingStr
      ? `${MeterCore.formatReading(rec.usageVal)} ${room?.unit || ''} · ${MeterCore.formatAmount(rec.amount, rec.currency, room?.rounding)}`
      : t('baselineShort');
    top.append(title, meta);
    li.append(top);

    if (rec.stripDataUrl) {
      const img = document.createElement('img');
      img.className = 'item-card-strip';
      img.src = rec.stripDataUrl;
      img.alt = rec.readingStr;
      li.append(img);
    }

    const actions = document.createElement('div');
    actions.className = 'item-card-actions';
    const loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.className = 'btn-chip';
    loadBtn.textContent = t('load');
    loadBtn.onclick = async () => {
      loadedHistoricalPair = rec;
      savedRecordId = rec.id;
      capturedStripDataUrl = '';
      el('readingDate').value = rec.date;
      el('currentReading').value = rec.readingStr;
      el('rateInput').value = String(rec.rate);
      el('cardNote').value = rec.note || '';
      el('meterResetCheck').checked = Boolean(rec.meterReset);
      el('manageDialog').close();
      el('appRoot').classList.add('show-card');
      renderOverlay();
      await updateCalcAndCard();
    };
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn-chip';
    delBtn.textContent = t('delete');
    delBtn.onclick = async () => {
      const backupRec = { ...rec };
      await MeterDB.deleteReading(rec.id);
      if (loadedHistoricalPair?.id === rec.id) loadedHistoricalPair = null;
      if (savedRecordId === rec.id) savedRecordId = null;
      activeReadings = await MeterDB.listReadings(room.id);
      renderRecordsList();
      renderOverlay();
      await updateCalcAndCard();
      showToast(t('deletedUndo'), async () => {
        await MeterDB.putReading(backupRec);
        activeReadings = await MeterDB.listReadings(room.id);
        renderRecordsList();
        renderOverlay();
        await updateCalcAndCard();
      });
    };
    actions.append(loadBtn, delBtn);
    li.append(actions);
    ul.append(li);
  }
}

function updateStorageStatus() {
  const m = MeterDB.getMode();
  el('storageStatus').textContent = m === 'indexeddb' ? t('storageIdb') : m === 'localStorage' ? t('storageLs') : t('storageMem');
}

// JSON Export / Import Backup Package
el('exportJsonBtn').onclick = async () => {
  const pkg = await MeterDB.exportBackup();
  const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `meter-pair-backup-${MeterCore.todayISO()}.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

el('importJsonBtn').onclick = () => el('importJsonInput').click();
el('importJsonInput').onchange = async e => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const validated = MeterDB.validateBackup(parsed);
    if (!validated.ok) throw Error(validated.error);
    pendingImportData = validated;
    el('importPreviewText').textContent = t('importPreview')
      .replace('{rooms}', String(validated.rooms.length))
      .replace('{readings}', String(validated.readings.length));
    el('importPreviewBox').hidden = false;
  } catch {
    pendingImportData = null;
    el('importPreviewBox').hidden = true;
    showToast(t('importInvalid'));
  }
};

async function performImport(strategy) {
  if (!pendingImportData) return;
  const count = await MeterDB.importBackup(pendingImportData, strategy);
  pendingImportData = null;
  el('importPreviewBox').hidden = true;
  rooms = await MeterDB.listRooms();
  if (!rooms.some(r => r.id === activeRoomId)) activeRoomId = rooms[0]?.id || '';
  await selectRoom(activeRoomId);
  showToast(t('importDone')
    .replace('{rooms}', String(count.rooms))
    .replace('{readings}', String(count.readings)));
}
function runImport(strategy) {
  if (!pendingImportData) return;
  if (strategy === 'replace') {
    const dlg = el('confirmReplaceDialog');
    if (dlg && typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
      return;
    }
  }
  performImport(strategy);
}
el('importMergeBtn').onclick = () => runImport('merge');
el('importReplaceBtn').onclick = () => runImport('replace');
if (el('closeConfirmReplace')) el('closeConfirmReplace').onclick = () => el('confirmReplaceDialog')?.close?.();
if (el('cancelReplaceBtn')) el('cancelReplaceBtn').onclick = () => el('confirmReplaceDialog')?.close?.();
if (el('confirmReplaceOkBtn')) {
  el('confirmReplaceOkBtn').onclick = () => {
    el('confirmReplaceDialog')?.close?.();
    performImport('replace');
  };
}
if (el('confirmReplaceDialog')) {
  el('confirmReplaceDialog').addEventListener('click', e => {
    if (e.target === el('confirmReplaceDialog')) el('confirmReplaceDialog').close?.();
  });
}

// Help & Error banner controls
el('help').onclick = () => el('helpDialog').showModal();
el('errorReloadBtn').onclick = () => location.reload();
el('errorDismissBtn').onclick = () => { el('errorBanner').hidden = true; };

// Global keyboard shortcut: '?' opens Help when not typing in an input
document.addEventListener('keydown', e => {
  if (e.key === '?' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    if (!el('helpDialog').open) el('helpDialog').showModal();
  }
});

// Clean up camera when leaving page
window.addEventListener('pagehide', () => { stopDemoLoop(); stopCamera(); });

// Boot
async function boot() {
  translate();
  await MeterDB.open();
  rooms = await seedDemoIfEmpty();
  const initialId = rooms.some(r => r.id === prefs.lastRoomId) ? prefs.lastRoomId : rooms[0].id;
  await selectRoom(initialId);
  // Start in Demo mode by default so desktop / headless / first-time visitors experience the full workflow immediately without blocking permission prompts!
  await setFeedMode('demo');
  updateStorageStatus();
}
boot();

;(() => {
  const b = typeof document !== 'undefined' && document.getElementById('helpShareApp');
  if (!b || b.dataset.boundShareApp) return;
  b.dataset.boundShareApp = '1';
  b.addEventListener('click', async () => {
    const u = (location.protocol === 'http:' || location.protocol === 'https:') ? (location.origin + location.pathname) : location.href;
    const title = document.title || '';
    try {
      if (navigator.share) { await navigator.share({ title, url: u }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(u); } catch { window.prompt('URL', u); }
  });
})();
