# PedeAí — Playbook de Marketing, Posicionamento e Vendas (CMO / Sales / GTM)

> **Princípio editorial e comercial:** O PedeAí **não** utiliza depoimentos fictícios, cases inventados ou promessas irreais de faturamento. Toda comunicação compara **custos reais mensuráveis** (comissões percentuais vs. mensalidade fixa) e demonstra o produto em funcionamento real.

---

## 1. Posicionamento e Proposta de Valor

### Declaração de Posicionamento
> Para **restaurantes independentes e pequenas redes brasileiras** que dependem de marketplaces de delivery com comissões altas e operam com ferramentas desconectadas, o **PedeAí** é uma **plataforma SaaS de operação completa** que reúne loja online própria, pedidos no WhatsApp com IA padronizada, salão/QR Code, PDV, KDS, impressão automática Windows e visão financeira em um só lugar — com **mensalidade fixa e zero comissão por pedido nos canais próprios**.

### O que Prometemos (e o que NÃO Prometemos)
| Promessa Legítima (Baseada no Produto) | O que NUNCA Prometemos |
| --- | --- |
| Zero comissão do PedeAí sobre pedidos feitos na loja própria, QR Code de mesa, balcão ou WhatsApp | "Dobre seu faturamento em 30 dias" ou garantia de volume de pedidos |
| Redução de erros operacionais via centralização de pedidos no OMS, KDS e fila idempotente de impressão | "Substitui completamente a necessidade de ter audiência ou divulgação" (o restaurante ainda precisa atrair/fidelizar clientes para o canal direto) |
| Cálculo transparente na área **Minha Economia** com base nos pedidos próprios registrados e em uma taxa de marketplace configurável | "Cancele todos os marketplaces no dia 1" — a recomendação realista é usar marketplaces para descoberta e migrar clientes recorrentes para o canal direto |
| WhatsApp IA padronizado que **nunca inventa preços, prazos ou taxas** e sempre exige confirmação explícita do cliente | "IA totalmente autônoma que resolve qualquer reclamação sem humano" (handoff humano faz parte do produto) |
| Honestidade técnica sobre integrações: status explícito entre *sandbox local*, *aguardando credenciais* e *conectado ao vivo* | Vender integração de pagamento ou WhatsApp oficial como ativa antes das credenciais reais da Meta/provedor estarem configuradas |

### Perfil de Cliente Ideal (ICP)
- **ICP Primário (Alta aderência ao plano Operação Completa — R$ 299/mês)**:
  - Restaurantes, hamburguerias, pizzarias, marmitarias, sushis e cafés com delivery próprio ou híbrido (salão + entrega).
  - Volume típico de 300 a 2.500 pedidos/mês.
  - Dor clara: comissão alta em aplicativos, pedidos perdidos no WhatsApp em horário de pico, impressora travando/manual ou uso de 3+ sistemas diferentes.
  - Possui pelo menos 1 computador Windows no caixa/balcão (compatível com **PedeAí Print Bridge**).
- **ICP Secundário (Entrada no plano Essencial — R$ 149/mês)**:
  - Operações enxutas ou em crescimento inicial (até 600 pedidos/mês, 1 unidade) que precisam de cardápio próprio, bairros de entrega, OMS e impressão automática sem complicação.
- **ICP Expansão (Enterprise — R$ 599/mês)**:
  - Pequenas redes/franquias com 3 a 15 unidades que precisam de governança, permissões granulares e visão centralizada.

---

## 2. Estratégia de SEO e Conteúdo Orgânico

Foco em **intenção de problema real** do dono de restaurante (fundo e meio de funil), sem artigos genéricos gerados em massa.

### Pilares Editoriais
1. **Economia de Comissões e Precificação**:
   - Ex.: *"Como calcular quanto a comissão de delivery pesa na margem do seu restaurante"*
   - Ex.: *"Como migrar clientes recorrentes do marketplace para o pedido direto (com adesivo na sacola, QR Code e cupom de recompra)"*
   - Ferramenta isca (lead magnet): **Calculadora simples de comissão mensal** espelhando a lógica transparente da página **Minha Economia**.
2. **Operação e Redução de Erros no Pico**:
   - Ex.: *"Por que pedidos somem no WhatsApp sexta à noite e como organizar a fila"*
   - Ex.: *"Impressão térmica automática (58mm/80mm) no Windows sem depender do navegador aberto"*
   - Ex.: *"KDS vs. comanda de papel: quando vale a pena migrar a cozinha"*
3. **Gestão Prática de Restaurante**:
   - Ex.: *"Ficha técnica básica para parar de precificar prato no chute"*
   - Ex.: *"Fluxo de fechamento de caixa com sangria e suprimento sem furos"*
4. **Conformidade e Atendimento Profissional**:
   - Ex.: *"LGPD para restaurantes: o que pode e o que não pode ao enviar promoções no WhatsApp"*

