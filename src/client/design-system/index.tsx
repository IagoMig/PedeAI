import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';

export * from './charts';

// --- GlassPanel (Superfície de vidro reutilizável com variações controladas de profundidade) ---
export function GlassPanel({
  variant = 'panel',
  interactive = false,
  className = '',
  children,
}: {
  variant?: 'panel' | 'card' | 'wine' | 'cream' | 'inset';
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const variants = {
    panel: 'glass-panel',
    card: 'glass-card',
    wine: 'glass-wine-hero text-[#F7EDDB]',
    cream: 'glass-cream-accent text-[#F7EDDB]',
    inset: 'glass-inset',
  };
  return (
    <div
      className={`${variants[variant]} ${interactive ? 'glass-interactive' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

// --- MetricTile (Indicador expressivo com hierarquia controlada) ---
export function MetricTile({
  label,
  value,
  hint,
  icon,
  variant = 'card',
  valueClassName = '',
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  variant?: 'card' | 'panel' | 'wine' | 'cream';
  valueClassName?: string;
}) {
  const isAccent = variant === 'wine' || variant === 'cream';
  return (
    <GlassPanel variant={variant} className="p-5 sm:p-6 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-[11px] font-semibold uppercase tracking-[0.13em] ${
            isAccent ? 'text-[#F7EDDB]/78' : 'text-[#6B6B6B]'
          }`}
        >
          {label}
        </span>
        {icon && (
          <span
            className={`h-8 w-8 rounded-xl flex items-center justify-center shrink-0 border ${
              isAccent
                ? 'bg-[#F7EDDB]/12 border-[#F7EDDB]/20 text-[#F7EDDB]'
                : 'bg-[#F4ECEE] border-[#E4CDD2] text-[#702C3B]'
            }`}
          >
            {icon}
          </span>
        )}
      </div>
      <div>
        <p
          className={`font-display text-2xl sm:text-3xl font-extrabold tracking-tight tabular-nums leading-none ${
            isAccent ? 'text-[#F7EDDB]' : 'text-[#252525]'
          } ${valueClassName}`}
        >
          {value}
        </p>
        {hint && (
          <p className={`mt-2 text-xs ${isAccent ? 'text-[#F7EDDB]/70' : 'text-[#6B6B6B]'}`}>
            {hint}
          </p>
        )}
      </div>
    </GlassPanel>
  );
}

// --- GlassSkeleton (Loading state sofisticado sem gradientes) ---
export function GlassSkeleton({
  rows = 3,
  cards = 3,
}: {
  rows?: number;
  cards?: number;
}) {
  return (
    <div className="space-y-6 animate-fade-up">
      <div className="h-12 w-64 rounded-2xl glass-card animate-glass-pulse" />
      {cards > 0 && (
        <div className={`grid grid-cols-1 sm:grid-cols-${Math.min(cards, 4)} gap-4`}>
          {Array.from({ length: cards }).map((_, i) => (
            <div key={i} className="h-28 rounded-[18px] glass-card animate-glass-pulse" />
          ))}
        </div>
      )}
      <div className="glass-panel p-6 space-y-3">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-12 rounded-xl glass-inset animate-glass-pulse" />
        ))}
      </div>
    </div>
  );
}

