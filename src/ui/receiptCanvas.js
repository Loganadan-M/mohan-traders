/**
 * MOHANA TRADERS — CANVAS PRINT-RECEIPT RENDERER, CLIPBOARD & WHATSAPP FILE SHARE
 * Paints pixel-identical #printable-receipt onto Hi-DPI Canvas reading CSS tokens from style.css.
 * Handles direct Web Share PDF attachment + non-downloading Desktop/HTTP fallback.
 */

let lastGeneratedPdfRecord = null;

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

function getReceiptCanvasPalette() {
  return {
    surface: readCssToken('--bg-surface', 'rgb(255, 255, 255)'),
    inkPrimary: readCssToken('--ink-primary', 'rgb(15, 23, 42)'),
    inkSecondary: readCssToken('--ink-secondary', 'rgb(71, 85, 105)'),
    inkMuted: readCssToken('--ink-muted', 'rgb(100, 116, 139)'),
    borderStrong: readCssToken('--border-strong', 'rgba(15, 23, 42, 0.20)'),
    borderHairline: readCssToken('--border-hairline', 'rgba(15, 23, 42, 0.08)'),
    paidFg: readCssToken('--fin-paid-fg', 'rgb(6, 95, 70)'),
    partialFg: readCssToken('--fin-partial-fg', 'rgb(146, 64, 14)')
  };
}

