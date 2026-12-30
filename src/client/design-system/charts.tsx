import React, { useId, useState } from 'react';

export interface ChartPoint {
  label: string;
  value: number;
  secondaryValue?: number;
}

function buildSmoothSvgPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const midX = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Gráfico de Área e Linha em SVG puro com brilho discreto na paleta Bordô/Creme do Pedi.
 */
export function AreaTrendChart({
  data,
  formatValue = (v) => String(v),
  formatSecondary,
  theme = 'dark',
  height = 204,
}: {
  data: ChartPoint[];
  formatValue?: (val: number) => string;
  formatSecondary?: (val: number) => string;
  theme?: 'light' | 'wine' | 'dark';
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const uid = useId().replace(/:/g, '');
  const isDarkOrWine = theme === 'wine' || theme === 'dark';

  if (!data || data.length === 0) {
    return (
      <div
        className={`flex items-center justify-center text-xs rounded-2xl border ${
          isDarkOrWine
            ? 'text-[#A89A9E] bg-black/20 border-[#F7EDDB]/8'
            : 'text-[#6B6B6B] bg-[#F7F5F2] border-[#E5E3DF]'
        }`}
        style={{ height }}
      >
        Sem dados suficientes no período selecionado.
      </div>
    );
  }

  const width = 640;
  const padX = 28;
  const padTop = 24;
  const padBottom = 34;
  const plotW = width - padX * 2;
  const plotH = height - padTop - padBottom;
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  const coords = data.map((d, idx) => {
    const x = data.length === 1 ? width / 2 : padX + (idx / (data.length - 1)) * plotW;
    const ratio = Math.max(0, Math.min(1, d.value / maxVal));
    const y = padTop + plotH - ratio * plotH;
    return { x, y, point: d };
  });

  const linePath = buildSmoothSvgPath(coords);
  const baselineY = padTop + plotH;
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY} L ${coords[0].x.toFixed(1)} ${baselineY} Z`
      : '';

  const strokeColor = theme === 'wine' ? '#F7EDDB' : isDarkOrWine ? '#E8C5B0' : '#5B1728';
  const gridColor = isDarkOrWine ? 'rgba(247, 237, 219, 0.08)' : '#ECEAE5';
  const labelColor = isDarkOrWine ? 'rgba(247, 237, 219, 0.56)' : '#6B6B6B';
  const dotBg = isDarkOrWine ? '#1B0E12' : '#FFFFFF';

  const activeIndex = hoverIdx !== null ? hoverIdx : coords.length - 1;
  const activeCoord = coords[activeIndex];

  return (
    <div className="relative select-none">
      {activeCoord && (
        <div className="flex items-center justify-between text-xs mb-3">
          <span className={isDarkOrWine ? 'text-[#A89A9E]' : 'text-[#6B6B6B]'}>
            Período:{' '}
            <strong className={isDarkOrWine ? 'text-[#F7EDDB] font-semibold' : 'text-[#252525]'}>
              {activeCoord.point.label}
            </strong>
          </span>
          <div className="flex items-center gap-2.5 tabular-nums">
            <span
              className={`font-semibold px-2.5 py-0.5 rounded-full border ${
                isDarkOrWine
                  ? 'bg-[#F7EDDB]/10 border-[#F7EDDB]/18 text-[#F7EDDB]'
                  : 'bg-[#F4ECEE] border-[#E4CDD2] text-[#5B1728]'
              }`}
            >
              {formatValue(activeCoord.point.value)}
            </span>
            {typeof activeCoord.point.secondaryValue === 'number' && formatSecondary && (
              <span className={isDarkOrWine ? 'text-[#A89A9E]' : 'text-[#6B6B6B]'}>
                {formatSecondary(activeCoord.point.secondaryValue)}
              </span>
            )}
          </div>
        </div>
      )}

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full overflow-visible"
        role="img"
        aria-label="Gráfico de evolução"
      >
        <defs>
          <linearGradient id={`pedi-area-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity={isDarkOrWine ? '0.24' : '0.16'} />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
          <filter id={`pedi-glow-${uid}`} x="-15%" y="-30%" width="130%" height="160%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {[0, 0.5, 1].map((step) => {
          const y = padTop + plotH - step * plotH;
          return (
            <line
              key={step}
              x1={padX}
              y1={y}
              x2={width - padX}
              y2={y}
              stroke={gridColor}
              strokeDasharray={step === 0 ? undefined : '4 5'}
              strokeWidth="1"
            />
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#pedi-area-${uid})`} />}
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.4"
          strokeLinecap="round"
          filter={isDarkOrWine ? `url(#pedi-glow-${uid})` : undefined}
        />

        {coords.map((c, idx) => {
          const isActive = idx === activeIndex;
          return (
            <g
              key={`${c.point.label}-${idx}`}
              onMouseEnter={() => setHoverIdx(idx)}
              className="cursor-pointer"
            >
              <rect
                x={c.x - plotW / Math.max(2, data.length * 2)}
                y={0}
                width={plotW / Math.max(1, data.length)}
                height={height}
                fill="transparent"
              />
              {isActive && (
                <line
                  x1={c.x}
                  y1={padTop}
                  x2={c.x}
                  y2={baselineY}
                  stroke={strokeColor}
                  strokeOpacity="0.28"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={isActive ? 5.2 : 3.2}
                fill={isActive ? strokeColor : dotBg}
                stroke={strokeColor}
                strokeWidth="2"
              />
              <text
                x={c.x}
                y={height - 8}
                textAnchor="middle"
                fill={isActive && isDarkOrWine ? '#F7EDDB' : labelColor}
                fontSize="11"
                fontWeight={isActive ? '600' : '400'}
              >
                {c.point.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/**
 * Gráfico de Barras Verticais translúcido na paleta Bordô/Creme do Pedi.
 */
export function BarMetricChart({
  data,
  formatValue = (v) => String(v),
  theme = 'dark',
  height = 188,
}: {
  data: ChartPoint[];
  formatValue?: (val: number) => string;
  theme?: 'light' | 'wine' | 'dark';
  height?: number;
}) {
  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const isDarkOrWine = theme === 'wine' || theme === 'dark';

  return (
    <div className="flex flex-col justify-end" style={{ minHeight: height }}>
      <div
        className="grid gap-2.5 items-end"
        style={{
          gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))`,
          height: height - 28,
        }}
      >
        {data.map((item, idx) => {
          const pct = item.value === 0 ? 4 : Math.max(10, Math.round((item.value / maxVal) * 100));
          const isLast = idx === data.length - 1;
          const barStyle = isDarkOrWine
            ? isLast
              ? 'bg-[#F7EDDB]/85 border border-[#F7EDDB]/50 shadow-[0_0_16px_rgba(247,237,219,0.18)]'
              : 'bg-[#A64860]/40 hover:bg-[#C66A80]/65 border border-[#F7EDDB]/14'
            : isLast
              ? 'bg-[#5B1728]'
              : 'bg-[#702C3B]/30 hover:bg-[#702C3B]/65';
          return (
            <div key={`${item.label}-${idx}`} className="h-full flex flex-col justify-end items-center gap-1.5 group">
              <span
                className={`text-[10px] font-semibold tabular-nums opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap ${
                  isDarkOrWine ? 'text-[#F7EDDB]' : 'text-[#5B1728]'
                }`}
              >
                {formatValue(item.value)}
              </span>
              <div className="w-full flex items-end justify-center h-full">
                <div
                  className={`w-full max-w-[38px] rounded-t-xl transition-all duration-300 ${barStyle}`}
                  style={{ height: `${pct}%` }}
                  title={`${item.label}: ${formatValue(item.value)}`}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div
        className={`grid gap-2.5 pt-2.5 border-t ${
          isDarkOrWine ? 'border-[#F7EDDB]/10' : 'border-[#E5E3DF]'
        }`}
        style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))` }}
      >
        {data.map((item, idx) => (
          <span
            key={`${item.label}-lbl-${idx}`}
            className={`text-[11px] text-center truncate tabular-nums ${
              isDarkOrWine ? 'text-[#A89A9E]' : 'text-[#6B6B6B]'
            }`}
          >
            {item.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Gráfico Horizontal Comparativo para distribuição por canal ou forma de pagamento.
 */
export function HorizontalDistributionChart({
  items,
  formatValue,
}: {
  items: Array<{ key: string; label: string; value: number; countLabel?: string }>;
  formatValue: (val: number) => string;
}) {
  const total = Math.max(1, items.reduce((acc, item) => acc + item.value, 0));
  const tones = [
    'bg-[#F2D7BF]',
    'bg-[#C26A80]',
    'bg-[#963E55]',
    'bg-[#702C3B]',
    'bg-[#5B1728]',
  ];

  if (items.length === 0) {
    return <p className="text-xs text-[#6B6B6B] py-6 text-center">Nenhum movimento registrado neste período.</p>;
  }

  return (
    <div className="space-y-4">
      {items.map((item, idx) => {
        const share = Math.round((item.value / total) * 100);
        const widthPct = item.value > 0 ? Math.max(6, share) : 0;
        return (
          <div key={item.key} className="space-y-1.5">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <div className="flex items-center gap-2 min-w-0">
                <span className={`h-2.5 w-2.5 rounded-full shrink-0 ${tones[idx % tones.length]}`} />
                <span className="font-medium text-[#252525] truncate">{item.label}</span>
                {item.countLabel && <span className="text-xs text-[#6B6B6B] shrink-0">({item.countLabel})</span>}
              </div>
              <div className="flex items-baseline gap-2 shrink-0 tabular-nums">
                <span className="text-xs text-[#6B6B6B]">{share}%</span>
                <span className="font-semibold text-[#252525]">{formatValue(item.value)}</span>
              </div>
            </div>
            <div className="h-2 w-full rounded-full bg-[#F1EFEA] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${tones[idx % tones.length]}`}
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
