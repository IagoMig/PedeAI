# PedeAí — Checklists de LGPD, Privacidade e Conformidade Jurídica

> **AVISO LEGAL OBRIGATÓRIO:** Este documento é um **checklist operacional e de preparação técnica/comercial**, elaborado para organizar requisitos da Lei Geral de Proteção de Dados (LGPD — Lei nº 13.709/2018), Marco Civil da Internet (Lei nº 12.965/2014) e Código de Defesa do Consumidor (CDC — Lei nº 8.078/1990). **Ele NÃO substitui parecer jurídico.** Todos os itens marcados com **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`** exigem revisão formal e redação final por advogado brasileiro regularmente inscrito na OAB antes da publicação ou assinatura com clientes.

---

## 1. Papéis na LGPD (PedeAí vs. Restaurante)

| Contexto de Tratamento | Controlador | Operador |
| --- | --- | --- |
| Dados dos **usuários da plataforma** (donos, gerentes, equipe do restaurante), faturamento SaaS, leads comerciais (`/contato`) | **PedeAí** | Provedores de nuvem, e-mail e pagamento SaaS |
| Dados dos **consumidores finais** do restaurante (nome, telefone, endereço de entrega, histórico de pedidos, feedback, consentimento de marketing) | **Restaurante (Tenant)** | **PedeAí** (processa sob instrução do restaurante via plataforma) |
| Dados de **entregadores / equipe operacional** cadastrados pelo restaurante | **Restaurante (Tenant)** | **PedeAí** |

> **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**: Confirmar no contrato SaaS / DPA (Aditivo de Tratamento de Dados) a delimitação exata de responsabilidades, instruções documentadas, suboperadores e eventuais hipóteses em que o PedeAí atue como controlador independente (ex.: prevenção a fraudes, segurança da plataforma e cumprimento legal).

---

## 2. RoPA — Registro das Operações de Tratamento (Art. 37 da LGPD)

Modelo operacional a ser mantido atualizado pelo Encarregado (DPO) / responsável de privacidade.

| Processo / Tabela no Sistema | Categorias de Titulares | Dados Tratados (Principais) | Finalidade | Base Legal Sugerida (validar) | Compartilhamento / Suboperador | Retenção Proposta (validar) |
| --- | --- | --- | --- | --- | --- | --- |
| Cadastro e acesso (`users`, `tenant_memberships`) | Equipe do restaurante e admins | Nome, e-mail, hash de senha, papel RBAC, logs de acesso | Autenticação, autorização e auditoria de segurança | Execução de contrato (Art. 7º, V) / Legítimo interesse (segurança) | Hospedagem/BD (Supabase/PG) e e-mail transacional | Vigência da conta + prazo legal/prescricional |
| Leads comerciais (`commercial_leads`) | Prospectos B2B | Nome, e-mail, telefone, nome do restaurante, cidade, mensagem | Retorno comercial solicitado pelo titular | Procedimentos preliminares (Art. 7º, V) ou Consentimento | E-mail / CRM interno | Até 12 meses sem interação ou revogação |
| Pedidos e entregas (`customers`, `orders`, `order_items`) | Consumidores finais | Nome, telefone, endereço/bairro, itens, forma de pagamento (sem dados de cartão) | Execução do pedido, entrega/retirada e atendimento | Execução de contrato (Art. 7º, V) | Restaurante (Controlador), entregador designado, Print Bridge local | Operacional ativo + prazo fiscal/legal aplicável |
| Atendimento WhatsApp (`conversations`, `messages`, `bot_sessions`, `handoffs`) | Consumidores finais | Telefone, nome, histórico de mensagens, rascunho de carrinho | Atendimento e formalização de pedido com confirmação explícita | Execução de contrato / Procedimentos preliminares | Meta WhatsApp Business Cloud API; Provedor LLM (quando configurado ao vivo) | Ex.: 12–24 meses (ou anonimização a pedido) |
| Campanhas e fidelidade (`campaigns`, `campaign_deliveries`, opt-in em `customers`) | Consumidores finais | Nome, telefone/e-mail, histórico de compras, status de opt-in/opt-out | Envio de promoções, reativação e cupons | **Consentimento específico e destacado** (Art. 7º, I) — **obrigatório** | Meta WhatsApp / Provedor de e-mail | Até revogação (opt-out) |
| Avaliação / feedback (`customer_feedback`) | Consumidores finais | Nota (1–5), comentário, referência ao pedido | Melhoria de qualidade do atendimento | Legítimo interesse (Art. 7º, IX) | Restaurante (Controlador) | 12–24 meses |
| Solicitações LGPD (`privacy_requests`) | Consumidores finais | Identificador do cliente, tipo (`export`, `correction`, `deletion`, `opt_out`), status, justificativa | Atendimento a direitos dos titulares (Art. 18) | Cumprimento de obrigação legal (Art. 7º, II) | Uso interno + auditoria | 5 anos como evidência de atendimento (validar) |
| Auditoria e segurança (`audit_logs`, `webhook_events`) | Equipe / admins / sistema | `actor_user_id`, papel, ação, justificativa, timestamp, metadados técnicos | Rastreabilidade (merge de clientes, cancelamentos, reimpressões, suporte) | Cumprimento legal / Legítimo interesse (segurança) | Interno | Ex.: 1–5 anos conforme criticidade (validar) |

> **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**: Revisar bases legais finais, especialmente para marketing (opt-in vs. soft opt-in, sendo recomendado opt-in explícito para WhatsApp), prazos de retenção fiscal/cível/trabalhista e eventual necessidade de RIPD (Relatório de Impacto à Proteção de Dados) para uso de IA em conversas.

---

## 3. Checklist Técnico e Operacional de LGPD

### 3.1 Minimização e Segurança por Padrão (Privacy by Design)
- [x] **Não armazenar dados de cartão de pagamento** (PAN, CVV, validade) no banco do PedeAí (`.agents/rules/security-and-multitenancy.md`).
- [x] **Multi-tenancy isolado** com `tenant_id`, PostgreSQL RLS e `FORCE ROW LEVEL SECURITY` em todas as tabelas de negócio.
- [x] **Auditoria registrada** (`audit_logs`) para ações sensíveis: merge de clientes (`customer_merges`), remoção de itens, cancelamentos, reimpressões e acesso administrativo de suporte.
- [x] **QR Code de mesa com token criptográfico** (`qr_token`), impedindo enumeração ou troca arbitrária de mesa via URL.
- [ ] Criptografia em trânsito (TLS 1.2+/HTTPS obrigatório em produção) e em repouso no provedor PostgreSQL/Storage.
- [ ] Minimizar envio de dados pessoais ao provedor de LLM (não enviar endereço completo ou dados desnecessários no prompt quando não forem essenciais para a etapa).
- [ ] Desabilitar armazenamento/treino de dados pelos provedores de IA via contrato/configuração de API comercial (`zero data retention` quando disponível) — **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`** para transferência internacional de dados (Art. 33 LGPD).
- [ ] Política de controle de acesso mínimo (RBAC) aplicada e revisada trimestralmente nos 12 papéis do sistema.

