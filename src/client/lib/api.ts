export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function apiFetch<T = any>(
  url: string,
  options: RequestInit & { json?: unknown } = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  let body = options.body;
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.json);
  }

  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers,
    body,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message =
      (typeof data === 'object' && data && 'error' in data && String((data as any).error)) ||
      `Erro na requisição (${res.status})`;
    throw new ApiError(res.status, message, typeof data === 'object' ? (data as any)?.details : undefined);
  }

  return data as T;
}

// Alerta sonoro ALTO para NOVO PEDIDO — estilo sino elétrico de colégio (TRIIIIM! TRIIIIM!)
export function playOrderAlertChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.85, now);
    const compressor = ctx.createDynamicsCompressor();
    master.connect(compressor);
    compressor.connect(ctx.destination);

    // Duas rajadas rápidas de sino metálico elétrico (tipo campainha de colégio)
    const bursts = [
      { start: 0.0, duration: 0.65 },
      { start: 0.8, duration: 0.75 },
    ];

    for (const burst of bursts) {
      const strikeInterval = 0.048; // ~20 batidas/seg como martelo de sino escolar
      const count = Math.floor(burst.duration / strikeInterval);
      for (let i = 0; i < count; i++) {
        const t = now + burst.start + i * strikeInterval;

        // Harmônicos metálicos do sino escolar
        const freqs = [1180, 2360, 3510];
        const types: OscillatorType[] = ['triangle', 'square', 'sine'];
        const weights = [0.45, 0.25, 0.3];

        freqs.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = types[idx];
          osc.frequency.setValueAtTime(freq + (i % 2 === 0 ? 14 : -14), t);

          gain.gain.setValueAtTime(0.001, t);
          gain.gain.linearRampToValueAtTime(weights[idx], t + 0.004);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);

          osc.connect(gain);
          gain.connect(master);
          osc.start(t);
          osc.stop(t + 0.09);
        });
      }
    }

    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 2000);
  } catch {
    // autoplay bloqueado até primeira interação do usuário
  }
}

// Alerta sonoro ALTO e distinto para CHAMADO DE GARÇOM — sino metálico de balcão / atendimento (DIN! DON! DIN!)
export function playWaiterCallBell() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.9, now);
    const compressor = ctx.createDynamicsCompressor();
    master.connect(compressor);
    compressor.connect(ctx.destination);

    // 3 toques fortes e brilhantes bem diferentes da campainha contínua de pedido
    const strikes = [
      { t: 0.0, base: 1567.98, decay: 0.55 }, // G6 (DIN!)
      { t: 0.32, base: 1046.5, decay: 0.6 }, // C6 (DON!)
      { t: 0.68, base: 1567.98, decay: 0.95 }, // G6 longo (DINNNN!)
    ];

    for (const s of strikes) {
      const t = now + s.t;
      const partials = [
        { mult: 1, amp: 0.55, type: 'sine' as OscillatorType },
        { mult: 2.0, amp: 0.3, type: 'triangle' as OscillatorType },
        { mult: 3.01, amp: 0.22, type: 'sine' as OscillatorType },
        { mult: 4.16, amp: 0.14, type: 'sine' as OscillatorType },
      ];

      for (const p of partials) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = p.type;
        osc.frequency.setValueAtTime(s.base * p.mult, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(p.amp, t + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.001, t + s.decay);

        osc.connect(gain);
        gain.connect(master);
        osc.start(t);
        osc.stop(t + s.decay + 0.03);
      }
    }

    setTimeout(() => {
      ctx.close().catch(() => undefined);
    }, 2000);
  } catch {
    // autoplay bloqueado até primeira interação do usuário
  }
}
