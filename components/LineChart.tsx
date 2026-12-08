"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export interface LineSeries {
  key: string;
  label: string;
  /** variable CSS de couleur, ex. "var(--series-1)" */
  color: string;
}

type Point = { day: string } & Record<string, number | string>;

const nf = new Intl.NumberFormat("fr-FR");
const fmtDay = (d: string, long = false) =>
  new Date(d + "T00:00:00").toLocaleDateString("fr-FR", long ? { weekday: "short", day: "numeric", month: "long" } : { day: "2-digit", month: "short" });

function niceMax(v: number): number {
  if (v <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const step = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((c) => n <= c) ?? 10;
  return step * p;
}

/**
 * Courbes journalières : réticule + infobulle (toutes les séries) au survol et au clavier,
 * légende à clés linéaires, libellés directs en fin de courbe, vue tableau.
 */
export function LineChart({ title, data, series, height = 240 }: { title: string; data: Point[]; series: LineSeries[]; height?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(320, e.contentRect.width)));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const m = { l: 40, r: 120, t: 10, b: 26 };
  const iw = width - m.l - m.r;
  const ih = height - m.t - m.b;
  const yMax = useMemo(() => niceMax(Math.max(0, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0)))), [data, series]);
  const x = (i: number) => m.l + (data.length <= 1 ? iw / 2 : (i / (data.length - 1)) * iw);
  const y = (v: number) => m.t + ih - (v / yMax) * ih;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax);

  const paths = series.map((s) => data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(Number(d[s.key]) || 0).toFixed(1)}`).join(""));

  // libellés directs en fin de courbe, écartés s'ils se chevauchent
  const last = data.length - 1;
  const ends = series
    .map((s) => ({ s, v: Number(data[last]?.[s.key]) || 0 }))
    .map((e) => ({ ...e, y: y(e.v) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 16) ends[i].y = ends[i - 1].y + 16;

  const pick = (clientX: number) => {
    const rect = wrap.current!.getBoundingClientRect();
    const px = clientX - rect.left - m.l;
    const i = Math.round((px / iw) * (data.length - 1));
    setHover(Math.min(data.length - 1, Math.max(0, i)));
  };

  const xLabels = data.length ? [0, Math.floor(last / 2), last].filter((v, i, a) => a.indexOf(v) === i) : [];
  const h = hover !== null ? data[hover] : null;

  return (
    <section className="card">
      <div className="card-head">
        <h3>{title}</h3>
        <ul className="legend">
          {series.map((s) => (
            <li key={s.key}>
              <span className="legend-line" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      </div>
      <div
        ref={wrap}
        className="linechart"
        tabIndex={0}
        role="img"
        aria-label={`${title}. Utilisez les flèches pour parcourir les jours.`}
        onPointerMove={(e) => pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") setHover((v) => Math.min(last, (v ?? -1) + 1));
          else if (e.key === "ArrowLeft") setHover((v) => Math.max(0, (v ?? last + 1) - 1));
          else return;
          e.preventDefault();
        }}
      >
        <svg width={width} height={height}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={m.l} x2={m.l + iw} y1={y(t)} y2={y(t)} className="grid" />
              <text x={m.l - 8} y={y(t)} className="axis" textAnchor="end" dominantBaseline="middle">
                {nf.format(t)}
              </text>
            </g>
          ))}
          {xLabels.map((i) => (
            <text key={i} x={x(i)} y={height - 6} className="axis" textAnchor={i === 0 ? "start" : i === last ? "end" : "middle"}>
              {fmtDay(String(data[i].day))}
            </text>
          ))}
          {series.map((s, k) => (
            <path key={s.key} d={paths[k]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {ends.map((e) => (
            <g key={e.s.key}>
              <circle cx={x(last)} cy={y(e.v)} r={4} fill={e.s.color} stroke="var(--surface)" strokeWidth={2} />
              <text x={x(last) + 10} y={e.y} className="endlabel" dominantBaseline="middle">
                <tspan className="endlabel-value">{nf.format(e.v)}</tspan> {e.s.label}
              </text>
            </g>
          ))}
          {hover !== null && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={m.t} y2={m.t + ih} className="crosshair" />
              {series.map((s) => (
                <circle key={s.key} cx={x(hover)} cy={y(Number(data[hover][s.key]) || 0)} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
        {h && hover !== null && (
          <div
            className="chart-tip"
            style={{ left: Math.min(x(hover) + 12, width - 190), top: m.t }}
          >
            <div className="chart-tip-title">{fmtDay(String(h.day), true)}</div>
            {series.map((s) => (
              <div key={s.key} className="chart-tip-row">
                <span className="legend-line" style={{ background: s.color }} />
                <strong>{nf.format(Number(h[s.key]) || 0)}</strong>
                <span className="muted">{s.label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="datatable">
        <summary>Voir les données</summary>
        <table className="table compact">
          <thead>
            <tr>
              <th>Jour</th>
              {series.map((s) => (
                <th key={s.key} className="num">
                  {s.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={String(d.day)}>
                <td>{fmtDay(String(d.day), true)}</td>
                {series.map((s) => (
                  <td key={s.key} className="num">
                    {nf.format(Number(d[s.key]) || 0)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  );
}
