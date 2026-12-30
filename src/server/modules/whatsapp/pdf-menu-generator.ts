import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { DbClient } from '../../db/index.js';
import { formatBRL } from '../../../shared/utils.js';
import { loadRestaurantKnowledge } from './engine/restaurant-knowledge.js';
import type { ProductRecord, RestaurantKnowledge } from './engine/types.js';

export interface GeneratedMenuPdf {
  buffer: Buffer;
  filename: string;
  filePath: string;
  hash: string;
  regenerated: boolean;
}

const COLORS = {
  bordo: '#702C3B',
  canvas: '#F7F5F2',
  surface: '#FFFFFF',
  ink: '#252525',
  muted: '#6B6B6B',
  border: '#E5E3DF',
};

function renderMenuPdfBuffer(knowledge: RestaurantKnowledge): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      info: {
        Title: `Cardápio — ${knowledge.name}`,
        Author: knowledge.name,
        Subject: 'Cardápio Oficial PedeAí',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 80;

    // Cabeçalho Bordô sólido (sem gradientes, seguindo Design System PedeAí)
    doc.rect(0, 0, pageWidth, 108).fill(COLORS.bordo);

    let titleX = 40;
    // Tentar carregar logo local do restaurante se existir
    if (knowledge.logoUrl && knowledge.logoUrl.startsWith('/uploads/')) {
      const localLogo = path.resolve(
        process.env.UPLOAD_DIR || (process.env.VERCEL ? '/tmp/pedeai-uploads' : './data/uploads'),
        knowledge.logoUrl.replace(/^\/uploads\//, '')
      );
      if (fs.existsSync(localLogo)) {
        try {
          doc.image(localLogo, 40, 24, { fit: [60, 60] });
          titleX = 112;
        } catch {
          // Ignorar formatos de imagem não suportados pelo PDFKit
        }
      }
    }

    doc
      .fillColor(COLORS.surface)
      .font('Helvetica-Bold')
      .fontSize(22)
      .text(knowledge.name, titleX, 28, { width: pageWidth - titleX - 40 });

    const subtitleParts: string[] = [knowledge.establishmentType || 'Cardápio Oficial'];
    if (knowledge.phone) subtitleParts.push(knowledge.phone);
    if (knowledge.addressLine) {
      subtitleParts.push(
        `${knowledge.addressLine}${knowledge.neighborhood ? ` — ${knowledge.neighborhood}` : ''}`
      );
    }

    doc
      .fillColor('#F3E8EA')
      .font('Helvetica')
      .fontSize(10)
      .text(subtitleParts.join('  •  '), titleX, 58, { width: pageWidth - titleX - 40 });

    doc
      .fillColor('#E8D4D8')
      .fontSize(8.5)
      .text(
        `Cardápio atualizado em ${new Date().toLocaleDateString('pt-BR')} — PedeAí`,
        titleX,
        82
      );

    doc.y = 128;

    // Agrupar produtos ativos por categoria
    const byCategory = new Map<string, { name: string; description: string | null; items: ProductRecord[] }>();
    for (const cat of knowledge.categories) {
      byCategory.set(cat.id, { name: cat.name, description: cat.description, items: [] });
    }
    const uncategorized: ProductRecord[] = [];

    for (const prod of knowledge.activeProducts) {
      if (prod.categoryId && byCategory.has(prod.categoryId)) {
        byCategory.get(prod.categoryId)!.items.push(prod);
      } else {
        uncategorized.push(prod);
      }
    }

    const sections = Array.from(byCategory.values()).filter((s) => s.items.length > 0);
    if (uncategorized.length > 0) {
      sections.push({ name: 'Cardápio', description: null, items: uncategorized });
    }

    if (sections.length === 0) {
      doc
        .fillColor(COLORS.muted)
        .font('Helvetica')
        .fontSize(12)
        .text('Nenhum produto ativo cadastrado no momento.', 40, doc.y);
    }

    for (const section of sections) {
      if (doc.y > doc.page.height - 130) {
        doc.addPage();
        doc.y = 44;
      }

      // Título da categoria com faixa off-white discreta
      const catY = doc.y;
      doc.rect(40, catY, contentWidth, 24).fill(COLORS.canvas);
      doc.rect(40, catY, 4, 24).fill(COLORS.bordo);
      doc
        .fillColor(COLORS.bordo)
        .font('Helvetica-Bold')
        .fontSize(12)
        .text(section.name.toUpperCase(), 52, catY + 6, { width: contentWidth - 20 });

      doc.y = catY + 32;

      for (const item of section.items) {
        if (doc.y > doc.page.height - 95) {
          doc.addPage();
          doc.y = 44;
        }

        const itemY = doc.y;
        const nameLabel = item.isCombo ? `${item.name} [COMBO]` : item.name;
        const priceLabel = formatBRL(item.priceCents);

        doc
          .fillColor(COLORS.ink)
          .font('Helvetica-Bold')
          .fontSize(11)
          .text(nameLabel, 40, itemY, { width: contentWidth - 95, continued: false });

        doc
          .fillColor(COLORS.bordo)
          .font('Helvetica-Bold')
          .fontSize(11)
          .text(priceLabel, pageWidth - 130, itemY, { width: 90, align: 'right' });

        doc.y = Math.max(doc.y, itemY + 15);

        if (item.description) {
          doc
            .fillColor(COLORS.muted)
            .font('Helvetica')
            .fontSize(9.5)
            .text(item.description, 40, doc.y, { width: contentWidth - 95 });
        }

        if (item.variants.length > 0) {
          const varStr = item.variants
            .map((v) => `${v.name}: ${formatBRL(v.priceCents)}`)
            .join('  |  ');
          doc
            .fillColor(COLORS.ink)
            .font('Helvetica')
            .fontSize(8.5)
            .text(`Opções: ${varStr}`, 40, doc.y + 2, { width: contentWidth });
        }

        if (item.modifiers.length > 0) {
          const modStr = item.modifiers
            .slice(0, 6)
            .map((m) => `${m.name}${m.priceCents > 0 ? ` (+${formatBRL(m.priceCents)})` : ''}`)
            .join(', ');
          doc
            .fillColor(COLORS.muted)
            .font('Helvetica')
            .fontSize(8.5)
            .text(`Adicionais: ${modStr}`, 40, doc.y + 2, { width: contentWidth });
        }

        // Divisória hairline 1px
        const sepY = doc.y + 7;
        doc
          .moveTo(40, sepY)
          .lineTo(pageWidth - 40, sepY)
          .lineWidth(0.5)
          .strokeColor(COLORS.border)
          .stroke();

        doc.y = sepY + 8;
      }

      doc.y += 6;
    }

    // Rodapé informativo
    if (doc.y > doc.page.height - 70) {
      doc.addPage();
    }
    doc
      .fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(8.5)
      .text(
        `Faça seu pedido diretamente por este WhatsApp! Preços e disponibilidade sujeitos à atualização em tempo real.`,
        40,
        doc.page.height - 45,
        { width: contentWidth, align: 'center' }
      );

    doc.end();
  });
}