### SEO Técnico e Páginas Comerciais do Site
Garantir páginas claras e indexáveis correspondentes às rotas reservadas do PedeAí:
- `/funcionalidades` (módulos explicados com capturas reais do sistema, sem mockups irreais)
- `/como-funciona` (jornada do pedido em 5 passos)
- `/planos` e `/comparativo-de-planos` (transparência de preços, limites e o que exige credenciais externas)
- `/faq` (dúvidas sobre taxas, WhatsApp oficial Meta, impressoras compatíveis, cancelamento, migração de cardápio PDF)
- `/ajuda` (guias práticos) e `/contato` (integrado à tabela `commercial_leads`)

---

## 3. Funil Comercial e Metas de Referência (Hipóteses)

```mermaid
flowchart LR
  A["Topo: SEO / Conteúdo / Indicação / Outbound Local"] --> B["Lead Qualificado (Site, WhatsApp ou Calculadora)"]
  B --> C["Diagnóstico Rápido (10 min)"]
  C --> D["Demo Prática Personalizada (20 min)"]
  D --> E["Trial / Onboarding Guiado (9 passos)"]
  E --> F["Restaurante Ativo + Primeiro Pedido Real"]
  F --> G["Assinatura Paga + Retenção"]
```

### Definição dos Estágios do Pipeline (`commercial_leads` + CRM Comercial)
| Estágio | Critério de Avanço | Responsável | SLA de Ação |
| --- | --- | --- | --- |
| 1. **Novo Lead** | Formulário `/contato`, cadastro incompleto ou prospecção ativa | Sales / SDR | Resposta em até 2h comerciais |
| 2. **Diagnóstico** | Confirmado: cidade, tipo de operação, volume aproximado de pedidos, uso de impressora Windows e dor principal | Sales | Registro completo no CRM |
| 3. **Demo Agendada** | Data confirmada com tomador de decisão (sócio/gerente) | Sales / AE | Envio de confirmação + link |
| 4. **Demo Realizada** | Percorreu o fluxo fim a fim e recebeu proposta clara de plano | Sales | Envio de resumo em até 2h |
| 5. **Em Onboarding** | Criou conta e iniciou os 9 passos do checklist | Customer Success | Primeiro contato no mesmo dia |
| 6. **Ativo (Ganho)** | Loja publicada + pedido teste/real validado + assinatura confirmada | CS | Handoff estruturado |
| 7. **Perdido / Nutrição** | Motivo obrigatório registrado (`preco`, `sem_decisor`, `contrato_atual`, `hardware_incompativel`, `nao_prioridade`) | Sales | Reabordagem apenas se autorizado |

---

## 4. Roteiro de Demonstração do Produto (20–25 minutos)

Objetivo: mostrar o fluxo operacional **real**, conectado ponta a ponta, evitando tour genérico por menus. Usar ambiente demo com restaurante fictício claramente identificado como *Ambiente de Demonstração*.

### Preparação (5 min antes)
- Aba 1: Loja online mobile-first do restaurante demo.
- Aba 2: Painel `/app` (Dashboard com os 4 blocos limpos → OMS → KDS → Impressão → Minha Economia).
- Aba 3: WhatsApp Sandbox (ou canal oficial de demonstração) com aviso honesto se estiver em modo `sandbox_local`.
- Print Bridge rodando (preview/preview local ou impressora térmica de mesa).

### Sequência da Demo (Fluxo Fim a Fim)

1. **Contexto e Dor (3 min)**
   - Perguntar: *"Hoje como chegam seus pedidos? Quantos passam por marketplace, WhatsApp e salão? Onde mais dá erro na sexta à noite?"*
   - Validar se a conta tem computador Windows e impressora térmica (58mm ou 80mm).

2. **Ato 1 — Pedido Online sem Cadastro Obrigatório (4 min)**
   - Abrir a loja online no formato celular.
   - Escolher um item com adicionais/observação, selecionar bairro (mostrar cálculo de taxa no backend) e finalizar o pedido.
   - Ponto de valor: *"Seu cliente pede rápido pelo link próprio, sem precisar baixar aplicativo e sem pagar comissão por pedido ao PedeAí."*

3. **Ato 2 — OMS Centralizado e KDS (4 min)**
   - Mostrar o pedido chegando instantaneamente no OMS (SSE em tempo real) com alerta sonoro.
   - Avançar status (`Novo` → `Confirmado` → `Em preparo` → `Pronto`).
   - Mostrar a visão de cozinha no **KDS** com timer e prioridade por setor.
   - Reforçar: *"Pedidos da loja, WhatsApp, mesa QR Code e balcão/PDV caem na mesma fila."*

