import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PublicSiteLayout } from '../../layouts/PublicSiteLayout';
import { Button, Field, Input, useToast } from '../../design-system';
import { apiFetch } from '../../lib/api';
import { resolvePostAuthDestination, useAuth, type AuthUser } from '../../lib/auth-context';

export function SignupPage() {
  const { user, loading: authLoading, refresh, applyAuthenticatedUser } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const selectedPlan = params.get('plano') || 'free';
  const [form, setForm] = useState({ fullName: '', email: '', password: '', phone: '', restaurantName: '' });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!authLoading && user) {
      navigate(resolvePostAuthDestination(user), { replace: true });
    }
  }, [authLoading, user, navigate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{
        tenantId?: string | null;
        localVerificationToken?: string;
        user?: AuthUser | null;
      }>('/api/v1/auth/signup', { method: 'POST', json: form });
      const activeUser = res.user ? (applyAuthenticatedUser(res.user), res.user) : await refresh();
      toast('Conta criada com sucesso!', 'success');
      if (res.localVerificationToken) {
        toast('Ambiente local: token de verificação gerado.', 'info');
      }
      navigate(
        activeUser ? resolvePostAuthDestination(activeUser) : res.tenantId ? '/app' : '/onboarding',
        { replace: true }
      );
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <PublicSiteLayout surface="wine">
      <div className="mx-auto max-w-md px-4 py-16 animate-fade-up">
        <div className="glass-panel p-8 space-y-5 text-[#F6F1EC]">
          <div>
            <span className="inline-block rounded-full bg-[#F7EDDB]/12 border border-[#F7EDDB]/20 text-[#F7EDDB] px-3 py-1 text-[11px] font-semibold mb-2.5">
              {selectedPlan === 'pro-anual'
                ? 'Plano Pro Anual selecionado (R$ 69,90/mês · R$ 838,80/ano)'
                : selectedPlan === 'pro'
                  ? 'Plano Pro selecionado (R$ 89,90/mês)'
                  : '2 meses grátis · Sem cartão agora'}
            </span>
            <h1 className="text-2xl font-extrabold text-[#F7EDDB]">Criar conta no Pedi</h1>
            <p className="mt-1 text-xs text-[#ACA0A4]">
              Inicie imediatamente com 2 meses gratuitos ou ative o Plano Pro na área de assinatura do painel.
            </p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4 [&_label>span]:text-[#F7EDDB]/85 [&_input]:bg-black/35 [&_input]:border-[#F7EDDB]/15 [&_input]:text-[#F6F1EC] [&_input]:placeholder:text-[#8E7F84]">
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
            <Button type="submit" variant="inverse" disabled={loading} className="w-full">
              {loading ? 'Criando conta...' : 'Criar conta'}
            </Button>
          </form>
          <p className="text-xs text-center text-[#ACA0A4]">
            Já possui conta? <Link to="/login" className="text-[#F7EDDB] font-semibold hover:underline">Entrar</Link>
          </p>
        </div>
      </div>
    </PublicSiteLayout>
  );
}

