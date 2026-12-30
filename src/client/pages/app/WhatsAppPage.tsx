import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Bot,
  Check,
  FileText,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatBRL } from '../../../shared/utils';
import {
  Badge,
  Button,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Tabs,
  Textarea,
  useToast,
} from '../../design-system';

interface DaySchedule {
  open: string;
  close: string;
  enabled: boolean;
}

const WEEKDAY_CONFIG: Array<{ key: string; label: string }> = [
  { key: 'mon', label: 'Segunda-feira' },
  { key: 'tue', label: 'Terça-feira' },
  { key: 'wed', label: 'Quarta-feira' },
  { key: 'thu', label: 'Quinta-feira' },
  { key: 'fri', label: 'Sexta-feira' },
  { key: 'sat', label: 'Sábado' },
  { key: 'sun', label: 'Domingo' },
];

function createDefaultServiceHours(): Record<string, DaySchedule> {
  return {
    mon: { open: '18:00', close: '23:30', enabled: true },
    tue: { open: '18:00', close: '23:30', enabled: true },
    wed: { open: '18:00', close: '23:30', enabled: true },
    thu: { open: '18:00', close: '23:30', enabled: true },
    fri: { open: '18:00', close: '23:30', enabled: true },
    sat: { open: '18:00', close: '23:30', enabled: true },
    sun: { open: '18:00', close: '23:30', enabled: true },
  };
}

interface ChatbotSettings {
  enabled: boolean;
  botName: string;
  personality: 'friendly' | 'objective' | 'casual' | 'formal' | 'family';
  useEmojis: boolean;
  greetingMessage: string | null;
  closingMessage: string | null;
  fallbackMessage: string | null;
  outOfHoursMessage: string | null;
  pickupInstructions: string | null;
  pixInstructions: string | null;
  customRules: string | null;
  faqs: Array<{ question: string; keywords: string[]; answer: string }>;
  maxFallbackAttempts: number;
  autoSendMenuPdf: boolean;
  notifyOrderStatus: boolean;
  debounceWindowMs: number;
  allowFreeNotes: boolean;
  suggestUpsell: boolean;
  serviceHours: Record<string, DaySchedule> | null;
}

const CONNECTION_LABELS: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'bordo' }> = {
  connected: { label: 'Conectado', tone: 'success' },
  qr_ready: { label: 'Aguardando leitura do QR Code', tone: 'bordo' },
  connecting: { label: 'Conectando...', tone: 'warning' },
  reconnecting: { label: 'Reconectando...', tone: 'warning' },
  error: { label: 'Erro na conexão', tone: 'danger' },
  disconnected: { label: 'Desconectado', tone: 'neutral' },
};

