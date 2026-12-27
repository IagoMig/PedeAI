# PedeAí — Onboarding, Treinamento e Customer Success

Este guia operacionaliza a ativação de novos restaurantes no **PedeAí**, seguindo exatamente os **9 passos do checklist inteligente** definidos em `ONBOARDING_STEPS` (`src/shared/constants.ts`), além do treinamento rápido por papel RBAC e práticas de retenção/suporte.

---

## 1. Roteiro de Onboarding (Os 9 Passos do Checklist Inteligente)

**Meta de ativação (Time-to-First-Order):** concluir os passos essenciais em até **48 horas** após a criação da conta e acompanhar o **primeiro turno real de pico** em até **7 dias**.

| # | Chave (`ONBOARDING_STEPS`) | Etapa e Rota no Sistema | Ação Prática / Critério de Conclusão | Duração Estimada |
| :---: | --- | --- | --- | :---: |
| **1** | `create_restaurant` | **Criar restaurante** (`/onboarding`) | Preencher nome, `slug` da loja (não reservado), endereço base, horário de funcionamento, telefone e fuso horário. | 5 min |
| **2** | `import_menu` | **Importar cardápio** (`/app/cardapio?tab=importar`) | Subir cardápio em PDF para extração assistida (ou criar categorias manualmente). Nunca publicar direto sem revisar. | 10 min |
| **3** | `review_products` | **Revisar produtos** (`/app/cardapio`) | Conferir manualmente nomes, descrições, **preços**, grupos de adicionais/complementos, fotos e setor de preparo (cozinha/bar). | 20–40 min |
| **4** | `configure_delivery` | **Configurar entrega** (`/app/delivery`) | Cadastrar bairros/zonas atendidas, taxa de entrega, pedido mínimo e prazo estimado; habilitar retirada se aplicável. | 10 min |
| **5** | `configure_payments` | **Configurar pagamentos** (`/app/configuracoes?tab=pagamentos`) | Ativar formas aceitas na entrega/retirada (Pix, dinheiro c/ troco, débito, crédito). Para pagamento online, conectar provedor com credenciais reais ou manter em `awaiting_credentials`. | 5–10 min |
| **6** | `connect_whatsapp` | **Conectar WhatsApp** (`/app/whatsapp`) | *(Opcional no Essencial; prioritário no Operação Completa/Enterprise)* Validar status da Meta WhatsApp Cloud API (`connected_live` com credenciais reais ou testar fluxo em `sandbox_local`) e configurar regras de handoff humano. | 15–30 min* |
| **7** | `configure_printing` | **Configurar impressão** (`/app/impressao`) | Instalar **PedeAí Print Bridge** no Windows, gerar `pairing_code`, parear máquina, cadastrar impressora térmica (58mm/80mm, USB/rede/spooler), definir setores e imprimir comanda de teste. | 15 min |
| **8** | `test_store` | **Testar loja** (`/app/configuracoes?tab=loja`) | Fazer **1 pedido teste completo** ponta a ponta (loja mobile → OMS → KDS → Print Bridge) e depois cancelar/limpar o pedido teste. | 5 min |
| **9** | `activate_restaurant` | **Ativar restaurante** (`/app/configuracoes?tab=loja`) | Publicar loja, compartilhar link oficial (bio do Instagram, resposta automática, QR Code na sacola/mesa) e confirmar equipe cadastrada com papéis corretos. | 5 min |

*\*Nota:* a aprovação da conta Meta Business Manager pode levar dias por depender de terceiros. Não travar o lançamento da **loja online + OMS + impressão** esperando a aprovação do WhatsApp oficial.

### Marcos de Acompanhamento CS Pós-Cadastro
- **D+0 (Boas-vindas)**: enviar link do checklist, vídeo curto (se houver) e agendar call opcional de 30 min para cardápio/impressão.
- **D+2 (Check de ativação)**: verificar se parou em algum passo (gargalos mais comuns: `review_products` e `configure_printing`).
- **D+7 (Pós-primeiro fim de semana)**: checar se houve erro de taxa, atraso de comanda ou dúvida no caixa/KDS; revisar primeiros dados da área **Minha Economia**.
- **D+30 (Revisão de valor)**: apresentar resumo real de pedidos próprios, canais mais usados, performance de impressão e oportunidades de cupons/fidelidade (sempre respeitando opt-in LGPD).

