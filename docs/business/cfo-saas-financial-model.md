# PedeAí — Modelagem Financeira SaaS (CFO)

> **Status do documento:** Planejamento financeiro e hipóteses de referência (pré-operação em escala).
> **Premissa de honestidade:** Todos os volumes de clientes, taxas de conversão, CAC, churn e custos unitários de nuvem/IA/mensageria abaixo são **hipóteses de planejamento**, não resultados históricos auditados nem promessa de faturamento. Os preços oficiais de referência correspondem aos cadastrados em `supabase/migrations/0008_indexes_and_seeds.sql` e são editáveis via console `/platform`.

---

## 1. Estrutura de Planos e Preços de Referência

Valores armazenados no banco em centavos inteiros (`*_cents`). O ciclo anual aplica desconto equivalente a **2 meses gratuitos** (10x a mensalidade).

| Plano (`slug`) | Mensalidade | Anual (à vista / eq. mensal) | Limites Principais | Módulos Inclusos |
| --- | ---: | ---: | --- | --- |
| **Essencial** (`essencial`) | R$ 149,00 | R$ 1.490,00 (R$ 124,17/mês) | 1 unidade, até 6 usuários, até 600 pedidos/mês | Loja online, OMS, importação de cardápio PDF, PedeAí Print Bridge, delivery/bairros, QR Code de mesa |
| **Operação Completa** (`operacao-completa`) | R$ 299,00 | R$ 2.990,00 (R$ 249,17/mês) | Até 2 unidades, até 25 usuários, pedidos sob uso justo | Tudo do Essencial + **WhatsApp IA**, **PDV/Caixa**, **KDS**, mesas/comandas avançadas, CRM/LGPD, cupons/fidelidade, estoque/ficha técnica, financeiro e Minha Economia |
| **Enterprise Multi-Unidades** (`enterprise`) | R$ 599,00 | R$ 5.990,00 (R$ 499,17/mês) | Até 15 unidades, até 150 usuários, pedidos sob uso justo | Tudo do Operação Completa + multi-unidades, permissões avançadas, webhooks e suporte prioritário |

### Política de Taxas e Receita Acessória
- **Zero comissão por pedido** nos canais próprios do restaurante (diferencial central).
- **Custos de terceiros repassados ou assumidos transparentemente**:
  - Taxas de gateway de pagamento online do restaurante (Pix/cartão do consumidor final) são contrato direto entre o restaurante e seu provedor (Stripe, Mercado Pago, Asaas ou outro).
  - Tarifas de conversas **iniciadas pela empresa / marketing / utilidade** na Meta WhatsApp Business Cloud API devem ter política explícita: franquia inclusa no plano (se aplicável) ou cobrança direta do cartão vinculado na Meta Business Manager do próprio restaurante (preferível para reduzir risco de inadimplência e margem negativa).

---

## 2. Estrutura de Custos Estimados (COGS e Fixos)

> **Câmbio de referência (hipótese de planejamento):** US$ 1,00 = R$ 5,60 (sensível a variação cambial; revisar trimestralmente).

### 2.1 Custos Fixos Base de Infraestrutura (Fase Inicial: até ~150 restaurantes ativos)

| Item | Provedor de Referência | Estimativa Mensal (R$) | Observação |
| --- | --- | ---: | --- |
| Banco de Dados + Auth + Storage | Supabase Pro (base + add-on de compute/PITR conforme tráfego) | R$ 140 – R$ 450 | Começa em US$ 25/mês + upgrades de compute/backups |
| Hospedagem Frontend/API | Vercel Pro / Railway / Render / VPS gerenciada | R$ 110 – R$ 350 | Frontend estático Vite + API Node.js/Express SSE |
| E-mail Transacional | Resend / SMTP transacional | R$ 0 – R$ 115 | Faixa gratuita cobre início; pago a partir de maior volume |
| Monitoramento / Logs / Erros | Sentry / Uptime / Better Stack (planos iniciais) | R$ 0 – R$ 220 | Essencial para SLA operacional |
| Domínios, DNS e Certificado SSL | Registro.br / Cloudflare | R$ 20 – R$ 80 | Rateado mensalmente |
| Ferramentas de Suporte / Gestão | Helpdesk enxuto / CRM comercial / assinatura código | R$ 150 – R$ 500 | Inclui certificado *code signing* Windows futuramente (rateado) |
| **Subtotal Infraestrutura Fixa (Inicial)** | — | **R$ 420 – R$ 1.715/mês** | Cresce em degraus (step costs) |

