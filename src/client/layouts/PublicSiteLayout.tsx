import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { Button } from '../design-system';
import { useAuth } from '../lib/auth-context';

export function BrandMark({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <span
        className={`inline-flex h-8 w-8 items-center justify-center rounded-xl text-sm font-extrabold tracking-tight font-display ${
          dark ? 'bg-white text-[#5B1728]' : 'bg-[#5B1728] text-white'
        }`}
      >
        P
      </span>
      <span
        className={`font-display text-lg font-extrabold tracking-tight ${
          dark ? 'text-white' : 'text-[#252525]'
        }`}
      >
        PedeAí
      </span>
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

  return (
    <div
      className={`min-h-screen flex flex-col ${
        surface === 'wine' ? 'bg-[#3D0D1B] text-white' : 'bg-[#F7F5F2] text-[#252525]'
      }`}
    >
      <header className="sticky top-0 z-40 glass-wine text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="shrink-0">
            <BrandMark dark />
          </Link>

          <nav className="hidden md:flex items-center gap-8" aria-label="Navegação principal">
            {NAV_LINKS.map((l) => {
              const active = loc.pathname === l.to;
              return (
                <Link
                  key={l.to}
                  to={l.to}
                  className={`text-sm transition-colors ${
                    active ? 'text-white font-semibold' : 'text-white/75 hover:text-white'
                  }`}
                >
                  {l.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden sm:flex items-center gap-2.5">
            {user ? (
              <Link to={user.activeTenantId ? '/app' : user.isPlatformAdmin ? '/platform' : '/onboarding'}>
                <Button variant="inverse" size="sm">
                  Abrir painel
                </Button>
              </Link>
            ) : (
              <>
                <Link to="/login">
                  <Button variant="wineGhost" size="sm">
                    Entrar
                  </Button>
                </Link>
                <Link to="/cadastro">
                  <Button variant="inverse" size="sm">
                    Criar conta
                  </Button>
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenu((v) => !v)}
            className="md:hidden p-2 rounded-xl text-white/85 hover:bg-white/10 cursor-pointer"
            aria-label="Menu"
          >
            {mobileMenu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenu && (
          <div className="md:hidden border-t border-white/12 bg-[#3D0D1B] px-4 py-4 space-y-2">
            {NAV_LINKS.map((l) => (
              <Link
                key={l.to}
                to={l.to}
                onClick={() => setMobileMenu(false)}
                className="block px-3 py-2 rounded-xl text-sm font-medium text-white/85 hover:bg-white/10 hover:text-white"
              >
                {l.label}
              </Link>
            ))}
            <div className="pt-3 border-t border-white/12 flex flex-col gap-2">
              <Link to="/login" onClick={() => setMobileMenu(false)}>
                <Button variant="wineGhost" className="w-full">
                  Entrar
                </Button>
              </Link>
              <Link to="/cadastro" onClick={() => setMobileMenu(false)}>
                <Button variant="inverse" className="w-full">
                  Criar conta
                </Button>
              </Link>
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="bg-[#3D0D1B] text-white border-t border-white/12">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-8 text-sm">
          <div className="space-y-2 max-w-sm">
            <BrandMark dark />
            <p className="text-white/70 text-sm">
              Gestão simples e cardápio próprio para restaurantes venderem sem comissões.
            </p>
          </div>
          <div className="flex flex-wrap gap-6 text-white/75 text-sm">
            <Link to="/funcionalidades" className="hover:text-white">Funcionalidades</Link>
            <Link to="/planos" className="hover:text-white">Planos</Link>
            <Link to="/comparativo-de-planos" className="hover:text-white">Comparativo</Link>
            <Link to="/seguranca" className="hover:text-white">Segurança e LGPD</Link>
            <Link to="/faq" className="hover:text-white">Dúvidas</Link>
            <Link to="/contato" className="hover:text-white">Contato</Link>
            <Link to="/termos" className="hover:text-white">Termos</Link>
            <Link to="/privacidade" className="hover:text-white">Privacidade</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
