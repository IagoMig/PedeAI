import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../lib/auth-context';

let hasPlayedInitialSplash = false;

export function PediSplashScreen() {
  const [visible, setVisible] = useState(() => !hasPlayedInitialSplash);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const holdMs = reduced ? 320 : 980;
    const fadeMs = reduced ? 180 : 420;

    const t1 = window.setTimeout(() => {
      setFading(true);
    }, holdMs);

    const t2 = window.setTimeout(() => {
      hasPlayedInitialSplash = true;
      setVisible(false);
    }, holdMs + fadeMs);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [visible]);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[100] bg-[#4B010E] flex flex-col items-center justify-center px-6 select-none transition-all duration-400 ease-out ${
        fading ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      <div className="relative flex flex-col items-center gap-7">
        {/* Halo sutil em Expo Glass Bordô & Creme */}
        <div className="animate-pedi-splash-ring rounded-[40px] pedi-glass-wine px-11 py-8 flex items-center justify-center">
          <img
            src="/assets/brand/pedi-logo.png"
            alt="Pedi"
            className="h-20 sm:h-24 w-auto object-contain animate-pedi-splash-logo"
          />
        </div>

        <div className="w-28 h-1.5 rounded-full bg-[#F7EDDB]/16 overflow-hidden">
          <div className="h-full w-full rounded-full bg-[#F7EDDB] animate-pedi-splash-bar" />
        </div>
      </div>
    </div>
  );
}

export function BrandMark({
  dark = false,
  size = 'md',
}: {
  dark?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const heightClass = size === 'sm' ? 'h-7.5' : size === 'lg' ? 'h-12' : 'h-9.5';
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
    <span className="inline-flex items-center select-none rounded-2xl bg-[#4B010E] px-3 py-1.5 border border-[#702C3B]/35">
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
  { to: '/seguranca', label: 'Segurança' },
  { to: '/contato', label: 'Contato' },
];

export function PublicSiteLayout({
  children,
  surface = 'light',
}: {
  children: React.ReactNode;
  surface?: 'light' | 'wine' | 'editorial';
}) {
  const { user } = useAuth();
  const loc = useLocation();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 20);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isWineStage = surface === 'wine';
  const isEditorial = surface === 'editorial';

  const stageClass = isEditorial
    ? 'bg-[#4B010E] text-[#2C1612]'
    : isWineStage
      ? 'landing-stage text-[#F7EDDB]'
      : 'bg-[#FAF6F0] text-[#2C1612]';

  return (
    <div className={`pedi-brand-site min-h-screen flex flex-col relative ${stageClass}`}>
      <PediSplashScreen />

      {isWineStage && (
        <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div className="absolute -top-36 left-[6%] h-[460px] w-[560px] rounded-full bg-[#5F0C1D] opacity-[0.42] blur-[130px]" />
          <div className="absolute bottom-[-12%] right-[8%] h-[440px] w-[560px] rounded-full bg-[#2A030B] opacity-[0.48] blur-[135px]" />
        </div>
      )}

      <header
        className={`sticky top-0 z-50 transition-all duration-300 text-[#F7EDDB] ${
          scrolled ? 'pedi-header-glass-scrolled' : 'pedi-header-glass'
        }`}
      >
        <div
          className={`mx-auto max-w-6xl px-4 sm:px-6 flex items-center justify-between gap-4 transition-[height] duration-300 ${
            scrolled ? 'h-15' : 'h-18'
          }`}
        >
          <Link
            to="/"
            className="shrink-0 transition-transform duration-200 hover:scale-[1.02]"
            aria-label="Página inicial do Pedi"
          >
            <BrandMark dark size={scrolled ? 'sm' : 'md'} />
          </Link>

          <nav className="hidden md:flex items-center gap-1.5" aria-label="Navegação principal">
            {NAV_LINKS.map((l) => {
              const active = loc.pathname === l.to;
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  className={`px-3.5 py-1.5 rounded-full text-[14px] transition-all ${
                    active
                      ? 'bg-[#F7EDDB]/16 text-[#F7EDDB] font-extrabold border border-[#F7EDDB]/24'
                      : 'text-[#F7EDDB]/82 font-semibold hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/10 border border-transparent'
                  }`}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center gap-2.5">
            {user ? (
              <Link
                to={
                  user.activeTenantId
                    ? '/app'
                    : user.isPlatformAdmin
                      ? '/platform'
                      : '/onboarding'
                }
                className="pedi-btn-cream text-xs px-4.5 py-2.5"
              >
                Abrir painel
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="px-4 py-2 rounded-full text-xs font-bold text-[#F7EDDB]/88 hover:text-[#F7EDDB] hover:bg-[#F7EDDB]/12 transition-colors"
                >
                  Entrar
                </Link>
                <Link to="/cadastro" className="pedi-btn-cream text-xs px-5 py-2.5">
                  Começar grátis
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenu((v) => !v)}
            className="md:hidden p-2.5 rounded-full text-[#F7EDDB] hover:bg-[#F7EDDB]/12 cursor-pointer transition-colors"
            aria-label="Abrir menu"
          >
            {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenu && (
          <div className="md:hidden border-t border-[#F7EDDB]/16 bg-[#3D020D]/95 backdrop-blur-2xl px-4 py-5 space-y-1.5 animate-fade-up">
            {NAV_LINKS.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setMobileMenu(false)}
                className="block px-4 py-2.5 rounded-2xl text-sm font-bold text-[#F7EDDB]/88 hover:bg-[#F7EDDB]/12 hover:text-[#F7EDDB] transition-colors"
              >
                {l.label}
              </Link>
            ))}
            <div className="pt-3.5 mt-2 border-t border-[#F7EDDB]/14 flex flex-col gap-2.5">
              <Link
                to="/login"
                onClick={() => setMobileMenu(false)}
                className="pedi-btn-glass w-full py-2.5 text-sm"
              >
                Entrar
              </Link>
              <Link
                to="/cadastro"
                onClick={() => setMobileMenu(false)}
                className="pedi-btn-cream w-full py-2.5 text-sm"
              >
                Começar grátis
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1 relative z-10">{children}</main>

      <footer className="relative z-10 bg-[#26030A] text-[#F7EDDB] border-t border-[#F7EDDB]/14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-14 flex flex-col md:flex-row items-start md:items-center justify-between gap-8">
          <div className="space-y-2.5 max-w-xs">
            <BrandMark dark size="lg" />
            <p className="text-[#E6D3BE]/80 text-sm leading-relaxed">
              O canal próprio do seu restaurante para vender sem comissões.
            </p>
          </div>

          <div className="flex flex-wrap gap-x-7 gap-y-3 text-[#F7EDDB]/82 text-sm font-bold">
            <Link to="/funcionalidades" className="hover:text-[#F7EDDB] transition-colors">
              Funcionalidades
            </Link>
            <Link to="/como-funciona" className="hover:text-[#F7EDDB] transition-colors">
              Como funciona
            </Link>
            <Link to="/planos" className="hover:text-[#F7EDDB] transition-colors">
              Planos
            </Link>
            <Link to="/seguranca" className="hover:text-[#F7EDDB] transition-colors">
              Segurança
            </Link>
            <Link to="/contato" className="hover:text-[#F7EDDB] transition-colors">
              Contato
            </Link>
            <Link to="/termos" className="hover:text-[#F7EDDB] transition-colors">
              Termos
            </Link>
            <Link to="/privacidade" className="hover:text-[#F7EDDB] transition-colors">
              Privacidade
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
