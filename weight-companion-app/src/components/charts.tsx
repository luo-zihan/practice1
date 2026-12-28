import './components.css';

export interface TrendPoint { label: string; value: number }

export function TrendChart({ points, unit, summary }: { points: TrendPoint[]; unit?: string; summary: string }) {
  if (points.length === 0) return null;
  const w = 320;
  const h = 140;
  const padX = 12;
  const padY = 16;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;

  const coords = points.map((p, i) => {
    const x = points.length === 1 ? w / 2 : padX + (i / (points.length - 1)) * (w - padX * 2);
    const y = padY + (1 - (p.value - min) / range) * (h - padY * 2);
    return { x, y, ...p };
  });

  const path = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');

  let trendLinePath = '';
  if (coords.length >= 2) {
    const n = coords.length;
    const sumX = coords.reduce((a, c) => a + c.x, 0);
    const sumY = coords.reduce((a, c) => a + c.y, 0);
    const sumXY = coords.reduce((a, c) => a + c.x * c.y, 0);
    const sumXX = coords.reduce((a, c) => a + c.x * c.x, 0);
    const denom = n * sumXX - sumX * sumX;
    const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
    const intercept = (sumY - slope * sumX) / n;
    const y1 = slope * coords[0].x + intercept;
    const y2 = slope * coords[n - 1].x + intercept;
    trendLinePath = `M ${coords[0].x.toFixed(1)} ${y1.toFixed(1)} L ${coords[n - 1].x.toFixed(1)} ${y2.toFixed(1)}`;
  }

  return (
    <div className="chart-svg-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} width="100%" height={h} role="img" aria-label={summary}>
        {trendLinePath && <path d={trendLinePath} stroke="var(--color-accent)" strokeWidth="2" strokeDasharray="4 4" fill="none" />}
        <path d={path} stroke="var(--color-primary)" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {coords.map((c, i) => (
          <circle key={i} cx={c.x} cy={c.y} r="3.5" fill="var(--color-primary)" />
        ))}
      </svg>
      <div className="text-xs text-muted">{summary}{unit ? ` (${unit})` : ''}</div>
    </div>
  );
}