function renderReceiptCanvas(vm) {
  if (!vm || typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null;
  }
  const canvas = document.createElement('canvas');
  if (!canvas || typeof canvas.getContext !== 'function') return null;
  const probeCtx = canvas.getContext('2d');
  if (!probeCtx) return null;

  const pal = getReceiptCanvasPalette();
  const scale = 2.5;
  const logicalWidth = 440;
  const cardPad = 14;
  const cardX = cardPad;
  const cardY = cardPad;
  const cardW = logicalWidth - cardPad * 2;
  const innerPad = 18;
  const leftX = cardX + innerPad;
  const rightX = cardX + cardW - innerPad;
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
        ctx.strokeStyle = pal.borderStrong;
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

    const solidRule = (color = pal.borderHairline, width = 1, padAfter = 12) => {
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

    drawCentered(vm.businessName, 17, '800', pal.inkPrimary, 17);
    drawCentered(vm.businessSubtitle, 10.5, '500', pal.inkSecondary, 14);
    drawCentered(vm.businessAddressPhone, 10.5, '500', pal.inkMuted, 12);
    dashRule(15);

    ctx.font = `700 11.5px ${fontStack}`;
    const leftShopLines = wrapCanvasText(ctx, `To: ${vm.shopName}`, 206);
    const locSuffix = vm.landmark || vm.branchTag || '';
    ctx.font = `500 11px ${fontStack}`;
    const routeLines = wrapCanvasText(ctx, `Route: ${vm.area}${locSuffix ? ` • ${locSuffix}` : ''}`, 206);
    const leftMeta = leftShopLines.map(t => ({ text: t, bold: true, color: pal.inkPrimary }))
      .concat(routeLines.map(t => ({ text: t, bold: false, color: pal.inkMuted })));
    const rightMeta = [
      { text: `Bill #: ${vm.billId}`, bold: false, color: pal.inkPrimary },
      { text: vm.dateLabel, bold: false, color: pal.inkMuted }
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

    ctx.font = `700 11.5px ${fontStack}`;
    if (draw) {
      ctx.fillStyle = pal.inkPrimary;
      ctx.textAlign = 'left';
      ctx.fillText('Item', leftX, y);
      ctx.textAlign = 'center';
      ctx.fillText('Qty', colQtyCenterX, y);
      ctx.textAlign = 'right';
      ctx.fillText('Rate', colRateRightX, y);
      ctx.fillText('Total', colTotalRightX, y);
    }
    y += 6;
    solidRule(pal.borderStrong, 1, 14);

    if (vm.items.length === 0) {
      drawCentered('(Balance Adjustment / Payment Bill)', 11, '500', pal.inkMuted, 16);
    } else {
      vm.items.forEach(it => {
        ctx.font = `500 11.5px ${fontStack}`;
        const nameLines = wrapCanvasText(ctx, it.name, colItemMaxW);
        if (draw) {
          ctx.fillStyle = pal.inkPrimary;
          ctx.textAlign = 'left';
          ctx.fillText(nameLines[0], leftX, y);

          ctx.font = `700 11.5px ${fontStack}`;
          ctx.fillStyle = pal.inkPrimary;
          ctx.textAlign = 'center';
          ctx.fillText(formatPdfQty(it.qty), colQtyCenterX, y);

          ctx.font = `500 11.5px ${fontStack}`;
          ctx.fillStyle = pal.inkSecondary;
          ctx.textAlign = 'right';
          ctx.fillText(`₹${it.displayRate}`, colRateRightX, y);

          ctx.font = `700 11.5px ${fontStack}`;
          ctx.fillStyle = pal.inkPrimary;
          ctx.fillText(`₹${formatCurrency(it.lineTotal)}`, colTotalRightX, y);
        }
        y += 15;
        for (let li = 1; li < nameLines.length; li++) {
          if (draw) {
            ctx.font = `500 11px ${fontStack}`;
            ctx.fillStyle = pal.inkSecondary;
            ctx.textAlign = 'left';
            ctx.fillText(nameLines[li], leftX, y);
          }
          y += 13;
        }
        y -= 8;
        solidRule(pal.borderHairline, 1, 13);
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
      drawSummaryPair('Items Total:', `₹${formatCurrency(vm.subtotal)}`, 11.5, '700', pal.inkPrimary, 16);
      if (vm.previousBalance > 0) {
        drawSummaryPair('Previous Balance:', `₹${formatCurrency(vm.previousBalance)}`, 11.5, '600', pal.partialFg, 16);
      }
    }
    y -= 6;
    solidRule(pal.borderHairline, 1, 16);

    drawSummaryPair('Net Payable:', `₹${formatCurrency(vm.totalAmount)}`, 14, '800', pal.inkPrimary, 17);
    drawSummaryPair(`Amount Paid (${vm.paymentMode}):`, `₹${formatCurrency(vm.amountPaid)}`, 12, '700', pal.paidFg, 16);
    if (vm.changeReturned > 0) {
      drawSummaryPair('Change Returned:', `₹${formatCurrency(vm.changeReturned)}`, 11.5, '600', pal.inkSecondary, 16);
    }

    y -= 4;
    dashRule(16);
    drawSummaryPair('Balance Remaining:', `₹${formatCurrency(vm.remainingBalance)}`, 12.5, '700', pal.inkPrimary, 17);
    y -= 2;
    dashRule(15);

    drawCentered(vm.footerLines[0], 10.5, '500', pal.inkMuted, 13);
    drawCentered(vm.footerLines[1], 10.5, '500', pal.inkMuted, 16);

    return Math.ceil(y + cardPad);
  };

  const logicalHeight = paintReceipt(probeCtx, false);
  canvas.width = Math.round(logicalWidth * scale);
  canvas.height = Math.round(logicalHeight * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = pal.surface;
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);
  ctx.save();
  ctx.strokeStyle = pal.borderStrong;
  ctx.lineWidth = 1.25;
  ctx.setLineDash([5, 3]);
  drawRoundedRectPath(ctx, cardX, cardY, cardW, logicalHeight - cardPad * 2, 10);
  ctx.fillStyle = pal.surface;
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

function createReceiptPdfFile(sale) {
  const vm = buildReceiptViewModel(sale);
  let canvasRec = null;
  try {
    canvasRec = renderReceiptCanvas(vm);
  } catch (_) {}
  const bytes = generateReceiptPdfBytes(sale, canvasRec);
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
  showToast(`Downloaded ${pdf.fileName}`);
  return pdf;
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

function shareReceiptAsPdf(saleId) {
  const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === saleId) ||
    state.sales.find(s => s.id === saleId);
  if (!sale) return;

  const pdf = createReceiptPdfFile(sale);
  const summaryText = buildReceiptShareSummaryText(pdf.model);
  const shareTitle = `${pdf.model.businessName} Bill #${pdf.model.billId}`;
  const waDirectUrl = buildWhatsAppChatUrl(pdf.model.shopPhone, summaryText);

  const openCleanWhatsAppChat = () => {
    const copiedImage = copyReceiptImageToClipboard(pdf.model);
    showToast(
      copiedImage
        ? `Bill image copied & ${pdf.model.shopName}'s WhatsApp opened — press Paste to attach!`
        : `Opened ${pdf.model.shopName}'s WhatsApp chat! (Use "PDF Bill" if you want a PDF download.)`
    );
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(waDirectUrl, '_blank');
    }
  };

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
        openCleanWhatsAppChat();
      });
      return pdf;
    } catch (_) {
      // Fall through cleanly without downloading
    }
  }

  openCleanWhatsAppChat();
  return pdf;
}

Object.assign(MTUI, {
  paintReceiptCanvas: renderReceiptCanvas,
  renderReceiptCanvas,
  createReceiptPdfFile,
  triggerBlobDownload,
  downloadReceiptPdf,
  copyReceiptImageToClipboard,
  shareReceiptAsPdf
});
