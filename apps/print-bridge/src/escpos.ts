/**
 * Compilador ESC/POS real para bobinas térmicas 58 mm (32 colunas) e 80 mm (48 colunas).
 * Gera tanto o Buffer binário ESC/POS pronto para envio raw quanto uma prévia em texto UTF-8.
 * Sem dependências externas — apenas Node.js built-ins.
 */

export type PaperWidthMm = 58 | 80;
export type TicketType =
  | 'kitchen'
  | 'expedition'
  | 'counter'
  | 'table'
  | 'payment_receipt'
  | 'reprint'
  | 'test';

export interface TicketModifier {
  name: string;
  priceCents?: number;
}

export interface TicketItem {
  name: string;
  quantity: number;
  unitPriceCents?: number;
  lineTotalCents?: number;
  modifiers?: TicketModifier[];
  notes?: string | null;
}

export interface PrintTicketInput {
  ticketType: TicketType;
  paperWidthMm?: PaperWidthMm;
  restaurantName?: string;
  restaurantCnpj?: string | null;
  restaurantPhone?: string | null;
  orderNumber?: number | string;
  tableNumber?: string | number | null;
  channel?: string | null;
  fulfillmentType?: string | null;
  sector?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  neighborhood?: string | null;
  deliveryAddress?: string | null;
  items?: TicketItem[];
  subtotalCents?: number;
  discountCents?: number;
  deliveryFeeCents?: number;
  packagingFeeCents?: number;
  serviceFeeCents?: number;
  totalCents?: number;
  paymentMethod?: string | null;
  paidAmountCents?: number;
  changeCents?: number;
  notes?: string | null;
  isReprint?: boolean;
  reprintReason?: string | null;
  operatorName?: string | null;
  nonFiscalNotice?: string | null;
  printedAt?: string | null;
  printerName?: string | null;
  autoCut?: boolean;
  openDrawer?: boolean;
  encoding?: 'cp860' | 'ascii';
}

export interface CompiledTicket {
  binary: Buffer;
  text: string;
  widthMm: PaperWidthMm;
  columns: 32 | 48;
  ticketType: TicketType;
}

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

const CMD_INIT = Buffer.from([ESC, 0x40]); // ESC @
const CMD_CODEPAGE_CP860 = Buffer.from([ESC, 0x74, 0x03]); // ESC t 3 (PC860 Portuguese)
const CMD_CODEPAGE_PC437 = Buffer.from([ESC, 0x74, 0x00]); // ESC t 0 (ASCII/PC437)
const CMD_ALIGN_LEFT = Buffer.from([ESC, 0x61, 0x00]);
const CMD_ALIGN_CENTER = Buffer.from([ESC, 0x61, 0x01]);
const CMD_ALIGN_RIGHT = Buffer.from([ESC, 0x61, 0x02]);
const CMD_BOLD_ON = Buffer.from([ESC, 0x45, 0x01]);
const CMD_BOLD_OFF = Buffer.from([ESC, 0x45, 0x00]);
const CMD_SIZE_NORMAL = Buffer.from([GS, 0x21, 0x00]);
const CMD_SIZE_DOUBLE_H = Buffer.from([GS, 0x21, 0x01]);
const CMD_SIZE_DOUBLE_WH = Buffer.from([GS, 0x21, 0x11]);
const CMD_CUT_PARTIAL = Buffer.from([GS, 0x56, 0x42, 0x00]); // GS V B 0
const CMD_OPEN_DRAWER = Buffer.from([ESC, 0x70, 0x00, 0x19, 0xfa]); // Pin 2 pulse

const CP860_MAP: Record<string, number> = {
  Á: 0x86,
  À: 0x91,
  Â: 0x8f,
  Ã: 0x8e,
  Ä: 0x8e,
  á: 0xa0,
  à: 0x85,
  â: 0x83,
  ã: 0x84,
  ä: 0x84,
  É: 0x90,
  È: 0x92,
  Ê: 0x89,
  Ë: 0x89,
  é: 0x82,
  è: 0x8a,
  ê: 0x88,
  ë: 0x89,
  Í: 0x8b,
  Ì: 0x98,
  Î: 0x8c,
  Ï: 0x8c,
  í: 0xa1,
  ì: 0x8d,
  î: 0x8c,
  ï: 0x8b,
  Ó: 0x9f,
  Ò: 0xa9,
  Ô: 0x8c,
  Õ: 0x94,
  Ö: 0x99,
  ó: 0xa2,
  ò: 0x95,
  ô: 0x93,
  õ: 0xe4,
  ö: 0x94,
  Ú: 0x96,
  Ù: 0x9d,
  Û: 0x9a,
  Ü: 0x9a,
  ú: 0xa3,
  ù: 0x97,
  û: 0x96,
  ü: 0x81,
  Ç: 0x80,
  ç: 0x87,
  Ñ: 0xa5,
  ñ: 0xa4,
  º: 0xa7,
  ª: 0xa6,
  '°': 0xf8,
  '—': 0x2d,
  '–': 0x2d,
  '•': 0x2a,
  '…': 0x2e,
  '“': 0x22,
  '”': 0x22,
  '‘': 0x27,
  '’': 0x27,
  '\u00a0': 0x20,
};

