'use strict';

// Pure MeterPair calculation, Taiwan meter presets, demo renderer & dual-period evidence card synthesizer.
// Zero OCR by design — deterministic alignment + human visual verification.

const MeterCore = (() => {
  const METER_PRESETS = {
    electric: { unit: 'kWh', intDigits: 5, hasRedDecimal: true, defaultRate: 5.0, accent: '#2a5a68' },
    water: { unit: 'm³', intDigits: 4, hasRedDecimal: true, defaultRate: 12.0, accent: '#2f6690' },
    gas: { unit: 'm³', intDigits: 5, hasRedDecimal: true, defaultRate: 16.0, accent: '#b86b2a' }
  };

  // Convert decimal string to exact thousandths integer (avoids IEEE 754 float artifacts like 0.30000000000000004).
  function parseReading(input) {
    const cleaned = String(input ?? '').trim().replaceAll(',', '').replaceAll('，', '');
    if (!cleaned || !/^\d+(?:\.\d{1,3})?$/.test(cleaned)) return null;
    const [intPart, decPart = ''] = cleaned.split('.');
    const num = Number(intPart + '.' + decPart);
    if (!Number.isFinite(num) || num < 0 || num > 999999.999) return null;
    const scaled = Number(intPart) * 1000 + Number(decPart.padEnd(3, '0'));
    return {
      value: scaled / 1000,
      scaled,
      raw: cleaned,
      formatted: formatReading(scaled / 1000, decPart.length > 0 ? Math.min(decPart.length, 3) : 0)
    };
  }

  function formatReading(val, decimals = null) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const scaled = Math.round(n * 1000);
    if (decimals !== null) {
      return (scaled / 1000).toFixed(decimals);
    }
    if (scaled % 1000 === 0) return String(scaled / 1000);
    if (scaled % 100 === 0) return (scaled / 1000).toFixed(1);
    if (scaled % 10 === 0) return (scaled / 1000).toFixed(2);
    return (scaled / 1000).toFixed(3);
  }

  function computeBill({ prevReading, currReading, rate, rounding = 'round', meterReset = false }) {
    const curr = parseReading(currReading);
    if (!curr) return { valid: false, reason: 'invalid_current' };

    const rateNum = Number(rate);
    const safeRate = Number.isFinite(rateNum) && rateNum >= 0 ? rateNum : 0;

    if (prevReading === null || prevReading === undefined || prevReading === '') {
      return {
        valid: true,
        isBaseline: true,
        prevValue: null,
        currValue: curr.value,
        usage: null,
        rate: safeRate,
        amount: null
      };
    }

    const prev = parseReading(prevReading);
    if (!prev) return { valid: false, reason: 'invalid_prev' };

    if (!meterReset && curr.scaled < prev.scaled) {
      return {
        valid: false,
        reason: 'negative_usage',
        prevValue: prev.value,
        currValue: curr.value,
        diff: (curr.scaled - prev.scaled) / 1000
      };
    }

    const usageScaled = meterReset ? curr.scaled : (curr.scaled - prev.scaled);
    const usage = usageScaled / 1000;
    const rawAmount = (usageScaled * Math.round(safeRate * 1000)) / 1000000;
    const amount = rounding === 'exact'
      ? Math.round(rawAmount * 10) / 10
      : Math.round(rawAmount);

    return {
      valid: true,
      isBaseline: false,
      prevValue: prev.value,
      currValue: curr.value,
      usage,
      rate: safeRate,
      amount,
      meterReset: Boolean(meterReset)
    };
  }

  function formatAmount(amount, currency = 'NT$', rounding = 'round') {
    if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return '—';
    const n = Number(amount);
    const formatted = rounding === 'exact'
      ? n.toLocaleString('en-US', { minimumFractionDigits: n % 1 === 0 ? 0 : 1, maximumFractionDigits: 1 })
      : Math.round(n).toLocaleString('en-US');
    return currency ? `${currency} ${formatted}` : formatted;
  }

  function todayISO() {
    const d = new Date();
    const pad = x => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function daysAgoISO(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    const pad = x => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // Extract normalized integer + optional 0.1 red decimal drum characters for demo meter drawing.
  function readingToDrums(val, intDigits = 5, hasRedDecimal = true) {
    const scaled = Math.max(0, Math.round(Number(val) * 10));
    const dec = scaled % 10;
    const intPart = Math.floor(scaled / 10);
    const intStr = String(intPart).padStart(intDigits, '0').slice(-intDigits);
    const drums = [...intStr].map(d => ({ digit: Number(d), red: false }));
    if (hasRedDecimal) drums.push({ digit: dec, red: true });
    return drums;
  }

  // Draw a crisp realistic Taiwan electric / water / gas mechanical drum meter onto a canvas.
  function drawDemoMeter(canvas, options) {
    const {
      reading = 1389.2,
      type = 'electric',
      intDigits = 5,
      hasRedDecimal = true,
      glare = true,
      time = 0,
      stripOnly = false,
      labelTop = ''
    } = options;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;

    const palette = type === 'water'
      ? { body: '#27465d', bezel: '#1e3547', face: '#e9eff3', plate: '#2a4d66', accent: '#3c85b8', name: 'WATER · m³' }
      : type === 'gas'
      ? { body: '#6b655a', bezel: '#4a453c', face: '#ece7dc', plate: '#474239', accent: '#c9722a', name: 'GAS · m³' }
      : { body: '#5a5f58', bezel: '#373b36', face: '#eae9e2', plate: '#2a2e29', accent: '#2a5a68', name: 'kWh · 1Φ2W 110/220V' };

    if (!stripOnly) {
      // Wall/cabinet background
      ctx.fillStyle = type === 'water' ? '#d4d9dc' : '#d9d5cb';
      ctx.fillRect(0, 0, w, h);

      // Subtle vertical seam on meter box
      ctx.strokeStyle = 'rgba(0,0,0,0.08)';
      ctx.lineWidth = 2;
      ctx.strokeRect(w * 0.06, h * 0.06, w * 0.88, h * 0.88);

      // Outer meter casing
      roundRect(ctx, w * 0.1, h * 0.1, w * 0.8, h * 0.8, 28);
      ctx.fillStyle = palette.body;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = palette.bezel;
      ctx.stroke();

      // Inner dial face
      roundRect(ctx, w * 0.14, h * 0.16, w * 0.72, h * 0.68, 18);
      ctx.fillStyle = palette.face;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.16)';
      ctx.stroke();

      // Header plate label
      ctx.fillStyle = '#333b35';
      ctx.font = `700 ${Math.round(w * 0.03)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelTop || (type === 'water' ? 'TAIWAN WATER METER' : type === 'gas' ? 'DIAPHRAGM GAS METER' : 'WATTHOUR METER'), w * 0.5, h * 0.235);

      ctx.fillStyle = palette.accent;
      ctx.font = `600 ${Math.round(w * 0.023)}px ui-monospace, monospace`;
      ctx.fillText(palette.name, w * 0.5, h * 0.285);

      // Spinning disc slot (bottom half of dial face)
      if (type === 'electric') {
        const slotY = h * 0.69;
        roundRect(ctx, w * 0.28, slotY - h * 0.032, w * 0.44, h * 0.064, 8);
        ctx.fillStyle = '#252925';
        ctx.fill();
        ctx.fillStyle = '#9aa09a';
        ctx.fillRect(w * 0.30, slotY - h * 0.008, w * 0.40, h * 0.016);
        const phase = ((time * 0.35) % 1);
        const markerX = w * (0.31 + phase * 0.36);
        ctx.fillStyle = '#d14933';
        ctx.fillRect(markerX, slotY - h * 0.012, w * 0.026, h * 0.024);
      } else {
        // Analog star/needle dial indicator for water/gas
        const cx = w * 0.5;
        const cy = h * 0.70;
        const rad = Math.min(w, h) * 0.08;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = type === 'water' ? '#3c85b8' : '#b86b2a';
        ctx.stroke();
        const angle = (reading * Math.PI * 2) % (Math.PI * 2) - Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(angle) * rad * 0.72, cy + Math.sin(angle) * rad * 0.72);
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#c84b31';
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = palette.face;
      ctx.fillRect(0, 0, w, h);
    }

    // Drum housing window centered cleanly inside the viewfinder align box
    const boxW = stripOnly ? w * 0.96 : w * 0.72;
    const boxH = stripOnly ? h * 0.86 : h * 0.21;
    const boxX = (w - boxW) / 2;
    const boxY = stripOnly ? (h - boxH) / 2 : h * 0.365;

    roundRect(ctx, boxX - 8, boxY - 8, boxW + 16, boxH + 16, 12);
    ctx.fillStyle = palette.plate;
    ctx.fill();

    const drums = readingToDrums(reading, intDigits, hasRedDecimal);
    const padX = boxW * 0.025;
    const innerW = boxW - padX * 2;
    const gap = innerW * 0.022;
    const dw = (innerW - gap * (drums.length - 1)) / drums.length;
    const dh = boxH * 0.84;
    const dy = boxY + (boxH - dh) / 2;

    for (let i = 0; i < drums.length; i++) {
      const dx = boxX + padX + i * (dw + gap);
      const { digit, red } = drums[i];

      // Cylindrical roller gradient
      const grad = ctx.createLinearGradient(0, dy, 0, dy + dh);
      if (red) {
        grad.addColorStop(0, '#782218');
        grad.addColorStop(0.22, '#c84b31');
        grad.addColorStop(0.5, '#d65a40');
        grad.addColorStop(0.78, '#b53f28');
        grad.addColorStop(1, '#611912');
      } else {
        grad.addColorStop(0, '#101210');
        grad.addColorStop(0.2, '#242925');
        grad.addColorStop(0.5, '#2f3530');
        grad.addColorStop(0.8, '#202421');
        grad.addColorStop(1, '#0d0f0d');
      }
      roundRect(ctx, dx, dy, dw, dh, 5);
      ctx.fillStyle = grad;
      ctx.fill();

      // Decimal dot divider before red wheel
      if (red && i > 0) {
        ctx.fillStyle = '#fffef9';
        ctx.beginPath();
        ctx.arc(dx - gap / 2, dy + dh * 0.78, Math.max(2.5, gap * 0.35), 0, Math.PI * 2);
        ctx.fill();
      }

      // Main crisp digit
      ctx.fillStyle = '#f8f7f2';
      ctx.font = `700 ${Math.round(dh * 0.64)}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(digit), dx + dw / 2, dy + dh * 0.51);

      // Tiny adjacent roller edge digits for realistic depth
      ctx.fillStyle = 'rgba(248, 247, 242, 0.25)';
      ctx.font = `600 ${Math.round(dh * 0.24)}px ui-monospace, monospace`;
      ctx.fillText(String((digit + 9) % 10), dx + dw / 2, dy + dh * 0.12);
      ctx.fillText(String((digit + 1) % 10), dx + dw / 2, dy + dh * 0.89);

      if (red) {
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = `700 ${Math.max(10, Math.round(dh * 0.14))}px system-ui, sans-serif`;
        ctx.fillText('0.1', dx + dw / 2, boxY + boxH + 1);
      }
    }

    // Subtle glass glare sweep (shows why OCR often misreads meters!)
    if (glare && !stripOnly) {
      ctx.save();
      const shift = Math.sin(time * 0.7) * w * 0.08;
      const g = ctx.createLinearGradient(w * 0.18 + shift, h * 0.16, w * 0.62 + shift, h * 0.62);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.42, 'rgba(255,255,255,0.22)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.34)');
      g.addColorStop(0.58, 'rgba(255,255,255,0.12)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      roundRect(ctx, w * 0.14, h * 0.16, w * 0.72, h * 0.68, 18);
      ctx.fill();
      ctx.restore();
    }

    // Subtle unit stamp centered below the box on full view
    if (!stripOnly) {
      ctx.fillStyle = '#3c453e';
      ctx.font = `700 ${Math.round(w * 0.024)}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(type === 'electric' ? 'kWh' : 'm³', w * 0.5, boxY + boxH + h * 0.045);
    }
  }

  function makeDemoStripDataUrl(reading, room) {
    const c = document.createElement('canvas');
    c.width = 760;
    c.height = 170;
    drawDemoMeter(c, {
      reading,
      type: room.type || 'electric',
      intDigits: room.intDigits || 5,
      hasRedDecimal: Boolean(room.hasRedDecimal),
      glare: false,
      stripOnly: true
    });
    return c.toDataURL('image/jpeg', 0.85);
  }

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      if (!src) return reject(Error('No image'));
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(Error('Image decode failed'));
      img.src = src;
    });
  }

  function fitContainCover(ctx, img, dx, dy, dw, dh, mode = 'cover') {
    const ir = img.width / img.height;
    const dr = dw / dh;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (mode === 'cover') {
      if (ir > dr) {
        sw = img.height * dr;
        sx = (img.width - sw) / 2;
      } else {
        sh = img.width / dr;
        sy = (img.height - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    } else {
      let tw = dw, th = dh, tx = dx, ty = dy;
      if (ir > dr) {
        th = dw / ir;
        ty = dy + (dh - th) / 2;
      } else {
        tw = dh * ir;
        tx = dx + (dw - tw) / 2;
      }
      ctx.drawImage(img, tx, ty, tw, th);
    }
  }

  // Synthesize a sharp 1080px-wide zero-dispute LINE Dual-Period Evidence Card PNG.
  async function renderEvidenceCard(canvas, payload, labels) {
    const W = 1080;
    const hasNote = Boolean(payload.note && payload.note.trim());
    const H = hasNote ? 1140 : 1080;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const typeAccent = payload.meterType === 'water' ? '#2f6690'
      : payload.meterType === 'gas' ? '#b86b2a' : '#2a5a68';

    // Warm paper outer canvas
    ctx.fillStyle = '#f5f3ec';
    ctx.fillRect(0, 0, W, H);

    // Main card sheet
    const pad = 44;
    roundRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 28);
    ctx.fillStyle = '#fffef9';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#dfded4';
    ctx.stroke();

    // Accent top header bar
    ctx.save();
    roundRect(ctx, pad, pad, W - pad * 2, 148, 28);
    ctx.clip();
    ctx.fillStyle = typeAccent;
    ctx.fillRect(pad, pad, W - pad * 2, 148);
    ctx.restore();
    // Square bottom edge of header bar
    ctx.fillStyle = typeAccent;
    ctx.fillRect(pad, pad + 120, W - pad * 2, 28);

    // Header Room Title + Meter Badge
    ctx.fillStyle = '#fffef9';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = '700 44px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(String(payload.roomName || 'Room').slice(0, 22), pad + 44, pad + 62);

    ctx.font = '500 26px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillStyle = 'rgba(255,254,249,0.88)';
    const periodText = payload.prevDate
      ? `${payload.prevDate}  →  ${payload.currDate}`
      : `${labels.baselineTag}  ·  ${payload.currDate}`;
    ctx.fillText(`${payload.meterLabel}  ·  ${periodText}`, pad + 44, pad + 112);

    // Right badge
    ctx.textAlign = 'right';
    ctx.font = '700 22px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(255,254,249,0.92)';
    ctx.fillText(labels.brandTag || 'MeterPair', W - pad - 44, pad + 56);
    ctx.font = '500 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,254,249,0.75)';
    ctx.fillText(labels.localTag || '100% Local', W - pad - 44, pad + 92);

    // Helper for stacked photo strip row
    const stripX = pad + 44;
    const stripW = W - (pad + 44) * 2;
    const stripH = 196;

    async function drawPeriodBlock(y, tag, date, readingText, unit, dataUrl, isCurrent, showRedMask) {
      // Top meta row
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = isCurrent ? typeAccent : '#5c665f';
      ctx.font = '700 26px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(tag, stripX, y + 20);

      ctx.fillStyle = '#6e7770';
      ctx.font = '500 24px ui-monospace, monospace';
      const tagW = ctx.measureText(tag).width;
      ctx.fillText(date || '—', stripX + tagW + 20, y + 20);

      ctx.textAlign = 'right';
      ctx.fillStyle = isCurrent ? '#1d261f' : '#3a443c';
      ctx.font = '700 40px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
      const numLabel = readingText ? `${readingText} ${unit}` : '—';
      ctx.fillText(numLabel, stripX + stripW, y + 20);

      // Strip photo box
      const boxY = y + 48;
      roundRect(ctx, stripX, boxY, stripW, stripH, 16);
      ctx.fillStyle = '#ebeae2';
      ctx.fill();

      if (dataUrl) {
        try {
          const img = await loadImage(dataUrl);
          ctx.save();
          roundRect(ctx, stripX, boxY, stripW, stripH, 16);
          ctx.clip();
          fitContainCover(ctx, img, stripX, boxY, stripW, stripH, 'cover');
          if (showRedMask && payload.intDigits) {
            const cols = payload.intDigits + 1;
            const maskW = stripW / cols;
            ctx.fillStyle = 'rgba(200, 75, 49, 0.18)';
            ctx.fillRect(stripX + stripW - maskW, boxY, maskW, stripH);
            ctx.strokeStyle = 'rgba(200, 75, 49, 0.72)';
            ctx.lineWidth = 4;
            ctx.strokeRect(stripX + stripW - maskW + 2, boxY + 2, maskW - 4, stripH - 4);
            ctx.fillStyle = 'rgba(200, 75, 49, 0.92)';
            ctx.font = '700 20px ui-monospace, monospace';
            ctx.textAlign = 'right';
            ctx.fillText('0.1', stripX + stripW - 12, boxY + 24);
          }
          ctx.restore();
        } catch {
          drawEmptyStrip(ctx, stripX, boxY, stripW, stripH, labels.noPhoto || 'No photo');
        }
      } else {
        drawEmptyStrip(ctx, stripX, boxY, stripW, stripH, labels.baselineHint || 'Baseline setup');
      }

      // Frame outline
      roundRect(ctx, stripX, boxY, stripW, stripH, 16);
      ctx.lineWidth = isCurrent ? 3 : 2;
      ctx.strokeStyle = isCurrent ? typeAccent : '#d3d2c8';
      ctx.stroke();
    }

    function drawEmptyStrip(c, x, y, w, h, text) {
      c.fillStyle = '#737c75';
      c.font = '500 28px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, x + w / 2, y + h / 2);
    }

    // Row 1: Previous Period
    await drawPeriodBlock(
      pad + 184,
      labels.prevTag || 'Previous',
      payload.prevDate,
      payload.prevReadingStr,
      payload.unit,
      payload.prevStripDataUrl,
      false,
      payload.redMaskOn
    );

    // Subtle vs / arrow divider between stacked strips
    const midY = pad + 184 + 48 + stripH + 22;
    ctx.strokeStyle = '#e5e4da';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(stripX, midY);
    ctx.lineTo(stripX + stripW, midY);
    ctx.stroke();
    ctx.fillStyle = '#fffef9';
    ctx.fillRect(W / 2 - 28, midY - 16, 56, 32);
    ctx.fillStyle = typeAccent;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText('↓', W / 2, midY + 1);

    // Row 2: Current Period
    await drawPeriodBlock(
      pad + 474,
      labels.currTag || 'Current',
      payload.currDate,
      payload.currReadingStr,
      payload.unit,
      payload.currStripDataUrl,
      true,
      payload.redMaskOn
    );

    // Bill Summary Box
    const sumY = pad + 754;
    const sumH = 148;
    roundRect(ctx, stripX, sumY, stripW, sumH, 20);
    ctx.fillStyle = '#f5f3ec';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#e2e0d4';
    ctx.stroke();

    const col1X = stripX + 36;
    const col2X = stripX + stripW * 0.36;
    const col3X = stripX + stripW - 36;

    // Usage
    ctx.textAlign = 'left';
    ctx.fillStyle = '#606962';
    ctx.font = '600 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(labels.usageTag || 'Usage', col1X, sumY + 46);
    ctx.fillStyle = '#242e27';
    ctx.font = '700 40px ui-monospace, monospace';
    ctx.fillText(
      payload.usage !== null && payload.usage !== undefined
        ? `${formatReading(payload.usage)} ${payload.unit}`
        : (labels.baselineShort || 'Baseline'),
      col1X,
      sumY + 98
    );

    // Rate
    ctx.textAlign = 'left';
    ctx.fillStyle = '#606962';
    ctx.font = '600 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(labels.rateTag || 'Rate', col2X, sumY + 46);
    ctx.fillStyle = '#242e27';
    ctx.font = '700 34px ui-monospace, monospace';
    ctx.fillText(`${payload.currency} ${formatReading(payload.rate)} / ${payload.unit}`, col2X, sumY + 98);

    // Total Amount
    ctx.textAlign = 'right';
    ctx.fillStyle = typeAccent;
    ctx.font = '700 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
    ctx.fillText(labels.totalTag || 'Total', col3X, sumY + 46);
    ctx.font = '700 50px ui-monospace, monospace';
    const amtText = payload.amount !== null && payload.amount !== undefined
      ? formatAmount(payload.amount, payload.currency, payload.rounding)
      : '—';
    ctx.fillText(amtText, col3X, sumY + 98);

    // Optional note
    let footY = sumY + sumH + 46;
    if (hasNote) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#475049';
      ctx.font = '500 24px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(`${labels.noteTag || 'Note'}: ${payload.note.trim().slice(0, 44)}`, stripX, sumY + sumH + 40);
      footY = sumY + sumH + 92;
    }

    // Meter reset badge if used
    if (payload.meterReset) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#c84b31';
      ctx.font = '700 22px system-ui, -apple-system, "Noto Sans TC", sans-serif';
      ctx.fillText(`⚠ ${labels.resetBadge || 'Meter replaced / reset'}`, stripX, footY);
    }

    // Clean timestamp footer
    ctx.textAlign = 'right';
    ctx.fillStyle = '#7e8780';
    ctx.font = '500 20px ui-monospace, monospace';
    const now = new Date();
    const pad2 = x => String(x).padStart(2, '0');
    const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    ctx.fillText(`${labels.verifyHint || 'Check digits before paying'} · ${stamp}`, stripX + stripW, footY);
  }

  function formatSummaryText(payload, labels) {
    const lines = [];
    lines.push(`【${payload.roomName} · ${payload.meterLabel}】`);
    if (payload.prevDate && payload.prevReadingStr) {
      lines.push(`${labels.prevTag}: ${payload.prevDate}  ${payload.prevReadingStr} ${payload.unit}`);
    }
    lines.push(`${labels.currTag}: ${payload.currDate}  ${payload.currReadingStr} ${payload.unit}`);
    if (payload.usage !== null && payload.usage !== undefined && payload.amount !== null) {
      const amtStr = formatAmount(payload.amount, payload.currency, payload.rounding);
      lines.push(`${labels.usageTag}: ${formatReading(payload.usage)} ${payload.unit} × ${payload.currency} ${formatReading(payload.rate)} = ${amtStr}`);
    } else {
      lines.push(labels.baselineTag);
    }
    if (payload.meterReset) lines.push(`⚠ ${labels.resetBadge}`);
    if (payload.note && payload.note.trim()) lines.push(`${labels.noteTag}: ${payload.note.trim()}`);
    lines.push(`(${labels.brandTag} · ${labels.localTag})`);
    return lines.join('\n');
  }

  return {
    METER_PRESETS,
    parseReading,
    formatReading,
    computeBill,
    formatAmount,
    todayISO,
    daysAgoISO,
    readingToDrums,
    drawDemoMeter,
    makeDemoStripDataUrl,
    renderEvidenceCard,
    formatSummaryText
  };
})();

if (typeof module !== 'undefined') module.exports = { MeterCore };
