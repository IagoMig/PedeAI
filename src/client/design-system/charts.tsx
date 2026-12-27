import React, { useState } from 'react';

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
 * Gráfico de Área e Linha em SVG puro com paleta Bordô/Vinho do PedeAí (sem gradientes CSS).
 */
export function AreaTrendChart({
  data,
  formatValue = (v) => String(v),
  formatSecondary,
  theme = 'light',
  height = 196,
}: {
  data: ChartPoint[];
  formatValue?: (val: number) => string;
  formatSecondary?: (val: number) => string;
  theme?: 'light' | 'wine';
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (!data || data.length === 0) {
    return (
      <div
        className={`flex items-center justify-center text-xs rounded-xl ${
          theme === 'wine' ? 'text-white/60 bg-white/5' : 'text-[#6B6B6B] bg-[#F7F5F2]'
        }`}
        style={{ height }}
      >
        Sem dados suficientes no período selecionado.
      </div>
    );
  }

  const width = 640;
  const padX = 28;
  const padTop = 22;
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

  const strokeColor = theme === 'wine' ? '#FFFFFF' : '#5B1728';
  const fillColor = theme === 'wine' ? 'rgba(255, 255, 255, 0.13)' : 'rgba(91, 23, 40, 0.10)';
  const gridColor = theme === 'wine' ? 'rgba(255, 255, 255, 0.12)' : '#ECEAE5';
  const labelColor = theme === 'wine' ? 'rgba(255, 255, 255, 0.68)' : '#6B6B6B';
  const dotBg = theme === 'wine' ? '#3D0D1B' : '#FFFFFF';

  const activeIndex = hoverIdx !== null ? hoverIdx : coords.length - 1;
  const activeCoord = coords[activeIndex];

  return (
    <div className="relative select-none">
      {activeCoord && (
        <div className="flex items-center justify-between text-xs mb-2.5">
          <span className={theme === 'wine' ? 'text-white/75' : 'text-[#6B6B6B]'}>
            Referência: <strong className={theme === 'wine' ? 'text-white' : 'text-[#252525]'}>{activeCoord.point.label}</strong>
          </span>
          <div className="flex items-center gap-3 tabular-nums">
            <span className={`font-semibold ${theme === 'wine' ? 'text-white' : 'text-[#5B1728]'}`}>
              {formatValue(activeCoord.point.value)}
            </span>
            {typeof activeCoord.point.secondaryValue === 'number' && formatSecondary && (
              <span className={theme === 'wine' ? 'text-white/70' : 'text-[#6B6B6B]'}>
                · {formatSecondary(activeCoord.point.secondaryValue)}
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
              strokeDasharray={step === 0 ? undefined : '4 4'}
              strokeWidth="1"
            />
          );
        })}

        {areaPath && <path d={areaPath} fill={fillColor} />}
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.5" strokeLinecap="round" />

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
                  strokeOpacity="0.24"
                  strokeWidth="1"
                />
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={isActive ? 5.5 : 3.5}
                fill={isActive ? strokeColor : dotBg}
                stroke={strokeColor}
                strokeWidth="2"
              />
              <text
                x={c.x}
                y={height - 8}
                textAnchor="middle"
                fill={labelColor}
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
 * Gráfico de Barras Verticais moderno na paleta Bordô/Vinho do PedeAí.
 */
export function BarMetricChart({
  data,
  formatValue = (v) => String(v),
  theme = 'light',
  height = 180,
}: {
  data: ChartPoint[];
  formatValue?: (val: number) => string;
  theme?: 'light' | 'wine';
  height?: number;
}) {
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="flex flex-col justify-end" style={{ minHeight: height }}>
      <div className="grid gap-2.5 items-end" style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))`, height: height - 28 }}>
        {data.map((item, idx) => {
          const pct = item.value === 0 ? 4 : Math.max(10, Math.round((item.value / maxVal) * 100));
          const isLast = idx === data.length - 1;
          const barColor =
            theme === 'wine'
              ? isLast
                ? 'bg-white'
                : 'bg-white/35 hover:bg-white/60'
              : isLast
                ? 'bg-[#5B1728]'
                : 'bg-[#702C3B]/30 hover:bg-[#702C3B]/65';
          return (
            <div key={`${item.label}-${idx}`} className="h-full flex flex-col justify-end items-center gap-1.5 group">
              <span
                className={`text-[10px] font-semibold tabular-nums opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap ${
                  theme === 'wine' ? 'text-white' : 'text-[#5B1728]'
                }`}
              >
                {formatValue(item.value)}
              </span>
              <div className="w-full flex items-end justify-center h-full">
                <div
                  className={`w-full max-w-[36px] rounded-t-lg transition-all duration-300 ${barColor}`}
                  style={{ height: `${pct}%` }}
                  title={`${item.label}: ${formatValue(item.value)}`}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div
        className={`grid gap-2.5 pt-2.5 border-t ${theme === 'wine' ? 'border-white/15' : 'border-[#E5E3DF]'}`}
        style={{ gridTemplateColumns: `repeat(${Math.max(1, data.length)}, minmax(0, 1fr))` }}
      >
        {data.map((item, idx) => (
          <span
            key={`${item.label}-lbl-${idx}`}
            className={`text-[11px] text-center truncate tabular-nums ${
              theme === 'wine' ? 'text-white/70' : 'text-[#6B6B6B]'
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
  const tones = ['bg-[#3D0D1B]', 'bg-[#5B1728]', 'bg-[#702C3B]', 'bg-[#8F4B5B]', 'bg-[#B5838F]'];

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
