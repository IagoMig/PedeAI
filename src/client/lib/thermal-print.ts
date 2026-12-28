import { formatBRL } from '../../shared/utils';

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Imprime uma comanda térmica no tamanho EXATO da bobina (58mm ou 80mm),
 * inclusive ao exportar em PDF ("Microsoft Print to PDF" / "Salvar como PDF"),
 * removendo cabeçalhos/rodapés do navegador e desperdício de folha A4.
 */
export function printThermalReceipt(job: any): void {
  const widthMm = Number(job?.paper_width_mm) === 58 ? 58 : 80;
  const contentWidthMm = widthMm - 4;
  const p = job?.payload || {};
  const items = Array.isArray(p.items) ? p.items : [];

  const itemsHtml = items
    .map((it: any) => {
      const name = esc(it.name || it.productName || 'Item');
      const qty = Number(it.quantity || 1);
      const price = typeof it.lineTotalCents === 'number' ? formatBRL(it.lineTotalCents) : '';
      const mods = Array.isArray(it.modifiers) && it.modifiers.length > 0
        ? `<div class="sub">+ ${it.modifiers.map((m: any) => esc(typeof m === 'string' ? m : m.name || m.modifierName)).join(', ')}</div>`
        : '';
      const note = it.notes ? `<div class="sub">Obs: ${esc(it.notes)}</div>` : '';
      return `
        <div class="row">
          <span class="item-name">${qty}x ${name}</span>
          ${price ? `<span class="price">${esc(price)}</span>` : ''}
        </div>
        ${mods}
        ${note}
      `;
    })
    .join('');

  const addressLine = p.addressLine || p.deliveryAddress || '';
  const paymentLine = p.paymentMethod ? `<div class="meta"><strong>PAGAMENTO:</strong> ${esc(p.paymentMethod)}</div>` : '';
  const deliveryFeeLine =
    typeof p.deliveryFeeCents === 'number' && p.deliveryFeeCents > 0
      ? `<div class="row"><span>Taxa de entrega</span><span class="price">${esc(formatBRL(p.deliveryFeeCents))}</span></div>`
      : '';
  const totalLine =
    typeof p.totalCents === 'number'
      ? `<div class="row total"><span>TOTAL</span><span class="price">${esc(formatBRL(p.totalCents))}</span></div>`
      : '';

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Comanda</title>
  <style>
    @page {
      size: ${widthMm}mm auto;
      margin: 0mm;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      width: ${widthMm}mm;
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: "Courier New", Courier, monospace;
      font-size: ${widthMm === 58 ? '10px' : '11.5px'};
      line-height: 1.35;
    }
    .ticket {
      width: ${contentWidthMm}mm;
      margin: 0 auto;
      padding: 3mm 1mm 6mm;
    }
    .center { text-align: center; }
    .title { font-size: ${widthMm === 58 ? '12px' : '14px'}; font-weight: 700; margin: 0 0 2px; }
    .order-num { font-size: ${widthMm === 58 ? '13px' : '15px'}; font-weight: 700; margin: 2px 0; }
    .sep { border-top: 1px dashed #000; margin: 5px 0; }
    .meta { margin: 2px 0; word-break: break-word; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; margin: 3px 0; }
    .item-name { flex: 1; word-break: break-word; }
    .price { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .sub { font-size: ${widthMm === 58 ? '9px' : '10px'}; padding-left: 8px; margin: 1px 0 2px; }
    .total { font-size: ${widthMm === 58 ? '12px' : '14px'}; font-weight: 700; margin-top: 4px; }
    .footer { text-align: center; font-size: 9px; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="ticket">
    <div class="center">
      <div class="title">${esc(p.restaurantName || 'COMANDA')}</div>
      ${p.orderNumber > 0 ? `<div class="order-num">PEDIDO #${esc(p.orderNumber)}</div>` : ''}
      <div>${new Date(p.printedAt || Date.now()).toLocaleString('pt-BR')}</div>
    </div>
    <div class="sep"></div>
    ${p.customerName ? `<div class="meta"><strong>CLIENTE:</strong> ${esc(p.customerName)}</div>` : ''}
    ${p.customerPhone ? `<div class="meta"><strong>TEL:</strong> ${esc(p.customerPhone)}</div>` : ''}
    ${addressLine ? `<div class="meta"><strong>ENDEREÇO:</strong> ${esc(addressLine)}</div>` : ''}
    ${paymentLine}
    ${p.notes ? `<div class="meta"><strong>OBS:</strong> ${esc(p.notes)}</div>` : ''}
    <div class="sep"></div>
    ${itemsHtml}
    <div class="sep"></div>
    ${deliveryFeeLine}
    ${totalLine}
    <div class="footer">${esc(p.nonFiscalNotice || 'CONFERÊNCIA DE PEDIDO — NÃO É DOCUMENTO FISCAL')}</div>
  </div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 1500);
    }
  }, 150);
}