---

## 2. Guia de Treinamento Rápido por Função (RBAC)

Cada colaborador deve receber usuário próprio e apenas o papel adequado (nunca compartilhar a conta `owner`). Treinamentos de **10 a 15 minutos** focados na prática real:

### 2.1 Atendimento (`attendant`) — ~15 min
- Monitorar chegada de novos pedidos em tempo real (alerta visual e sonoro).
- Confirmar pedidos e verificar observações do cliente (alergias, ponto da carne, troco).
- Lançar pedido manual/telefone/balcão corretamente com bairro e forma de pagamento.
- No WhatsApp: entender quando a conversa está em `bot` vs. `handoff_requested`, assumir atendimento humano, resolver e encerrar.
- Regra de ouro: nunca prometer prazo ou desconto sem validação no sistema.

### 2.2 Garçom (`waiter`) — ~10 min
- Acessar no celular a visão de salão/mesas.
- Abrir mesa (ou identificar pedido iniciado via QR Code seguro da mesa).
- Lançar rodadas de itens/bebidas por categoria e observações — conferir que cozinha e bar recebem separados.
- Solicitar fechamento, transferência de mesa ou divisão de conta conforme permissão.
- Registrar ocorrência ao solicitar remoção de item (toda remoção exige auditoria).

### 2.3 Cozinha / Bar (`kitchen`) — ~10 min
- Manter tela do **KDS** fixa no setor correto (cozinha ou bar).
- Ler cartões por ordem de chegada e atenção aos **timers de espera** e prioridades.
- Avançar status (`Confirmado` → `Em preparo` → `Pronto`) assim que finalizar o prato — isso aciona expedição/garçom.
- Saber o que fazer se uma impressora térmica acabar o papel: **continuar operando pelo KDS** (nenhum pedido some) e avisar o caixa para repor bobina e acionar reimpressão auditada.

### 2.4 Caixa / PDV (`cashier`) — ~15 min
- **Abertura de caixa**: informar fundo inicial antes do primeiro atendimento.
- Operar **PDV rápido** para pedidos de balcão e fechamento de mesas/comandas.
- Registrar **sangria** (retirada) e **suprimento** (entrada) com justificativa clara.
- Aplicar apenas descontos autorizados (cancelamentos e descontos maiores exigem papel `manager`/`owner`).
- **Fechamento de caixa**: conferir contagem física (dinheiro) e comprovantes (Pix/cartão) contra os totais calculados pelo sistema; reportar qualquer divergência para conciliação financeira.

### 2.5 Gerente / Proprietário (`manager` / `owner`) — ~20 min
- Interpretar os **4 blocos do Dashboard inicial**: pedidos em andamento, situação operacional, resumo financeiro enxuto e economia estimada com comissões.
- Pausar/reativar loja rapidamente em caso de sobrecarga ou falta de insumos (em vez de cancelar pedidos em lote).
- Consultar `audit_logs` para cancelamentos, reimpressões e ajustes de clientes.
- Respeitar LGPD em campanhas de marketing (`opt-in` obrigatório) e solicitações em `privacy_requests`.

---

## 3. Prevenção de Churn e Sinais de Risco

Restaurantes cancelam principalmente nos primeiros **60–90 dias** quando não mudam o hábito operacional. Monitorar semanalmente:

