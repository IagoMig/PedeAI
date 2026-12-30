import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Minus, Search } from 'lucide-react';
import { PublicSiteLayout } from '../../layouts/PublicSiteLayout';
import { Badge, Button, Field, Input, Textarea, useToast } from '../../design-system';
import { apiFetch } from '../../lib/api';
import { OFFICIAL_PLAN_CARDS } from '../app/SystemPages';

export function FeaturesPage() {
  const modules = [
    ['Loja digital estilo app', 'Visual de aplicativo mobile mesmo no computador, com banner, cor da marca, fotos e pedido sem cadastro.'],
    ['Tela de pedidos clara', 'Todos os pedidos da loja, WhatsApp, mesa e balcão organizados com fotos e alerta sonoro.'],
    ['WhatsApp automatizado', 'Atende clientes usando seu cardápio e taxas reais, pedindo confirmação antes de criar o pedido.'],
    ['Importação de cardápio PDF', 'Envie o PDF do seu cardápio e revise os produtos antes de publicar.'],
    ['Impressão automática', 'Comandas térmicas 58mm e 80mm apenas com texto limpo para cozinha e caixa no Windows.'],
    ['Bairros automáticos', 'Digite sua cidade e o sistema puxa todos os bairros automaticamente para configurar a entrega.'],
    ['Salão e QR Code', 'Mesas com QR Code exclusivo, comandas abertas e chamada de garçom.'],
    ['PDV e Caixa', 'Venda rápida de balcão com cálculo de troco, abertura e fechamento de caixa.'],
    ['Tela da Cozinha (KDS)', 'Acompanhamento de preparo separado por cozinha, bar e expedição.'],
    ['Estoque simples', 'Controle de quantidades e ficha técnica opcional para ingredientes.'],
    ['Clientes e Cupons', 'Cadastro automático de clientes, cupons de desconto e fidelidade.'],
    ['Financeiro e Economia', 'Resumo claro de vendas, despesas e economia com taxas de aplicativos.'],
  ];
  return (
    <PublicSiteLayout>
      <div className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-16">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Funcionalidades</h1>
          <p className="mt-2 text-base text-[#EAD7C3] max-w-xl">
            Tudo integrado em um único painel simples para a rotina do restaurante.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-6xl px-4 sm:px-6 py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {modules.map(([title, desc]) => (
            <div key={title} className="surface-elevated p-6 space-y-2">
              <h3 className="text-base font-bold text-[#252525]">{title}</h3>
              <p className="text-sm text-[#6B6B6B] leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function HowItWorksPage() {
  const steps = [
    ['Cadastre seu restaurante', 'Informe o nome da loja, escolha sua cor, banner e digite sua cidade para carregar todos os bairros automaticamente.'],
    ['Monte ou importe o cardápio', 'Cadastre seus produtos ou envie um PDF para importar rapidamente.'],
    ['Compartilhe seu link', 'Seus clientes fazem pedidos em uma tela rápida igual aos aplicativos de delivery, pelo celular ou computador.'],
    ['Receba e imprima na hora', 'Os pedidos chegam na tela com som e imprimem a comanda limpa direto na cozinha.'],
  ];
  return (
    <PublicSiteLayout>
      <div className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-16">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight">Como funciona</h1>
          <p className="mt-2 text-base text-[#EAD7C3]">
            Coloque seu restaurante para vender no mesmo dia em quatro passos simples.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-14 space-y-8">
        <div className="divide-y divide-[#E5E3DF] surface-elevated overflow-hidden">
          {steps.map(([t, d]) => (
            <div key={t} className="p-6 space-y-1.5 bg-white">
              <h3 className="text-lg font-bold text-[#5B1728]">{t}</h3>
              <p className="text-sm text-[#6B6B6B] leading-relaxed">{d}</p>
            </div>
          ))}
        </div>
          <Link to="/cadastro">
            <Button size="xl">Começar grátis</Button>
          </Link>
      </div>
    </PublicSiteLayout>
  );
}

export function PlansPage() {
  return (
    <PublicSiteLayout>
      <section className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-16 text-center">
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Planos claros e sem comissão
          </h1>
          <p className="mt-3 text-base text-[#EAD7C3] max-w-xl mx-auto">
            Teste grátis por 2 meses ou escolha o Plano Pro com WhatsApp incluso.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-14 space-y-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {OFFICIAL_PLAN_CARDS.map((card) => (
            <div
              key={card.slug}
              className={`rounded-3xl p-8 flex flex-col justify-between ${
                card.recommended
                  ? 'bg-[#3D0D1B] text-white wine-stage-shadow'
                  : 'surface-elevated text-[#252525] bg-white'
              }`}
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-xl font-extrabold">{card.name}</h2>
                  {card.recommended && (
                    <span className="rounded-full bg-white text-[#3D0D1B] px-3 py-1 text-xs font-bold">
                      Recomendado
                    </span>
                  )}
                </div>

                <div>
                  <span className="font-display text-4xl font-extrabold tabular-nums">
                    {card.headlinePrice}
                  </span>
                  <span
                    className={`ml-1.5 text-sm ${
                      card.recommended ? 'text-white/75' : 'text-[#6B6B6B]'
                    }`}
                  >
                    {card.priceSuffix}
                  </span>
                  <p
                    className={`mt-2 text-xs font-medium ${
                      card.recommended ? 'text-[#EAD7C3]' : 'text-[#5B1728]'
                    }`}
                  >
                    {card.billingSummary}
                  </p>
                </div>

                <ul
                  className={`space-y-2.5 pt-5 border-t text-sm ${
                    card.recommended ? 'border-white/15' : 'border-[#E5E3DF]'
                  }`}
                >
                  {card.includedFeatures.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5">
                      <Check
                        className={`h-4 w-4 shrink-0 mt-0.5 ${
                          card.recommended ? 'text-white' : 'text-[#5B1728]'
                        }`}
                      />
                      <span>{feat}</span>
                    </li>
                  ))}
                  {(card.excludedFeatures || []).map((ex) => (
                    <li
                      key={ex}
                      className={`text-xs pt-1 ${
                        card.recommended ? 'text-white/70' : 'text-[#6B6B6B]'
                      }`}
                    >
                      Obs: {ex}
                    </li>
                  ))}
                </ul>
              </div>

              <Link to={`/cadastro?plano=${card.slug}`} className="mt-8 block">
                <Button variant={card.recommended ? 'inverse' : 'primary'} size="lg" className="w-full">
                  {card.slug === 'free' ? 'Começar 2 meses grátis' : card.ctaLabel}
                </Button>
              </Link>
            </div>
          ))}
        </div>

        <div className="text-center">
          <Link to="/comparativo-de-planos" className="text-sm font-bold text-[#5B1728] hover:underline">
            Ver comparativo completo dos planos
          </Link>
        </div>
      </section>
    </PublicSiteLayout>
  );
}

export function PlanComparisonPage() {
  const rows: Array<[string, string | boolean, string | boolean, string | boolean]> = [
    ['Valor mensal equivalente', 'Grátis por 2 meses', 'R$ 89,90/mês', 'R$ 69,90/mês'],
    ['Forma de cobrança', 'Sem cobrança nos 2 meses', 'Cartão mensal (R$ 89,90)', 'Cartão anual antecipado (R$ 838,80)'],
    ['Loja online estilo app e Pedidos', true, true, true],
    ['Importação de cardápio em PDF', true, true, true],
    ['Impressão automática Windows', true, true, true],
    ['Delivery com bairros automáticos', true, true, true],
    ['Mesas com QR Code, PDV e Cozinha', true, true, true],
    ['Estoque, Clientes, Cupons e Financeiro', true, true, true],
    ['Integração e automação de WhatsApp', false, true, true],
  ];

  const Cell = ({ val }: { val: boolean | string }) => {
    if (typeof val === 'string') return <span className="text-xs font-semibold text-[#252525]">{val}</span>;
    return val ? (
      <Check className="h-4 w-4 text-[#5B1728] mx-auto" />
    ) : (
      <Minus className="h-4 w-4 text-[#B4B0A8] mx-auto" />
    );
  };

  return (
    <PublicSiteLayout>
      <section className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 py-14">
          <h1 className="text-3xl font-extrabold tracking-tight">Comparativo de planos</h1>
        </div>
      </section>

      <div className="mx-auto max-w-5xl px-4 sm:px-6 py-12 space-y-8">
        <div className="surface-elevated overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#E5E3DF] text-left bg-[#FAF9F7]">
                <th className="py-4 px-5 font-bold">Recurso</th>
                <th className="py-4 px-4 font-bold text-center">Plano Free</th>
                <th className="py-4 px-4 font-bold text-center text-[#5B1728] bg-[#F4ECEE]/60">Plano Pro</th>
                <th className="py-4 px-4 font-bold text-center">Plano Pro Anual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E3DF]">
              {rows.map(([label, freeVal, proVal, annualVal]) => (
                <tr key={label}>
                  <td className="py-3.5 px-5 font-medium">{label}</td>
                  <td className="py-3.5 px-4 text-center"><Cell val={freeVal} /></td>
                  <td className="py-3.5 px-4 text-center bg-[#F4ECEE]/30"><Cell val={proVal} /></td>
                  <td className="py-3.5 px-4 text-center"><Cell val={annualVal} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function FaqPage() {
  const faqs = [
    ['Como funcionam os 2 meses grátis do Plano Free?', 'Você usa todo o sistema sem limite de pedidos ou produtos durante 2 meses. Apenas a automação de WhatsApp é exclusiva do Plano Pro.'],
    ['Como funciona o pagamento do Plano Pro Anual?', 'O valor equivale a R$ 69,90 por mês, cobrado de forma anual antecipada no cartão de crédito no total de R$ 838,80 por ano.'],
    ['O Pedi cobra porcentagem sobre as vendas?', 'Não. Você paga apenas o valor fixo do plano escolhido.'],
    ['O cliente precisa baixar aplicativo ou criar conta?', 'Não. Sua loja abre direto no navegador com visual de aplicativo mobile tanto no celular quanto no computador.'],
  ];
  return (
    <PublicSiteLayout>
      <div className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-14">
          <h1 className="text-3xl font-extrabold tracking-tight">Perguntas frequentes</h1>
        </div>
      </div>
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-12">
        <div className="surface-elevated divide-y divide-[#E5E3DF] overflow-hidden">
          {faqs.map(([q, a]) => (
            <div key={q} className="p-6 space-y-1.5 bg-white">
              <h3 className="text-base font-bold text-[#252525]">{q}</h3>
              <p className="text-sm text-[#6B6B6B] leading-relaxed">{a}</p>
            </div>
          ))}
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function ContactPage() {
  const { toast } = useToast();
  const [form, setForm] = useState({ name: '', email: '', phone: '', restaurantName: '', city: '', message: '' });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    try {
      await apiFetch('/api/v1/public/leads', { method: 'POST', json: form });
      setSent(true);
      toast('Mensagem enviada.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <PublicSiteLayout>
      <div className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-2xl px-4 sm:px-6 py-14">
          <h1 className="text-3xl font-extrabold tracking-tight">Contato</h1>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-4 sm:px-6 py-12">
        {sent ? (
          <div className="surface-elevated p-10 text-center space-y-2">
            <Badge tone="success">Enviado</Badge>
            <h2 className="text-lg font-bold text-[#252525] pt-2">Recebemos sua mensagem</h2>
            <p className="text-sm text-[#6B6B6B]">Nossa equipe retornará em breve.</p>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="surface-elevated p-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Nome"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="E-mail"><Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
              <Field label="WhatsApp"><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
              <Field label="Restaurante"><Input value={form.restaurantName} onChange={(e) => setForm({ ...form, restaurantName: e.target.value })} /></Field>
            </div>
            <Field label="Cidade"><Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
            <Field label="Mensagem"><Textarea value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></Field>
            <Button type="submit" size="lg" disabled={sending}>{sending ? 'Enviando...' : 'Enviar'}</Button>
          </form>
        )}
      </div>
    </PublicSiteLayout>
  );
}

export function HelpCenterPage() {
  const [q, setQ] = useState('');
  const articles = [
    ['Cardápio', 'Como importar produtos de um PDF'],
    ['Loja', 'Como trocar o banner e a cor da sua loja'],
    ['Delivery', 'Como puxar os bairros da sua cidade automaticamente'],
    ['Impressão', 'Como conectar a impressora térmica no Windows'],
    ['Planos', 'Como funcionam os planos Free, Pro e Pro Anual'],
  ].filter(([cat, title]) => `${cat} ${title}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <PublicSiteLayout>
      <div className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-14">
          <h1 className="text-3xl font-extrabold tracking-tight">Central de ajuda</h1>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-12 space-y-6">
        <div className="relative">
          <Search className="h-4 w-4 text-[#6B6B6B] absolute left-3.5 top-3.5" />
          <Input className="pl-10" placeholder="Buscar tópico..." value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="surface-elevated divide-y divide-[#E5E3DF] overflow-hidden">
          {articles.map(([cat, title]) => (
            <div key={title} className="p-5 flex items-center justify-between gap-4 bg-white">
              <div>
                <span className="text-xs font-bold text-[#5B1728]">{cat}</span>
                <p className="text-sm font-semibold text-[#252525] mt-0.5">{title}</p>
              </div>
              <Link to="/cadastro" className="text-xs font-semibold text-[#702C3B] hover:underline shrink-0">
                Abrir
              </Link>
            </div>
          ))}
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function TermsPage() {
  return (
    <PublicSiteLayout>
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-16 space-y-4 text-sm leading-relaxed text-[#252525]">
        <h1 className="text-3xl font-extrabold tracking-tight">Termos de Uso</h1>
        <p>O Pedi oferece sistema online para cardápio digital, gestão de pedidos, salão, caixa, fila de impressão e controle financeiro de restaurantes.</p>
        <p>O Plano Free oferece 2 meses gratuitos com recursos operacionais liberados (exceto WhatsApp). O Plano Pro está disponível na cobrança mensal de R$ 89,90 ou anual antecipada de R$ 838,80 (equivalente a R$ 69,90 por mês).</p>
        <p>Comandas impressas são documentos operacionais de conferência e não substituem nota fiscal.</p>
      </div>
    </PublicSiteLayout>
  );
}

export function PrivacyPage() {
  return (
    <PublicSiteLayout>
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-16 space-y-4 text-sm leading-relaxed text-[#252525]">
        <h1 className="text-3xl font-extrabold tracking-tight">Política de Privacidade</h1>
        <p>Os dados de cada restaurante e seus clientes permanecem isolados com segurança e utilizados apenas para operação dos pedidos e gestão autorizada.</p>
        <p>O Pedi não armazena dados de cartão de crédito. Pagamentos de assinaturas são processados por gateways externos.</p>
      </div>
    </PublicSiteLayout>
  );
}

export function SecurityTechPage() {
  const specs = [
    [
      'Privacidade e Conformidade LGPD',
      'Coleta mínima de dados para entrega, registro explícito de consentimento para comunicações promocionais, histórico auditado de alterações sensíveis e ferramentas de atendimento aos direitos de privacidade do titular.',
    ],
    [
      'Atualização em Tempo Real',
      'Conexão contínua entre a loja pública, o atendimento via WhatsApp, a central de pedidos e a tela da cozinha para chegada instantânea de novos pedidos com alerta sonoro.',
    ],
    [
      'Isolamento de Dados por Restaurante',
      'Arquitetura multi-tenant com isolamento por linha diretamente no banco de dados PostgreSQL (Row-Level Security) e validação de preços e permissões exclusivamente no servidor.',
    ],
    [
      'Impressão Térmica no Windows',
      'Compatibilidade com impressoras térmicas USB e rede em bobinas de 58 mm e 80 mm através do Pedi Print Bridge, com fila resiliente para que nenhum pedido seja perdido caso a impressora fique sem papel.',
    ],
    [
      'Segurança em Pagamentos',
      'Nenhum número de cartão de crédito é armazenado nos servidores do Pedi. As cobranças de assinatura utilizam provedores homologados externos.',
    ],
  ];

  return (
    <PublicSiteLayout>
      <div className="bg-[#4B010E] text-[#F7EDDB]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-14">
          <h1 className="text-3xl font-extrabold tracking-tight">Segurança, LGPD e Informações Técnicas</h1>
          <p className="mt-2 text-sm text-[#EAD7C3]">
            Detalhes técnicos de funcionamento, proteção de dados e infraestrutura da plataforma.
          </p>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-12">
        <div className="surface-elevated divide-y divide-[#E5E3DF] overflow-hidden">
          {specs.map(([title, desc]) => (
            <div key={title} className="p-6 space-y-1.5 bg-white">
              <h2 className="text-base font-bold text-[#5B1728]">{title}</h2>
              <p className="text-sm text-[#6B6B6B] leading-relaxed">{desc}</p>
            </div>
          ))}
        </div>
      </div>
    </PublicSiteLayout>
  );
}
