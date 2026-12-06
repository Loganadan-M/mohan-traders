/**
 * MOHANA TRADERS — PRINT-MATCHED VECTOR PDF INVOICE & WHATSAPP SHARE ENGINE
 * Single source of truth (`buildReceiptViewModel`) shared between Screen/Print receipt
 * and pure-JS offline %PDF-1.4 thermal invoice generation + Web Share Level 2 PDF sharing.
 */

let lastGeneratedPdfRecord = null;

function buildReceiptViewModel(sale) {
  if (!sale) return null;
  const dtParsed = parseFlexibleDate(sale.date);
  const receiptDateLabel = dtParsed
    ? dtParsed.toLocaleDateString()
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
    .replace(/₹/g, 'Rs.')
    .replace(/[•·]/g, '-')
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

function formatPdfMoney(val) {
  return `Rs.${formatCurrency(roundMoney(val))}`;
}

function formatPdfQty(val) {
  const num = Number(val) || 0;
  return Number.isInteger(num) ? String(num) : String(roundMoney(num));
}

/**
 * Generate a print-matched thermal 80mm vector PDF (%PDF-1.4) offline with exact WinAnsi monospace layout.
 */
function generateReceiptPdfBytes(sale) {
  const vm = buildReceiptViewModel(sale);
  if (!vm) return new Uint8Array(0);

  const pageWidth = 240; // ~84.6mm thermal bill width matching #printable-receipt (80mm + padding)
  const leftMargin = 16;
  const rightMargin = pageWidth - 16;
  const colQtyRight = 136;
  const colRateRight = 178;
  const colTotalRight = rightMargin;

  // Build ordered logical draw commands top-down relative to Y offset cursor (converted to PDF bottom-up Y)
  const drawOps = [];
  let cursor = 22;

  const pushCentered = (text, size, bold = false, color = '0.12 0.16 0.23', gap = 11) => {
    const ascii = toPdfAscii(text);
    const charW = size * 0.6;
    const x = Math.max(leftMargin, (pageWidth - ascii.length * charW) / 2);
    drawOps.push({ type: 'text', x, top: cursor, text: ascii, size, bold, color });
    cursor += gap;
  };

  const pushPair = (leftText, rightText, size, bold = false, color = '0.12 0.16 0.23', gap = 11) => {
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

  const pushDashedRule = (padAfter = 9) => {
    drawOps.push({ type: 'dashRule', top: cursor });
    cursor += padAfter;
  };

  // Header matching #printable-receipt
  pushCentered(vm.businessName, 11, true, '0.06 0.09 0.16', 12);
  pushCentered(vm.businessSubtitle, 7, false, '0.39 0.45 0.55', 9);
  pushCentered(vm.businessAddressPhone, 6.8, false, '0.39 0.45 0.55', 11);
  pushDashedRule(10);

  // Customer & Bill Header matching split columns (no internal shopKey token exposed)
  const shopHeaderLines = wrapPdfText(`To: ${vm.shopName}`, 24);
  const locSuffix = vm.landmark || vm.branchTag || '';
  const routeLine = `Route: ${vm.area}${locSuffix ? ' - ' + locSuffix : ''}`;
  const routeWrapped = wrapPdfText(routeLine, 26);
  const billIdStr = `Bill #: ${vm.billId}`;
  const dateStr = vm.dateLabel;

  const metaLeft = [...shopHeaderLines, ...routeWrapped];
  const metaRight = [billIdStr, dateStr];
  const metaRows = Math.max(metaLeft.length, metaRight.length);
  for (let i = 0; i < metaRows; i++) {
    const l = metaLeft[i] || '';
    const r = metaRight[i] || '';
    const isTitleRow = i < shopHeaderLines.length;
    pushPair(l, r, 7.3, isTitleRow, isTitleRow ? '0.06 0.09 0.16' : '0.35 0.41 0.51', 9.5);
  }
  cursor += 1;
  pushDashedRule(10);

  // Itemized Table Header
  drawOps.push({ type: 'text', x: leftMargin, top: cursor, text: 'Item', size: 7.5, bold: true, color: '0.12 0.16 0.23' });
  const drawRightCol = (txt, rightX, size, bold, color, topY) => {
    const a = toPdfAscii(txt);
    drawOps.push({ type: 'text', x: rightX - a.length * size * 0.6, top: topY, text: a, size, bold, color });
  };
  drawRightCol('Qty', colQtyRight, 7.5, true, '0.12 0.16 0.23', cursor);
  drawRightCol('Rate', colRateRight, 7.5, true, '0.12 0.16 0.23', cursor);
  drawRightCol('Total', colTotalRight, 7.5, true, '0.12 0.16 0.23', cursor);
  cursor += 4;
  drawOps.push({ type: 'solidRule', top: cursor, color: '0.78 0.82 0.88' });
  cursor += 10;

  // Item Rows (matching Qty, Rate, Line Total with wrapped names)
  vm.items.forEach(it => {
    const nameLines = wrapPdfText(it.name, 19);
    const rateTxt = `Rs.${it.displayRate}`;
    const totTxt = formatPdfMoney(it.lineTotal);
    const qtyTxt = formatPdfQty(it.qty);

    drawOps.push({ type: 'text', x: leftMargin, top: cursor, text: nameLines[0], size: 7.3, bold: false, color: '0.12 0.16 0.23' });
    drawRightCol(qtyTxt, colQtyRight, 7.3, true, '0.06 0.09 0.16', cursor);
    drawRightCol(rateTxt, colRateRight, 7.3, false, '0.20 0.25 0.33', cursor);
    drawRightCol(totTxt, colTotalRight, 7.3, true, '0.06 0.09 0.16', cursor);
    cursor += 9;

    for (let li = 1; li < nameLines.length; li++) {
      drawOps.push({ type: 'text', x: leftMargin + 2, top: cursor, text: nameLines[li], size: 7.1, bold: false, color: '0.28 0.33 0.41' });
      cursor += 8.5;
    }
    drawOps.push({ type: 'solidRule', top: cursor - 3, color: '0.93 0.95 0.97' });
    cursor += 4;
  });

  if (vm.items.length === 0) {
    pushCentered('(Balance Adjustment / Payment Bill)', 7.2, false, '0.45 0.50 0.58', 11);
  }

  cursor += 2;
  pushDashedRule(10);

  // Totals & Payment Breakdown matching #printable-receipt
  if (vm.hasSeparateSubtotal) {
    pushPair('Items Total:', formatPdfMoney(vm.subtotal), 7.5, true, '0.12 0.16 0.23', 10);
    if (vm.previousBalance > 0) {
      pushPair('Previous Balance:', formatPdfMoney(vm.previousBalance), 7.5, false, '0.70 0.33 0.04', 10);
    }
  }
  drawOps.push({ type: 'solidRule', top: cursor - 4, color: '0.86 0.89 0.94' });
  pushPair('Net Payable:', formatPdfMoney(vm.totalAmount), 9.0, true, '0.06 0.09 0.16', 12);
  pushPair(`Amount Paid (${vm.paymentMode}):`, formatPdfMoney(vm.amountPaid), 7.8, true, '0.02 0.47 0.34', 10);
  if (vm.changeReturned > 0) {
    pushPair('Change Returned:', formatPdfMoney(vm.changeReturned), 7.5, false, '0.28 0.33 0.41', 10);
  }
  cursor += 1;
  pushDashedRule(10);
  pushPair('Balance Remaining:', formatPdfMoney(vm.remainingBalance), 8.2, true, '0.06 0.09 0.16', 13);
  pushDashedRule(11);

  // Footer matching #printable-receipt
  pushCentered(vm.footerLines[0], 7.0, false, '0.39 0.45 0.55', 9);
  pushCentered(vm.footerLines[1], 6.8, false, '0.39 0.45 0.55', 14);

  const pageHeight = Math.max(220, Math.ceil(cursor + 8));

  // Translate top-down commands into valid PDF Content Stream operators
  const streamLines = [
    '1 1 1 rg',
    `0 0 ${pageWidth} ${pageHeight} re f`,
    'q',
    '0.78 0.82 0.88 RG',
    '0.8 w',
    '[3 2] 0 d',
    `8 8 ${pageWidth - 16} ${pageHeight - 16} re S`,
    'Q'
  ];

  drawOps.forEach(op => {
    const pdfY = Number((pageHeight - op.top).toFixed(2));
    if (op.type === 'text') {
      const fontName = op.bold ? '/F2' : '/F1';
      streamLines.push(
        `BT ${fontName} ${op.size} Tf ${op.color} rg 1 0 0 1 ${op.x.toFixed(2)} ${pdfY} Tm (${escapePdfLiteral(op.text)}) Tj ET`
      );
    } else if (op.type === 'dashRule') {
      streamLines.push(
        `q 0.78 0.82 0.88 RG 0.6 w [3 2] 0 d ${leftMargin} ${pdfY} m ${rightMargin} ${pdfY} l S Q`
      );
    } else if (op.type === 'solidRule') {
      streamLines.push(
        `q ${op.color} RG 0.5 w [] 0 d ${leftMargin} ${pdfY} m ${rightMargin} ${pdfY} l S Q`
      );
    }
  });

  const streamContent = streamLines.join('\n') + '\n';
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;
  const byteLen = (str) => (encoder ? encoder.encode(str).length : str.length);

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n`,
    `4 0 obj\n<< /Length ${byteLen(streamContent)} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n'
  ];

  let pdfStr = '%PDF-1.4\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteLen(pdfStr));
    pdfStr += objects[i];
  }
  const xrefStart = byteLen(pdfStr);
  let xrefStr = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let j = 1; j <= objects.length; j++) {
    xrefStr += String(offsets[j]).padStart(10, '0') + ' 00000 n \n';
  }
  pdfStr += `${xrefStr}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  if (encoder) return encoder.encode(pdfStr);
  const arr = new Uint8Array(pdfStr.length);
  for (let c = 0; c < pdfStr.length; c++) arr[c] = pdfStr.charCodeAt(c) & 0xff;
  return arr;
}

function getReceiptPdfFilename(sale) {
  const cleanId = String((sale && sale.id) || 'BILL').replace(/[^A-Za-z0-9_-]+/g, '-');
  const cleanShop = slugShopPart((sale && sale.shopName) || 'SHOP').slice(0, 24);
  return `MohanaTraders_${cleanId}_${cleanShop}.pdf`;
}

function createReceiptPdfFile(sale) {
  const vm = buildReceiptViewModel(sale);
  const bytes = generateReceiptPdfBytes(sale);
  const fileName = getReceiptPdfFilename(sale);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const file = typeof File !== 'undefined'
    ? new File([bytes], fileName, { type: 'application/pdf' })
    : blob;
  lastGeneratedPdfRecord = {
    saleId: vm.billId,
    fileName,
    byteLength: bytes.length,
    model: vm,
    textContent: ''
  };
  return { file, blob, bytes, fileName, model: vm };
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
    `*${vm.businessName}* - Delivery Bill (${vm.billId})`,
    `Shop: *${vm.shopName}* (${vm.area}${locSuffix ? ' - ' + locSuffix : ''})`
  ];
  lines.push(`Date: ${vm.dateLabel} | Items: ${vm.items.length}`);
  if (vm.hasSeparateSubtotal) {
    lines.push(`Items Total: Rs.${formatCurrency(vm.subtotal)}`);
    if (vm.previousBalance > 0) lines.push(`Previous Balance: Rs.${formatCurrency(vm.previousBalance)}`);
  }
  lines.push(`*Net Payable:* Rs.${formatCurrency(vm.totalAmount)}`);
  lines.push(`Paid (${vm.paymentMode}): Rs.${formatCurrency(vm.amountPaid)}`);
  lines.push(`*Remaining Balance:* Rs.${formatCurrency(vm.remainingBalance)}`);
  lines.push(`Ph: ${vm.businessPhone}`);
  return lines.join('\n');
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

  // Mobile Android / iOS Web Share Level 2 attaches real PDF file cleanly inside user gesture
  const canShareFiles = Boolean(
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined' &&
    (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [pdf.file] }))
  );

  if (canShareFiles) {
    try {
      Promise.resolve(
        navigator.share({
          title: shareTitle,
          text: summaryText,
          files: [pdf.file]
        })
      ).catch(err => {
        if (err && err.name === 'AbortError') return;
        triggerBlobDownload(pdf.blob, pdf.fileName);
        if (typeof window !== 'undefined' && typeof window.open === 'function') {
          window.open(waDirectUrl, '_blank');
        }
      });
      return pdf;
    } catch (_) {
      // Fall through cleanly if synchronous validation fails
    }
  }

  // Desktop / Fallback: download PDF immediately + open customer's direct WhatsApp chat composer
  triggerBlobDownload(pdf.blob, pdf.fileName);
  if (typeof showToast === 'function') {
    showToast(pdf.model.shopPhone
      ? `Saved PDF (${pdf.fileName}) — attach directly in ${pdf.model.shopName}'s WhatsApp chat!`
      : `Saved PDF (${pdf.fileName}) — attach it in WhatsApp!`);
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(waDirectUrl, '_blank');
  }
  return pdf;
}