export function LoginPage() {
  const { user, loading: authLoading, refresh, applyAuthenticatedUser } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [loading, setLoading] = useState(false);

  // Redireciona automaticamente sempre que a sessão já estiver autenticada no contexto
  useEffect(() => {
    if (!authLoading && user) {
      navigate(resolvePostAuthDestination(user), { replace: true });
    }
  }, [authLoading, user, navigate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch<{
        activeTenantId: string | null;
        isPlatformAdmin: boolean;
        platformAccessLevel: string | null;
        mustChangePassword: boolean;
        user?: AuthUser | null;
      }>('/api/v1/auth/login', {
        method: 'POST',
        json: { email, password, totpCode: mfaRequired ? totpCode : undefined },
      });

      const activeUser = res.user ? (applyAuthenticatedUser(res.user), res.user) : await refresh();

      const target = activeUser
        ? resolvePostAuthDestination(activeUser)
        : resolvePostAuthDestination({
            mustChangePassword: res.mustChangePassword,
            platformAccessLevel: res.platformAccessLevel,
            isPlatformAdmin: res.isPlatformAdmin,
            activeTenantId: res.activeTenantId,
            activeRoleSlug: null,
          });

      if (target === '/alterar-senha') {
        toast('Por segurança, defina sua nova senha pessoal.', 'info');
      } else if (target === '/super-admin') {
        toast('Acesso Super Admin autorizado.', 'success');
      } else if (target === '/platform' || target.startsWith('/app')) {
        toast('Acesso autorizado.', 'success');
      }

      navigate(target, { replace: true });
    } catch (err: any) {
      if (err.message?.includes('MFA')) setMfaRequired(true);
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <PublicSiteLayout surface="wine">
      <div className="mx-auto max-w-md px-4 py-16 animate-fade-up">
        <div className="glass-panel p-8 space-y-5 text-[#F6F1EC]">
          <div>
            <h1 className="text-2xl font-extrabold text-[#F7EDDB]">Entrar no Pedi</h1>
            <p className="mt-1 text-xs text-[#ACA0A4]">Acesse o painel do seu restaurante ou console administrativo.</p>
          </div>
          <form onSubmit={onSubmit} className="space-y-4 [&_label>span]:text-[#F7EDDB]/85 [&_input]:bg-black/35 [&_input]:border-[#F7EDDB]/15 [&_input]:text-[#F6F1EC] [&_input]:placeholder:text-[#8E7F84]">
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
            <Button type="submit" variant="inverse" disabled={loading} className="w-full">
              {loading ? 'Entrando...' : 'Entrar'}
            </Button>
          </form>
          <div className="flex items-center justify-between text-xs text-[#ACA0A4]">
            <Link to="/recuperar-senha" className="hover:text-[#F7EDDB] transition-colors">Esqueci minha senha</Link>
            <Link to="/cadastro" className="text-[#F7EDDB] font-semibold hover:underline">Criar conta</Link>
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

export function ForcePasswordChangePage() {
  const { user, refresh, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast('A nova senha deve ter no mínimo 8 caracteres.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast('A confirmação da nova senha não confere.', 'error');
      return;
    }
    if (newPassword === currentPassword) {
      toast('Escolha uma nova senha diferente da senha temporária inicial.', 'error');
      return;
    }
    setLoading(true);
    try {
      await apiFetch('/api/v1/auth/change-password', {
        method: 'POST',
        json: { currentPassword, newPassword },
      });
      const updatedUser = await refresh();
      toast('Senha atualizada com sucesso.', 'success');
      navigate(resolvePostAuthDestination(updatedUser ?? user), { replace: true });
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }

  return (
    <PublicSiteLayout surface="wine">
      <div className="mx-auto max-w-md px-4 py-16 animate-fade-up">
        <div className="glass-panel p-8 space-y-5 text-[#F6F1EC]">
          <div>
            <span className="inline-block rounded-full bg-[#6B1A30]/55 border border-[#F7EDDB]/20 text-[#F7EDDB] px-3 py-1 text-[11px] font-semibold mb-2.5">
              Segurança obrigatória · Primeiro acesso
            </span>
            <h1 className="text-2xl font-extrabold text-[#F7EDDB]">Defina sua nova senha</h1>
            <p className="mt-1.5 text-xs text-[#9E9296] leading-relaxed">
              {user?.email ? `Conta ${user.email}: ` : ''}substitua a senha inicial temporária por uma senha pessoal exclusiva para liberar o acesso administrativo.
            </p>
          </div>
          <form
            onSubmit={onSubmit}
            className="space-y-4 [&_label>span]:text-[#F7EDDB]/85 [&_input]:bg-black/35 [&_input]:border-[#F7EDDB]/15 [&_input]:text-[#F6F1EC] [&_input]:placeholder:text-[#8E7F84]"
          >
            <Field label="Senha atual (temporária)">
              <Input
                required
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </Field>
            <Field label="Nova senha (mínimo 8 caracteres)">
              <Input
                required
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </Field>
            <Field label="Confirmar nova senha">
              <Input
                required
                type="password"
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </Field>
            <Button type="submit" variant="inverse" disabled={loading} className="w-full">
              {loading ? 'Atualizando...' : 'Salvar nova senha e continuar'}
            </Button>
          </form>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="w-full text-center text-xs text-[#9E9296] hover:text-[#F7EDDB] transition-colors cursor-pointer"
          >
            Sair desta sessão
          </button>
        </div>
      </div>
    </PublicSiteLayout>
  );
}