export function WhatsAppPage() {
  const { toast } = useToast();
  const location = useLocation();
  const initialTab = location.pathname.endsWith('/configuracoes') ? 'settings' : 'overview';

  const [tab, setTab] = useState(initialTab);
  const [status, setStatus] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [synonyms, setSynonyms] = useState<any[]>([]);

  // Conversas e atendimento humano
  const [convFilter, setConvFilter] = useState<'all' | 'human' | 'bot' | 'closed'>('all');
  const [activeConv, setActiveConv] = useState<any>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [reply, setReply] = useState('');

  // Simulador seguro
  const [simInput, setSimInput] = useState('');
  const [simMessages, setSimMessages] = useState<any[]>([]);
  const [simState, setSimState] = useState<string>('INITIAL');
  const [simCart, setSimCart] = useState<any>(null);
  const [simSending, setSimSending] = useState(false);

  // Pareamento em nuvem (QR Code ou Código de 8 dígitos sem máquina local)
  const [pairingPhone, setPairingPhone] = useState('');
  const [requestingQr, setRequestingQr] = useState(false);
  const [requestingPairing, setRequestingPairing] = useState(false);

  // Configurações do chatbot
  const [settingsForm, setSettingsForm] = useState<ChatbotSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  // Sinônimo novo
  const [newSynProductId, setNewSynProductId] = useState('');
  const [newSynText, setNewSynText] = useState('');

  // FAQ nova
  const [newFaqQuestion, setNewFaqQuestion] = useState('');
  const [newFaqKeywords, setNewFaqKeywords] = useState('');
  const [newFaqAnswer, setNewFaqAnswer] = useState('');

  // Modal de lançar pedido manual a partir de conversa
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [waOrderForm, setWaOrderForm] = useState({
    productId: '',
    quantity: 1,
    paymentMethod: 'pix',
    notes: '',
  });

  const loadStatus = async () => {
    try {
      const d = await apiFetch<any>('/api/v1/tenant/whatsapp/status');
      setStatus(d);
      if (d.settings && !settingsForm) {
        setSettingsForm(d.settings);
      }
    } catch {
      // ignore
    }
  };

  const loadSynonyms = async () => {
    try {
      const d = await apiFetch<{ synonyms: any[] }>('/api/v1/tenant/whatsapp/synonyms');
      setSynonyms(d.synonyms || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadStatus();
    loadSynonyms();
    apiFetch<{ products: any[] }>('/api/v1/tenant/catalog')
      .then((d) => {
        setProducts(d.products || []);
        if (d.products?.[0]) {
          setWaOrderForm((f) => ({ ...f, productId: d.products[0].id }));
          setNewSynProductId(d.products[0].id);
        }
      })
      .catch(() => undefined);
  }, []);

  // Poll automático enquanto estiver aguardando QR Code ou conectando
  useEffect(() => {
    const connState = status?.channel?.connection_state;
    if (connState !== 'connecting' && connState !== 'qr_ready' && connState !== 'reconnecting') {
      return;
    }
    const timer = setInterval(() => {
      void loadStatus();
    }, 3000);
    return () => clearInterval(timer);
  }, [status?.channel?.connection_state]);

  // Pulso automático em nuvem quando operando via Fluid Compute (para sem custo se o Daemon 24/7 estiver ativo)
  useEffect(() => {
    const desired = status?.channel?.desired_state;
    const mode = status?.runtimeMode;
    if (desired !== 'connected' || mode === 'daemon') {
      return;
    }
    let cancelled = false;
    const loop = async () => {
      while (!cancelled) {
        try {
          const res = await apiFetch<{ runtimeMode?: string }>('/api/v1/tenant/whatsapp/cloud-pulse');
          if (cancelled || res?.runtimeMode === 'daemon') break;
        } catch {
          if (cancelled) break;
          await new Promise((r) => setTimeout(r, 4000));
        }
      }
    };
    void loop();
    return () => {
      cancelled = true;
    };
  }, [status?.channel?.desired_state, status?.runtimeMode]);

  async function requestConnect(resetSession = false) {
    setRequestingQr(true);
    try {
      const res = await apiFetch<any>('/api/v1/tenant/whatsapp/connection/connect', {
        method: 'POST',
        json: { resetSession },
      });
      toast(res?.message || 'QR Code gerado na nuvem.', 'info');
      await loadStatus();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setRequestingQr(false);
    }
  }

  async function requestPairingCode(e: React.FormEvent) {
    e.preventDefault();
    const digits = pairingPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      toast('Digite o número do WhatsApp com DDD (ex: 12 99999-8888).', 'error');
      return;
    }
    setRequestingPairing(true);
    try {
      const res = await apiFetch<any>('/api/v1/tenant/whatsapp/connection/connect', {
        method: 'POST',
        json: { pairingPhone: digits, resetSession: true },
      });
      toast(res?.message || 'Código de 8 dígitos gerado na nuvem.', 'info');
      await loadStatus();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setRequestingPairing(false);
    }
  }

  async function requestDisconnect(clearSession = false) {
    try {
      await apiFetch('/api/v1/tenant/whatsapp/connection/disconnect', {
        method: 'POST',
        json: { clearSession },
      });
      toast(clearSession ? 'Sessão encerrada e credenciais limpas.' : 'WhatsApp desconectado.', 'info');
      await loadStatus();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settingsForm) return;
    setSavingSettings(true);
    try {
      const res = await apiFetch<{ settings: ChatbotSettings }>('/api/v1/tenant/whatsapp/settings', {
        method: 'PUT',
        json: settingsForm,
      });
      setSettingsForm(res.settings);
      toast('Configurações do atendente salvas com sucesso.', 'success');
      await loadStatus();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSavingSettings(false);
    }
  }

  async function toggleBotEnabled() {
    if (!settingsForm) return;
    const next = !settingsForm.enabled;
    setSettingsForm({ ...settingsForm, enabled: next });
    try {
      await apiFetch('/api/v1/tenant/whatsapp/settings', {
        method: 'PUT',
        json: { enabled: next },
      });
      toast(next ? 'Atendente automático ativado.' : 'Atendente automático pausado.', 'info');
      await loadStatus();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function addSynonym(e: React.FormEvent) {
    e.preventDefault();
    if (!newSynProductId || !newSynText.trim()) return;
    try {
      await apiFetch('/api/v1/tenant/whatsapp/synonyms', {
        method: 'POST',
        json: { productId: newSynProductId, synonym: newSynText.trim(), source: 'merchant' },
      });
      setNewSynText('');
      toast('Sinônimo adicionado ao produto.', 'success');
      await loadSynonyms();
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function updateSynonymStatus(id: string, nextStatus: 'approved' | 'rejected') {
    await apiFetch(`/api/v1/tenant/whatsapp/synonyms/${id}`, {
      method: 'PATCH',
      json: { status: nextStatus },
    });
    await loadSynonyms();
  }

  async function deleteSynonym(id: string) {
    await apiFetch(`/api/v1/tenant/whatsapp/synonyms/${id}`, { method: 'DELETE' });
    await loadSynonyms();
  }

  function addFaqItem() {
    if (!settingsForm || !newFaqQuestion.trim() || !newFaqAnswer.trim()) return;
    const keywords = newFaqKeywords
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    setSettingsForm({
      ...settingsForm,
      faqs: [
        ...settingsForm.faqs,
        { question: newFaqQuestion.trim(), keywords, answer: newFaqAnswer.trim() },
      ],
    });
    setNewFaqQuestion('');
    setNewFaqKeywords('');
    setNewFaqAnswer('');
  }

  function removeFaqItem(idx: number) {
    if (!settingsForm) return;
    setSettingsForm({
      ...settingsForm,
      faqs: settingsForm.faqs.filter((_, i) => i !== idx),
    });
  }

  async function openConv(conv: any) {
    setActiveConv(conv);
    const d = await apiFetch<{ conversation: any; messages: any[] }>(
      `/api/v1/tenant/whatsapp/conversations/${conv.id}/messages`
    );
    if (d.conversation) setActiveConv(d.conversation);
    setMessages(d.messages || []);
  }

  async function toggleMode(mode: 'bot' | 'human') {
    if (!activeConv) return;
    await apiFetch(`/api/v1/tenant/whatsapp/conversations/${activeConv.id}/mode`, {
      method: 'POST',
      json: { mode },
    });
    toast(
      mode === 'human' ? 'Atendimento humano assumido. Chatbot pausado nesta conversa.' : 'Conversa devolvida ao chatbot.',
      'info'
    );
    await openConv({ ...activeConv, mode });
    await loadStatus();
  }

  async function handleCloseConv() {
    if (!activeConv) return;
    await apiFetch(`/api/v1/tenant/whatsapp/conversations/${activeConv.id}/close`, {
      method: 'POST',
    });
    toast('Atendimento encerrado.', 'info');
    await openConv({ ...activeConv, status: 'closed' });
    await loadStatus();
  }

  async function sendHumanReply(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv || !reply.trim()) return;
    await apiFetch(`/api/v1/tenant/whatsapp/conversations/${activeConv.id}/reply`, {
      method: 'POST',
      json: { body: reply },
    });
    setReply('');
    await openConv(activeConv);
  }

  async function createOrderFromConversation(e: React.FormEvent) {
    e.preventDefault();
    if (!activeConv || !waOrderForm.productId) return;
    try {
      await apiFetch('/api/v1/tenant/orders', {
        method: 'POST',
        json: {
          customerName: activeConv.customer_name || 'Cliente WhatsApp',
          customerPhone: activeConv.customer_phone || null,
          channel: 'whatsapp_human',
          fulfillmentType: 'pickup',
          paymentMethod: waOrderForm.paymentMethod,
          notes: waOrderForm.notes || null,
          items: [{ productId: waOrderForm.productId, quantity: waOrderForm.quantity }],
        },
      });
      setOrderModalOpen(false);
      toast('Pedido enviado para a tela de Pedidos e KDS!', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function sendSimulatorText(text: string) {
    if (!text.trim()) return;
    setSimSending(true);
    try {
      const res = await apiFetch<any>('/api/v1/tenant/whatsapp/simulator/message', {
        method: 'POST',
        json: {
          customerPhone: '11999990001',
          customerName: 'Cliente Simulador',
          messageText: text,
          dryRunSimulation: true,
        },
      });
      setSimMessages(res.messages || []);
      setSimState(res.botState || res.stateAfter || 'BROWSING');
      setSimCart(res.draftCart || null);
      setSimInput('');
      if (res.attachments?.some((a: any) => a.type === 'pdf_menu')) {
        toast('O atendente anexou o Cardápio em PDF oficial atualizado.', 'info');
      }
      await loadStatus();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setSimSending(false);
    }
  }

  async function resetSimulator() {
    await apiFetch('/api/v1/tenant/whatsapp/simulator/reset', {
      method: 'POST',
      json: { customerPhone: '11999990001' },
    });
    setSimMessages([]);
    setSimState('INITIAL');
    setSimCart(null);
    toast('Simulador reiniciado.', 'info');
  }

  const connState = status?.channel?.connection_state || 'disconnected';
  const connBadge = CONNECTION_LABELS[connState] || CONNECTION_LABELS.disconnected;

  const filteredConvs = (status?.conversations || []).filter((c: any) => {
    if (convFilter === 'human') return c.mode === 'human' && c.status !== 'closed';
    if (convFilter === 'bot') return c.mode === 'bot' && c.status !== 'closed';
    if (convFilter === 'closed') return c.status === 'closed';
    return true;
  });

  return (
    <div className="space-y-6 animate-fade-up">
      <PageHeader
        eyebrow="Atendimento Inteligente"
        title="Atendimento · WhatsApp"
        description="Atendente virtual inteligente conectado ao cardápio, entregas, pagamentos, pedidos e KDS em tempo real."
        actions={
          <div className="flex items-center gap-2">
            <a
              href="/api/v1/tenant/whatsapp/menu-pdf"
              target="_blank"
              rel="noreferrer"
            >
              <Button variant="secondary" size="sm">
                <FileText className="h-3.5 w-3.5" /> Cardápio PDF
              </Button>
            </a>
            <Link to="/app/pedidos">
              <Button variant="secondary" size="sm">
                Ver Pedidos
              </Button>
            </Link>
          </div>
        }
      />

      {/* Faixa limpa de resumo operacional (sem cards aninhados) */}
      <div className="glass-panel grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#E5E3DF] overflow-hidden">
        <div className="p-4">
          <p className="text-xs text-[#6B6B6B]">Conexão WhatsApp</p>
          <div className="mt-1.5 flex items-center gap-2">
            <Badge tone={connBadge.tone}>{connBadge.label}</Badge>
          </div>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6B6B6B]">Conversas abertas</p>
          <p className="text-xl font-bold text-[#252525] mt-1 tabular-nums">
            {status?.stats?.openConversations ?? 0}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6B6B6B]">Aguardando humano</p>
          <p className="text-xl font-bold text-[#702C3B] mt-1 tabular-nums">
            {status?.stats?.humanHandoffs ?? 0}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-[#6B6B6B]">Pedidos WhatsApp hoje</p>
          <p className="text-xl font-bold text-[#252525] mt-1 tabular-nums">
            {status?.stats?.whatsappOrdersToday ?? 0}
          </p>
        </div>
      </div>

      <Tabs
        tabs={[
          { id: 'overview', label: 'Conexão e Status' },
          { id: 'inbox', label: 'Conversas', count: status?.conversations?.length || 0 },
          { id: 'settings', label: 'Configuração do Chatbot' },
          { id: 'simulator', label: 'Simulador de Teste' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {/* ABA 1: CONEXÃO E STATUS */}
      {tab === 'overview' && (
        <div className="glass-panel divide-y divide-[#E5E3DF] overflow-hidden">
          <div className="p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold text-[#252525]">Sessão WhatsApp do Restaurante</h2>
                <Badge tone={connBadge.tone}>{connBadge.label}</Badge>
              </div>
              <p className="text-sm text-[#6B6B6B]">
                {status?.channel?.display_phone
                  ? `Número conectado na nuvem: +${status.channel.display_phone}`
                  : 'Conecte o WhatsApp deste restaurante direto pelo navegador em qualquer computador ou celular, sem precisar deixar nenhuma máquina ligada.'}
              </p>
              <p className="text-xs text-[#6B6B6B]">
                Infraestrutura em nuvem:{' '}
                <span className="text-[#1F6E4A] font-semibold">
                  {status?.runtimeMode === 'daemon'
                    ? 'Ativa 24/7 (Container Dedicado)'
                    : 'Ativa na Nuvem (Autônoma)'}
                </span>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {settingsForm && (
                <Button variant="secondary" size="sm" onClick={toggleBotEnabled}>
                  <Power className="h-3.5 w-3.5" />
                  {settingsForm.enabled ? 'Pausar Chatbot' : 'Ativar Chatbot'}
                </Button>
              )}
              {connState === 'connected' ? (
                <>
                  <Button variant="secondary" size="sm" onClick={() => requestDisconnect(false)}>
                    Desconectar
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => requestDisconnect(true)}>
                    Trocar número
                  </Button>
                </>
              ) : (
                <>
                  {connState === 'qr_ready' && (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={requestingQr}
                      onClick={() => requestConnect(true)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Novo QR Code
                    </Button>
                  )}
                  <Button size="sm" disabled={requestingQr} onClick={() => requestConnect(false)}>
                    <QrCode className="h-3.5 w-3.5" />{' '}
                    {requestingQr ? 'Gerando QR na nuvem...' : 'Conectar WhatsApp'}
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* Opção alternativa: conectar por código de 8 dígitos (sem QR Code / câmera) */}
          {connState !== 'connected' && (
            <form
              onSubmit={requestPairingCode}
              className="p-6 flex flex-col md:flex-row md:items-end justify-between gap-4 bg-[#FAF9F7]"
            >
              <div className="space-y-1 max-w-xl">
                <p className="text-sm font-bold text-[#252525]">
                  Conectar sem QR Code (Código de 8 dígitos)
                </p>
                <p className="text-xs text-[#6B6B6B]">
                  Informe o número do WhatsApp do restaurante (com DDD). O sistema gera um código de 8 dígitos para você digitar direto em{' '}
                  <strong>Aparelhos conectados → Conectar com número de telefone</strong>.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Input
                  value={pairingPhone}
                  onChange={(e) => setPairingPhone(e.target.value)}
                  placeholder="Ex: 12 99999-8888"
                  className="w-48"
                />
                <Button type="submit" variant="secondary" size="sm" disabled={requestingPairing}>
                  {requestingPairing ? 'Gerando...' : 'Gerar código'}
                </Button>
              </div>
            </form>
          )}

          {status?.channel?.pairing_code && connState === 'qr_ready' && (
            <div className="p-6 flex flex-col sm:flex-row items-center gap-6 bg-[#FAF9F7]">
              <div className="rounded-2xl border border-[#E5E3DF] bg-white px-6 py-5 text-center space-y-2 shrink-0">
                <p className="text-[11px] uppercase tracking-wider text-[#6B6B6B] font-semibold">
                  Código de pareamento
                </p>
                <p className="text-3xl font-extrabold tracking-[0.22em] text-[#702C3B] font-mono select-all">
                  {status.channel.pairing_code}
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(status.channel.pairing_code.replace('-', ''));
                    toast('Código copiado!', 'success');
                  }}
                >
                  Copiar código
                </Button>
              </div>
              <div className="space-y-2 text-sm text-[#252525]">
                <p className="font-bold">Digite este código no seu WhatsApp</p>
                <ol className="list-decimal list-inside space-y-1 text-xs text-[#6B6B6B]">
                  <li>Abra o WhatsApp no celular do número informado.</li>
                  <li>Toque em <strong>Aparelhos conectados → Conectar aparelho</strong>.</li>
                  <li>Toque em <strong>Conectar com número de telefone</strong> na parte inferior.</li>
                  <li>Digite o código <strong>{status.channel.pairing_code}</strong>.</li>
                </ol>
                <Button variant="secondary" size="sm" onClick={loadStatus}>
                  <RefreshCw className="h-3.5 w-3.5" /> Atualizar status
                </Button>
              </div>
            </div>
          )}

          {status?.channel?.qr_code_data_url && connState === 'qr_ready' && !status?.channel?.pairing_code && (
            <div className="p-6 flex flex-col sm:flex-row items-center gap-6 bg-[#FAF9F7]">
              <img
                src={status.channel.qr_code_data_url}
                alt="QR Code WhatsApp"
                className="w-52 h-52 rounded-xl border border-[#E5E3DF] bg-white qr-preserve-light p-2"
              />
              <div className="space-y-2 text-sm text-[#252525]">
                <p className="font-bold">Escaneie no seu WhatsApp</p>
                <ol className="list-decimal list-inside space-y-1 text-xs text-[#6B6B6B]">
                  <li>Abra o WhatsApp no celular do restaurante.</li>
                  <li>Toque em Dispositivos conectados → Conectar um dispositivo.</li>
                  <li>Aponte a câmera para o QR Code ao lado.</li>
                </ol>
                <Button variant="secondary" size="sm" onClick={loadStatus}>
                  <RefreshCw className="h-3.5 w-3.5" /> Atualizar status
                </Button>
              </div>
            </div>
          )}

          {connState === 'connecting' && !status?.channel?.qr_code_data_url && !status?.channel?.pairing_code && (
            <div className="p-6 bg-[#FAF9F7] space-y-2">
              <p className="text-sm font-bold text-[#252525]">
                Iniciando sessão do WhatsApp na nuvem...
              </p>
              <p className="text-xs text-[#6B6B6B]">
                O servidor em nuvem está preparando o pareamento seguro deste restaurante. O QR Code ou código de 8 dígitos aparecerá automaticamente em poucos segundos.
              </p>
              <div className="pt-1 flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={loadStatus}>
                  <RefreshCw className="h-3.5 w-3.5" /> Atualizar agora
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={requestingQr}
                  onClick={() => requestConnect(true)}
                >
                  Reiniciar pareamento
                </Button>
              </div>
            </div>
          )}

          {status?.channel?.last_error && (
            <div className="px-6 py-3 bg-[#FDF2F2] text-xs text-[#9B1C1C]">
              {status.channel.last_error}
            </div>
          )}

          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">Cardápio Dinâmico</p>
              <p className="mt-1 text-[#252525]">
                <strong>{status?.restaurantSummary?.activeProductsCount ?? 0}</strong> produtos ativos consultados em tempo real.
              </p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#6B6B6B]">Regiões de Entrega</p>
              <p className="mt-1 text-[#252525]">
                <strong>{status?.restaurantSummary?.deliveryZonesCount ?? 0}</strong> bairros configurados com taxa real.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: CONVERSAS & ATENDIMENTO HUMANO */}
      {tab === 'inbox' && (
        <div className="glass-panel overflow-hidden grid grid-cols-1 md:grid-cols-3 min-h-[540px]">
          <div className="border-r border-[#E5E3DF] flex flex-col">
            <div className="p-3 border-b border-[#E5E3DF] flex gap-1.5 bg-[#FAF9F7]">
              {(['all', 'human', 'bot', 'closed'] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setConvFilter(f)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                    convFilter === f
                      ? 'bg-[#702C3B] text-white'
                      : 'text-[#6B6B6B] hover:bg-[#ECEAE5]'
                  }`}
                >
                  {f === 'all' ? 'Todas' : f === 'human' ? 'Humano' : f === 'bot' ? 'Bot' : 'Encerradas'}
                </button>
              ))}
            </div>
            <div className="divide-y divide-[#E5E3DF] overflow-y-auto flex-1">
              {filteredConvs.length === 0 ? (
                <p className="p-6 text-xs text-[#6B6B6B] text-center">Nenhuma conversa neste filtro.</p>
              ) : (
                filteredConvs.map((c: any) => (
                  <button
                    key={c.id}
                    onClick={() => openConv(c)}
                    className={`w-full text-left p-4 hover:bg-[#FAF9F7] cursor-pointer ${
                      activeConv?.id === c.id ? 'bg-[#F4ECEE]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-[#252525] truncate">
                        {c.customer_name || c.customer_phone}
                      </span>
                      <Badge
                        tone={
                          c.status === 'closed'
                            ? 'neutral'
                            : c.mode === 'human'
                              ? 'warning'
                              : 'bordo'
                        }
                      >
                        {c.status === 'closed'
                          ? 'Encerrada'
                          : c.mode === 'human'
                            ? 'Humano'
                            : 'Automático'}
                      </Badge>
                    </div>
                    <p className="text-xs text-[#6B6B6B] truncate mt-1">{c.last_message || 'Sem mensagens'}</p>
                    <div className="flex items-center justify-between mt-1.5 text-[11px] text-[#6B6B6B]">
                      <span>{c.customer_phone}</span>
                      {c.bot_state && <span>{c.bot_state}</span>}
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div className="md:col-span-2 flex flex-col bg-white">
            {!activeConv ? (
              <div className="flex-1 flex items-center justify-center text-sm text-[#6B6B6B]">
                Selecione uma conversa ao lado para acompanhar ou assumir o atendimento.
              </div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-[#E5E3DF] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-bold text-[#252525]">
                        {activeConv.customer_name || activeConv.customer_phone}
                      </p>
                      {activeConv.is_simulation && <Badge tone="neutral">Simulação</Badge>}
                    </div>
                    <p className="text-xs text-[#6B6B6B]">
                      {activeConv.customer_phone} · Estado: {activeConv.bot_state || 'INITIAL'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" onClick={() => setOrderModalOpen(true)}>
                      <Plus className="h-3.5 w-3.5" /> Lançar pedido
                    </Button>
                    {activeConv.mode === 'bot' ? (
                      <Button variant="secondary" size="sm" onClick={() => toggleMode('human')}>
                        <UserCheck className="h-3.5 w-3.5" /> Assumir atendimento
                      </Button>
                    ) : (
                      <Button variant="secondary" size="sm" onClick={() => toggleMode('bot')}>
                        <Bot className="h-3.5 w-3.5" /> Devolver para o chatbot
                      </Button>
                    )}
                    {activeConv.status !== 'closed' && (
                      <Button variant="secondary" size="sm" onClick={handleCloseConv}>
                        <XCircle className="h-3.5 w-3.5" /> Encerrar
                      </Button>
                    )}
                  </div>
                </div>

                {/* Resumo do carrinho atual da conversa */}
                {activeConv.draft_cart?.items?.length > 0 && (
                  <div className="px-4 py-2 border-b border-[#E5E3DF] bg-[#FAF9F7] text-xs text-[#252525] flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="font-bold text-[#702C3B]">Carrinho atual:</span>
                    {activeConv.draft_cart.items.map((it: any, i: number) => (
                      <span key={i}>
                        {it.quantity}x {it.productName}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex-1 p-4 space-y-2.5 overflow-y-auto max-h-[380px]">
                  {messages.map((m) => (
                    <div
                      key={m.id}
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${
                        m.sender_type === 'customer'
                          ? 'bg-[#F7F5F2] border border-[#E5E3DF] text-[#252525]'
                          : m.sender_type === 'system'
                            ? 'mx-auto text-xs text-[#6B6B6B] text-center'
                            : 'ml-auto bg-[#702C3B] text-white'
                      }`}
                    >
                      {m.body}
                    </div>
                  ))}
                </div>

                <form onSubmit={sendHumanReply} className="p-3 border-t border-[#E5E3DF] flex gap-2">
                  <Input
                    placeholder="Responder como atendente humano..."
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                  />
                  <Button type="submit">
                    <Send className="h-4 w-4" /> Enviar
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ABA 3: CONFIGURAÇÃO DO CHATBOT */}
      {tab === 'settings' && settingsForm && (
        <div className="space-y-6">
          <form
            onSubmit={saveSettings}
            className="glass-panel divide-y divide-[#E5E3DF] overflow-hidden"
          >
            <div className="p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[#252525]">Identidade e Personalidade</h2>
                  <p className="text-xs text-[#6B6B6B]">
                    Define o tom de comunicação do atendente virtual sem alterar preços ou regras do restaurante.
                  </p>
                </div>
                <Button type="submit" disabled={savingSettings}>
                  {savingSettings ? 'Salvando...' : 'Salvar configurações'}
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Nome do atendente virtual">
                  <Input
                    value={settingsForm.botName}
                    onChange={(e) => setSettingsForm({ ...settingsForm, botName: e.target.value })}
                  />
                </Field>
                <Field label="Personalidade">
                  <Select
                    value={settingsForm.personality}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        personality: e.target.value as ChatbotSettings['personality'],
                      })
                    }
                  >
                    <option value="friendly">Simpático</option>
                    <option value="objective">Objetivo</option>
                    <option value="casual">Descontraído</option>
                    <option value="formal">Formal</option>
                    <option value="family">Familiar</option>
                  </Select>
                </Field>
                <Field label="Tentativas antes de transferir p/ humano">
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={settingsForm.maxFallbackAttempts}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        maxFallbackAttempts: Number(e.target.value) || 3,
                      })
                    }
                  />
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Mensagem de saudação (opcional — vazio usa variação automática)">
                  <Textarea
                    rows={2}
                    value={settingsForm.greetingMessage || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, greetingMessage: e.target.value || null })
                    }
                  />
                </Field>
                <Field label="Mensagem de encerramento após pedido confirmado">
                  <Textarea
                    rows={2}
                    value={settingsForm.closingMessage || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, closingMessage: e.target.value || null })
                    }
                  />
                </Field>
                <Field label="Mensagem de fallback (quando não entender)">
                  <Textarea
                    rows={2}
                    value={settingsForm.fallbackMessage || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, fallbackMessage: e.target.value || null })
                    }
                  />
                </Field>
                <Field label="Mensagem fora do horário">
                  <Textarea
                    rows={2}
                    value={settingsForm.outOfHoursMessage || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, outOfHoursMessage: e.target.value || null })
                    }
                  />
                </Field>
                <Field label="Instruções de retirada no local">
                  <Input
                    value={settingsForm.pickupInstructions || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, pickupInstructions: e.target.value || null })
                    }
                    placeholder="Ex: Retirar no balcão principal informando o número do pedido"
                  />
                </Field>
                <Field label="Instruções oficiais de Pix (opcional)">
                  <Input
                    value={settingsForm.pixInstructions || ''}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, pixInstructions: e.target.value || null })
                    }
                    placeholder="Ex: Chave CNPJ exibida no resumo do pedido"
                  />
                </Field>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 pt-2 text-xs text-[#252525]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.useEmojis}
                    onChange={(e) => setSettingsForm({ ...settingsForm, useEmojis: e.target.checked })}
                  />
                  Uso moderado de emojis
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.autoSendMenuPdf}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, autoSendMenuPdf: e.target.checked })
                    }
                  />
                  Enviar cardápio em PDF
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.notifyOrderStatus}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, notifyOrderStatus: e.target.checked })
                    }
                  />
                  Avisar status do pedido
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settingsForm.allowFreeNotes}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, allowFreeNotes: e.target.checked })
                    }
                  />
                  Permitir observações livres
                </label>
              </div>
            </div>

            {/* Horário de Funcionamento do Atendente */}
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[#252525]">
                    Horário de funcionamento do bot
                  </h3>
                  <p className="text-xs text-[#6B6B6B] mt-0.5">
                    Antes de responder qualquer pedido, o bot analisa se o restaurante está dentro do horário configurado (fuso de Brasília). Fora do horário, responde automaticamente com o aviso de fechado e os horários.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-[#252525] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settingsForm.serviceHours)}
                    onChange={(e) =>
                      setSettingsForm({
                        ...settingsForm,
                        serviceHours: e.target.checked ? createDefaultServiceHours() : null,
                      })
                    }
                  />
                  Ativar controle de horário
                </label>
              </div>

              {settingsForm.serviceHours ? (
                <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-xl overflow-hidden">
                  {WEEKDAY_CONFIG.map(({ key, label }) => {
                    const day = settingsForm.serviceHours?.[key] ?? {
                      open: '18:00',
                      close: '23:30',
                      enabled: false,
                    };
                    return (
                      <div
                        key={key}
                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <label className="flex items-center gap-2.5 min-w-[140px] cursor-pointer text-[#252525] font-medium">
                          <input
                            type="checkbox"
                            checked={day.enabled}
                            onChange={(e) =>
                              setSettingsForm({
                                ...settingsForm,
                                serviceHours: {
                                  ...(settingsForm.serviceHours || createDefaultServiceHours()),
                                  [key]: { ...day, enabled: e.target.checked },
                                },
                              })
                            }
                          />
                          {label}
                        </label>
                        {day.enabled ? (
                          <div className="flex items-center gap-2">
                            <Input
                              type="time"
                              value={day.open}
                              className="w-28"
                              onChange={(e) =>
                                setSettingsForm({
                                  ...settingsForm,
                                  serviceHours: {
                                    ...(settingsForm.serviceHours || createDefaultServiceHours()),
                                    [key]: { ...day, open: e.target.value },
                                  },
                                })
                              }
                            />
                            <span className="text-[#6B6B6B]">às</span>
                            <Input
                              type="time"
                              value={day.close}
                              className="w-28"
                              onChange={(e) =>
                                setSettingsForm({
                                  ...settingsForm,
                                  serviceHours: {
                                    ...(settingsForm.serviceHours || createDefaultServiceHours()),
                                    [key]: { ...day, close: e.target.value },
                                  },
                                })
                              }
                            />
                          </div>
                        ) : (
                          <span className="text-[#6B6B6B]">Fechado</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#6B6B6B]">
                  Controle de horário desativado — o atendente responde 24h (a menos que você feche a loja manualmente no painel).
                </p>
              )}
            </div>

            {/* Perguntas Frequentes (FAQ) */}
            <div className="p-6 space-y-4">
              <h3 className="text-sm font-bold text-[#252525]">Perguntas Frequentes (FAQ)</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Input
                  placeholder="Pergunta (ex: Aceitam vale-refeição?)"
                  value={newFaqQuestion}
                  onChange={(e) => setNewFaqQuestion(e.target.value)}
                />
                <Input
                  placeholder="Palavras-chave separadas por vírgula (ex: vr, alelo, sodexo)"
                  value={newFaqKeywords}
                  onChange={(e) => setNewFaqKeywords(e.target.value)}
                />
                <div className="flex gap-2">
                  <Input
                    placeholder="Resposta oficial"
                    value={newFaqAnswer}
                    onChange={(e) => setNewFaqAnswer(e.target.value)}
                  />
                  <Button type="button" variant="secondary" size="sm" onClick={addFaqItem}>
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
              {settingsForm.faqs.length > 0 && (
                <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-xl">
                  {settingsForm.faqs.map((faq, idx) => (
                    <div key={idx} className="p-3 flex items-start justify-between gap-3 text-xs">
                      <div>
                        <p className="font-bold text-[#252525]">{faq.question}</p>
                        <p className="text-[#6B6B6B] mt-0.5">{faq.answer}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeFaqItem(idx)}
                        className="text-[#6B6B6B] hover:text-[#9B1C1C] cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </form>

          {/* Sinônimos dinâmicos de produtos */}
          <div className="glass-panel p-6 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#252525]">Sinônimos Dinâmicos de Produtos</h3>
              <p className="text-xs text-[#6B6B6B]">
                Cadastre apelidos e variações populares (ex: "xbacon", "lanche de bacon"). Sugestões aprendidas só entram em vigor após sua aprovação.
              </p>
            </div>
            <form onSubmit={addSynonym} className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Select
                value={newSynProductId}
                onChange={(e) => setNewSynProductId(e.target.value)}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Input
                placeholder="Sinônimo ou apelido (ex: xbacon, lanche bacon)"
                value={newSynText}
                onChange={(e) => setNewSynText(e.target.value)}
              />
              <Button type="submit">
                <Plus className="h-4 w-4" /> Adicionar sinônimo
              </Button>
            </form>

            {synonyms.length > 0 && (
              <div className="divide-y divide-[#E5E3DF] border border-[#E5E3DF] rounded-xl">
                {synonyms.map((s) => (
                  <div key={s.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-[#252525]">{s.product_name}</span>
                      <span className="text-[#6B6B6B]">→</span>
                      <span className="text-[#702C3B] font-semibold">"{s.synonym}"</span>
                      <Badge tone={s.status === 'approved' ? 'success' : s.status === 'pending_review' ? 'warning' : 'neutral'}>
                        {s.status === 'approved' ? 'Aprovado' : s.status === 'pending_review' ? 'Aguardando revisão' : 'Rejeitado'}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {s.status === 'pending_review' && (
                        <button
                          onClick={() => updateSynonymStatus(s.id, 'approved')}
                          className="p-1 text-[#1F6E4A] hover:bg-[#ECF6F0] rounded cursor-pointer"
                          title="Aprovar sinônimo"
                        >
                          <Check className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        onClick={() => deleteSynonym(s.id)}
                        className="p-1 text-[#6B6B6B] hover:text-[#9B1C1C] rounded cursor-pointer"
                        title="Remover sinônimo"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 4: SIMULADOR DE TESTE */}
      {tab === 'simulator' && (
        <div className="glass-panel overflow-hidden flex flex-col h-[560px]">
          <div className="px-5 py-3 border-b border-[#E5E3DF] bg-[#FAF9F7] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <Badge tone="bordo">MODO SIMULAÇÃO</Badge>
              <span className="text-[#6B6B6B]">
                Usa cardápio, preços e regras reais. Não envia à cozinha nem gera cobrança.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-semibold text-[#6B6B6B]">Estado: {simState}</span>
              <Button variant="secondary" size="sm" onClick={resetSimulator}>
                <RotateCcw className="h-3.5 w-3.5" /> Reiniciar
              </Button>
            </div>
          </div>

          {simCart?.items?.length > 0 && (
            <div className="px-5 py-2 border-b border-[#E5E3DF] bg-white text-xs text-[#252525] flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="font-bold text-[#702C3B]">Carrinho simulado:</span>
              {simCart.items.map((it: any, idx: number) => (
                <span key={idx}>
                  {it.quantity}x {it.productName}
                  {it.variantName ? ` (${it.variantName})` : ''}
                </span>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-white">
            {simMessages.length === 0 ? (
              <div className="text-center py-14 space-y-4">
                <p className="text-sm text-[#6B6B6B]">
                  Converse livremente como um cliente para testar o atendente inteligente do seu restaurante.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    'Oi, boa noite!',
                    'Me manda o cardápio',
                    'Quero um pedido para retirada no Pix',
                  ].map((sample) => (
                    <button
                      key={sample}
                      onClick={() => sendSimulatorText(sample)}
                      className="px-3 py-1.5 rounded-full border border-[#E5E3DF] text-xs text-[#252525] hover:bg-[#F7F5F2] cursor-pointer"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              simMessages.map((m) => (
                <div
                  key={m.id}
                  className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                    m.sender_type === 'customer'
                      ? 'ml-auto bg-[#702C3B] text-white'
                      : 'bg-[#F7F5F2] text-[#252525] border border-[#E5E3DF]'
                  }`}
                >
                  {m.body}
                  {m.metadata?.attachments?.some((a: any) => a.type === 'pdf_menu') && (
                    <div className="mt-2 pt-2 border-t border-[#E5E3DF]">
                      <a
                        href="/api/v1/tenant/whatsapp/menu-pdf"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#702C3B] underline"
                      >
                        <FileText className="h-3.5 w-3.5" /> Abrir PDF do Cardápio enviado
                      </a>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendSimulatorText(simInput);
            }}
            className="p-3 border-t border-[#E5E3DF] bg-white flex gap-2"
          >
            <Input
              placeholder="Digite uma mensagem natural como cliente..."
              value={simInput}
              onChange={(e) => setSimInput(e.target.value)}
            />
            <Button type="submit" disabled={simSending}>
              <Send className="h-4 w-4" /> Enviar
            </Button>
          </form>
        </div>
      )}

      <Modal
        open={orderModalOpen}
        onClose={() => setOrderModalOpen(false)}
        title="Lançar pedido da conversa para o sistema"
      >
        <form onSubmit={createOrderFromConversation} className="space-y-4">
          <Field label="Produto">
            <Select
              value={waOrderForm.productId}
              onChange={(e) => setWaOrderForm({ ...waOrderForm, productId: e.target.value })}
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatBRL(p.price_cents)})
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantidade">
              <Input
                type="number"
                min={1}
                value={waOrderForm.quantity}
                onChange={(e) => setWaOrderForm({ ...waOrderForm, quantity: Number(e.target.value) })}
              />
            </Field>
            <Field label="Pagamento">
              <Select
                value={waOrderForm.paymentMethod}
                onChange={(e) => setWaOrderForm({ ...waOrderForm, paymentMethod: e.target.value })}
              >
                <option value="pix">Pix</option>
                <option value="credit_card">Cartão de crédito</option>
                <option value="debit_card">Cartão de débito</option>
                <option value="cash">Dinheiro</option>
              </Select>
            </Field>
          </div>
          <Field label="Observações">
            <Input
              value={waOrderForm.notes}
              onChange={(e) => setWaOrderForm({ ...waOrderForm, notes: e.target.value })}
            />
          </Field>
          <Button type="submit" className="w-full">
            Registrar nos Pedidos
          </Button>
        </form>
      </Modal>
    </div>
  );
}
