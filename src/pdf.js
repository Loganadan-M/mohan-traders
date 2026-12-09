/**
 * MOHANA TRADERS — PRINT-MATCHED VECTOR + CANVAS PDF INVOICE & WHATSAPP SHARE ENGINE
 * Single source of truth (`buildReceiptViewModel`) shared between Screen/Print receipt
 * and offline %PDF-1.4 generation (HD Canvas visual replica + searchable vector layer)
 * plus WhatsApp sharing without unwanted local file downloads.
 */

let lastGeneratedPdfRecord = null;

function buildReceiptViewModel(sale) {
  if (!sale) return null;
  const dtParsed = parseFlexibleDate(sale.date);
  const receiptDateLabel = dtParsed
    ? formatDateIST(dtParsed)
    : String(sale.displayDate || sale.date || '');
  const hasSeparateSubtotal = sale.subtotal !== undefined;
  const receiptShop = resolveMatchingShop(sale.shopName, sale.area, sale.shopKey, sale.landmark);
  const receiptLandmark = sale.landmark || (receiptShop && receiptShop.landmark) || '';
  const receiptShopKey = normalizeShopKey(sale.shopKey) || (receiptShop && normalizeShopKey(receiptShop.shopKey)) || '';
  const dupSet = typeof getShopDuplicateNameSet === 'function' ? getShopDuplicateNameSet(state.shops) : new Set();
  const shopMeta = typeof formatShopDisplayMeta === 'function'
    ? formatShopDisplayMeta({ name: sale.shopName, area: sale.area, landmark: receiptLandmark, shopKey: receiptShopKey }, dupSet)
    : { area: String(sale.area || ''), landmark: String(receiptLandmark || ''), branchTag: '' };
  const businessName = ((state.settings && state.settings.shopName) || 'Mohana Traders').toUpperCase();
  const businessPhone = (state.settings && state.settings.phone) || DEFAULT_SHOP_PHONE;

  const items = (sale.items || []).map(it => {
    const qty = Number(it.qty) || 0;
    const lineTotal = it.lineTotal !== undefined
      ? roundMoney(it.lineTotal)
      : roundMoney(qty * (Number(it.rate) || 0));
    const displayRate = Number(it.rate) || (qty > 0 ? roundMoney(lineTotal / qty) : 0);
    return {
      name: String(it.name || ''),
      qty,
      displayRate,
      lineTotal
    };
  });

  return {
    businessName,
    businessSubtitle: 'Wholesale FMCG & Beverage Distribution',
    businessAddressPhone: `Tollgate / Samayapuram • Ph: ${businessPhone}`,
    businessPhone,
    billId: String(sale.id || ''),
    dateLabel: receiptDateLabel,
    shopName: String(sale.shopName || ''),
    shopPhone: (receiptShop && receiptShop.phone) ? String(receiptShop.phone) : '',
    area: shopMeta.area || String(sale.area || ''),
    landmark: shopMeta.landmark || String(receiptLandmark || ''),
    branchTag: shopMeta.branchTag || '',
    shopKey: String(receiptShopKey || ''),
    items,
    hasSeparateSubtotal,
    subtotal: roundMoney(sale.subtotal),
    previousBalance: roundMoney(sale.previousBalance),
    totalAmount: roundMoney(sale.totalAmount),
    amountPaid: roundMoney(sale.amountPaid),
    paymentMode: String(sale.paymentMode || 'Cash'),
    changeReturned: roundMoney(sale.changeReturned),
    remainingBalance: roundMoney(sale.remainingBalance),
    footerLines: [
      'Thank you for your business!',
      'Mohana Traders • Wholesale & Retail Delivery'
    ]
  };
}