### 3.2 Consentimento para Marketing e Opt-Out
- [ ] Checkbox/registro de consentimento **desmarcado por padrão** e com finalidade clara para comunicações promocionais via WhatsApp/e-mail.
- [ ] Bloquear automaticamente envio de campanhas para clientes sem opt-in ou marcados como `opted_out` em `campaign_deliveries`.
- [ ] Registrar data, hora, canal e texto apresentado no momento do opt-in (prova de consentimento).
- [ ] Permitir descadastro simples (*opt-out*) em toda campanha (ex.: responder "SAIR") e refletir imediatamente no cadastro do cliente.
- [ ] Proibir exportação indiscriminada de base de clientes para uso fora das finalidades autorizadas (permissão `customers.manage` / `reports.export` auditada).

### 3.3 Direitos dos Titulares (Art. 18 — via `privacy_requests`)
- [ ] **Acesso / Portabilidade (`export`)**: procedimento estruturado para exportar em formato legível (JSON/CSV) os dados cadastrais e histórico de pedidos do titular do respectivo tenant.
- [ ] **Correção (`correction`)**: edição de dados cadastrais incompletos ou desatualizados mediante confirmação de identidade.
- [ ] **Eliminação / Anonimização (`deletion`)**:
  - Dados de contato e perfil anonimizados (ex.: nome substituído por `Cliente Anonimizado`, telefone/e-mail/endereço removidos) quando não houver obrigação legal de retenção.
  - Registros fiscais/financeiros de pedidos **preservados apenas pelo prazo legal** sem vínculo identificável desnecessário.
  - Propagar exclusão para backups conforme ciclo natural de expiração (informar isso claramente ao titular).