| Sinal de Alerta (Health Score) | Nível de Risco | Ação Proativa de CS |
| --- | :---: | --- |
| Não concluiu os passos `review_products` ou `configure_printing` após 4 dias | **Alto** | Contato ativo + sessão guiada de 20 min para finalizar cardápio ou Print Bridge |
| Zero pedidos reais nos últimos 7 dias (estando com loja ativa) | **Alto** | Verificar se loja está pausada por engano, se link foi divulgado ou se equipe abandonou o painel |
| Print Bridge `offline` repetidamente em horário comercial | **Médio-Alto** | Auxiliar diagnóstico (USB/IP/spooler/antivírus) antes que vire frustração na sexta à noite |
| Queda > 40% no volume de pedidos próprios mês a mês (ajustado por sazonalidade) | **Médio** | Revisar cardápio/preços/taxa de entrega e sugerir ação simples de recompra (QR Code na sacola ou cupom com opt-in) |
| Múltiplos tickets de suporte do mesmo tipo ou falha de pagamento SaaS (`payment.failed`) | **Alto** | Contato humano empático + priorizar correção técnica ou atualização do meio de pagamento |
| Troca de gerente ou alta rotatividade de equipe | **Médio** | Oferecer reciclagem rápida de 15 min para os novos atendentes/garçons |

### Práticas de Retenção (Sem Spam)
- Não ligar toda semana sem motivo: todo contato de CS deve trazer **valor prático** (um alerta resolvido, uma dica de configuração ou resumo objetivo do mês).
- Quando um cliente pedir cancelamento, fazer **offboarding respeitoso**:
  - Entender o motivo real (preço, falta de recurso, fechamento do restaurante, dificuldade de uso).
  - Se for dúvida técnica ou uso parcial do sistema, oferecer ajuste de plano (ex.: downgrade temporário para Essencial) ou treinamento.
  - Se mantiver a decisão, orientar claramente sobre exportação de dados autorizados e encerrar sem fricção abusiva.

---

## 4. Operação de Suporte Estruturado

### Canais e Registro
- Todo chamado oficial deve ser registrado em **`support_tickets`** (com histórico em `support_ticket_messages`) para manter contexto entre CS, Operações e Engenharia.
- **Acesso administrativo de suporte (impersonation / diagnóstico)**: permitido apenas quando necessário para atender ticket aberto, com justificativa obrigatória registrada em `audit_logs`.

### Prioridades e SLAs Alvo (Horário Comercial vs. Pico)

> **Ajuste realista para fase inicial:** definir horários de atendimento claramente nos Termos e na página `/ajuda` (evitar prometer suporte 24/7 sem equipe de plantão real).

| Prioridade (`support_tickets.priority`) | Exemplos | Primeira Resposta (Alvo) | Resolução / Contorno (Alvo) |
| --- | --- | --- | --- |
| **`urgent`** | Loja fora do ar, pedido não entra no OMS, fila de impressão totalmente parada em horário de pico | <= 15–30 min (janela operacional) | <= 2h |
| **`high`** | Falha de integração WhatsApp ao vivo, erro no fechamento de caixa, webhook de pagamento travado | <= 2h | <= 8h úteis |
| **`normal`** | Dúvida de configuração de bairro/adicional, reenvio de convite, importação de cardápio | <= 8h úteis | <= 2 dias úteis |
| **`low`** | Sugestão de melhoria, dúvida sobre relatório secundário | <= 1 dia útil | <= 5 dias úteis |

### Fluxo de Escalonamento (N1 → N2 → N3)
1. **N1 (Customer Success / Atendimento)**: resolve onboarding, dúvidas de uso, cadastro de cardápio, status de impressora Windows e configurações básicas.
2. **N2 (Operations / Técnico)**: analisa logs de Print Bridge, pareamento de rede TCP 9100/USB, webhooks em `retrying`/`dlq`, status de credenciais Meta/gateway.
3. **N3 (Engenharia / CTO)**: bugs de aplicação, regressões, ajustes em banco/RLS ou incidentes `platform_incidents`.

### Base de Conhecimento Mínima (`/ajuda`)
Manter guias curtos (1 página cada, com passos numerados):
1. Como importar e revisar seu cardápio em PDF sem erros.
2. Como instalar, parear e testar o PedeAí Print Bridge no Windows (58mm/80mm).
3. Como configurar bairros, taxas de entrega e horários.
4. O que fazer se a impressora ficar offline (reimpressão segura + uso do KDS).
5. Diferença entre `sandbox_local`, `awaiting_credentials` e `connected_live` no WhatsApp e pagamentos.
6. Como abrir, fazer sangria/suprimento e fechar o caixa.
7. Como criar cupons e campanhas respeitando o consentimento LGPD.