function toPdfAscii(str) {
  return String(str || '')
    .replace(/₹/g, '')
    .replace(/[•·]/g, ' ')
    .replace(/[—–]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfLiteral(str) {
  return toPdfAscii(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapPdfText(text, maxChars) {
  const clean = toPdfAscii(text).trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const lines = [];
  let current = '';
  for (let i = 0; i < words.length; i++) {
    let w = words[i];
    if (w.length > maxChars) {
      if (current) {
        lines.push(current);
        current = '';
      }
      while (w.length > maxChars) {
        lines.push(w.slice(0, maxChars));
        w = w.slice(maxChars);
      }
      current = w;
      continue;
    }
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function formatPdfMoneyAmount(val) {
  return formatCurrency(roundMoney(val));
}

function formatPdfQty(val) {
  const num = Number(val) || 0;
  return Number.isInteger(num) ? String(num) : String(roundMoney(num));
}

function base64ToUint8Array(b64) {
  const clean = String(b64 || '').replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) return new Uint8Array(0);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const lookup = new Uint8Array(128);
  for (let i = 0; i < alphabet.length; i++) lookup[alphabet.charCodeAt(i)] = i;
  let pad = 0;
  if (clean.endsWith('==')) pad = 2;
  else if (clean.endsWith('=')) pad = 1;
  const outLen = Math.max(0, (clean.length * 3) / 4 - pad);
  const bytes = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = lookup[clean.charCodeAt(i)];
    const b = lookup[clean.charCodeAt(i + 1)];
    const c = clean[i + 2] === '=' ? 0 : lookup[clean.charCodeAt(i + 2)];
    const d = clean[i + 3] === '=' ? 0 : lookup[clean.charCodeAt(i + 3)];
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (p < outLen) bytes[p++] = (triple >> 16) & 0xff;
    if (p < outLen) bytes[p++] = (triple >> 8) & 0xff;
    if (p < outLen) bytes[p++] = triple & 0xff;
  }
  return bytes;
}

function encodeAsciiBytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

function joinByteChunks(chunks) {
  let total = 0;
  for (let i = 0; i < chunks.length; i++) total += chunks[i].length;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    merged.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return merged;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

function wrapCanvasText(ctx, text, maxWidth) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return [''];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];
  const words = clean.split(' ');
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    let w = words[i];
    if (ctx.measureText(w).width > maxWidth) {
      if (line) {
        lines.push(line);
        line = '';
      }
      let chunk = '';
      for (let ch = 0; ch < w.length; ch++) {
        const next = chunk + w[ch];
        if (ctx.measureText(next).width <= maxWidth || !chunk) chunk = next;
        else {
          lines.push(chunk);
          chunk = w[ch];
        }
      }
      line = chunk;
      continue;
    }
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Renders the exact print-sheet visual layout (#printable-receipt) onto an offscreen Hi-DPI Canvas
 * using native browser ₹ (Rupee) & • glyph rendering.
 */
function renderReceiptCanvas(vm) {
  if (!vm || typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  if (!canvas || typeof canvas.getContext !== 'function') return null;
  const probeCtx = canvas.getContext('2d');
  if (!probeCtx) return null;

  const scale = 2.5;
  const logicalWidth = 440;
  const cardPad = 14;
  const cardX = cardPad;
  const cardY = cardPad;
  const cardW = logicalWidth - cardPad * 2;
  const innerPad = 18;
  const leftX = cardX + innerPad;
  const rightX = cardX + cardW - innerPad;
  const contentW = rightX - leftX;
  const fontStack = '"Courier New", Courier, "Segoe UI", "Noto Sans", monospace';

  const colItemMaxW = 178;
  const colQtyCenterX = leftX + 210;
  const colRateRightX = leftX + 286;
  const colTotalRightX = rightX;

  const paintReceipt = (ctx, draw) => {
    let y = cardY + 28;

    const dashRule = (padAfter = 14) => {
      if (draw) {
        ctx.save();
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(leftX, y);
        ctx.lineTo(rightX, y);
        ctx.stroke();
        ctx.restore();
      }
      y += padAfter;
    };

    const solidRule = (color = '#cbd5e1', width = 1, padAfter = 12) => {
      if (draw) {
        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(leftX, y);
        ctx.lineTo(rightX, y);
        ctx.stroke();
        ctx.restore();
      }
      y += padAfter;
    };

    const drawCentered = (text, px, weight, color, gap) => {
      ctx.font = `${weight} ${px}px ${fontStack}`;
      if (draw) {
        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(String(text || ''), logicalWidth / 2, y);
      }
      y += gap;
    };

    // Business Header matching #printable-receipt
    drawCentered(vm.businessName, 17, '800', '#0f172a', 17);
    drawCentered(vm.businessSubtitle, 10.5, '500', '#475569', 14);
    drawCentered(vm.businessAddressPhone, 10.5, '500', '#64748b', 12);
    dashRule(15);

    // Split Customer & Bill Info
    ctx.font = `700 11.5px ${fontStack}`;
    const leftShopLines = wrapCanvasText(ctx, `To: ${vm.shopName}`, 206);
    const locSuffix = vm.landmark || vm.branchTag || '';
    ctx.font = `500 11px ${fontStack}`;
    const routeLines = wrapCanvasText(ctx, `Route: ${vm.area}${locSuffix ? ` • ${locSuffix}` : ''}`, 206);
    const leftMeta = leftShopLines.map(t => ({ text: t, bold: true, color: '#0f172a' }))
      .concat(routeLines.map(t => ({ text: t, bold: false, color: '#64748b' })));
    const rightMeta = [
      { text: `Bill #: ${vm.billId}`, bold: false, color: '#1e293b' },
      { text: vm.dateLabel, bold: false, color: '#64748b' }
    ];
    const metaRows = Math.max(leftMeta.length, rightMeta.length);
    for (let i = 0; i < metaRows; i++) {
      const l = leftMeta[i];
      const r = rightMeta[i];
      if (l && draw) {
        ctx.font = `${l.bold ? '700' : '500'} 11.5px ${fontStack}`;
        ctx.fillStyle = l.color;
        ctx.textAlign = 'left';
        ctx.fillText(l.text, leftX, y);
      }
      if (r && draw) {
        ctx.font = `500 11.5px ${fontStack}`;
        ctx.fillStyle = r.color;
        ctx.textAlign = 'right';
        ctx.fillText(r.text, rightX, y);
      }
      y += 15;
    }
    y += 1;
    dashRule(15);

    // Table Header
    ctx.font = `700 11.5px ${fontStack}`;
    if (draw) {
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'left';
      ctx.fillText('Item', leftX, y);
      ctx.textAlign = 'center';
      ctx.fillText('Qty', colQtyCenterX, y);
      ctx.textAlign = 'right';
      ctx.fillText('Rate', colRateRightX, y);
      ctx.fillText('Total', colTotalRightX, y);
    }
    y += 6;
    solidRule('#cbd5e1', 1, 14);

    // Item Rows
    if (vm.items.length === 0) {
      drawCentered('(Balance Adjustment / Payment Bill)', 11, '500', '#64748b', 16);
    } else {
      vm.items.forEach(it => {
        ctx.font = `500 11.5px ${fontStack}`;
        const nameLines = wrapCanvasText(ctx, it.name, colItemMaxW);
        if (draw) {
          ctx.fillStyle = '#1e293b';
          ctx.textAlign = 'left';
          ctx.fillText(nameLines[0], leftX, y);

          ctx.font = `700 11.5px ${fontStack}`;
          ctx.fillStyle = '#0f172a';
          ctx.textAlign = 'center';
          ctx.fillText(formatPdfQty(it.qty), colQtyCenterX, y);

          ctx.font = `500 11.5px ${fontStack}`;
          ctx.fillStyle = '#334155';
          ctx.textAlign = 'right';
          ctx.fillText(`₹${it.displayRate}`, colRateRightX, y);

          ctx.font = `700 11.5px ${fontStack}`;
          ctx.fillStyle = '#0f172a';
          ctx.fillText(`₹${formatCurrency(it.lineTotal)}`, colTotalRightX, y);
        }
        y += 15;
        for (let li = 1; li < nameLines.length; li++) {
          if (draw) {
            ctx.font = `500 11px ${fontStack}`;
            ctx.fillStyle = '#475569';
            ctx.textAlign = 'left';
            ctx.fillText(nameLines[li], leftX, y);
          }
          y += 13;
        }
        y -= 8;
        solidRule('#f1f5f9', 1, 13);
      });
    }

    y -= 2;
    dashRule(15);

    const drawSummaryPair = (label, valText, size, weight, color, gap = 16) => {
      if (draw) {
        ctx.font = `${weight} ${size}px ${fontStack}`;
        ctx.fillStyle = color;
        ctx.textAlign = 'left';
        ctx.fillText(label, leftX, y);
        ctx.textAlign = 'right';
        ctx.fillText(valText, rightX, y);
      }
      y += gap;
    };

    if (vm.hasSeparateSubtotal) {
      drawSummaryPair('Items Total:', `₹${formatCurrency(vm.subtotal)}`, 11.5, '700', '#1e293b', 16);
      if (vm.previousBalance > 0) {
        drawSummaryPair('Previous Balance:', `₹${formatCurrency(vm.previousBalance)}`, 11.5, '600', '#b45309', 16);
      }
    }
    y -= 6;
    solidRule('#e2e8f0', 1, 16);

    drawSummaryPair('Net Payable:', `₹${formatCurrency(vm.totalAmount)}`, 14, '800', '#0f172a', 17);
    drawSummaryPair(`Amount Paid (${vm.paymentMode}):`, `₹${formatCurrency(vm.amountPaid)}`, 12, '700', '#047857', 16);
    if (vm.changeReturned > 0) {
      drawSummaryPair('Change Returned:', `₹${formatCurrency(vm.changeReturned)}`, 11.5, '600', '#475569', 16);
    }

    y -= 4;
    dashRule(16);
    drawSummaryPair('Balance Remaining:', `₹${formatCurrency(vm.remainingBalance)}`, 12.5, '700', '#0f172a', 17);
    y -= 2;
    dashRule(15);

    drawCentered(vm.footerLines[0], 10.5, '500', '#64748b', 13);
    drawCentered(vm.footerLines[1], 10.5, '500', '#64748b', 16);

    return Math.ceil(y + cardPad);
  };

  const logicalHeight = paintReceipt(probeCtx, false);
  canvas.width = Math.round(logicalWidth * scale);
  canvas.height = Math.round(logicalHeight * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  // Outer crisp white sheet + dashed #cbd5e1 receipt-paper card border
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);
  ctx.save();
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.25;
  ctx.setLineDash([5, 3]);
  drawRoundedRectPath(ctx, cardX, cardY, cardW, logicalHeight - cardPad * 2, 10);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  paintReceipt(ctx, true);

  return {
    canvas,
    logicalWidth,
    logicalHeight,
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
    getJpegBytes() {
      if (typeof canvas.toDataURL !== 'function') return null;
      const dataUrl = canvas.toDataURL('image/jpeg', 0.94);
      if (!dataUrl || !dataUrl.startsWith('data:image/jpeg;base64,')) return null;
      const b64 = dataUrl.slice('data:image/jpeg;base64,'.length);
      const bytes = base64ToUint8Array(b64);
      return bytes.length > 0 ? bytes : null;
    },
    getPngBlob() {
      if (typeof canvas.toDataURL !== 'function' || typeof Blob === 'undefined') return null;
      const dataUrl = canvas.toDataURL('image/png');
      if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return null;
      const b64 = dataUrl.slice('data:image/png;base64,'.length);
      const bytes = base64ToUint8Array(b64);
      return bytes.length > 0 ? new Blob([bytes], { type: 'image/png' }) : null;
    }
  };
}

/**
 * Draws a crisp vector Indian Rupee glyph (₹) in PDF stream operators (no "Rs." fallback needed).
 */
function appendVectorRupeeOps(streamLines, x, baselineY, size, color) {
  const h = size * 0.68;
  const w = size * 0.54;
  const strokeW = Math.max(0.45, size * 0.082);
  const topY = baselineY + h;
  const midY = baselineY + h * 0.67;
  const bellyY = baselineY + h * 0.36;
  const x0 = x;
  const xRight = x + w;
  const xMid = x + w * 0.88;
  const xStart = x + w * 0.14;
  const xBowl = x + w * 0.72;
  const xLeg = x + w * 0.74;

  streamLines.push(
    `q ${color} RG ${strokeW.toFixed(2)} w 1 J 1 j [] 0 d ` +
    `${x0.toFixed(2)} ${topY.toFixed(2)} m ${xRight.toFixed(2)} ${topY.toFixed(2)} l S ` +
    `${x0.toFixed(2)} ${midY.toFixed(2)} m ${xMid.toFixed(2)} ${midY.toFixed(2)} l S ` +
    `${xStart.toFixed(2)} ${topY.toFixed(2)} m ` +
    `${xBowl.toFixed(2)} ${topY.toFixed(2)} ${xBowl.toFixed(2)} ${bellyY.toFixed(2)} ${xStart.toFixed(2)} ${bellyY.toFixed(2)} c ` +
    `${xLeg.toFixed(2)} ${baselineY.toFixed(2)} l S Q`
  );
}

/**
 * Generate a print-matched thermal vector + Hi-DPI Canvas %PDF-1.4 invoice.
 * Renders identical #printable-receipt aesthetics with real ₹ symbols and zero "Rs." clutter.
 */
function generateReceiptPdfBytes(sale) {
  const vm = buildReceiptViewModel(sale);
  if (!vm) return new Uint8Array(0);

  let canvasRec = null;
  let jpegBytes = null;
  try {
    canvasRec = renderReceiptCanvas(vm);
    if (canvasRec) jpegBytes = canvasRec.getJpegBytes();
  } catch (_) {
    jpegBytes = null;
  }

  const pageWidth = 360;
  const leftMargin = 24;
  const rightMargin = pageWidth - 24;
  const colQtyRight = 210;
  const colRateRight = 272;
  const colTotalRight = rightMargin;

  const drawOps = [];
  let cursor = 28;
  const rupeeGap = (size) => size * 0.64;

  const pushCentered = (text, size, bold = false, color = '0.12 0.16 0.23', gap = 13) => {
    const ascii = toPdfAscii(text);
    const charW = size * 0.6;
    const x = Math.max(leftMargin, (pageWidth - ascii.length * charW) / 2);
    drawOps.push({ type: 'text', x, top: cursor, text: ascii, size, bold, color });
    cursor += gap;
  };

  const pushMoneyPair = (leftText, amountStr, size, bold = false, color = '0.12 0.16 0.23', gap = 13) => {
    const lAscii = toPdfAscii(leftText);
    const rAscii = toPdfAscii(amountStr);
    const charW = size * 0.6;
    const rW = rAscii.length * charW;
    const rx = rightMargin - rW;
    const rupeeX = rx - rupeeGap(size);
    if (lAscii) {
      drawOps.push({ type: 'text', x: leftMargin, top: cursor, text: lAscii, size, bold, color });
    }
    drawOps.push({ type: 'rupee', x: rupeeX, top: cursor, size, color });
    drawOps.push({ type: 'text', x: rx, top: cursor, text: rAscii, size, bold, color });
    cursor += gap;
  };

  const pushPair = (leftText, rightText, size, bold = false, color = '0.12 0.16 0.23', gap = 13) => {
    const lAscii = toPdfAscii(leftText);
    const rAscii = toPdfAscii(rightText);
    const charW = size * 0.6;
    const rx = rightMargin - rAscii.length * charW;
    if (lAscii) {
      drawOps.push({ type: 'text', x: leftMargin, top: cursor, text: lAscii, size, bold, color });
    }
    if (rAscii) {
      drawOps.push({ type: 'text', x: Math.max(leftMargin, rx), top: cursor, text: rAscii, size, bold, color });
    }
    cursor += gap;
  };

  const pushDashedRule = (padAfter = 11) => {
    drawOps.push({ type: 'dashRule', top: cursor });
    cursor += padAfter;
  };

  pushCentered(vm.businessName, 14, true, '0.06 0.09 0.16', 15);
  pushCentered(vm.businessSubtitle, 9, false, '0.28 0.33 0.41', 12);
  pushCentered(vm.businessAddressPhone, 8.8, false, '0.39 0.45 0.55', 14);
  pushDashedRule(13);

  const shopHeaderLines = wrapPdfText(`To: ${vm.shopName}`, 32);
  const locSuffix = vm.landmark || vm.branchTag || '';
  const routeLine = `Route: ${vm.area}${locSuffix ? ' - ' + locSuffix : ''}`;
  const routeWrapped = wrapPdfText(routeLine, 32);
  const metaLeft = [...shopHeaderLines, ...routeWrapped];
  const metaRight = [`Bill #: ${vm.billId}`, vm.dateLabel];
  const metaRows = Math.max(metaLeft.length, metaRight.length);
  for (let i = 0; i < metaRows; i++) {
    const isTitleRow = i < shopHeaderLines.length;
    pushPair(metaLeft[i] || '', metaRight[i] || '', 9.2, isTitleRow, isTitleRow ? '0.06 0.09 0.16' : '0.35 0.41 0.51', 12);
  }
  cursor += 2;
  pushDashedRule(13);

  drawOps.push({ type: 'text', x: leftMargin, top: cursor, text: 'Item', size: 9.5, bold: true, color: '0.06 0.09 0.16' });
  const drawRightText = (txt, rightX, size, bold, color, topY) => {
    const a = toPdfAscii(txt);
    drawOps.push({ type: 'text', x: rightX - a.length * size * 0.6, top: topY, text: a, size, bold, color });
  };
  const drawRightMoney = (amountStr, rightX, size, bold, color, topY) => {
    const a = toPdfAscii(amountStr);
    const numX = rightX - a.length * size * 0.6;
    drawOps.push({ type: 'rupee', x: numX - rupeeGap(size), top: topY, size, color });
    drawOps.push({ type: 'text', x: numX, top: topY, text: a, size, bold, color });
  };
  drawRightText('Qty', colQtyRight, 9.5, true, '0.06 0.09 0.16', cursor);
  drawRightText('Rate', colRateRight, 9.5, true, '0.06 0.09 0.16', cursor);
  drawRightText('Total', colTotalRight, 9.5, true, '0.06 0.09 0.16', cursor);
  cursor += 6;
  drawOps.push({ type: 'solidRule', top: cursor, color: '0.78 0.82 0.88' });
  cursor += 12;

  vm.items.forEach(it => {
    const nameLines = wrapPdfText(it.name, 25);
    const rateTxt = String(it.displayRate);
    const totTxt = formatPdfMoneyAmount(it.lineTotal);
    const qtyTxt = formatPdfQty(it.qty);

    drawOps.push({ type: 'text', x: leftMargin, top: cursor, text: nameLines[0], size: 9.2, bold: false, color: '0.12 0.16 0.23' });
    drawRightText(qtyTxt, colQtyRight, 9.2, true, '0.06 0.09 0.16', cursor);
    drawRightMoney(rateTxt, colRateRight, 9.2, false, '0.20 0.25 0.33', cursor);
    drawRightMoney(totTxt, colTotalRight, 9.2, true, '0.06 0.09 0.16', cursor);
    cursor += 12;

    for (let li = 1; li < nameLines.length; li++) {
      drawOps.push({ type: 'text', x: leftMargin + 2, top: cursor, text: nameLines[li], size: 8.8, bold: false, color: '0.28 0.33 0.41' });
      cursor += 10.5;
    }
    drawOps.push({ type: 'solidRule', top: cursor - 4, color: '0.94 0.96 0.98' });
    cursor += 6;
  });

  if (vm.items.length === 0) {
    pushCentered('(Balance Adjustment / Payment Bill)', 9, false, '0.45 0.50 0.58', 14);
  }

  cursor += 2;
  pushDashedRule(13);

  if (vm.hasSeparateSubtotal) {
    pushMoneyPair('Items Total:', formatPdfMoneyAmount(vm.subtotal), 9.4, true, '0.12 0.16 0.23', 13);
    if (vm.previousBalance > 0) {
      pushMoneyPair('Previous Balance:', formatPdfMoneyAmount(vm.previousBalance), 9.4, false, '0.71 0.33 0.04', 13);
    }
  }
  drawOps.push({ type: 'solidRule', top: cursor - 5, color: '0.88 0.91 0.94' });
  cursor += 2;
  pushMoneyPair('Net Payable:', formatPdfMoneyAmount(vm.totalAmount), 11.2, true, '0.06 0.09 0.16', 15);
  pushMoneyPair(`Amount Paid (${vm.paymentMode}):`, formatPdfMoneyAmount(vm.amountPaid), 9.8, true, '0.02 0.47 0.34', 13);
  if (vm.changeReturned > 0) {
    pushMoneyPair('Change Returned:', formatPdfMoneyAmount(vm.changeReturned), 9.4, false, '0.28 0.33 0.41', 13);
  }
  cursor += 2;
  pushDashedRule(13);
  pushMoneyPair('Balance Remaining:', formatPdfMoneyAmount(vm.remainingBalance), 10.2, true, '0.06 0.09 0.16', 15);
  pushDashedRule(13);

  pushCentered(vm.footerLines[0], 8.8, false, '0.39 0.45 0.55', 11);
  pushCentered(vm.footerLines[1], 8.6, false, '0.39 0.45 0.55', 14);

  const hasCanvasImage = Boolean(jpegBytes && jpegBytes.length > 0 && canvasRec);
  const pageHeight = hasCanvasImage
    ? Math.max(240, Math.round((canvasRec.logicalHeight / canvasRec.logicalWidth) * pageWidth))
    : Math.max(240, Math.ceil(cursor + 12));

  const streamLines = [];
  if (hasCanvasImage) {
    // Invisible text rendering mode (/Tr 3) retains full PDF text searchability beneath the Hi-DPI Canvas print image
    streamLines.push('BT 3 Tr ET');
  } else {
    streamLines.push(
      '1 1 1 rg',
      `0 0 ${pageWidth} ${pageHeight} re f`,
      'q',
      '0.80 0.84 0.89 RG',
      '0.9 w',
      '[4 3] 0 d',
      `12 12 ${pageWidth - 24} ${pageHeight - 24} re S`,
      'Q'
    );
  }

  drawOps.forEach(op => {
    const pdfY = Number((pageHeight - op.top).toFixed(2));
    if (op.type === 'text') {
      const fontName = op.bold ? '/F2' : '/F1';
      const trMode = hasCanvasImage ? '3 Tr ' : '0 Tr ';
      streamLines.push(
        `BT ${trMode}${fontName} ${op.size} Tf ${op.color} rg 1 0 0 1 ${op.x.toFixed(2)} ${pdfY} Tm (${escapePdfLiteral(op.text)}) Tj ET`
      );
    } else if (!hasCanvasImage && op.type === 'rupee') {
      appendVectorRupeeOps(streamLines, op.x, pdfY, op.size, op.color);
    } else if (!hasCanvasImage && op.type === 'dashRule') {
      streamLines.push(
        `q 0.80 0.84 0.89 RG 0.7 w [4 3] 0 d ${leftMargin} ${pdfY} m ${rightMargin} ${pdfY} l S Q`
      );
    } else if (!hasCanvasImage && op.type === 'solidRule') {
      streamLines.push(
        `q ${op.color} RG 0.6 w [] 0 d ${leftMargin} ${pdfY} m ${rightMargin} ${pdfY} l S Q`
      );
    }
  });

  if (hasCanvasImage) {
    streamLines.push('0 Tr', `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Im1 Do Q`);
  }

  const streamContent = streamLines.join('\n') + '\n';
  const streamBytes = encodeAsciiBytes(streamContent);

  const objectChunksList = [
    [encodeAsciiBytes('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')],
    [encodeAsciiBytes('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')],
    [encodeAsciiBytes(
      hasCanvasImage
        ? `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> /XObject << /Im1 7 0 R >> >> >>\nendobj\n`
        : `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n`
    )],
    [encodeAsciiBytes(`4 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`), streamBytes, encodeAsciiBytes('endstream\nendobj\n')],
    [encodeAsciiBytes('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n')],
    [encodeAsciiBytes('6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n')]
  ];

  if (hasCanvasImage) {
    objectChunksList.push([
      encodeAsciiBytes(
        `7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvasRec.pixelWidth} /Height ${canvasRec.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
      ),
      jpegBytes,
      encodeAsciiBytes('\nendstream\nendobj\n')
    ]);
  }

  const outChunks = [encodeAsciiBytes('%PDF-1.4\n')];
  let byteCursor = outChunks[0].length;
  const offsets = [0];

  for (let i = 0; i < objectChunksList.length; i++) {
    offsets.push(byteCursor);
    const parts = objectChunksList[i];
    for (let j = 0; j < parts.length; j++) {
      outChunks.push(parts[j]);
      byteCursor += parts[j].length;
    }
  }

  const xrefStart = byteCursor;
  let xrefStr = `xref\n0 ${objectChunksList.length + 1}\n0000000000 65535 f \n`;
  for (let k = 1; k <= objectChunksList.length; k++) {
    xrefStr += String(offsets[k]).padStart(10, '0') + ' 00000 n \n';
  }
  xrefStr += `trailer\n<< /Size ${objectChunksList.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;
  outChunks.push(encodeAsciiBytes(xrefStr));

  return joinByteChunks(outChunks);
}

function getReceiptPdfFilename(sale) {
  const cleanId = String((sale && sale.id) || 'BILL').replace(/[^A-Za-z0-9_-]+/g, '-');
  const cleanShop = slugShopPart((sale && sale.shopName) || 'SHOP').slice(0, 24);
  return `MohanaTraders_${cleanId}_${cleanShop}.pdf`;
}

function getReceiptPngFilename(sale) {
  return getReceiptPdfFilename(sale).replace(/\.pdf$/i, '.png');
}

function createReceiptPdfFile(sale) {
  const vm = buildReceiptViewModel(sale);
  const canvasRec = (() => {
    try { return renderReceiptCanvas(vm); } catch (_) { return null; }
  })();
  const bytes = generateReceiptPdfBytes(sale);
  const fileName = getReceiptPdfFilename(sale);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const file = typeof File !== 'undefined'
    ? new File([bytes], fileName, { type: 'application/pdf' })
    : blob;
  const pngBlob = canvasRec ? canvasRec.getPngBlob() : null;
  lastGeneratedPdfRecord = {
    saleId: vm.billId,
    fileName,
    byteLength: bytes.length,
    model: vm,
    pngBlob,
    textContent: ''
  };
  return { file, blob, bytes, fileName, model: vm, pngBlob };
}

function createReceiptImageFile(sale) {
  const vm = buildReceiptViewModel(sale);
  if (!vm) return null;
  let canvasRec = null;
  try {
    canvasRec = renderReceiptCanvas(vm);
  } catch (_) {
    canvasRec = null;
  }
  const pngBlob = canvasRec ? canvasRec.getPngBlob() : null;
  if (!pngBlob) return null;
  const fileName = getReceiptPngFilename(sale);
  const file = typeof File !== 'undefined'
    ? new File([pngBlob], fileName, { type: 'image/png' })
    : pngBlob;
  return { file, blob: pngBlob, fileName, model: vm };
}

function triggerBlobDownload(blob, fileName) {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof document === 'undefined') {
    return null;
  }
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  if (document.body && typeof document.body.appendChild === 'function') {
    document.body.appendChild(a);
  }
  if (typeof a.click === 'function') {
    a.click();
  }
  if (a.parentNode && typeof a.parentNode.removeChild === 'function') {
    a.parentNode.removeChild(a);
  }
  setTimeout(() => {
    try {
      if (typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(blobUrl);
    } catch (_) {}
  }, 5000);
  return blobUrl;
}

function downloadReceiptPdf(saleId) {
  const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === saleId) ||
    state.sales.find(s => s.id === saleId);
  if (!sale) return null;
  const pdf = createReceiptPdfFile(sale);
  triggerBlobDownload(pdf.blob, pdf.fileName);
  if (typeof showToast === 'function') {
    showToast(`Downloaded ${pdf.fileName}`);
  }
  return pdf;
}

function buildReceiptShareSummaryText(vm) {
  const locSuffix = vm.landmark || vm.branchTag || '';
  const lines = [
    `*${vm.businessName}* • Delivery Bill (${vm.billId})`,
    `Shop: *${vm.shopName}* (${vm.area}${locSuffix ? ' • ' + locSuffix : ''})`,
    `Date: ${vm.dateLabel} | Items: ${vm.items.length}`
  ];
  if (vm.items && vm.items.length > 0) {
    const maxListed = 12;
    vm.items.slice(0, maxListed).forEach(it => {
      lines.push(`• ${it.name} x ${formatPdfQty(it.qty)} = ₹${formatCurrency(it.lineTotal)}`);
    });
    if (vm.items.length > maxListed) {
      lines.push(`• ... +${vm.items.length - maxListed} more item(s)`);
    }
  }
  if (vm.hasSeparateSubtotal) {
    lines.push(`Items Total: ₹${formatCurrency(vm.subtotal)}`);
    if (vm.previousBalance > 0) lines.push(`Previous Balance: ₹${formatCurrency(vm.previousBalance)}`);
  }
  lines.push(`*Net Payable:* ₹${formatCurrency(vm.totalAmount)}`);
  lines.push(`Paid (${vm.paymentMode}): ₹${formatCurrency(vm.amountPaid)}`);
  lines.push(`*Remaining Balance:* ₹${formatCurrency(vm.remainingBalance)}`);
  lines.push(`Ph: ${vm.businessPhone}`);
  return lines.join('\n');
}

function canSharePayload(payload) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return true;
  try {
    return Boolean(navigator.canShare(payload));
  } catch (_) {
    return false;
  }
}

async function copyReceiptImageToClipboardAsync(vmOrSaleId) {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.write !== 'function' ||
      typeof ClipboardItem === 'undefined'
    ) {
      return false;
    }
    let vm = vmOrSaleId;
    if (typeof vmOrSaleId === 'string') {
      const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === vmOrSaleId) ||
        state.sales.find(s => s.id === vmOrSaleId);
      vm = sale ? buildReceiptViewModel(sale) : null;
    }
    if (!vm) return false;
    const canvasRec = renderReceiptCanvas(vm);
    const pngBlob = canvasRec ? canvasRec.getPngBlob() : null;
    if (!pngBlob) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch (_) {
    return false;
  }
}

function copyReceiptImageToClipboard(vm) {
  try {
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.write !== 'function' ||
      typeof ClipboardItem === 'undefined'
    ) {
      return false;
    }
    const canvasRec = renderReceiptCanvas(vm);
    const pngBlob = canvasRec ? canvasRec.getPngBlob() : null;
    if (!pngBlob) return false;
    navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]).catch(() => {});
    return true;
  } catch (_) {
    return false;
  }
}

async function copyReceiptImageAction(saleId) {
  const ok = await copyReceiptImageToClipboardAsync(saleId);
  if (typeof showToast === 'function') {
    showToast(
      ok
        ? 'Bill receipt image copied! Switch to WhatsApp and press Paste (Ctrl+V).'
        : 'Clipboard image copy unavailable on this browser — use "PDF Bill" to save & attach.',
      !ok
    );
  }
  const btn = typeof document !== 'undefined' ? document.getElementById('receipt-copy-img-btn') : null;
  if (btn && ok) {
    btn.textContent = 'Copied! Paste in WhatsApp';
  }
  return ok;
}

function shareReceiptAsPdf(saleId) {
  const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === saleId) ||
    state.sales.find(s => s.id === saleId);
  if (!sale) return;

  const pdf = createReceiptPdfFile(sale);
  const summaryText = buildReceiptShareSummaryText(pdf.model);
  const shareTitle = `${pdf.model.businessName} Bill #${pdf.model.billId}`;
  const waDirectUrl = typeof buildWhatsAppChatUrl === 'function'
    ? buildWhatsAppChatUrl(pdf.model.shopPhone, summaryText)
    : `https://api.whatsapp.com/send?text=${encodeURIComponent(summaryText)}`;

  const openCleanWhatsAppChat = () => {
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(waDirectUrl, '_blank');
    }
    if (typeof viewReceipt === 'function' && typeof document !== 'undefined' && document.getElementById('modal-container')) {
      viewReceipt(sale.id, { waSyncBanner: true, waDirectUrl });
    }
    if (typeof showToast === 'function') {
      showToast(
        `Opened ${pdf.model.shopName}'s WhatsApp chat — tap Copy Image or PDF Bill right on screen to attach the synced bill.`
      );
    }
  };

  const tryShareImageFallback = () => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof File === 'undefined') {
      openCleanWhatsAppChat();
      return;
    }
    const pngInfo = createReceiptImageFile(sale);
    if (!pngInfo) {
      openCleanWhatsAppChat();
      return;
    }
    const pngPayloadFull = { title: shareTitle, text: summaryText, files: [pngInfo.file] };
    const pngPayloadFileOnly = { files: [pngInfo.file] };
    const chosenPngPayload = canSharePayload(pngPayloadFull)
      ? pngPayloadFull
      : (canSharePayload(pngPayloadFileOnly) ? pngPayloadFileOnly : null);
    if (!chosenPngPayload) {
      openCleanWhatsAppChat();
      return;
    }
    try {
      Promise.resolve(navigator.share(chosenPngPayload)).catch(err => {
        if (err && err.name === 'AbortError') return;
        openCleanWhatsAppChat();
      });
    } catch (_) {
      openCleanWhatsAppChat();
    }
  };

  // Web Share Level 2 attaches the PDF File straight into WhatsApp with ZERO local file download.
  // Cascading fallbacks handle Android/WhatsApp quirks (text+PDF rejected -> files-only PDF -> Print PNG -> Synced Desktop WA panel).
  const hasFileShareApi = Boolean(
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  );

  if (hasFileShareApi) {
    const pdfPayloadFull = { title: shareTitle, text: summaryText, files: [pdf.file] };
    const pdfPayloadFileOnly = { files: [pdf.file] };
    const canPdfFull = canSharePayload(pdfPayloadFull);
    const canPdfFileOnly = canPdfFull || canSharePayload(pdfPayloadFileOnly);

    if (canPdfFileOnly) {
      const initialPayload = canPdfFull ? pdfPayloadFull : pdfPayloadFileOnly;
      try {
        Promise.resolve(navigator.share(initialPayload)).catch(err => {
          if (err && err.name === 'AbortError') return;
          if (canPdfFull && canSharePayload(pdfPayloadFileOnly)) {
            Promise.resolve(navigator.share(pdfPayloadFileOnly)).catch(err2 => {
              if (err2 && err2.name === 'AbortError') return;
              tryShareImageFallback();
            });
            return;
          }
          tryShareImageFallback();
        });
        return pdf;
      } catch (_) {
        // Continue to image / clean chat fallback
      }
    }

    // Device Share Sheet rejected application/pdf upfront -> try crisp Print Receipt PNG image directly into WhatsApp!
    const pngInfo = createReceiptImageFile(sale);
    if (pngInfo) {
      const pngFull = { title: shareTitle, text: summaryText, files: [pngInfo.file] };
      const pngOnly = { files: [pngInfo.file] };
      const chosenPng = canSharePayload(pngFull) ? pngFull : (canSharePayload(pngOnly) ? pngOnly : null);
      if (chosenPng) {
        try {
          Promise.resolve(navigator.share(chosenPng)).catch(err => {
            if (err && err.name === 'AbortError') return;
            openCleanWhatsAppChat();
          });
          return pdf;
        } catch (_) {
          // Fall through cleanly without downloading
        }
      }
    }
  }

  // Fallback (Desktop Chrome / Edge / non-HTTPS LAN): NO unwanted auto-download of PDF —
  // open WhatsApp composer + show synced Receipt Modal bar with 1-click Copy Bill Image & Download PDF!
  openCleanWhatsAppChat();
  return pdf;
}
