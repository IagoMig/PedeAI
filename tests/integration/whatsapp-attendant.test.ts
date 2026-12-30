import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PedeAiDatabase } from '../../src/server/db/index.js';
import { provisionRestaurantDefaults } from '../../src/server/modules/auth/routes.js';
import { hashPassword } from '../../src/server/lib/security.js';
import { runConversationEngine } from '../../src/server/modules/whatsapp/engine/conversation-engine.js';
import { MessageDebouncer } from '../../src/server/modules/whatsapp/engine/message-debouncer.js';
import { setConversationMode } from '../../src/server/modules/whatsapp/engine/human-handoff.js';
import { getOrGenerateMenuPdf } from '../../src/server/modules/whatsapp/pdf-menu-generator.js';
import { enqueueOrderStatusNotification } from '../../src/server/modules/whatsapp/message-queue.js';

describe('PedeAí Atendente Inteligente de WhatsApp — Cenários Obrigatórios A–P', () => {
  const testDb = new PedeAiDatabase({ pgliteDataDir: 'memory://' });

  let userAId = '';
  let userBId = '';
  let tenantAId = '';
  let tenantBId = '';

  let xBaconId = '';
  let xBaconEspecialId = '';
  let xBaconDuploId = '';
  let batataId = '';
  let cocaZeroId = '';
  let soldOutShakeId = '';

  async function createConv(phone: string, name = 'Cliente Teste'): Promise<string> {
    return testDb.withSystemTx(async (tx) => {
      const r = await tx.query<{ id: string }>(
        `INSERT INTO public.conversations (tenant_id, customer_phone, customer_name, channel, mode, status)
         VALUES ($1, $2, $3, 'whatsapp', 'bot', 'open')
         ON CONFLICT (tenant_id, customer_phone, channel) DO UPDATE SET last_message_at = now()
         RETURNING id`,
        [tenantAId, phone, name]
      );
      return r.rows[0].id;
    });
  }

  beforeAll(async () => {
    await testDb.init();
    await testDb.withSystemTx(async (tx) => {
      userAId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.users (email, password_hash, full_name) VALUES ('wa-a@pedeai.test', $1, 'Dono A') RETURNING id`,
          [hashPassword('StrongPass123')]
        )
      ).rows[0].id;
      userBId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.users (email, password_hash, full_name) VALUES ('wa-b@pedeai.test', $1, 'Dono B') RETURNING id`,
          [hashPassword('StrongPass123')]
        )
      ).rows[0].id;

      const orgA = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.organizations (name, owner_user_id) VALUES ('Burger House A', $1) RETURNING id`,
          [userAId]
        )
      ).rows[0].id;
      const orgB = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.organizations (name, owner_user_id) VALUES ('Pizzaria B', $1) RETURNING id`,
          [userBId]
        )
      ).rows[0].id;

      tenantAId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.restaurants (organization_id, slug, name, prep_time_minutes, packaging_fee_cents)
           VALUES ($1, 'burger-house-a', 'Burger House A', 30, 0) RETURNING id`,
          [orgA]
        )
      ).rows[0].id;
      tenantBId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.restaurants (organization_id, slug, name)
           VALUES ($1, 'pizzaria-b', 'Pizzaria B') RETURNING id`,
          [orgB]
        )
      ).rows[0].id;

      await provisionRestaurantDefaults(tx, tenantAId, userAId, 'Burger House A');
      await provisionRestaurantDefaults(tx, tenantBId, userBId, 'Pizzaria B');

      const menuId = (
        await tx.query<{ id: string }>(
          `SELECT id FROM public.menus WHERE tenant_id = $1 LIMIT 1`,
          [tenantAId]
        )
      ).rows[0].id;

      const catBurgers = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.menu_categories (tenant_id, menu_id, name, sort_order) VALUES ($1, $2, 'Hambúrgueres', 1) RETURNING id`,
          [tenantAId, menuId]
        )
      ).rows[0].id;
      const catSides = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.menu_categories (tenant_id, menu_id, name, sort_order) VALUES ($1, $2, 'Acompanhamentos', 2) RETURNING id`,
          [tenantAId, menuId]
        )
      ).rows[0].id;
      const catDrinks = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.menu_categories (tenant_id, menu_id, name, sort_order) VALUES ($1, $2, 'Bebidas', 3) RETURNING id`,
          [tenantAId, menuId]
        )
      ).rows[0].id;

      xBaconId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, description, price_cents, is_featured)
           VALUES ($1, $2, 'X-Bacon', 'Pão brioche, blend 180g, queijo e bacon crocante', 2500, true) RETURNING id`,
          [tenantAId, catBurgers]
        )
      ).rows[0].id;

      xBaconEspecialId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, description, price_cents)
           VALUES ($1, $2, 'X-Bacon Especial', 'Com cheddar cremoso e cebola caramelizada', 3200) RETURNING id`,
          [tenantAId, catBurgers]
        )
      ).rows[0].id;

      xBaconDuploId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, description, price_cents)
           VALUES ($1, $2, 'X-Bacon Duplo', 'Dois hambúrgueres 180g e bacon em dobro', 3800) RETURNING id`,
          [tenantAId, catBurgers]
        )
      ).rows[0].id;

      batataId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, description, price_cents)
           VALUES ($1, $2, 'Batata Frita', 'Batata crocante', 1200) RETURNING id`,
          [tenantAId, catSides]
        )
      ).rows[0].id;

      await tx.query(
        `INSERT INTO public.product_variants (tenant_id, product_id, name, price_cents, is_default, sort_order)
         VALUES ($1, $2, 'Média', 1200, true, 1), ($1, $2, 'Grande', 1800, false, 2)`,
        [tenantAId, batataId]
      );

      cocaZeroId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, description, price_cents)
           VALUES ($1, $2, 'Coca-Cola Zero', 'Lata 350ml', 700) RETURNING id`,
          [tenantAId, catDrinks]
        )
      ).rows[0].id;

      soldOutShakeId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, description, price_cents, availability_status)
           VALUES ($1, $2, 'Milkshake Morango', '400ml', 1600, 'sold_out') RETURNING id`,
          [tenantAId, catDrinks]
        )
      ).rows[0].id;

      // Adicional "Cheddar Extra" vinculado ao X-Bacon
      const modGroupId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.modifier_groups (tenant_id, name, is_required, min_select, max_select)
           VALUES ($1, 'Adicionais', false, 0, 3) RETURNING id`,
          [tenantAId]
        )
      ).rows[0].id;
      await tx.query(
        `INSERT INTO public.modifiers (tenant_id, group_id, name, price_cents)
         VALUES ($1, $2, 'Cheddar Extra', 400), ($1, $2, 'Bacon Extra', 500)`,
        [tenantAId, modGroupId]
      );
      await tx.query(
        `INSERT INTO public.product_modifier_groups (tenant_id, product_id, modifier_group_id)
         VALUES ($1, $2, $3)`,
        [tenantAId, xBaconId, modGroupId]
      );

      // Sinônimo dinâmico aprovado
      await tx.query(
        `INSERT INTO public.chatbot_synonyms (tenant_id, product_id, synonym, normalized_synonym, source, status)
         VALUES ($1, $2, 'lanche de bacon', 'lanche de bacon', 'merchant', 'approved')`,
        [tenantAId, xBaconId]
      );

      // Zona de entrega real
      await tx.query(
        `INSERT INTO public.delivery_zones (tenant_id, municipality, state, neighborhood, fee_cents, min_order_cents, estimated_minutes)
         VALUES ($1, 'São Paulo', 'SP', 'Pinheiros', 600, 1500, 35)`,
        [tenantAId]
      );

      // Dados sensíveis do Tenant B para teste de isolamento
      await tx.query(
        `INSERT INTO public.chatbot_settings (tenant_id, bot_name, pix_instructions)
         VALUES ($1, 'Bot Secreto B', 'CHAVE-PIX-SECRETA-B')`,
        [tenantBId]
      );
      await tx.query(
        `INSERT INTO public.whatsapp_auth_state (tenant_id, key_id, data_json)
         VALUES ($1, 'creds', '{"secret":"tenant-b-cred"}'::jsonb)`,
        [tenantBId]
      );
    });
  });

  afterAll(async () => {
    await testDb.close();
  });

  it('Cenário A — Pedido simples ("Quero um x-bacon.") oferece bebida/mais itens e avança quando cliente diz "só isso"', async () => {
    const convId = await createConv('11910000001');
    const res = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000001',
        customerName: 'Cliente A',
        messageText: 'Quero um x-bacon.',
        channel: 'whatsapp',
      })
    );
    expect(res.replies[0]).toMatch(/X-Bacon/i);
    expect(res.replies[0]).toMatch(/adicional/i);
    expect(res.replies[0]).toMatch(/Cheddar Extra/i);
    expect(res.stateAfter).toBe('BUILDING_CART');

    // Cliente salvo automaticamente no CRM
    const cust = await testDb.withSystemTx(async (tx) =>
      (await tx.query<{ name: string; tags: string[] }>('SELECT name, tags FROM public.customers WHERE tenant_id = $1 AND phone = $2', [tenantAId, '11910000001'])).rows[0]
    );
    expect(cust).toBeTruthy();
    expect(cust.tags).toContain('whatsapp');

    const next = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000001',
        customerName: 'Cliente A',
        messageText: 'só isso',
        channel: 'whatsapp',
      })
    );
    expect(next.stateAfter).toBe('SELECTING_DELIVERY');
  });

  it('Cenário B — Pedido com vários itens e tamanho ("Me manda dois x-bacon, uma batata grande e uma coca zero.")', async () => {
    const convId = await createConv('11910000002');
    const res = await testDb.withSystemTx(async (tx) => {
      const out = await runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000002',
        customerName: 'Cliente B',
        messageText: 'Me manda dois x-bacon, uma batata grande e uma coca zero.',
        channel: 'whatsapp',
      });
      const sess = (
        await tx.query<{ draft_cart: { items: Array<{ productName: string; quantity: number; variantName?: string }> } }>(
          'SELECT draft_cart FROM public.bot_sessions WHERE conversation_id = $1',
          [convId]
        )
      ).rows[0];
      return { out, items: sess.draft_cart.items };
    });

    expect(res.items).toHaveLength(3);
    expect(res.items.find((i) => i.productName === 'X-Bacon')?.quantity).toBe(2);
    expect(res.items.find((i) => i.productName === 'Batata Frita')?.variantName).toBe('Grande');
    expect(res.items.find((i) => i.productName === 'Coca-Cola Zero')?.quantity).toBe(1);
  });

  it('Cenário C — Erro de digitação ("quero 2 xbacon e uma cocazero")', async () => {
    const convId = await createConv('11910000003');
    const items = await testDb.withSystemTx(async (tx) => {
      await runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000003',
        customerName: 'Cliente C',
        messageText: 'quero 2 xbacon e uma cocazero',
        channel: 'whatsapp',
      });
      const sess = (
        await tx.query<{ draft_cart: { items: Array<{ productName: string; quantity: number }> } }>(
          'SELECT draft_cart FROM public.bot_sessions WHERE conversation_id = $1',
          [convId]
        )
      ).rows[0];
      return sess.draft_cart.items;
    });

    expect(items.find((i) => i.productName === 'X-Bacon')?.quantity).toBe(2);
    expect(items.find((i) => i.productName === 'Coca-Cola Zero')?.quantity).toBe(1);
  });

  it('Cenário D — Ambiguidade ("Quero um bacon." -> pergunta opções -> "o duplo" resolve)', async () => {
    const convId = await createConv('11910000004');
    const step1 = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000004',
        customerName: 'Cliente D',
        messageText: 'Quero um bacon.',
        channel: 'whatsapp',
      })
    );
    expect(step1.stateAfter).toBe('CLARIFYING_PRODUCT');
    expect(step1.replies[0]).toMatch(/X-Bacon/i);
    expect(step1.replies[0]).toMatch(/Duplo/i);

    const step2 = await testDb.withSystemTx(async (tx) => {
      const out = await runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000004',
        customerName: 'Cliente D',
        messageText: 'o duplo',
        channel: 'whatsapp',
      });
      const sess = (
        await tx.query<{ draft_cart: { items: Array<{ productId: string; productName: string }> } }>(
          'SELECT draft_cart FROM public.bot_sessions WHERE conversation_id = $1',
          [convId]
        )
      ).rows[0];
      return { out, items: sess.draft_cart.items };
    });

    expect(step2.items).toHaveLength(1);
    expect(step2.items[0].productId).toBe(xBaconDuploId);
  });

  it('Cenário E — Modificação ("Sem cebola e com cheddar extra.") atualiza carrinho e soma valor real do adicional', async () => {
    const convId = await createConv('11910000005');
    await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000005',
        customerName: 'Cliente E',
        messageText: 'Quero um x-bacon',
        channel: 'whatsapp',
      })
    );

    const modStep = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000005',
        customerName: 'Cliente E',
        messageText: 'Sem cebola e com cheddar extra.',
        channel: 'whatsapp',
      })
    );
    expect(modStep.replies[0]).toMatch(/sem cebola/i);
    expect(modStep.replies[0]).toMatch(/Cheddar Extra/i);

    // Fechar com retirada + pix para conferir o valor calculado no backend (25,00 + 4,00 = 29,00)
    const summaryStep = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000005',
        customerName: 'Cliente E',
        messageText: 'retirada e pago no pix',
        channel: 'whatsapp',
      })
    );
    expect(summaryStep.stateAfter).toBe('WAITING_CONFIRMATION');
    expect(summaryStep.replies[0]).toMatch(/29,00/);
  });

  it('Cenário F — Alteração de pedido ("Na verdade, tira a batata.") remove item e recalcula', async () => {
    const convId = await createConv('11910000006');
    await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000006',
        customerName: 'Cliente F',
        messageText: 'Quero um x-bacon e uma batata frita',
        channel: 'whatsapp',
      })
    );

    const removed = await testDb.withSystemTx(async (tx) => {
      const out = await runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000006',
        customerName: 'Cliente F',
        messageText: 'Na verdade, tira a batata.',
        channel: 'whatsapp',
      });
      const sess = (
        await tx.query<{ draft_cart: { items: Array<{ productName: string }> } }>(
          'SELECT draft_cart FROM public.bot_sessions WHERE conversation_id = $1',
          [convId]
        )
      ).rows[0];
      return { out, items: sess.draft_cart.items };
    });

    expect(removed.out.replies[0]).toMatch(/removi \*Batata Frita\*/i);
    expect(removed.items).toHaveLength(1);
    expect(removed.items[0].productName).toBe('X-Bacon');
  });

  it('Cenários G, H, I e J — Entrega, Pagamento em Dinheiro com Troco, Confirmação Ambígua e Confirmação Real Idempotente', async () => {
    const convId = await createConv('11910000007', 'Maria Entrega');

    await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000007',
        customerName: 'Maria Entrega',
        messageText: 'Quero um x-bacon',
        channel: 'whatsapp',
      })
    );

    // G — Entrega
    const delivStep = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000007',
        customerName: 'Maria Entrega',
        messageText: 'Entrega na Rua das Flores, 123, Pinheiros',
        channel: 'whatsapp',
      })
    );
    expect(delivStep.stateAfter).toBe('SELECTING_PAYMENT');
    expect(delivStep.replies[0]).toMatch(/6,00/);

    // H — Dinheiro -> pergunta troco
    const payStep = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000007',
        customerName: 'Maria Entrega',
        messageText: 'Dinheiro',
        channel: 'whatsapp',
      })
    );
    expect(payStep.stateAfter).toBe('COLLECTING_CHANGE');
    expect(payStep.replies[0]).toMatch(/troco/i);

    const changeStep = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000007',
        customerName: 'Maria Entrega',
        messageText: 'Troco para 50',
        channel: 'whatsapp',
      })
    );
    expect(changeStep.stateAfter).toBe('WAITING_CONFIRMATION');
    expect(changeStep.replies[0]).toMatch(/31,00/); // 25,00 + 6,00
    expect(changeStep.replies[0]).toMatch(/50,00/);

    // J — Confirmação ambígua NÃO cria pedido
    const ambigStep = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000007',
        customerName: 'Maria Entrega',
        messageText: 'hmm deixa eu pensar um segundo',
        channel: 'whatsapp',
      })
    );
    expect(ambigStep.orderCreatedId).toBeUndefined();
    expect(ambigStep.stateAfter).toBe('WAITING_CONFIRMATION');

    // I — Confirmação explícita cria apenas 1 pedido + KDS + notificação
    const confirmStep = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000007',
        customerName: 'Maria Entrega',
        messageText: 'Pode confirmar',
        channel: 'whatsapp',
        externalMessageId: 'wamid-confirm-001',
      })
    );
    expect(confirmStep.orderCreatedId).toBeTruthy();

    // Retry duplicado da mesma mensagem WhatsApp não cria segundo pedido
    const dupRetry = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000007',
        customerName: 'Maria Entrega',
        messageText: 'Pode confirmar',
        channel: 'whatsapp',
        externalMessageId: 'wamid-confirm-001',
      })
    );
    expect(dupRetry.deduplicated).toBe(true);
    expect(dupRetry.orderCreatedId).toBeUndefined();

    // Verificar que pedido aparece no OMS + KDS + fila de status funciona
    await testDb.withSystemTx(async (tx) => {
      const kds = await tx.query('SELECT id FROM public.kitchen_tickets WHERE order_id = $1', [
        confirmStep.orderCreatedId,
      ]);
      expect(kds.rows.length).toBeGreaterThanOrEqual(1);

      const enqueued = await enqueueOrderStatusNotification(tx, {
        tenantId: tenantAId,
        orderId: confirmStep.orderCreatedId!,
        orderNumber: confirmStep.orderNumber!,
        status: 'preparing',
        customerPhone: '11910000007',
        fulfillmentType: 'delivery',
      });
      expect(enqueued).toBe(true);
    });
  });

  it('Cenário K — Atendimento humano pausa o chatbot; devolver reativa', async () => {
    const convId = await createConv('11910000008');
    await testDb.withSystemTx((tx) =>
      setConversationMode(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        mode: 'human',
        userId: userAId,
      })
    );

    const muted = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000008',
        customerName: 'Cliente K',
        messageText: 'Oi, tem alguém aí?',
        channel: 'whatsapp',
      })
    );
    expect(muted.replies).toHaveLength(0);

    await testDb.withSystemTx((tx) =>
      setConversationMode(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        mode: 'bot',
        userId: userAId,
      })
    );

    const resumed = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000008',
        customerName: 'Cliente K',
        messageText: 'Quero um x-bacon',
        channel: 'whatsapp',
      })
    );
    expect(resumed.replies.length).toBeGreaterThan(0);
  });

  it('Cenário L — Reinicialização recupera estado e carrinho persistidos no banco', async () => {
    const convId = await createConv('11910000009');
    await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000009',
        customerName: 'Cliente L',
        messageText: 'Quero um x-bacon para retirada',
        channel: 'whatsapp',
      })
    );

    // Nova transação limpa (sem nenhum estado em RAM) continua direto do estado SELECTING_PAYMENT
    const afterRestart = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000009',
        customerName: 'Cliente L',
        messageText: 'Pix',
        channel: 'whatsapp',
      })
    );
    expect(afterRestart.stateBefore).toBe('SELECTING_PAYMENT');
    expect(afterRestart.stateAfter).toBe('WAITING_CONFIRMATION');
    expect(afterRestart.replies[0]).toMatch(/X-Bacon/i);
  });

  it('Cenário M — Isolamento rigoroso multi-tenant (FORCE RLS) nas novas tabelas do WhatsApp', async () => {
    const leakedSettings = await testDb.withTenantTx({ userId: userAId, tenantId: tenantAId }, async (tx) => {
      return (await tx.query('SELECT tenant_id, bot_name FROM public.chatbot_settings')).rows;
    });
    expect(leakedSettings.every((r) => r.tenant_id === tenantAId)).toBe(true);

    const leakedAuth = await testDb.withTenantTx({ userId: userAId, tenantId: tenantAId }, async (tx) => {
      return (await tx.query('SELECT tenant_id FROM public.whatsapp_auth_state')).rows;
    });
    expect(leakedAuth).toHaveLength(0);
  });

  it('Cenário N — Produto indisponível informa indisponibilidade e sugere alternativas reais', async () => {
    const convId = await createConv('11910000010');
    const res = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000010',
        customerName: 'Cliente N',
        messageText: 'Quero um milkshake morango',
        channel: 'whatsapp',
      })
    );
    expect(res.replies[0]).toMatch(/indisponível/i);
    expect(res.replies[0]).toMatch(/Coca-Cola Zero/i);
  });

  it('Cenário O + PDF — Atualização de preço reflete imediatamente no chatbot e invalida cache do PDF', async () => {
    const pdf1 = await testDb.withSystemTx((tx) => getOrGenerateMenuPdf(tx, tenantAId));
    expect(pdf1.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdf1.regenerated).toBe(true);

    // Segunda chamada sem alteração usa cache
    const pdfCached = await testDb.withSystemTx((tx) => getOrGenerateMenuPdf(tx, tenantAId));
    expect(pdfCached.regenerated).toBe(false);
    expect(pdfCached.hash).toBe(pdf1.hash);

    // Restaurante altera preço do X-Bacon de R$ 25,00 para R$ 29,50
    await testDb.withSystemTx(async (tx) => {
      await tx.query('UPDATE public.products SET price_cents = 2950 WHERE id = $1', [xBaconId]);
    });

    const convId = await createConv('11910000011');
    const res = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000011',
        customerName: 'Cliente O',
        messageText: 'Quero 1 x-bacon retirada pix',
        channel: 'whatsapp',
      })
    );
    expect(res.replies[0]).toMatch(/29,50/);

    // PDF deve regenerar automaticamente com novo hash
    const pdf2 = await testDb.withSystemTx((tx) => getOrGenerateMenuPdf(tx, tenantAId));
    expect(pdf2.regenerated).toBe(true);
    expect(pdf2.hash).not.toBe(pdf1.hash);
  });

  it('Cenário P — Mensagens consecutivas agrupadas pelo MessageDebouncer', async () => {
    const debouncer = new MessageDebouncer();
    const received: string[] = [];

    await new Promise<void>((resolve) => {
      const handler = async (combined: { text: string }) => {
        received.push(combined.text);
        resolve();
      };
      debouncer.enqueue({ tenantId: tenantAId, customerPhone: '11910000012', customerName: 'P', text: 'Quero um lanche' }, 40, handler);
      debouncer.enqueue({ tenantId: tenantAId, customerPhone: '11910000012', customerName: 'P', text: 'de bacon' }, 40, handler);
      debouncer.enqueue({ tenantId: tenantAId, customerPhone: '11910000012', customerName: 'P', text: 'e uma coca zero' }, 40, handler);
    });

    expect(received).toHaveLength(1);
    expect(received[0]).toBe('Quero um lanche de bacon e uma coca zero');

    // Motor interpreta a frase agrupada (usando sinônimo "lanche de bacon" + "coca zero")
    const convId = await createConv('11910000012');
    const items = await testDb.withSystemTx(async (tx) => {
      await runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000012',
        customerName: 'Cliente P',
        messageText: received[0],
        channel: 'whatsapp',
      });
      return (
        await tx.query<{ draft_cart: { items: Array<{ productId: string }> } }>(
          'SELECT draft_cart FROM public.bot_sessions WHERE conversation_id = $1',
          [convId]
        )
      ).rows[0].draft_cart.items;
    });

    expect(items.map((i) => i.productId)).toContain(xBaconId);
    expect(items.map((i) => i.productId)).toContain(cocaZeroId);
  });

  it('Solicitação de cardápio retorna anexo real de PDF', async () => {
    const convId = await createConv('11910000013');
    const res = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000013',
        customerName: 'Cliente PDF',
        messageText: 'Me manda o cardápio',
        channel: 'whatsapp',
      })
    );
    expect(res.stateAfter).toBe('MENU_SENT');
    expect(res.attachments).toHaveLength(1);
    expect(res.attachments[0].type).toBe('pdf_menu');
  });

  it('Novo pedido após finalizar o pedido anterior funciona normalmente (2 pedidos seguidos)', async () => {
    const convId = await createConv('11910000014', 'Cliente Recorrente');

    // Pedido 1
    await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000014',
        customerName: 'Cliente Recorrente',
        messageText: 'Quero um x-bacon, retirada, pix',
        channel: 'whatsapp',
      })
    );
    const order1 = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000014',
        customerName: 'Cliente Recorrente',
        messageText: 'confirmar',
        channel: 'whatsapp',
      })
    );
    expect(order1.stateAfter).toBe('ORDER_CONFIRMED');
    expect(order1.orderCreatedId).toBeTruthy();

    // Cliente volta logo em seguida e faz o Pedido 2
    const greet2 = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000014',
        customerName: 'Cliente Recorrente',
        messageText: 'Quero fazer outro pedido',
        channel: 'whatsapp',
      })
    );
    expect(greet2.replies.length).toBeGreaterThan(0);
    expect(greet2.stateAfter).toBe('GREETING');

    const add2 = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000014',
        customerName: 'Cliente Recorrente',
        messageText: 'manda uma coca zero, retirada e pix',
        channel: 'whatsapp',
      })
    );
    expect(add2.stateAfter).toBe('WAITING_CONFIRMATION');

    const order2 = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000014',
        customerName: 'Cliente Recorrente',
        messageText: 'sim',
        channel: 'whatsapp',
      })
    );
    expect(order2.stateAfter).toBe('ORDER_CONFIRMED');
    expect(order2.orderCreatedId).toBeTruthy();
    expect(order2.orderCreatedId).not.toBe(order1.orderCreatedId);
  });

  it('Horário de funcionamento configurável — bot bloqueia pedidos fora do horário e atende normalmente dentro do horário', async () => {
    const convId = await createConv('11910000015', 'Cliente Horário');

    // Configurar horário 18:00 às 23:30 todos os dias
    await testDb.withSystemTx((tx) =>
      tx.query(
        `UPDATE public.chatbot_settings
            SET service_hours = $2::jsonb,
                out_of_hours_message = 'Estamos fechados no momento!'
          WHERE tenant_id = $1`,
        [
          tenantAId,
          JSON.stringify({
            mon: { open: '18:00', close: '23:30', enabled: true },
            tue: { open: '18:00', close: '23:30', enabled: true },
            wed: { open: '18:00', close: '23:30', enabled: true },
            thu: { open: '18:00', close: '23:30', enabled: true },
            fri: { open: '18:00', close: '23:30', enabled: true },
            sat: { open: '18:00', close: '23:30', enabled: true },
            sun: { open: '18:00', close: '23:30', enabled: true },
          }),
        ]
      )
    );

    // 14:00 BRT (17:00 UTC) -> Fora do horário
    const closedRes = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000015',
        customerName: 'Cliente Horário',
        messageText: 'Quero um x-bacon',
        channel: 'whatsapp',
        now: new Date('2026-12-28T17:00:00Z'),
      })
    );
    expect(closedRes.replies[0]).toMatch(/fechados/i);
    expect(closedRes.replies[0]).toMatch(/18:00 às 23:30/);

    // 20:00 BRT (23:00 UTC) -> Dentro do horário
    const openRes = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: convId,
        customerPhone: '11910000015',
        customerName: 'Cliente Horário',
        messageText: 'Quero um x-bacon',
        channel: 'whatsapp',
        now: new Date('2026-12-28T23:00:00Z'),
      })
    );
    expect(openRes.replies[0]).toMatch(/X-Bacon/i);

    // Limpar service_hours após o teste
    await testDb.withSystemTx((tx) =>
      tx.query(`UPDATE public.chatbot_settings SET service_hours = NULL, out_of_hours_message = NULL WHERE tenant_id = $1`, [
        tenantAId,
      ])
    );
  });

  it('Categoria + Sabor ("batata de brocolis com bacon") e pedido de categoria ("batata recheada") sem confundir com Batata Frita', async () => {
    // Criar categoria "Batatas Recheadas" com sabor "Brócolis com Bacon e Alho Poró"
    const prodBrocolisId = await testDb.withSystemTx(async (tx) => {
      const menuId = (
        await tx.query<{ id: string }>(`SELECT id FROM public.menus WHERE tenant_id = $1 LIMIT 1`, [tenantAId])
      ).rows[0].id;
      const cat = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.menu_categories (tenant_id, menu_id, name, sort_order) VALUES ($1, $2, 'Batatas Recheadas', 10) RETURNING id`,
          [tenantAId, menuId]
        )
      ).rows[0].id;
      const p = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.products (tenant_id, category_id, name, price_cents, availability_status)
           VALUES ($1, $2, 'Brócolis com Bacon e Alho Poró', 3490, 'active') RETURNING id`,
          [tenantAId, cat]
        )
      ).rows[0].id;
      await tx.query(
        `INSERT INTO public.products (tenant_id, category_id, name, price_cents, availability_status)
         VALUES ($1, $2, 'Bacon', 3490, 'active')`,
        [tenantAId, cat]
      );
      return p;
    });

    // 1. "quero uma batata de brocolis com bacon" -> resolve exatamente para "Brócolis com Bacon e Alho Poró"
    const conv1 = await createConv('11910000016', 'Cliente Batata 1');
    const res1 = await testDb.withSystemTx(async (tx) => {
      const out = await runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: conv1,
        customerPhone: '11910000016',
        customerName: 'Cliente Batata 1',
        messageText: 'quero uma batata de brocolis com bacon',
        channel: 'whatsapp',
      });
      const sess = (
        await tx.query<{ draft_cart: { items: Array<{ productId: string; productName: string }> } }>(
          'SELECT draft_cart FROM public.bot_sessions WHERE conversation_id = $1',
          [conv1]
        )
      ).rows[0];
      return { out, items: sess.draft_cart.items };
    });

    expect(res1.items).toHaveLength(1);
    expect(res1.items[0].productId).toBe(prodBrocolisId);

    // 2. "quero uma batata recheada" -> NÃO confunde com Batata Frita; mostra os sabores de Batatas Recheadas!
    const conv2 = await createConv('11910000017', 'Cliente Batata 2');
    const res2 = await testDb.withSystemTx((tx) =>
      runConversationEngine(tx, {
        tenantId: tenantAId,
        conversationId: conv2,
        customerPhone: '11910000017',
        customerName: 'Cliente Batata 2',
        messageText: 'quero uma batata recheada',
        channel: 'whatsapp',
      })
    );

    expect(res2.replies[0]).toMatch(/Batatas Recheadas/i);
    expect(res2.replies[0]).toMatch(/Brócolis com Bacon e Alho Poró/i);
    expect(res2.replies[0]).not.toMatch(/Adicionei.*Batata Frita/i);
  });

  it('Coordenação em nuvem (0020): leases distribuídos impedem disputa de sessão e whatsapp_worker_nodes respeita RLS', async () => {
    await testDb.withSystemTx(async (tx) => {
      await tx.query(
        `INSERT INTO public.whatsapp_worker_nodes (node_id, runtime_mode, region, active_sessions)
         VALUES ('daemon:iad1:testnode', 'daemon', 'iad1', 1)
         ON CONFLICT (node_id) DO UPDATE SET last_heartbeat_at = now()`
      );
      await tx.query(
        `INSERT INTO public.whatsapp_channels (tenant_id, provider, status, connection_state, desired_state, lease_owner, lease_mode, lease_expires_at)
         VALUES ($1, 'baileys', 'awaiting_credentials', 'connecting', 'connected', 'daemon:iad1:testnode', 'daemon', now() + interval '35 seconds')
         ON CONFLICT (tenant_id) DO UPDATE
           SET desired_state = 'connected',
               lease_owner = 'daemon:iad1:testnode',
               lease_mode = 'daemon',
               lease_expires_at = now() + interval '35 seconds'`,
        [tenantAId]
      );
    });

    // Outra instância tentando reclamar o lease enquanto ele está válido não consegue sobrescrever
    const stolen = await testDb.withSystemTx(async (tx) => {
      const r = await tx.query(
        `UPDATE public.whatsapp_channels
            SET lease_owner = 'fluid:iad1:other'
          WHERE tenant_id = $1
            AND (lease_owner IS NULL OR lease_owner = 'fluid:iad1:other' OR lease_expires_at < now())
          RETURNING tenant_id`,
        [tenantAId]
      );
      return r.rowCount;
    });
    expect(stolen).toBe(0);

    // Tenant comum autenticado não enxerga a tabela global whatsapp_worker_nodes (RLS FORCE bloqueia)
    const tenantVisibleNodes = await testDb.withTenantTx(
      { userId: userAId, tenantId: tenantAId },
      async (tx) => {
        const r = await tx.query('SELECT * FROM public.whatsapp_worker_nodes');
        return r.rows.length;
      }
    );
    expect(tenantVisibleNodes).toBe(0);
  });
});
