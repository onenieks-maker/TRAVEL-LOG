import { useMemo } from 'react';

export interface DonutDatum {
  label: string;
  value: number;
  color: string;
}

export function Donut({ data, size = 170, centerLabel, centerValue }: { data: DonutDatum[]; size?: number; centerLabel?: string; centerValue?: string }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const r = 54;
  const c = 2 * Math.PI * r;
  const segs = useMemo(() => {
    let acc = 0;
    return data
      .filter((d) => d.value > 0)
      .map((d) => {
        const frac = total ? d.value / total : 0;
        const seg = { ...d, dash: frac * c, offset: -acc * c, frac };
        acc += frac;
        return seg;
      });
  }, [data, total, c]);

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg viewBox="0 0 140 140" width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx="70" cy="70" r={r} fill="none" stroke="#f1ede6" strokeWidth="16" />
        {segs.map((s, i) => (
          <circle
            key={i}
            cx="70"
            cy="70"
            r={r}
            fill="none"
            stroke={s.color}
            strokeWidth="16"
            strokeDasharray={`${Math.max(0, s.dash - 1.5)} ${c}`}
            strokeDashoffset={s.offset}
            strokeLinecap="round"
          />
        ))}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
        <div style={{ fontFamily: 'var(--serif)', fontWeight: 800, fontSize: size > 150 ? 19 : 15, lineHeight: 1.1 }}>{centerValue ?? total.toLocaleString('ko-KR')}</div>
        {centerLabel && <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--mute)', letterSpacing: '0.08em' }}>{centerLabel}</div>}
      </div>
    </div>
  );
}
