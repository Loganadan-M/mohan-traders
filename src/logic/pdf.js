/**
 * MOHANA TRADERS — PURE PDF ENGINE & RECEIPT VIEW MODEL LOGIC
 * Builds structured invoice data (`buildReceiptViewModel`), pure-JS %PDF-1.4 bytes
 * (wrapping optional registered Canvas XObject or clean vector ₹ glyphs), and WhatsApp text.
 */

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

function generateReceiptPdfBytes(sale, externalCanvasRec = null) {
  const vm = buildReceiptViewModel(sale);
  if (!vm) return new Uint8Array(0);

  let canvasRec = externalCanvasRec;
  let jpegBytes = null;
  try {
    if (!canvasRec && typeof MTUI !== 'undefined' && typeof MTUI.paintReceiptCanvas === 'function') {
      canvasRec = MTUI.paintReceiptCanvas(vm);
    }
    if (canvasRec && typeof canvasRec.getJpegBytes === 'function') {
      jpegBytes = canvasRec.getJpegBytes();
    }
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

Object.assign(MTLogic, {
  buildReceiptViewModel,
  generateReceiptPdfBytes,
  getReceiptPdfFilename,
  buildReceiptShareSummaryText
});