*Nota sobre PedeAí Print Bridge Windows:* O aplicativo executa localmente na máquina do restaurante (`node:sqlite` + ESC/POS / `winspool.Drv`), com custo marginal de servidor próximo de zero (apenas polling/heartbeat leve e fila `print_jobs`). O principal custo indireto é suporte técnico na instalação/pareamento e futuro certificado EV/OV para eliminar avisos do Windows SmartScreen (~R$ 1.500–R$ 3.500/ano, hipótese).

### 2.2 Custos Variáveis por Restaurante Ativo/Mês (COGS Variável — Hipóteses)

| Componente | Essencial (R$/tenant) | Operação Completa (R$/tenant) | Enterprise (R$/tenant) | Premissa Técnica |
| --- | ---: | ---: | ---: | --- |
| Banco de dados, Storage e Egress incremental | R$ 3,50 | R$ 6,50 | R$ 18,00 | Imagens de cardápio otimizadas + histórico de pedidos/logs |
| **IA — LLM** (WhatsApp IA + Importação PDF) | R$ 1,50 | R$ 14,00 | R$ 38,00 | Uso de modelo rápido/econômico (ex.: Gemini Flash / GPT mini) + motor determinístico local para fluxos estruturados |
| **WhatsApp Business Cloud API** (mensageria) | R$ 0,00 | R$ 0,00 – R$ 22,00* | R$ 0,00 – R$ 60,00* | *Se a conta Meta for paga direto pelo restaurante (recomendado), custo PedeAí = R$ 0. O teto considera subsídio de até ~50–150 conversas de serviço/utilidade caso incluso futuramente. |
| Gateway SaaS (cobrança da mensalidade) | R$ 3,90 | R$ 6,50 | R$ 11,50 | Hipótese blended Pix (tarifa fixa baixa) + cartão recorrente (~2,5%–3,5%) |
| Impostos sobre receita SaaS (provisão) | R$ 8,94 | R$ 17,94 | R$ 35,94 | **Hipótese de 6%** (Simples Nacional Anexo III inicial — **exige confirmação de contador brasileiro**, pode ser 15,5% no Anexo V dependendo do Fator R) |
| **COGS Variável (sem imposto / sem subsídio Meta)** | **R$ 8,90** | **R$ 27,00** | **R$ 67,50** | Custo técnico + gateway |
| **COGS Variável (com provisão imposto 6%)** | **R$ 17,84** | **R$ 44,94** | **R$ 103,44** | Cenário recomendado (Meta pago pelo restaurante) |
| **COGS Variável (se subsidiar Meta no teto)** | **R$ 17,84** | **R$ 66,94** | **R$ 163,44** | Alerta: campanha de marketing nunca deve ser subsidiada |

### 2.3 Controle de Custo de IA e Proteção de Margem
- **Arquitetura híbrida já prevista no PedeAí**: fluxos determinísticos (consulta de cardápio, validação de bairro, cálculo de frete/total em centavos, confirmação de pedido) rodam no backend sem consumir tokens desnecessários.
- **Limites de uso justo (fair use)**: monitorar tokens/mês por tenant em `operacao-completa` e `enterprise`. Acima do teto operacional (ex.: alerta em 80%, revisão em 100%), aplicar fallback para menu estruturado ou pacote adicional contratado.
- **Cache de contexto**: evitar reenviar o cardápio inteiro bruto em todas as mensagens quando um resumo indexado de categorias/produtos basta.
- **Importação de PDF**: execução eventual (principalmente no onboarding) com etapa obrigatória de revisão manual — impacto marginal baixo por cliente.

---

## 3. Unit Economics (Hipóteses de Planejamento)

### 3.1 Mix de Planos Assumido (Hipótese Base)
- **35% Essencial** (R$ 149)
- **55% Operação Completa** (R$ 299)
- **10% Enterprise** (R$ 599)

$$\text{ARPU Mensal Blended} = (0{,}35 \times 149) + (0{,}55 \times 299) + (0{,}10 \times 599) = 52{,}15 + 164{,}45 + 59{,}90 = \mathbf{R\$\ 276{,}50}$$

### 3.2 Margem Bruta por Plano e Blended (excluindo imposto direto e suporte humano; modelo Meta pago pelo tenant)