- [ ] **Revogação de consentimento / Opt-out (`opt_out`)**: efetivação imediata e confirmação ao titular.
- [ ] **Prazo de resposta**: atender solicitação simplificada imediatamente e declaração completa em até **15 dias corridos** (Art. 19, II da LGPD) — **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`** para texto padrão de resposta e casos de recusa motivada.

### 3.4 Retenção e Descarte de Dados
- [ ] Definir rotina automatizada/trimestral de revisão de contas canceladas (ex.: manter dados por 30–60 dias para eventual reativação/exportação, depois encerrar acesso operacional e iniciar descarte/anonimização segura).
- [ ] Limpeza programada de códigos de pareamento expirados (`pairing_code`), tokens temporários e payloads antigos de `webhook_events` já processados.
- [ ] **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**: Confirmar prazos de guarda de registros de aplicação/acesso (Marco Civil: mínimo 6 meses para registros de acesso a aplicações de internet) e dados financeiros/tributários (tipicamente 5 anos conforme legislação tributária/cível).

### 3.5 Resposta a Incidentes de Segurança e Dados Pessoais (Art. 48 LGPD)
- [ ] Canal interno imediato de escalonamento (Segurança + CTO + CEO + Jurídico/DPO).
- [ ] Classificação em até 2 horas: houve acesso não autorizado, vazamento, alteração ou perda de dados pessoais? Quantos tenants/titulares foram afetados?
- [ ] Contenção técnica imediata: revogar credenciais/tokens comprometidos, bloquear IP/endpoint, preservar evidências e logs em ambiente imutável.
- [ ] Avaliação de risco relevante aos titulares.
- [ ] **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**: Comunicação à **ANPD** e aos titulares afetados dentro do prazo regulamentar vigente (Resolução CD/ANPD nº 15/2024 estabelece prazo geral de **3 dias úteis** a partir do conhecimento do incidente para agentes em geral — confirmar prazos e eventual regime diferenciado para agentes de pequeno porte com advogado brasileiro).
- [ ] Registro obrigatório de todos os incidentes (inclusive os não notificáveis) por no mínimo 5 anos conforme regulação aplicável.

---

## 4. Checklist de Termos de Uso (`/termos`)

Itens que devem constar na minuta final submetida ao jurídico:

- [ ] Identificação completa da pessoa jurídica fornecedora do PedeAí (razão social, CNPJ, endereço, e-mail de contato). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Objeto claro: licenciamento de uso de software SaaS multi-tenant para gestão de restaurantes + utilitário desktop Windows (`PedeAí Print Bridge`).
- [ ] Regras de cadastro, veracidade das informações, confidencialidade de credenciais e proibição de compartilhamento indevido de senhas.
- [ ] Descrição dos planos, limites (`max_locations`, `max_staff`, `max_orders_month`), regras de uso justo (*fair use*) para IA e mensageria.
- [ ] Esclarecimento expresso de que o **PedeAí não é intermediador de pagamentos nem responsável por produtos alimentícios, entrega, alvarás, nota fiscal ou tributos do restaurante**. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Regras sobre integrações de terceiros (Meta WhatsApp, provedores de pagamento, LLM): dependência de credenciais do próprio restaurante e indisponibilidades fora do controle do PedeAí.
- [ ] Propriedade intelectual (código, marca, layout, Print Bridge pertencem ao PedeAí; cardápio, marca e dados comerciais pertencem ao restaurante).
- [ ] Condutas proibidas (spam, engenharia reversa, tentativa de quebra de isolamento multi-tenant, venda de produtos ilícitos).
- [ ] Suspensão, encerramento, inadimplência e disponibilidade de exportação de dados após cancelamento. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Limitação de responsabilidade, garantias e SLA realista (sem promessa de 100% de disponibilidade). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Foro competente, lei aplicável e regras de alteração dos Termos com aviso prévio. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**

---

## 5. Checklist de Política de Privacidade (`/privacidade`)

- [ ] Versão, data de vigência e histórico de atualizações.
- [ ] Quem somos (Controlador) e canal do **Encarregado / DPO** (ex.: `privacidade@pedeai.com.br` — criar caixa monitorada antes do lançamento).
- [ ] Diferenciação clara em linguagem simples entre dados tratados pelo PedeAí como Controlador vs. como Operador do restaurante.
- [ ] Quais dados coletamos (diretamente, automaticamente via sessão/cookies essenciais e de terceiros) e para quais finalidades.
- [ ] Cookies e armazenamento local utilizados (diferenciar cookies estritamente necessários de eventuais cookies analíticos com consentimento).
- [ ] Lista transparente de categorias de operadores/suboperadores (hospedagem/banco PostgreSQL, e-mail transacional, provedor de pagamentos SaaS, Meta WhatsApp quando conectado, provedor LLM quando conectado).
- [ ] Transferência internacional de dados (ex.: nuvem/API hospedada fora do Brasil) e salvaguardas aplicáveis. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Medidas de segurança aplicadas (resumo compreensível, sem expor vulnerabilidades).
- [ ] Direitos dos titulares e como exercê-los (para consumidores finais, orientar também contato direto com o restaurante controlador).
- [ ] Prazos de retenção e critérios de descarte. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**

---

## 6. Checklist de Contratos SaaS e Integrações

### 6.1 Contrato / Termo Comercial SaaS B2B (Restaurantes)
- [ ] Condições comerciais: mensalidade vs. anual, data de vencimento, reajuste anual (ex.: IPCA ou índice definido). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Política de reembolso / direito de arrependimento (quando aplicável em contratação online — avaliar CDC vs. relação B2B com advogado). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Política de inadimplência (espelhando `docs/business/cfo-saas-financial-model.md`: carência, aviso, restrição gradual e suspensão).
- [ ] **Aditivo de Tratamento de Dados (DPA)** detalhando instruções do Controlador, medidas de segurança, notificação de incidentes entre Operador e Controlador, auxílio em `privacy_requests` e devolução/exclusão ao término. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Cláusula específica sobre **IA e revisão humana**: importação de PDF exige revisão manual do restaurante antes de publicar; WhatsApp IA segue dados cadastrados pelo próprio restaurante e regras de confirmação explícita. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Cláusula de acesso administrativo de suporte (somente mediante solicitação/necessidade, com justificativa registrada em `audit_logs`).

### 6.2 Contratos e Termos de Integrações / Terceiros
- [ ] **Meta WhatsApp Business Cloud API**: aceitar Termos Comerciais da Meta e Política de Mensagens Comerciais (não enviar spam, respeitar templates aprovados e janela de 24h).
- [ ] **Provedor LLM (Gemini / OpenAI)**: usar exclusivamente API paga/empresarial com cláusulas contratuais adequadas de privacidade (não usar planos gratuitos que permitam reaproveitar prompts para treino de modelos). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] **Provedor de Pagamentos (Stripe / Mercado Pago / Asaas)**: contrato próprio, conferência de webhook HMAC e validação PCI-DSS no escopo do provedor (PedeAí fora do escopo de guarda de cartão).
- [ ] **Parcerias / Comissionamento de Indicação**: contrato simples de indicação/parceria prevendo vedação de promessas enganosas e regras tributárias de nota fiscal. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**

### 6.3 Pendências Jurídicas Adicionais (Pré-Lançamento)
- [ ] Registro da marca **PedeAí** junto ao **INPI** (verificação de anterioridade nas classes aplicáveis de software/SaaS). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Definição societária, CNAEs e regime tributário junto a advogado e contador. **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Verificação de obrigatoriedade de **nomeação de Encarregado (DPO)** e eventual enquadramento em regime diferenciado de agente de pequeno porte (Resolução CD/ANPD nº 2/2022). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
- [ ] Revisão das comunicações do site e página **Minha Economia** quanto ao CDC/CONAR (comparações transparentes sem publicidade enganosa). **`[VALIDAÇÃO JURÍDICA OBRIGATÓRIA]`**