4. **Ato 3 — PedeAí Print Bridge (3 min)**
   - Abrir `/app/impressao` e mostrar o job gerado automaticamente com idempotência.
   - Mostrar o comprovante 58mm/80mm e explicar o diferencial prático: *"Se a impressora acabar o papel ou o Windows reiniciar, o pedido NÃO é perdido: a fila segura e reimprime com auditoria."*

5. **Ato 4 — WhatsApp com IA Padronizada (4 min)**
   - Demonstrar uma conversa simulada/oficial onde o cliente pergunta um item e monta um pedido.
   - Destacar a segurança: *"A IA consulta o seu cardápio real, calcula taxa e total no servidor em centavos e pede confirmação explícita antes de fechar. Se o cliente pedir algo fora do padrão ou reclamar, transfere para atendimento humano."*
   - **Nota de honestidade obrigatória na demo:** explicar que em produção exige conexão com a WhatsApp Business Cloud API da Meta (credenciais próprias do restaurante) e que tarifas de conversas cobradas pela Meta são distintas da mensalidade do PedeAí.

6. **Ato 5 — Área Estratégica "Minha Economia" (3 min)**
   - Abrir **Minha Economia** e ajustar a taxa de referência do marketplace que o próprio cliente informar.
   - Explicar exatamente a fórmula: *"Isto não é promessa de faturamento; é uma estimativa transparente sobre os pedidos que efetivamente passaram pelos seus canais próprios em comparação ao custo de pagar comissão percentual."*

7. **Fechamento e Próximo Passo (3 min)**
   - Recomendar o plano adequado (sem empurrar Enterprise se Essencial ou Operação Completa atender).
   - Propor próximo passo concreto: criar a conta hoje e subir o cardápio (via importação assistida de PDF com revisão manual) para testar em paralelo antes de virar a chave.

---

## 5. Objeções Comuns e Respostas Diretas

| Objeção | Resposta Honesta e Objetiva |
| --- | --- |
| *"Já tenho muitos clientes no marketplace."* | "Não recomendamos sair do marketplace do dia para a noite. Use-o para atrair novos clientes e o PedeAí para fidelizar quem já compra de você (ex.: QR Code na embalagem com link direto), reduzindo a dependência com o tempo." |
| *"Já tenho um sistema de PDV."* | "Se o seu foco inicial for apenas o canal direto, o plano Essencial permite rodar loja online, OMS e impressão em paralelo para testar antes de decidir migrar PDV e KDS." |
| *"Dá muito trabalho cadastrar o cardápio?"* | "Você pode subir seu cardápio em PDF para extração assistida e apenas revisar preços, descrições e adicionais antes de publicar." |
| *"E se a internet cair na hora da impressão?"* | "O Print Bridge mantém fila local offline em SQLite no Windows e reprocessa sem duplicar comandas assim que a conexão volta. E o pedido continua seguro no servidor." |
| *"O WhatsApp oficial tem custo extra?"* | "O PedeAí não cobra comissão por pedido no WhatsApp. Eventuais tarifas de conversa da Meta (WhatsApp Business Cloud API) seguem a tabela oficial da própria Meta na conta do restaurante." |

---

## 6. Estratégia de Parcerias (B2B Local e Ecossistema)

Canais de baixo CAC e alta confiança para restaurantes brasileiros:

1. **Técnicos de TI locais e revendedores de impressoras térmicas / automação comercial**:
   - Sabem exatamente quais restaurantes têm dor com rede/spooler/impressão.
   - Modelo sugerido: comissão de indicação transparente (ex.: 1ª mensalidade ou 10% recorrente enquanto o cliente permanecer ativo — formalizar contrato de parceria/indicação com advogado e contador).
2. **Contadores e consultorias gastronômicas**:
   - Interessados em controle financeiro limpo, ficha técnica e redução de taxas percentuais.
   - Modelo sugerido: material educativo conjunto e acesso de demonstração para consultores.
3. **Agências locais de tráfego/redes sociais para food service**:
   - Precisam de um destino próprio de conversão que não desperdice a verba de anúncio pagando comissão ao marketplace.
   - Modelo sugerido: co-marketing e suporte técnico ágil na ativação da loja online do cliente da agência.
4. **Programa de Indicação "Restaurante indica Restaurante"**:
   - Desconto pontual na mensalidade para ambos somente após a 1ª fatura paga e restaurante indicado ativo (evita fraude).

---

## 7. Métricas de Acompanhamento (Marketing & Sales)
- Leads gerados por canal (SEO, Calculadora, Outbound, Parcerias, Indicação).
- Taxa de comparecimento em demo (*show rate*).
- Taxa de conversão Demo → Onboarding iniciado → Restaurante Ativo (`activate_restaurant`).
- Ciclo médio de venda (dias entre criação do lead e 1ª mensalidade paga).
- Motivos de perda registrados (retroalimentam Produto e Pricing).
- *Proibição:* não inflar métricas com contas de teste internas ou demonstrações.