// --- SegmentedControl (Seletor em vidro recuado) ---
export function SegmentedControl({
  options,
  value,
  onChange,
  className = '',
}: {
  options: Array<{ id: string; label: string; count?: number }>;
  value: string;
  onChange: (id: string) => void;
  className?: string;
}) {
  return (
    <div
      className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl glass-inset ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all duration-150 cursor-pointer ${
              active
                ? 'bg-[#6B1A30] text-[#F7EDDB] border border-[#F7EDDB]/20'
                : 'text-[#6B6B6B] hover:text-[#252525] border border-transparent'
            }`}
          >
            {opt.label}
            {typeof opt.count === 'number' && (
              <span className="ml-1.5 tabular-nums opacity-80">({opt.count})</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// --- Logo adaptável do restaurante (respeita proporção horizontal, vertical ou quadrada sem cortar) ---
export function RestaurantLogo({
  logoUrl,
  name,
  size = 'md',
  className = '',
}: {
  logoUrl?: string | null;
  name?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const initial = (name || 'R').trim().slice(0, 1).toUpperCase();
  const boxSizes = {
    sm: 'h-11 min-w-[44px] max-w-[110px]',
    md: 'h-14 min-w-[56px] max-w-[136px]',
    lg: 'h-16 min-w-[64px] max-w-[160px]',
  };
  const fallbackSizes = {
    sm: 'h-11 w-11 text-base',
    md: 'h-14 w-14 text-xl',
    lg: 'h-16 w-16 text-2xl',
  };

  if (logoUrl && logoUrl.trim().length > 0) {
    return (
      <div
        className={`inline-flex items-center justify-center rounded-2xl bg-white/95 border border-[#EBE8E2] px-2 py-1.5 shrink-0 overflow-hidden ${boxSizes[size]} ${className}`}
      >
        <img
          src={logoUrl}
          alt={name || 'Logo'}
          className="max-h-full max-w-full w-auto h-auto object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center justify-center rounded-2xl bg-[#5B1728] text-[#F7EDDB] border border-white/15 font-display font-extrabold shrink-0 ${fallbackSizes[size]} ${className}`}
    >
      {initial}
    </div>
  );
}

// --- Resolução inteligente de fotografia real de produtos ---
export function resolveProductImage(productName?: string | null, explicitUrl?: string | null): string {
  if (explicitUrl && explicitUrl.trim().length > 0) {
    return explicitUrl;
  }
  const n = (productName || '').toLowerCase();
  if (n.includes('smash') || n.includes('duplo')) return '/assets/food/duplo-smash.jpg';
  if (n.includes('pizza') || n.includes('calabresa') || n.includes('margherita')) return '/assets/food/pizza-artesanal.jpg';
  if (n.includes('massa') || n.includes('rigatoni') || n.includes('macarr') || n.includes('risoto') || n.includes('prato')) {
    return '/assets/food/rigatoni-rustico.jpg';
  }
  if (
    n.includes('limonada') ||
    n.includes('suco') ||
    n.includes('bebida') ||
    n.includes('refrig') ||
    n.includes('coca') ||
    n.includes('água') ||
    n.includes('agua') ||
    n.includes('drink')
  ) {
    return '/assets/food/limonada-siciliana.jpg';
  }
  if (
    n.includes('tiramisu') ||
    n.includes('sobremesa') ||
    n.includes('doce') ||
    n.includes('pudim') ||
    n.includes('brownie') ||
    n.includes('bolo')
  ) {
    return '/assets/food/tiramisu-casa.jpg';
  }
  return '/assets/food/burger-bordo.jpg';
}

// --- Reveal on Scroll (Animação sutil Apple-like) ---
export function Reveal({
  children,
  className = '',
  delayMs = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`reveal-block ${visible ? 'is-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

// --- Button (Microinterações suaves, reflexo sutil superior e feedback tátil) ---
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'bordo' | 'secondary' | 'inverse' | 'wineGhost' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  disabled,
  ...props
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-xl transition-all duration-200 cursor-pointer active:scale-[0.985] disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap';
  const sizes = {
    sm: 'text-xs px-3.5 py-2',
    md: 'text-sm px-4 py-2.5',
    lg: 'text-sm px-6 py-3 font-semibold',
    xl: 'text-base px-7 py-3.5 font-semibold',
  };
  const variants = {
    primary:
      'bg-[#6B1A30] text-[#F7EDDB] hover:bg-[#7E213A] border border-[#F7EDDB]/20 shadow-[inset_0_1px_0_rgba(247,237,219,0.24),0_6px_18px_-8px_rgba(0,0,0,0.5)]',
    bordo:
      'bg-[#702C3B] text-[#F7EDDB] hover:bg-[#823446] border border-[#F7EDDB]/18 shadow-[inset_0_1px_0_rgba(247,237,219,0.22)]',
    secondary:
      'bg-white text-[#252525] border border-[#E5E3DF] hover:bg-[#F7F5F2] hover:border-[#D5D1CA]',
    inverse:
      'bg-[#F7EDDB] text-[#3D0D1B] border border-[#F7EDDB] hover:bg-[#FFFFFF] font-semibold shadow-[0_6px_20px_-8px_rgba(0,0,0,0.35)]',
    wineGhost:
      'bg-[#F7EDDB]/10 text-[#F7EDDB] border border-[#F7EDDB]/18 hover:bg-[#F7EDDB]/16 backdrop-blur-md',
    ghost:
      'bg-transparent text-[#252525] hover:bg-[#ECEAE5] border border-transparent',
    danger:
      'bg-white text-[#9B2226] border border-[#E5C9CA] hover:bg-[#FDF2F2]',
  };
  return (
    <button
      disabled={disabled}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
    />
  );
}

// --- Input / Select / Textarea ---
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold tracking-tight text-[#252525]">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-[#6B6B6B]">{hint}</span>}
      {error && <span className="block text-xs text-[#9B2226]">{error}</span>}
    </label>
  );
}

const inputBase =
  'w-full rounded-xl border border-[#E5E3DF] bg-white px-3.5 py-2.5 text-sm text-[#252525] placeholder:text-[#9A9A9A] focus:border-[#702C3B] focus:outline-none transition-all duration-150';

export function Input({ className = '', ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${inputBase} ${className}`} {...props} />;
}

export function Select({ className = '', ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`${inputBase} ${className}`} {...props} />;
}

export function Textarea({ className = '', ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${inputBase} min-h-[92px] ${className}`} {...props} />;
}

// --- Badge ---
export function Badge({
  tone = 'neutral',
  children,
  className = '',
}: {
  tone?: 'neutral' | 'bordo' | 'wine' | 'inverse' | 'success' | 'warning' | 'danger';
  children: React.ReactNode;
  className?: string;
}) {
  const styles = {
    neutral: 'bg-[#F2F0EC] text-[#252525] border-[#E5E3DF]',
    bordo: 'bg-[#F4ECEE] text-[#5B1728] border-[#E4CDD2]',
    wine: 'bg-[#5B1728] text-[#F7EDDB] border-[#F7EDDB]/20',
    inverse: 'bg-[#F7EDDB]/14 text-[#F7EDDB] border-[#F7EDDB]/22 backdrop-blur-sm',
    success: 'bg-[#ECF6F0] text-[#1F6E4A] border-[#CBE5D6]',
    warning: 'bg-[#FDF4E7] text-[#9A5B13] border-[#F0DCBA]',
    danger: 'bg-[#FDEEEF] text-[#9B2226] border-[#F1CDCF]',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight ${styles[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function StatusDot({ active, label }: { active: boolean; label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs font-medium text-[#252525]">
      <span
        className={`inline-block h-2 w-2 rounded-full ${
          active ? 'bg-[#36B37E]' : 'bg-[#7A7074]'
        }`}
      />
      {label}
    </span>
  );
}

// --- PageHeader ---
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pb-6 border-b border-[#E5E3DF] mb-7">
      <div>
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#702C3B] mb-1.5">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl sm:text-[30px] font-bold tracking-tight text-[#252525] leading-tight">
          {title}
        </h1>
        {description && <p className="mt-1.5 text-sm text-[#6B6B6B] max-w-2xl leading-relaxed">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2.5 flex-wrap shrink-0">{actions}</div>}
    </div>
  );
}

// --- Tabs ---
export function Tabs({
  tabs,
  active,
  onChange,
  tone = 'light',
}: {
  tabs: Array<{ id: string; label: string; count?: number }>;
  active: string;
  onChange: (id: string) => void;
  tone?: 'light' | 'wine';
}) {
  if (tone === 'wine') {
    return (
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 wine-scrollbar">
        {tabs.map((t) => {
          const isActive = active === t.id;
          return (
            <button
              key={t.id}
              onClick={() => onChange(t.id)}
              className={`px-4 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 whitespace-nowrap cursor-pointer border ${
                isActive
                  ? 'bg-[#F7EDDB]/18 text-[#F7EDDB] border-[#F7EDDB]/30 backdrop-blur-md shadow-[inset_0_1px_0_rgba(247,237,219,0.28)]'
                  : 'bg-[#F7EDDB]/6 text-[#F7EDDB]/75 border-transparent hover:bg-[#F7EDDB]/12 hover:text-[#F7EDDB]'
              }`}
            >
              {t.label}
              {typeof t.count === 'number' && (
                <span
                  className={`ml-2 text-xs tabular-nums px-1.5 py-0.5 rounded-full ${
                    isActive ? 'bg-[#F7EDDB]/20 text-[#F7EDDB]' : 'bg-white/10 text-[#F7EDDB]/80'
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 border-b border-[#E5E3DF] mb-6 overflow-x-auto">
      {tabs.map((t) => {
        const isActive = active === t.id;
        return (
          <button
            key={t.id}
            onClick={() => onChange(t.id)}
            className={`px-4 py-3 text-sm font-semibold border-b-2 transition-all duration-150 whitespace-nowrap cursor-pointer ${
              isActive
                ? 'border-[#F2D7BF] text-[#5B1728]'
                : 'border-transparent text-[#6B6B6B] hover:text-[#252525]'
            }`}
          >
            {t.label}
            {typeof t.count === 'number' && (
              <span
                className={`ml-2 text-xs tabular-nums px-1.5 py-0.5 rounded-full ${
                  isActive ? 'bg-[#F4ECEE] text-[#5B1728]' : 'bg-[#EFECE6] text-[#6B6B6B]'
                }`}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// --- EmptyState (Visual refinado com vidro translúcido) ---
export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}) {
  return (
    <div className="py-14 px-6 text-center surface-elevated">
      {icon && (
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F4ECEE] text-[#5B1728] border border-[#E4CDD2]">
          {icon}
        </div>
      )}
      <h3 className="text-base font-semibold text-[#252525]">{title}</h3>
      <p className="mt-1.5 text-sm text-[#6B6B6B] max-w-md mx-auto leading-relaxed">{description}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  );
}

// --- Modal com Liquid Glass sofisticado ---
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      style={{ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${maxWidth} glass-overlay rounded-2xl overflow-hidden max-h-[90vh] flex flex-col animate-glass-pop`}
      >
        <div className="flex items-start justify-between px-6 py-4 border-b border-[#E5E3DF] bg-white/85">
          <div>
            <h2 className="text-base font-bold tracking-tight text-[#252525]">{title}</h2>
            {description && <p className="mt-0.5 text-xs text-[#6B6B6B]">{description}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B6B6B] hover:text-[#252525] hover:bg-[#F7F5F2] transition-colors cursor-pointer"
            aria-label="Fechar modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto bg-white/95">{children}</div>
      </div>
    </div>
  );
}

// --- Toast ---
interface ToastItem {
  id: number;
  message: string;
  tone: 'success' | 'error' | 'info';
}

const ToastContext = createContext<{
  toast: (message: string, tone?: 'success' | 'error' | 'info') => void;
} | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }, 4200);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-5 right-5 z-[60] flex flex-col gap-2.5 max-w-sm">
        {items.map((item) => (
          <div
            key={item.id}
            className="glass-overlay rounded-2xl px-4 py-3.5 flex items-center gap-3 text-sm font-medium text-[#252525] animate-glass-pop"
          >
            {item.tone === 'success' && <CheckCircle2 className="h-4 w-4 text-[#3DD68C] shrink-0" />}
            {item.tone === 'error' && <AlertCircle className="h-4 w-4 text-[#F59AA0] shrink-0" />}
            {item.tone === 'info' && <Info className="h-4 w-4 text-[#F2D7BF] shrink-0" />}
            <span className="flex-1">{item.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}