function encodeText(value: string, encoding: 'cp860' | 'ascii'): Buffer {
  if (encoding === 'ascii') {
    const normalized = value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[—–]/g, '-')
      .replace(/[“”]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/[^\x20-\x7e]/g, ' ');
    return Buffer.from(normalized, 'ascii');
  }

  const bytes: number[] = [];
  for (const ch of value) {
    const code = ch.charCodeAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      bytes.push(code);
    } else if (CP860_MAP[ch] !== undefined) {
      bytes.push(CP860_MAP[ch]);
    } else {
      const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (stripped.length === 1 && stripped.charCodeAt(0) >= 0x20 && stripped.charCodeAt(0) <= 0x7e) {
        bytes.push(stripped.charCodeAt(0));
      } else {
        bytes.push(0x3f); // '?'
      }
    }
  }
  return Buffer.from(bytes);
}

export function getColumnsForWidth(widthMm: PaperWidthMm): 32 | 48 {
  return widthMm === 58 ? 32 : 48;
}

export function formatCentsBRL(cents: number | undefined | null): string {
  const safe = Number.isFinite(cents) ? Math.round(Number(cents)) : 0;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const reais = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const reaisFormatted = reais.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}R$ ${reaisFormatted},${frac}`;
}

function formatDateTimeBR(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return new Date().toLocaleString('pt-BR');
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function wrapText(text: string, maxCols: number): string[] {
  const clean = text.replace(/\r/g, '').trim();
  if (!clean) return [];
  const paragraphs = clean.split('\n');
  const out: string[] = [];

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      if (word.length > maxCols) {
        if (line) {
          out.push(line);
          line = '';
        }
        for (let i = 0; i < word.length; i += maxCols) {
          const chunk = word.slice(i, i + maxCols);
          if (chunk.length === maxCols) {
            out.push(chunk);
          } else {
            line = chunk;
          }
        }
        continue;
      }
      const candidate = line ? `${line} ${word}` : word;
      if (candidate.length <= maxCols) {
        line = candidate;
      } else {
        out.push(line);
        line = word;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

function centerText(text: string, cols: number): string {
  if (text.length >= cols) return text.slice(0, cols);
  const pad = Math.floor((cols - text.length) / 2);
  return ' '.repeat(pad) + text;
}

function twoColumnLine(left: string, right: string, cols: number): string[] {
  const r = right.trim();
  const minGap = 1;
  const maxLeft = Math.max(8, cols - r.length - minGap);
  const wrappedLeft = wrapText(left, maxLeft);
  if (wrappedLeft.length === 0) {
    return [r.padStart(cols)];
  }
  const lines: string[] = [];
  for (let i = 0; i < wrappedLeft.length - 1; i++) {
    lines.push(wrappedLeft[i]);
  }
  const lastLeft = wrappedLeft[wrappedLeft.length - 1];
  const gap = Math.max(1, cols - lastLeft.length - r.length);
  if (lastLeft.length + gap + r.length <= cols) {
    lines.push(`${lastLeft}${' '.repeat(gap)}${r}`);
  } else {
    lines.push(lastLeft);
    lines.push(r.padStart(cols));
  }
  return lines;
}

function fulfillmentLabel(type?: string | null): string {
  switch ((type || '').toLowerCase()) {
    case 'delivery':
      return 'DELIVERY';
    case 'pickup':
    case 'takeout':
      return 'RETIRADA';
    case 'counter':
      return 'BALCÃO';
    case 'dine_in':
    case 'table':
      return 'MESA / SALÃO';
    default:
      return type ? type.toUpperCase() : 'PEDIDO';
  }
}

function paymentLabel(method?: string | null): string {
  switch ((method || '').toLowerCase()) {
    case 'pix':
      return 'PIX';
    case 'cash':
    case 'dinheiro':
      return 'Dinheiro';
    case 'credit_card':
    case 'credito':
      return 'Cartão de Crédito';
    case 'debit_card':
    case 'debito':
      return 'Cartão de Débito';
    case 'card':
      return 'Cartão';
    case 'voucher':
    case 'vr':
      return 'Vale Refeição';
    default:
      return method || 'Não informado';
  }
}

function ticketTitle(type: TicketType): string {
  switch (type) {
    case 'kitchen':
      return 'COMANDA DE COZINHA';
    case 'expedition':
      return 'COMANDA DE EXPEDIÇÃO';
    case 'counter':
      return 'COMANDA DE BALCÃO';
    case 'table':
      return 'COMANDA DE MESA';
    case 'payment_receipt':
      return 'RECIBO DE PAGAMENTO';
    case 'reprint':
      return 'REIMPRESSÃO DE COMANDA';
    case 'test':
      return 'TESTE DE IMPRESSÃO';
  }
}

class TicketBuilder {
  private readonly chunks: Buffer[] = [];
  private readonly previewLines: string[] = [];
  public readonly cols: 32 | 48;
  private readonly encoding: 'cp860' | 'ascii';
  private align: 'left' | 'center' | 'right' = 'left';

  constructor(cols: 32 | 48, encoding: 'cp860' | 'ascii') {
    this.cols = cols;
    this.encoding = encoding;
    this.chunks.push(CMD_INIT);
    this.chunks.push(encoding === 'cp860' ? CMD_CODEPAGE_CP860 : CMD_CODEPAGE_PC437);
    this.chunks.push(CMD_ALIGN_LEFT, CMD_SIZE_NORMAL, CMD_BOLD_OFF);
  }

  private setAlign(mode: 'left' | 'center' | 'right') {
    if (this.align === mode) return;
    this.align = mode;
    if (mode === 'left') this.chunks.push(CMD_ALIGN_LEFT);
    else if (mode === 'center') this.chunks.push(CMD_ALIGN_CENTER);
    else this.chunks.push(CMD_ALIGN_RIGHT);
  }

  line(
    text: string,
    opts?: {
      align?: 'left' | 'center' | 'right';
      bold?: boolean;
      size?: 'normal' | 'double_h' | 'double_wh';
    }
  ) {
    const align = opts?.align ?? 'left';
    const bold = opts?.bold ?? false;
    const size = opts?.size ?? 'normal';
    const effectiveCols = size === 'double_wh' ? Math.floor(this.cols / 2) : this.cols;

    this.setAlign(align);
    if (bold) this.chunks.push(CMD_BOLD_ON);
    if (size === 'double_wh') this.chunks.push(CMD_SIZE_DOUBLE_WH);
    else if (size === 'double_h') this.chunks.push(CMD_SIZE_DOUBLE_H);

    const wrapped = text === '' ? [''] : wrapText(text, effectiveCols);
    for (const row of wrapped) {
      this.chunks.push(encodeText(row, this.encoding), Buffer.from([LF]));
      if (align === 'center') this.previewLines.push(centerText(row, this.cols));
      else if (align === 'right') this.previewLines.push(row.padStart(this.cols));
      else this.previewLines.push(row);
    }

    if (size !== 'normal') this.chunks.push(CMD_SIZE_NORMAL);
    if (bold) this.chunks.push(CMD_BOLD_OFF);
    if (align !== 'left') this.setAlign('left');
  }

  rawTwoCol(left: string, right: string, bold = false) {
    this.setAlign('left');
    if (bold) this.chunks.push(CMD_BOLD_ON);
    const lines = twoColumnLine(left, right, this.cols);
    for (const l of lines) {
      this.chunks.push(encodeText(l, this.encoding), Buffer.from([LF]));
      this.previewLines.push(l);
    }
    if (bold) this.chunks.push(CMD_BOLD_OFF);
  }

  divider(char: '-' | '=' | '*' = '-') {
    this.setAlign('left');
    const rule = char.repeat(this.cols);
    this.chunks.push(encodeText(rule, this.encoding), Buffer.from([LF]));
    this.previewLines.push(rule);
  }

  feed(lines = 1) {
    const safe = Math.max(0, Math.min(10, Math.round(lines)));
    if (safe === 0) return;
    this.chunks.push(Buffer.from([ESC, 0x64, safe]));
    for (let i = 0; i < safe; i++) {
      this.previewLines.push('');
    }
  }

  openDrawer() {
    this.chunks.push(CMD_OPEN_DRAWER);
  }

  cut() {
    this.feed(3);
    this.chunks.push(CMD_CUT_PARTIAL);
    this.previewLines.push(centerText('[ CORTE PARCIAL ]', this.cols));
  }

  build(): { binary: Buffer; text: string } {
    return {
      binary: Buffer.concat(this.chunks),
      text: this.previewLines.join('\n') + '\n',
    };
  }
}

export function compileTicket(input: PrintTicketInput): CompiledTicket {
  const widthMm: PaperWidthMm = input.paperWidthMm === 58 ? 58 : 80;
  const cols = getColumnsForWidth(widthMm);
  const encoding = input.encoding ?? 'cp860';
  const b = new TicketBuilder(cols, encoding);

  const restName = (input.restaurantName || 'PedeAí').trim();
  const printedAt = formatDateTimeBR(input.printedAt);
  const isKitchen = input.ticketType === 'kitchen';
  const isReprint = input.ticketType === 'reprint' || Boolean(input.isReprint);
  const isPaymentReceipt = input.ticketType === 'payment_receipt';
  const items = Array.isArray(input.items) ? input.items : [];

  // Faixa de reimpressão quando aplicável
  if (isReprint) {
    b.divider('*');
    b.line('*** REIMPRESSÃO ***', { align: 'center', bold: true, size: 'double_h' });
    if (input.reprintReason) {
      b.line(`Motivo: ${input.reprintReason}`, { align: 'center' });
    }
    b.divider('*');
  }

  // Cabeçalho do estabelecimento
  b.line(restName.toUpperCase(), { align: 'center', bold: true, size: 'double_h' });
  if (input.restaurantCnpj && !isKitchen) {
    b.line(`CNPJ: ${input.restaurantCnpj}`, { align: 'center' });
  }
  if (input.restaurantPhone && !isKitchen) {
    b.line(`Tel: ${input.restaurantPhone}`, { align: 'center' });
  }
  b.divider('=');

  // Tipo de comanda
  b.line(ticketTitle(input.ticketType), { align: 'center', bold: true });
  if (input.ticketType === 'test') {
    b.divider('=');
    b.line(`Bobina: ${widthMm}mm (${cols} colunas)`, { bold: true });
    b.line(`Impressora: ${input.printerName || 'Padrão'}`);
    b.line(`Data/Hora: ${printedAt}`);
    b.line(`Codificação: ${encoding.toUpperCase()}`);
    b.divider('-');
    const ruler = '1234567890'.repeat(Math.ceil(cols / 10)).slice(0, cols);
    b.line(ruler);
    b.line('Acentos: áàãâéêíóôõúç ÁÀÃÂÉÊÍÓÔÕÚÇ');
    b.line('Alinhamento esquerda');
    b.line('Alinhamento centro', { align: 'center' });
    b.line('Alinhamento direita', { align: 'right' });
    b.line('Texto em NEGRITO', { bold: true });
    b.line('PEDIDO #000', { align: 'center', bold: true, size: 'double_wh' });
    b.divider('=');
    b.line(input.nonFiscalNotice || 'TESTE — NÃO É DOCUMENTO FISCAL', {
      align: 'center',
      bold: true,
    });
    b.line('PedeAí Print Bridge OK', { align: 'center' });
    if (input.autoCut !== false) b.cut();
    else b.feed(3);
    const built = b.build();
    return { ...built, widthMm, columns: cols, ticketType: input.ticketType };
  }

  // Número do pedido / mesa
  const orderText =
    input.orderNumber !== undefined && input.orderNumber !== null
      ? `PEDIDO #${input.orderNumber}`
      : 'SEM NÚMERO';
  b.line(orderText, { align: 'center', bold: true, size: 'double_wh' });

  if (input.tableNumber !== undefined && input.tableNumber !== null && String(input.tableNumber).trim()) {
    b.line(`MESA: ${input.tableNumber}`, { align: 'center', bold: true, size: 'double_h' });
  }

  b.divider('-');

  // Metadados operacionais
  b.rawTwoCol(`Tipo: ${fulfillmentLabel(input.fulfillmentType)}`, printedAt.slice(0, 16));
  if (input.sector) {
    b.line(`Setor: ${input.sector.toUpperCase()}`, { bold: isKitchen });
  }
  if (input.channel) {
    b.line(`Canal: ${input.channel}`);
  }
  if (input.operatorName) {
    b.line(`Operador: ${input.operatorName}`);
  }
  if (input.customerName) {
    b.line(`Cliente: ${input.customerName}`, { bold: true });
  }
  if (!isKitchen && input.customerPhone) {
    b.line(`Fone: ${input.customerPhone}`);
  }
  if (!isKitchen && (input.deliveryAddress || input.neighborhood)) {
    if (input.deliveryAddress) {
      b.line(`End.: ${input.deliveryAddress}`);
    }
    if (input.neighborhood) {
      b.line(`Bairro: ${input.neighborhood}`);
    }
  }

  b.divider('=');

  // Itens
  if (isKitchen) {
    b.line('QTD  ITEM', { bold: true });
  } else {
    b.rawTwoCol('QTD  ITEM', 'TOTAL', true);
  }
  b.divider('-');

  if (items.length === 0) {
    b.line('(Sem itens listados)', { align: 'center' });
  }

  for (const item of items) {
    const qty = `${item.quantity}x`;
    const itemLine = `${qty} ${item.name}`;

    if (isKitchen) {
      b.line(itemLine, { bold: true, size: 'double_h' });
    } else {
      const priceCents =
        item.lineTotalCents !== undefined
          ? item.lineTotalCents
          : (item.unitPriceCents ?? 0) * (item.quantity || 1);
      b.rawTwoCol(itemLine, formatCentsBRL(priceCents), true);
    }

    if (Array.isArray(item.modifiers)) {
      for (const mod of item.modifiers) {
        if (!isKitchen && mod.priceCents && mod.priceCents > 0) {
          b.rawTwoCol(`  + ${mod.name}`, formatCentsBRL(mod.priceCents));
        } else {
          b.line(`  + ${mod.name}`);
        }
      }
    }

    if (item.notes && item.notes.trim()) {
      b.line(`  OBS: ${item.notes.trim()}`, { bold: isKitchen });
    }
  }

  // Observações gerais do pedido
  if (input.notes && input.notes.trim()) {
    b.divider('-');
    b.line(`OBS. PEDIDO: ${input.notes.trim()}`, { bold: true });
  }

  // Totais financeiros (omitidos na cozinha)
  if (!isKitchen) {
    b.divider('-');
    if (input.subtotalCents !== undefined) {
      b.rawTwoCol('Subtotal', formatCentsBRL(input.subtotalCents));
    }
    if (input.deliveryFeeCents && input.deliveryFeeCents > 0) {
      b.rawTwoCol('Taxa de entrega', formatCentsBRL(input.deliveryFeeCents));
    }
    if (input.packagingFeeCents && input.packagingFeeCents > 0) {
      b.rawTwoCol('Embalagem', formatCentsBRL(input.packagingFeeCents));
    }
    if (input.serviceFeeCents && input.serviceFeeCents > 0) {
      b.rawTwoCol('Taxa de serviço', formatCentsBRL(input.serviceFeeCents));
    }
    if (input.discountCents && input.discountCents > 0) {
      b.rawTwoCol('Desconto', `-${formatCentsBRL(input.discountCents)}`);
    }
    if (input.totalCents !== undefined) {
      b.divider('=');
      b.rawTwoCol('TOTAL', formatCentsBRL(input.totalCents), true);
    }

    if (input.paymentMethod) {
      b.line(`Pagamento: ${paymentLabel(input.paymentMethod)}`, { bold: isPaymentReceipt });
    }
    if (input.paidAmountCents !== undefined && input.paidAmountCents > 0) {
      b.rawTwoCol('Valor pago', formatCentsBRL(input.paidAmountCents));
    }
    if (input.changeCents !== undefined && input.changeCents > 0) {
      b.rawTwoCol('Troco', formatCentsBRL(input.changeCents));
    }
  }

  b.divider('=');

  // Rodapé com aviso não fiscal obrigatório em recibos e conferências
  const defaultNotice = isPaymentReceipt
    ? 'CONFERÊNCIA — NÃO É DOCUMENTO FISCAL'
    : input.nonFiscalNotice || 'CONFERÊNCIA — NÃO É DOCUMENTO FISCAL';

  if (isPaymentReceipt) {
    b.line('CONFERÊNCIA — NÃO É DOCUMENTO FISCAL', { align: 'center', bold: true });
    b.line('Obrigado pela preferência!', { align: 'center' });
  } else if (isKitchen) {
    b.line(`Impresso às ${printedAt.slice(11, 19)}`, { align: 'center' });
  } else {
    b.line(defaultNotice, { align: 'center', bold: true });
  }

  if (isReprint) {
    b.line(`REIMPRESSO EM ${printedAt}`, { align: 'center', bold: true });
  }

  b.line('PedeAí Print Bridge', { align: 'center' });

  if (input.openDrawer && isPaymentReceipt) {
    b.openDrawer();
  }

  if (input.autoCut !== false) {
    b.cut();
  } else {
    b.feed(3);
  }

  const built = b.build();
  return {
    binary: built.binary,
    text: built.text,
    widthMm,
    columns: cols,
    ticketType: input.ticketType,
  };
}
