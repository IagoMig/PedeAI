import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PublicSiteLayout } from '../../layouts/PublicSiteLayout';
import { Button, Field, Input, useToast } from '../../design-system';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';

export function SignupPage() {
  const { refresh } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const selectedPlan = params.get('plano') || 'free';
  const [form, setForm] = useState({ fullName: '', email: '', password: '', phone: '', restaurantName: '' });
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch('/api/v1/auth/signup', { method: 'POST', json: form });
      await refresh();
      toast('Conta criada com sucesso!', 'success');
      if (res.localVerificationToken) {
        toast(`Ambiente local: token de verificação gerado.`, 'info');
      }
      navigate(res.tenantId ? '/app' : '/onboarding');
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <PublicSiteLayout surface="wine">
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="bg-white text-[#252525] border border-white/80 rounded-3xl p-8 space-y-5 wine-stage-shadow">
          <div>
            <span className="inline-block rounded-full bg-[#F4ECEE] text-[#5B1728] px-3 py-1 text-[11px] font-bold mb-2">
              {selectedPlan === 'pro-anual'
                ? 'Plano Pro Anual selecionado (R$ 69,90/mês · R$ 838,80/ano)'
                : selectedPlan === 'pro'
                  ? 'Plano Pro selecionado (R$ 89,90/mês)'
                  : '2 meses grátis · Sem cartão agora'}
            </span>
            <h1 className="text-2xl font-extrabold text-[#252525]">Criar conta e restaurante</h1>
            <p className="mt-1 text-xs text-[#6B6B6B]">
              Inicie imediatamente com 2 meses gratuitos ou ative o Plano Pro na área de assinatura do painel.
            </p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4">
            <Field label="Seu nome completo">
              <Input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label="Nome do restaurante (opcional agora)">
              <Input value={form.restaurantName} onChange={(e) => setForm({ ...form, restaurantName: e.target.value })} placeholder="Ex: Cantina Central" />
            </Field>
            <Field label="E-mail">
              <Input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Telefone / WhatsApp">
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Senha (mínimo 8 caracteres)">
              <Input required type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <Button type="submit" disabled={loading} className="w-full">
              {loading ? 'Criando conta...' : 'Criar conta'}
            </Button>
          </form>
          <p className="text-xs text-center text-[#6B6B6B]">
            Já possui conta? <Link to="/login" className="text-[#702C3B] font-medium hover:underline">Entrar</Link>
          </p>
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function LoginPage() {
  const { refresh } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch('/api/v1/auth/login', {
        method: 'POST',
        json: { email, password, totpCode: mfaRequired ? totpCode : undefined },
      });
      await refresh();
      toast('Acesso autorizado.', 'success');
      if (res.activeTenantId) navigate('/app');
      else if (res.isPlatformAdmin) navigate('/platform');
      else navigate('/onboarding');
    } catch (err: any) {
      if (err.message?.includes('MFA')) setMfaRequired(true);
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <PublicSiteLayout surface="wine">
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="bg-white text-[#252525] border border-white/80 rounded-3xl p-8 space-y-5 wine-stage-shadow">
          <div>
            <h1 className="text-2xl font-extrabold text-[#252525]">Entrar no PedeAí</h1>
            <p className="mt-1 text-xs text-[#6B6B6B]">Acesse o painel do seu restaurante ou console administrativo.</p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4">
            <Field label="E-mail">
              <Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Senha">
              <Input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            {mfaRequired && (
              <Field label="Código MFA (6 dígitos)">
                <Input required maxLength={6} value={totpCode} onChange={(e) => setTotpCode(e.target.value)} />
              </Field>
            )}
            <Button type="submit" disabled={loading} className="w-full">
              {loading ? 'Entrando...' : 'Entrar'}
            </Button>
          </form>
          <div className="flex items-center justify-between text-xs text-[#6B6B6B]">
            <Link to="/recuperar-senha" className="hover:text-[#252525]">Esqueci minha senha</Link>
            <Link to="/cadastro" className="text-[#702C3B] font-medium hover:underline">Criar conta</Link>
          </div>
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function ForgotPasswordPage() {
  const { toast } = useToast();
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'reset'>('request');

  async function requestReset(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/v1/auth/forgot-password', { method: 'POST', json: { email } });
      if (res.localResetToken) setToken(res.localResetToken);
      setStep('reset');
      toast(res.message, 'info');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  async function confirmReset(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/auth/reset-password', { method: 'POST', json: { token, newPassword } });
      toast('Senha redefinida com sucesso.', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  return (
    <PublicSiteLayout>
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="bg-white border border-[#E5E3DF] rounded-2xl p-7 space-y-5">
          <h1 className="text-xl font-semibold text-[#252525]">Recuperar senha</h1>
          {step === 'request' ? (
            <form onSubmit={requestReset} className="space-y-4">
              <Field label="E-mail cadastrado">
                <Input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </Field>
              <Button type="submit" className="w-full">Enviar instruções</Button>
            </form>
          ) : (
            <form onSubmit={confirmReset} className="space-y-4">
              <Field label="Token de recuperação">
                <Input required value={token} onChange={(e) => setToken(e.target.value)} />
              </Field>
              <Field label="Nova senha">
                <Input required type="password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
              </Field>
              <Button type="submit" className="w-full">Redefinir senha</Button>
            </form>
          )}
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const { toast } = useToast();
  const [token, setToken] = useState(params.get('token') || '');
  const [done, setDone] = useState(false);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/v1/auth/verify-email', { method: 'POST', json: { token } });
      setDone(true);
      toast('E-mail verificado com sucesso!', 'success');
    } catch (err: any) {
      toast(err.message, 'error');
    }
  }

  return (
    <PublicSiteLayout>
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="bg-white border border-[#E5E3DF] rounded-2xl p-7 space-y-5">
          <h1 className="text-xl font-semibold text-[#252525]">Verificação de e-mail</h1>
          {done ? (
            <div className="space-y-4">
              <p className="text-sm text-[#1F6E4A]">Seu e-mail foi confirmado.</p>
              <Link to="/app"><Button className="w-full">Ir para o painel</Button></Link>
            </div>
          ) : (
            <form onSubmit={verify} className="space-y-4">
              <Field label="Código / token de verificação">
                <Input required value={token} onChange={(e) => setToken(e.target.value)} />
              </Field>
              <Button type="submit" className="w-full">Confirmar e-mail</Button>
            </form>
          )}
        </div>
      </div>
    </PublicSiteLayout>
  );
}