export async function getOrGenerateMenuPdf(
  tx: DbClient,
  tenantId: string,
  forceRegenerate = false
): Promise<GeneratedMenuPdf> {
  const knowledge = await loadRestaurantKnowledge(tx, tenantId);
  if (!knowledge) {
    throw new Error('Restaurante não encontrado para geração do cardápio em PDF.');
  }

  const filename = `cardapio-${knowledge.slug}.pdf`;

  // Prioridade 1: se o restaurante importou um PDF oficial de cardápio no sistema, enviar EXATAMENTE esse PDF!
  const importedPdf = (
    await tx.query<{ id: string; original_name: string; data_base64: string }>(
      `SELECT fa.id, fa.original_name, fa.data_base64
         FROM public.import_jobs ij
         JOIN public.file_assets fa ON fa.id = ij.file_asset_id
        WHERE ij.tenant_id = $1
          AND fa.mime_type = 'application/pdf'
          AND fa.data_base64 IS NOT NULL
        ORDER BY ij.created_at DESC
        LIMIT 1`,
      [tenantId]
    )
  ).rows[0];

  if (importedPdf?.data_base64) {
    return {
      buffer: Buffer.from(importedPdf.data_base64, 'base64'),
      filename: importedPdf.original_name || filename,
      filePath: `db://file_assets/${importedPdf.id}`,
      hash: importedPdf.id,
      regenerated: false,
    };
  }

  const uploadBase = path.resolve(
    process.env.UPLOAD_DIR ||
      (process.env.VERCEL || process.env.WHATSAPP_RUNTIME_MODE === 'daemon'
        ? path.join(os.tmpdir(), 'pedeai-uploads')
        : './data/uploads')
  );
  const menuDir = path.join(uploadBase, 'menus', tenantId);
  let canWriteDisk = true;
  try {
    fs.mkdirSync(menuDir, { recursive: true });
  } catch {
    canWriteDisk = false;
  }

  const targetPath = path.join(menuDir, `cardapio-${knowledge.menuHash}.pdf`);

  // Verificar cache válido pelo hash do cardápio
  if (
    canWriteDisk &&
    !forceRegenerate &&
    knowledge.settings.menuPdfHash === knowledge.menuHash &&
    knowledge.settings.menuPdfPath &&
    fs.existsSync(knowledge.settings.menuPdfPath)
  ) {
    return {
      buffer: fs.readFileSync(knowledge.settings.menuPdfPath),
      filename,
      filePath: knowledge.settings.menuPdfPath,
      hash: knowledge.menuHash,
      regenerated: false,
    };
  }

  const buffer = await renderMenuPdfBuffer(knowledge);
  if (canWriteDisk) {
    try {
      fs.writeFileSync(targetPath, buffer);
    } catch {
      canWriteDisk = false;
    }
  }

  await tx.query(
    `INSERT INTO public.chatbot_settings (tenant_id, menu_pdf_hash, menu_pdf_path, menu_pdf_version, menu_pdf_generated_at)
     VALUES ($1, $2, $3, 1, now())
     ON CONFLICT (tenant_id) DO UPDATE
       SET menu_pdf_hash = EXCLUDED.menu_pdf_hash,
           menu_pdf_path = EXCLUDED.menu_pdf_path,
           menu_pdf_version = public.chatbot_settings.menu_pdf_version + 1,
           menu_pdf_generated_at = now(),
           updated_at = now()`,
    [tenantId, knowledge.menuHash, targetPath]
  );

  return {
    buffer,
    filename,
    filePath: targetPath,
    hash: knowledge.menuHash,
    regenerated: true,
  };
}