| Métrica | Essencial | Operação Completa | Enterprise | Blended (Mix Base) |
| --- | ---: | ---: | ---: | ---: |
| Receita Mensal (ARPU) | R$ 149,00 | R$ 299,00 | R$ 599,00 | R$ 276,50 |
| COGS Variável Técnico + Gateway | R$ 8,90 | R$ 27,00 | R$ 67,50 | R$ 24,72 |
| **Margem de Contribuição Bruta (pré-imposto/suporte)** | **R$ 140,10 (94,0%)** | **R$ 272,00 (91,0%)** | **R$ 531,50 (88,7%)** | **R$ 251,79 (91,1%)** |
| Provisão Imposto (hipótese 6%) | R$ 8,94 | R$ 17,94 | R$ 35,94 | R$ 16,59 |
| **Alvo realista com suporte/CS rateado (hipótese)** | — | — | — | **72% – 82%** |

> **Observação:** Em estágios iniciais (poucos clientes), o rateio da infraestrutura fixa e da equipe de suporte/onboarding reduz temporariamente a margem bruta consolidada. A meta de **75%–82% de margem bruta SaaS** só se consolida com escala e onboarding autônomo/eficiente.

### 3.3 CAC, LTV, Payback e Churn (Hipóteses de Referência)

| Indicador | Conservador | Base | Otimista | Base de Cálculo / Premissa |
| --- | ---: | ---: | ---: | --- |
| **Churn Mensal de Logos** | 6,0% | 4,0% | 2,5% | SMB de alimentação sofre alta rotatividade natural; mitigada por onboarding completo |
| **Vida Média Estimada (1 / Churn)** | 16,7 meses | 25,0 meses | 40,0 meses | Sem expansão/contração |
| **ARPU Mensal Blended** | R$ 255,00 | R$ 276,50 | R$ 305,00 | Conservador assume mix mais pesado em Essencial |
| **Margem Bruta p/ LTV (após imposto + COGS + CS)** | 72% | 78% | 82% | Conservative haircut realista |
| **LTV Estimado** | **R$ 3.060** | **R$ 5.392** | **R$ 10.004** | $\text{ARPU} \times \text{Margem} / \text{Churn}$ |
| **CAC Alvo (Mídia + Comercial + Onboarding)** | R$ 950 | R$ 750 | R$ 550 | Outbound local, conteúdo SEO, indicação e parcerias |
| **Relação LTV / CAC** | **3,2x** | **7,2x** | **18,2x** | Referência saudável SaaS SMB: **>= 3,0x** |
| **Payback do CAC** | **5,2 meses** | **3,5 meses** | **2,2 meses** | $\text{CAC} / (\text{ARPU} \times \text{Margem})$ — alvo: **< 6 meses** |

*Alerta de gestão:* Se o CAC real de mídia paga ultrapassar **R$ 1.200** ou o churn ficar acima de **6%/mês**, suspender expansão de mídia paga e priorizar correção de onboarding/retenção e canais orgânicos/parcerias.

---

## 4. Cenários de Projeção Operacional (12 e 24 Meses — Hipóteses)

Premissa de despesas fixas operacionais (excluindo remuneração de sócios em fase bootstrap; inclui infra escalonada, ferramentas, contabilidade, jurídico eventual e orçamento enxuto de aquisição):
- Até 30 clientes: ~R$ 4.000/mês (estrutura enxuta/enxuto founder-led).
- 30 a 100 clientes: ~R$ 12.000–R$ 22.000/mês (suporte/CS + mídia + infra).
- 100 a 300 clientes: ~R$ 35.000–R$ 55.000/mês (time pequeno de CS/vendas/engenharia + infra dedicada).

| Cenário | Mês | Clientes Pagantes (Hipótese) | ARPU Blended | MRR Bruto (R$) | ARR Run-Rate (R$) | Imposto 6% + COGS Var. (~9%*) | Margem Bruta Antes de OPEX |
| --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Conservador** | M12 | 30 | R$ 255,00 | R$ 7.650 | R$ 91.800 | ~R$ 1.224 | ~R$ 6.426 |
| **Conservador** | M24 | 85 | R$ 255,00 | R$ 21.675 | R$ 260.100 | ~R$ 3.468 | ~R$ 18.207 |
| **Base** | M12 | 75 | R$ 276,50 | R$ 20.738 | R$ 248.850 | ~R$ 3.111 | ~R$ 17.627 |
| **Base** | M24 | 220 | R$ 276,50 | R$ 60.830 | R$ 729.960 | ~R$ 9.125 | ~R$ 51.705 |
| **Otimista** | M12 | 140 | R$ 305,00 | R$ 42.700 | R$ 512.400 | ~R$ 5.978 | ~R$ 36.722 |
| **Otimista** | M24 | 400 | R$ 305,00 | R$ 122.000 | R$ 1.464.000 | ~R$ 17.080 | ~R$ 104.920 |

