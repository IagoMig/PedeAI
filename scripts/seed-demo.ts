import { db } from '../src/server/db/index.js';
import { generateOpaqueToken, hashPassword } from '../src/server/lib/security.js';
import { provisionRestaurantDefaults } from '../src/server/modules/auth/routes.js';
import { createPersistedOrder } from '../src/server/modules/orders/order-engine.js';

/**
 * Seed OPCIONAL de demonstração para inspeção visual e testes manuais locais.
 * Todos os registros criados aqui são explicitamente identificados com is_demo = true.
 * Novos restaurantes cadastrados em /cadastro iniciam 100% limpos.
 */
async function seedDemo() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Seed de demonstração bloqueado em produção.');
  }
  await db.init();

  await db.withSystemTx(async (tx) => {
    const adminEmail = process.env.PLATFORM_ADMIN_EMAIL || 'admin@pedeai.local';
    const adminPass = process.env.PLATFORM_ADMIN_PASSWORD || 'PedeAiAdmin2026!';
    const demoOwnerEmail = 'demo@cantinabordo.local';
    const demoOwnerPass = 'DemoPedeAi2026!';

    // 1. Platform Admin
    let adminRes = await tx.query<{ id: string }>('SELECT id FROM public.users WHERE email = $1', [adminEmail]);
    let adminId = adminRes.rows[0]?.id;
    if (!adminId) {
      adminId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.users (email, password_hash, full_name, email_verified_at)
           VALUES ($1,$2,'Administrador Plataforma PedeAí', now()) RETURNING id`,
          [adminEmail, hashPassword(adminPass)]
        )
      ).rows[0].id;
    }
    await tx.query(
      `INSERT INTO public.platform_admins (user_id, access_level) VALUES ($1, 'super_admin')
       ON CONFLICT (user_id) DO NOTHING`,
      [adminId]
    );

    // 2. Restaurante Demonstração "Cantina Bordô [Demo]"
    const existingRest = await tx.query<{ id: string }>('SELECT id FROM public.restaurants WHERE slug = $1', [
      'cantina-bordo',
    ]);
    if (existingRest.rows[0]) {
      // Se execução anterior falhou em rollback, não existe; se já existe, pular
      console.log('Demo restaurant "cantina-bordo" already exists. Skipping.');
      return;
    }

    let ownerId = (await tx.query<{ id: string }>('SELECT id FROM public.users WHERE email = $1', [demoOwnerEmail])).rows[0]?.id;
    if (!ownerId) {
      ownerId = (
        await tx.query<{ id: string }>(
          `INSERT INTO public.users (email, password_hash, full_name, phone, email_verified_at)
           VALUES ($1,$2,'Marina Oliveira (Demo)','11988887777', now()) RETURNING id`,
          [demoOwnerEmail, hashPassword(demoOwnerPass)]
        )
      ).rows[0].id;
    }

    const orgId = (
      await tx.query<{ id: string }>(
        `INSERT INTO public.organizations (name, owner_user_id) VALUES ('Cantina Bordô Ltda [Demo]', $1) RETURNING id`,
        [ownerId]
      )
    ).rows[0].id;

    const restId = (
      await tx.query<{ id: string }>(
        `INSERT INTO public.restaurants (
           organization_id, slug, name, legal_name, phone, establishment_type,
           address_line, neighborhood, city, state, postal_code, is_active, is_demo,
           prep_time_minutes, packaging_fee_cents, service_fee_bps, reference_commission_bps
         ) VALUES (
           $1,'cantina-bordo','Cantina Bordô','Cantina Bordô [Demonstração]','11988887777','Hamburgueria & Cozinha',
           'Rua dos Pinheiros, 420','Pinheiros','São Paulo','SP','05422-000',true,true,
           30,200,1000,1200
         ) RETURNING id`,
        [orgId]
      )
    ).rows[0].id;

    await provisionRestaurantDefaults(tx, restId, ownerId, 'Cantina Bordô');

    const menuId = (await tx.query<{ id: string }>('SELECT id FROM public.menus WHERE tenant_id = $1 LIMIT 1', [restId])).rows[0].id;
    const stations = (await tx.query<{ id: string; slug: string }>('SELECT id, slug FROM public.kitchen_stations WHERE tenant_id = $1', [restId])).rows;
    const stMap = new Map(stations.map((s) => [s.slug, s.id]));

    // Categorias
    const catBurgers = (await tx.query<{ id: string }>("INSERT INTO public.menu_categories (tenant_id, menu_id, name, description, sort_order) VALUES ($1,$2,'Burgers Artesanais','Blend angus grelhado na hora',1) RETURNING id", [restId, menuId])).rows[0].id;
    const catMassas = (await tx.query<{ id: string }>("INSERT INTO public.menu_categories (tenant_id, menu_id, name, description, sort_order) VALUES ($1,$2,'Pratos & Massas','Receitas da casa preparadas no pedido',2) RETURNING id", [restId, menuId])).rows[0].id;
    const catBebidas = (await tx.query<{ id: string }>("INSERT INTO public.menu_categories (tenant_id, menu_id, name, description, sort_order) VALUES ($1,$2,'Bebidas','Refrigerantes, sucos e limonadas',3) RETURNING id", [restId, menuId])).rows[0].id;
    const catSobremesas = (await tx.query<{ id: string }>("INSERT INTO public.menu_categories (tenant_id, menu_id, name, description, sort_order) VALUES ($1,$2,'Sobremesas','Feitas diariamente',4) RETURNING id", [restId, menuId])).rows[0].id;

    // Grupo de adicionais
    const grpExtras = (await tx.query<{ id: string }>("INSERT INTO public.modifier_groups (tenant_id, name, is_required, min_select, max_select, allow_multiple) VALUES ($1,'Adicionais',false,0,3,true) RETURNING id", [restId])).rows[0].id;
    await tx.query("INSERT INTO public.modifiers (tenant_id, group_id, name, price_cents, sort_order) VALUES ($1,$2,'Bacon crocante',600,1),($1,$2,'Queijo cheddar extra',500,2),($1,$2,'Cebola caramelizada',400,3)", [restId, grpExtras]);

    const grpPonto = (await tx.query<{ id: string }>("INSERT INTO public.modifier_groups (tenant_id, name, is_required, min_select, max_select, allow_multiple) VALUES ($1,'Ponto da carne',true,1,1,false) RETURNING id", [restId])).rows[0].id;
    const modAoPonto = (await tx.query<{ id: string }>("INSERT INTO public.modifiers (tenant_id, group_id, name, price_cents, sort_order) VALUES ($1,$2,'Ao ponto',0,1) RETURNING id", [restId, grpPonto])).rows[0].id;
    await tx.query("INSERT INTO public.modifiers (tenant_id, group_id, name, price_cents, sort_order) VALUES ($1,$2,'Mal passada',0,2),($1,$2,'Bem passada',0,3)", [restId, grpPonto]);

    // Produtos com fotos reais de estúdio
    const pBurger = (await tx.query<{ id: string }>(
      "INSERT INTO public.products (tenant_id, category_id, kitchen_station_id, name, description, image_url, price_cents, cost_cents, is_featured, tags, sort_order) VALUES ($1,$2,$3,'Burger Bordô Clássico','Pão brioche, 180g angus, queijo prato, maionese defumada e rúcula','/assets/food/burger-bordo.jpg',3890,1450,true,ARRAY['Mais pedido'],1) RETURNING id",
      [restId, catBurgers, stMap.get('cozinha') ?? null]
    )).rows[0].id;
    await tx.query('INSERT INTO public.product_modifier_groups (tenant_id, product_id, modifier_group_id, sort_order) VALUES ($1,$2,$3,1),($1,$2,$4,2)', [restId, pBurger, grpPonto, grpExtras]);

    const pSmash = (await tx.query<{ id: string }>(
      "INSERT INTO public.products (tenant_id, category_id, kitchen_station_id, name, description, image_url, price_cents, cost_cents, is_featured, sort_order) VALUES ($1,$2,$3,'Duplo Smash Casa','Dois discos de 90g prensados, cheddar inglês, picles e molho especial','/assets/food/duplo-smash.jpg',4290,1620,true,2) RETURNING id",
      [restId, catBurgers, stMap.get('cozinha') ?? null]
    )).rows[0].id;
    await tx.query('INSERT INTO public.product_modifier_groups (tenant_id, product_id, modifier_group_id, sort_order) VALUES ($1,$2,$3,1)', [restId, pSmash, grpExtras]);

    const pMassa = (await tx.query<{ id: string }>(
      "INSERT INTO public.products (tenant_id, category_id, kitchen_station_id, name, description, image_url, price_cents, cost_cents, sort_order) VALUES ($1,$2,$3,'Rigatoni ao Molho Rústico','Massa curta grano duro com tomates assados, manjericão e parmesão','/assets/food/rigatoni-rustico.jpg',4990,1700,1) RETURNING id",
      [restId, catMassas, stMap.get('cozinha') ?? null]
    )).rows[0].id;

    const pBebida = (await tx.query<{ id: string }>(
      "INSERT INTO public.products (tenant_id, category_id, kitchen_station_id, name, description, image_url, price_cents, cost_cents, track_stock, sort_order) VALUES ($1,$2,$3,'Limonada Siciliana 400ml','Espremida na hora com gelo e hortelã','/assets/food/limonada-siciliana.jpg',1290,320,true,1) RETURNING id",
      [restId, catBebidas, stMap.get('bar') ?? null]
    )).rows[0].id;
    await tx.query("INSERT INTO public.inventory_items (tenant_id, product_id, quantity, min_quantity, unit) VALUES ($1,$2,48,10,'un')", [restId, pBebida]);

    const pSobremesa = (await tx.query<{ id: string }>(
      "INSERT INTO public.products (tenant_id, category_id, kitchen_station_id, name, description, image_url, price_cents, cost_cents, sort_order) VALUES ($1,$2,$3,'Tiramisu da Casa','Camadas de mascarpone, café espresso e cacau','/assets/food/tiramisu-casa.jpg',2490,820,1) RETURNING id",
      [restId, catSobremesas, stMap.get('sobremesas') ?? null]
    )).rows[0].id;

    // Garantir Plano Pro ativo no restaurante de demonstração
    const proPlan = (await tx.query<{ id: string }>("SELECT id FROM public.plans WHERE slug = 'pro' LIMIT 1")).rows[0];
    if (proPlan) {
      await tx.query(
        `UPDATE public.subscriptions SET plan_id = $1, status = 'active', billing_cycle = 'monthly' WHERE tenant_id = $2`,
        [proPlan.id, restId]
      );
    }

    // Ingredientes & ficha técnica
    const ingPao = (await tx.query<{ id: string }>("INSERT INTO public.ingredients (tenant_id, name, unit, unit_cost_cents, quantity, min_quantity) VALUES ($1,'Pão Brioche','un',180,120,20) RETURNING id", [restId])).rows[0].id;
    const ingCarne = (await tx.query<{ id: string }>("INSERT INTO public.ingredients (tenant_id, name, unit, unit_cost_cents, quantity, min_quantity) VALUES ($1,'Blend Angus 180g','un',790,90,15) RETURNING id", [restId])).rows[0].id;
    const recId = (await tx.query<{ id: string }>("INSERT INTO public.recipes (tenant_id, product_id, notes) VALUES ($1,$2,'Ficha padrão Burger Bordô') RETURNING id", [restId, pBurger])).rows[0].id;
    await tx.query("INSERT INTO public.recipe_items (tenant_id, recipe_id, ingredient_id, quantity) VALUES ($1,$2,$3,1),($1,$2,$4,1)", [restId, recId, ingPao, ingCarne]);

    // Bairros
    const zones = [
      ['Pinheiros', 600, 2500, 30],
      ['Vila Madalena', 700, 2500, 35],
      ['Itaim Bibi', 900, 3500, 40],
      ['Jardins', 800, 3000, 35],
      ['Consolação', 800, 3000, 40],
    ] as const;
    for (const [nb, fee, min, mins] of zones) {
      await tx.query(
        "INSERT INTO public.delivery_zones (tenant_id, municipality, state, neighborhood, fee_cents, min_order_cents, estimated_minutes, source) VALUES ($1,'São Paulo','SP',$2,$3,$4,$5,'seed_demo')",
        [restId, nb, fee, min, mins]
      );
    }

    // Entregador
    await tx.query("INSERT INTO public.couriers (tenant_id, name, phone, vehicle_type, payout_type, payout_value) VALUES ($1,'Carlos Mendes','11977776666','moto','per_delivery',700)", [restId]);

    // Mesas com QR tokens seguros
    const areaId = (await tx.query<{ id: string }>('SELECT id FROM public.dining_areas WHERE tenant_id = $1 LIMIT 1', [restId])).rows[0].id;
    for (let i = 1; i <= 6; i++) {
      await tx.query(
        "INSERT INTO public.tables (tenant_id, area_id, code, name, capacity, qr_token, sort_order) VALUES ($1,$2,$3,$4,4,$5,$6)",
        [restId, areaId, `M0${i}`, `Mesa ${i}`, `demo-mesa-${i}-${generateOpaqueToken(6)}`, i]
      );
    }

    // Cupom de boas-vindas
    await tx.query(
      "INSERT INTO public.coupons (tenant_id, code, description, discount_type, discount_value, min_order_cents, is_public) VALUES ($1,'BEMVINDO10','10% de desconto para pedidos online','percent',10,3000,true)",
      [restId]
    );

    // Impressora padrão de preview/térmica
    await tx.query(
      "INSERT INTO public.printers (tenant_id, name, connection_type, paper_width_mm, sectors, is_default) VALUES ($1,'Térmica Caixa 80mm','preview',80,ARRAY['cozinha','expedicao','balcao'],true)",
      [restId]
    );

    // Despesas iniciais
    await tx.query(
      "INSERT INTO public.expenses (tenant_id, category, description, amount_cents, due_date, status, recurrence) VALUES ($1,'Insumos','Distribuidora Carnes Premium',185000,current_date,'paid','weekly'),($1,'Fixas','Energia elétrica',64000,current_date + 5,'pending','monthly')",
      [restId]
    );

    // Pedidos iniciais reais (alimentando OMS, KDS, Financeiro e Minha Economia!)
    await createPersistedOrder(tx, {
      tenantId: restId,
      items: [{ productId: pSmash, quantity: 2 }, { productId: pBebida, quantity: 2 }],
      fulfillmentType: 'delivery',
      channel: 'online_store',
      neighborhood: 'Pinheiros',
      customerName: 'Lucas Andrade',
      customerPhone: '11991112222',
      deliveryAddress: { street: 'Rua Teodoro Sampaio', number: '1024' },
      paymentMethod: 'pix',
      marketingOptIn: true,
    });
    await createPersistedOrder(tx, {
      tenantId: restId,
      items: [{ productId: pMassa, quantity: 1 }, { productId: pSobremesa, quantity: 1 }],
      fulfillmentType: 'delivery',
      channel: 'whatsapp_ai',
      neighborhood: 'Vila Madalena',
      customerName: 'Fernanda Costa',
      customerPhone: '11992223333',
      deliveryAddress: { street: 'Rua Harmonia', number: '310' },
      paymentMethod: 'credit_card',
      marketingOptIn: true,
    });
    await createPersistedOrder(tx, {
      tenantId: restId,
      items: [{ productId: pBurger, quantity: 1, modifierIds: [modAoPonto] }],
      fulfillmentType: 'pickup',
      channel: 'online_store',
      customerName: 'Rafael Souza',
      customerPhone: '11993334444',
      paymentMethod: 'cash',
    });

    console.log('Seed demo concluído!');
    console.log(`  Loja pública demo: /cantina-bordo`);
    console.log(`  Dono demo: ${demoOwnerEmail} / ${demoOwnerPass}`);
    console.log(`  Platform Admin: ${adminEmail} / ${adminPass}`);
  });

  await db.close();
}

seedDemo().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
