import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { Button } from '../design-system';
import { useAuth } from '../lib/auth-context';

export function BrandMark({
  dark = false,
  size = 'md',
}: {
  dark?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const heightClass = size === 'sm' ? 'h-7' : size === 'lg' ? 'h-11' : 'h-8';
  if (dark) {
    return (
      <span className="inline-flex items-center select-none">
        <img
          src="/assets/brand/pedi-logo.png"
          alt="Pedi"
          className={`${heightClass} w-auto object-contain`}
        />
      </span>
    );
  }
  return (
    <span className="inline-flex items-center select-none rounded-xl bg-[#4B0714] px-2.5 py-1 border border-[#702C3B]/30">
      <img
        src="/assets/brand/pedi-logo.png"
        alt="Pedi"
        className={`${heightClass} w-auto object-contain`}
      />
    </span>
  );
}

const NAV_LINKS = [
  { to: '/funcionalidades', label: 'Funcionalidades' },
  { to: '/como-funciona', label: 'Como funciona' },
  { to: '/planos', label: 'Planos' },
  { to: '/seguranca', label: 'Segurança e LGPD' },
  { to: '/contato', label: 'Contato' },
];

export function PublicSiteLayout({
  children,
  surface = 'light',
}: {
  children: React.ReactNode;
  surface?: 'light' | 'wine';
}) {
  const { user } = useAuth();
  const loc = useLocation();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isDarkStage = surface === 'wine';

  return (
    <div
      className={`min-h-screen flex flex-col relative ${
        isDarkStage ? 'landing-stage text-[#F6F1EC]' : 'bg-[#F7F5F2] text-[#252525]'
      }`}
    >
      {/* Planos arquitetônicos sólidos (ZERO gradientes, ZERO neon) para refração real do vidro */}
      {isDarkStage && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div className="absolute -top-36 left-[6%] h-[480px] w-[580px] rounded-full bg-[#4A0E20] opacity-[0.28] blur-[135px]" />
          <div className="absolute top-[34%] right-[-8%] h-[500px] w-[480px] rounded-full bg-[#360A18] opacity-[0.24] blur-[140px]" />
          <div className="absolute bottom-[-10%] left-[24%] h-[440px] w-[620px] rounded-full bg-[#2B0914] opacity-[0.25] blur-[135px]" />
        </div>
      )}

      {/* Header Translúcido com Compactação Elegante no Scroll */}
      <header
        className={`sticky top-0 z-40 transition-all duration-300 ${
          scrolled
            ? 'bg-[#0F0A0C]/78 backdrop-blur-2xl border-b border-[#F7EDDB]/[0.10] shadow-[0_12px_36px_-18px_rgba(0,0,0,0.75)]'
            : 'bg-[#0B0709]/42 backdrop-blur-xl border-b border-[#F7EDDB]/[0.05]'
        } text-[#F7EDDB]`}
      >
        <div
          className={`mx-auto max-w-6xl px-4 sm:px-6 flex items-center justify-between gap-4 transition-[height] duration-300 ${
            scrolled ? 'h-13' : 'h-16'
          }`}
        >
          <Link to="/" className="shrink-0 transition-opacity hover:opacity-90">
            <BrandMark dark size={scrolled ? 'sm' : 'md'} />
          </Link>

          <nav className="hidden md:flex items-center gap-7" aria-label="Navegação principal">
            {NAV_LINKS.map((l) => {
              const active = loc.pathname === l.to;
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  className={`text-[13.5px] tracking-tight transition-colors ${
                    active
                      ? 'text-[#F7EDDB] font-semibold'
                      : 'text-[#F7EDDB]/68 hover:text-[#F7EDDB]'
                  }`}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center gap-2">
            {user ? (
              <Link to={user.activeTenantId ? '/app' : user.isPlatformAdmin ? '/platform' : '/onboarding'}>
                <Button variant="inverse" size="sm">
                  Abrir painel
                </Button>
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[#F7EDDB]/80 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/[0.07] transition-colors"
                >
                  Entrar
                </Link>
                <Link to="/cadastro">
                  <Button variant="inverse" size="sm">
                    Começar grátis
                  </Button>
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenu((v) => !v)}
            className="md:hidden p-2 rounded-xl text-[#F7EDDB]/85 hover:bg-[#F7EDDB]/10 cursor-pointer transition-colors"
            aria-label="Menu"
          >
            {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenu && (
          <div className="md:hidden border-t border-[#F7EDDB]/10 bg-[#120A0E]/92 backdrop-blur-2xl px-4 py-4 space-y-1.5 animate-fade-up">
            {NAV_LINKS.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setMobileMenu(false)}
                className="block px-3.5 py-2.5 rounded-xl text-sm font-medium text-[#F7EDDB]/80 hover:bg-[#F7EDDB]/10 hover:text-[#F7EDDB] transition-colors"
              >
                {l.label}
              </Link>
            ))}
            <div className="pt-3 mt-2 border-t border-[#F7EDDB]/10 flex flex-col gap-2">
              <Link to="/login" onClick={() => setMobileMenu(false)}>
                <Button variant="wineGhost" className="w-full">
                  Entrar
                </Button>
              </Link>
              <Link to="/cadastro" onClick={() => setMobileMenu(false)}>
                <Button variant="inverse" className="w-full">
                  Começar grátis
                </Button>
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1 relative z-10">{children}</main>

      <footer className="relative z-10 bg-[#080506]/85 backdrop-blur-xl text-[#F6F1EC] border-t border-[#F7EDDB]/[0.08]">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-14 flex flex-col md:flex-row items-start md:items-center justify-between gap-8 text-sm">
          <div className="space-y-2.5 max-w-sm">
            <BrandMark dark size="md" />
            <p className="text-[#9E9296] text-xs leading-relaxed">
              Cardápio digital próprio, atendimento no WhatsApp, operação de salão e gestão completa para restaurantes venderem sem comissões.
            </p>
          </div>
          <div className="flex flex-wrap gap-x-7 gap-y-3 text-[#C9BBAE]/75 text-xs font-medium">
            <Link to="/funcionalidades" className="hover:text-[#F7EDDB] transition-colors">Funcionalidades</Link>
            <Link to="/planos" className="hover:text-[#F7EDDB] transition-colors">Planos</Link>
            <Link to="/comparativo-de-planos" className="hover:text-[#F7EDDB] transition-colors">Comparativo</Link>
            <Link to="/seguranca" className="hover:text-[#F7EDDB] transition-colors">Segurança e LGPD</Link>
            <Link to="/faq" className="hover:text-[#F7EDDB] transition-colors">Dúvidas</Link>
            <Link to="/contato" className="hover:text-[#F7EDDB] transition-colors">Contato</Link>
            <Link to="/termos" className="hover:text-[#F7EDDB] transition-colors">Termos</Link>
            <Link to="/privacidade" className="hover:text-[#F7EDDB] transition-colors">Privacidade</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