*\*Percentual aproximado incluindo COGS técnico + gateway + imposto provisório 6% (sem suporte humano dedicado e sem OPEX fixo/pró-labore). Valores podem variar conforme câmbio, regime tributário e adoção real de WhatsApp IA.*

### Ponto de Equilíbrio (Break-Even Operacional — Exemplo)
- **Estrutura enxuta (R$ 10.000/mês de fixos, margem de contribuição ~85% após imposto)**: $\sim 43$ clientes no ARPU base (R$ 276,50).
- **Estrutura com equipe inicial (R$ 30.000/mês de fixos)**: $\sim 128$ clientes no ARPU base.

---

## 5. Política de Cobrança, Régua de Inadimplência e Cancelamento

Objetivo: recuperar faturas pendentes sem interromper abruptamente a operação de um restaurante durante o horário de pico, evitando perdas para o cliente e inadimplência crônica para o PedeAí.

### 5.1 Régua de Inadimplência (D = Vencimento)

| Etapa | Ação Automática / Operacional | Impacto no Restaurante |
| --- | --- | --- |
| **D - 3** | Lembrete preventivo por e-mail / notificação no painel (`subscription.expiring`) | Nenhum (operação normal) |
| **D + 0** | Cobrança no método cadastrado (Pix recorrente / cartão / boleto). Se falhar, notificação `payment.failed`. | Nenhum (operação normal) |
| **D + 1 a D + 3** | **Período de carência técnica** com retentativas automáticas (D+1, D+3) e aviso discreto no topo do painel `/app` apenas para perfis `owner`/`admin`/`finance`. | **Operação normal** (loja, OMS, PDV e impressão seguem ativos) |
| **D + 4 a D + 7** | Aviso de urgência por e-mail e contato ativo de Customer Success (pode haver falha de cartão vencido). | **Operação normal**, mas campanhas de marketing em lote e novos usuários extras ficam bloqueados |
| **D + 8 a D + 14** | **Restrição parcial (Modo Somente Operação Essencial / Aviso de Suspensão)**: bloqueio de novos recursos avançados (IA em modo menu básico/manual se gerar custo variável elevado), mantendo acesso à exportação de dados e pedidos já abertos. | Loja online e criação de novos pedidos podem ser pausadas no **D + 15** caso não haja contato ou acordo |
| **D + 15** | **Suspensão administrativa** (`past_due` → `suspended`). Nunca ocorre no meio de turno crítico sem aviso prévio: aplicar janela de corte programada (ex.: 05h00 da manhã). | Loja pública exibe aviso de manutenção/indisponibilidade temporária; painel permite quitar fatura, baixar histórico/notas e acionar suporte |
| **D + 45 a D + 60** | Encerramento da assinatura por inadimplência (`cancelled`), com aviso final 7 dias antes e oferta de exportação integral de dados. | Segue política de retenção legal/fiscal e LGPD (`docs/legal/lgpd-and-legal-checklists.md`) |

### 5.2 Regras Financeiras Adicionais
- **Sem multa abusiva no plano mensal**: cancelamento a qualquer momento antes da renovação, sem fidelidade obrigatória (exceção apenas para condições promocionais anuais expressamente aceitas em contrato — validar cláusulas de cancelamento proporcional/estorno com advogado brasileiro).
- **Inadimplência de taxa ou cobrança duplicada**: reembolso/estorno processado via provedor de pagamento com registro em `audit_logs`.
- **Upgrades e Downgrades**:
  - Upgrade imediato com cobrança proporcional (*pro-rata*).
  - Downgrade efetivado no próximo ciclo de faturamento, verificando limites de `max_locations` e `max_staff` antes de confirmar.

---

## 6. Controles Financeiros Recomendados para a Empresa PedeAí
1. **Revisão mensal de unit economics**: MRR, Churn de logos, Churn de receita (GRR/NRR), consumo de tokens LLM por tenant, custo de infraestrutura por tenant ativo e inadimplência (D+7 e D+30).
2. **Separação contábil**: nunca misturar saldo operacional da SaaS com valores de terceiros.
3. **Reserva de caixa mínima**: manter 6 meses de custos fixos de infraestrutura e serviços críticos em caixa operacional.
4. **Validação contábil/tributária obrigatória**: confirmar regime tributário (Simples Nacional Anexo III vs. V, Fator R, CNAE de licenciamento SaaS e emissão de NFS-e municipal) com contador brasileiro habilitado.
