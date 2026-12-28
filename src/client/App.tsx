import React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth-context';
import { canAccessRoute, getDefaultRouteForRole } from './lib/rbac';
import { AdminLayout } from './layouts/AdminLayout';
import { LandingPage } from './pages/public-site/LandingPage';
import {
  ContactPage,
  FaqPage,
  FeaturesPage,
  HelpCenterPage,
  HowItWorksPage,
  PlanComparisonPage,
  PlansPage,
  PrivacyPage,
  SecurityTechPage,
  TermsPage,
} from './pages/public-site/InfoPages';
import { ForgotPasswordPage, LoginPage, SignupPage, VerifyEmailPage } from './pages/auth/AuthPages';
import { OnboardingPage } from './pages/onboarding/OnboardingPage';
import { OrderTrackingPage, PublicStorePage } from './pages/storefront/PublicStorePage';
import { QrTablePage } from './pages/storefront/QrTablePage';
import { DashboardPage } from './pages/app/DashboardPage';
import { OrdersPage } from './pages/app/OrdersPage';
import { CatalogPage } from './pages/app/CatalogPage';
import { WhatsAppPage } from './pages/app/WhatsAppPage';
import { PrintingPage } from './pages/app/PrintingPage';
import { DeliveryPage } from './pages/app/DeliveryPage';
import { SalaoPage } from './pages/app/SalaoPage';
import { ReservasPage } from './pages/app/ReservasPage';
import { PdvPage } from './pages/app/PdvPage';
import { KdsPage } from './pages/app/KdsPage';
import { InventoryPage } from './pages/app/InventoryPage';
import { CrmPage } from './pages/app/CrmPage';
import { MarketingPage } from './pages/app/MarketingPage';
import { FinancePage } from './pages/app/FinancePage';
import { MinhaEconomiaPage } from './pages/app/MinhaEconomiaPage';
import { IntegrationsPage, SettingsPage, SubscriptionPage, TeamPage } from './pages/app/SystemPages';
import { PlatformAdminPage } from './pages/platform/PlatformAdminPage';

function RequireTenantRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-sm text-[#6B6B6B]">Carregando...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.activeTenantId) return <Navigate to={user.isPlatformAdmin ? '/platform' : '/onboarding'} replace />;
  if (!canAccessRoute(user, loc.pathname)) {
    const fallback = getDefaultRouteForRole(user.activeRoleSlug);
    if (fallback !== loc.pathname) {
      return <Navigate to={fallback} replace />;
    }
  }
  return <AdminLayout>{children}</AdminLayout>;
}

function RequirePlatformRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-sm text-[#6B6B6B]">Carregando...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (!user.isPlatformAdmin) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export function AppRouter() {
  return (
    <Routes>
      {/* Website institucional */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/funcionalidades" element={<FeaturesPage />} />
      <Route path="/como-funciona" element={<HowItWorksPage />} />
      <Route path="/planos" element={<PlansPage />} />
      <Route path="/comparativo-de-planos" element={<PlanComparisonPage />} />
      <Route path="/seguranca" element={<SecurityTechPage />} />
      <Route path="/faq" element={<FaqPage />} />
      <Route path="/contato" element={<ContactPage />} />
      <Route path="/ajuda" element={<HelpCenterPage />} />
      <Route path="/termos" element={<TermsPage />} />
      <Route path="/privacidade" element={<PrivacyPage />} />

      {/* Autenticação e onboarding */}
      <Route path="/cadastro" element={<SignupPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/recuperar-senha" element={<ForgotPasswordPage />} />
      <Route path="/verificar-email" element={<VerifyEmailPage />} />
      <Route path="/onboarding" element={<OnboardingPage />} />

      {/* Painel do restaurante (multi-tenant) */}
      <Route path="/app" element={<RequireTenantRoute><DashboardPage /></RequireTenantRoute>} />
      <Route path="/app/pedidos" element={<RequireTenantRoute><OrdersPage /></RequireTenantRoute>} />
      <Route path="/app/cardapio" element={<RequireTenantRoute><CatalogPage /></RequireTenantRoute>} />
      <Route path="/app/whatsapp" element={<RequireTenantRoute><WhatsAppPage /></RequireTenantRoute>} />
      <Route path="/app/whatsapp/configuracoes" element={<RequireTenantRoute><WhatsAppPage /></RequireTenantRoute>} />
      <Route path="/app/impressao" element={<RequireTenantRoute><PrintingPage /></RequireTenantRoute>} />
      <Route path="/app/delivery" element={<RequireTenantRoute><DeliveryPage /></RequireTenantRoute>} />
      <Route path="/app/salao" element={<RequireTenantRoute><SalaoPage /></RequireTenantRoute>} />
      <Route path="/app/garcom" element={<RequireTenantRoute><SalaoPage /></RequireTenantRoute>} />
      <Route path="/app/reservas" element={<RequireTenantRoute><ReservasPage /></RequireTenantRoute>} />
      <Route path="/app/pdv" element={<RequireTenantRoute><PdvPage /></RequireTenantRoute>} />
      <Route path="/app/caixa" element={<RequireTenantRoute><PdvPage /></RequireTenantRoute>} />
      <Route path="/app/kds" element={<RequireTenantRoute><KdsPage /></RequireTenantRoute>} />
      <Route path="/app/estoque" element={<RequireTenantRoute><InventoryPage /></RequireTenantRoute>} />
      <Route path="/app/clientes" element={<RequireTenantRoute><CrmPage /></RequireTenantRoute>} />
      <Route path="/app/marketing" element={<RequireTenantRoute><MarketingPage /></RequireTenantRoute>} />
      <Route path="/app/financeiro" element={<RequireTenantRoute><FinancePage /></RequireTenantRoute>} />
      <Route path="/app/relatorios" element={<RequireTenantRoute><FinancePage /></RequireTenantRoute>} />
      <Route path="/app/minha-economia" element={<RequireTenantRoute><MinhaEconomiaPage /></RequireTenantRoute>} />
      <Route path="/app/equipe" element={<RequireTenantRoute><TeamPage /></RequireTenantRoute>} />
      <Route path="/app/integracoes" element={<RequireTenantRoute><IntegrationsPage /></RequireTenantRoute>} />
      <Route path="/app/assinatura" element={<RequireTenantRoute><SubscriptionPage /></RequireTenantRoute>} />
      <Route path="/app/configuracoes" element={<RequireTenantRoute><SettingsPage /></RequireTenantRoute>} />

      {/* Console administrativo SaaS isolado */}
      <Route path="/platform" element={<RequirePlatformRoute><PlatformAdminPage /></RequirePlatformRoute>} />

      {/* Pedido de mesa por QR Code criptográfico */}
      <Route path="/mesa/:qrToken" element={<QrTablePage />} />

      {/* Loja pública do restaurante (multi-tenant) */}
      <Route path="/:restaurantSlug/pedido/:trackingToken" element={<OrderTrackingPage />} />
      <Route path="/:restaurantSlug" element={<PublicStorePage />} />
    </Routes>
  );
}
