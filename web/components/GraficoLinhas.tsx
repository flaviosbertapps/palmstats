"use client";
import { useState } from "react";
import { chance } from "@/lib/format";

export type Serie = { nome: string; valores: (number | null)[]; destaque?: boolean };
export type Unidade = "chance" | "pontos";

const FORMATO: Record<Unidade, { valor: (v: number) => string; eixo: (v: number) => string }> = {
  chance: { valor: chance, eixo: (v) => `${Math.round(v * 100)}%` },
  pontos: { valor: (v) => `${v} pts`, eixo: (v) => `${Math.round(v)}` },
};

/**
 * Linhas ao longo de um eixo comum. A série em destaque (o Palmeiras) usa a cor do
 * time e traço grosso; as demais são contexto, em cinza e com o nome escrito na
 * ponta da linha. Passar o mouse (ou tocar) mostra os valores daquele ponto.
 */
export function GraficoLinhas({
  series, rotulos, max, unidade, descricao, cadaRotulo = 10,
}: {
  series: Serie[];
  rotulos: string[];
  max: number;
  unidade: Unidade;
  descricao: string;
  cadaRotulo?: number;
}) {
  const [ativo, setAtivo] = useState<number | null>(null);
  const formato = FORMATO[unidade].valor;
  const L = 720, A = 260, m = { e: 40, d: 110, t: 12, b: 24 };
  const w = L - m.e - m.d, h = A - m.t - m.b;
  const n = rotulos.length;
  const x = (i: number) => m.e + (n < 2 ? w / 2 : (i * w) / (n - 1));
  const y = (v: number) => m.t + h - (v / max) * h;
  const passo = n > 1 ? w / (n - 1) : w;
  // Marcas do eixo em valores redondos: quartos para chance, múltiplos de 10/20 para pontos.
  const passoY = unidade === "chance" ? 0.25 : max > 60 ? 20 : 10;
  const marcas = Array.from({ length: Math.floor(max / passoY + 1e-9) + 1 }, (_, i) => i * passoY);

  const caminho = (vs: (number | null)[]) => {
    let d = "", aberto = false;
    vs.forEach((v, i) => {
      if (v === null) { aberto = false; return; }
      d += `${aberto ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
      aberto = true;
    });
    return d;
  };

  // Rótulos diretos na ponta de cada linha, afastados para não se sobreporem.
  const pontas = series
    .map((s) => {
      const i = s.valores.map((v, k) => (v === null ? -1 : k)).reduce((a, b) => Math.max(a, b), -1);
      return i < 0 ? null : { s, i, yv: y(s.valores[i] as number) };
    })
    .filter((p): p is { s: Serie; i: number; yv: number } => p !== null)
    .sort((a, b) => a.yv - b.yv);
  for (let k = 1; k < pontas.length; k++) pontas[k].yv = Math.max(pontas[k].yv, pontas[k - 1].yv + 13);
  // Se o último passou do fundo do gráfico, empurra a pilha para cima.
  const fundo = A - m.b + 6;
  for (let k = pontas.length - 1; k >= 0; k--) {
    const limite = k === pontas.length - 1 ? fundo : pontas[k + 1].yv - 13;
    pontas[k].yv = Math.min(pontas[k].yv, limite);
  }

  const ordenadas = [...series].sort((a, b) => Number(!!a.destaque) - Number(!!b.destaque));
  const dica = ativo !== null
    ? series.map((s) => ({ s, v: s.valores[ativo] })).filter((p) => p.v !== null && p.v !== undefined)
        .sort((a, b) => (b.v as number) - (a.v as number))
    : [];

  return (
    <div className="grafico">
      <div className="legenda">
        {series.filter((s) => s.destaque).map((s) => (
          <span key={s.nome}><i style={{ background: "var(--serie-pro)", height: 4 }} />{s.nome}</span>
        ))}
        {series.some((s) => !s.destaque) && (
          <span><i style={{ background: "var(--serie-contexto)" }} />demais (nome na ponta da linha)</span>
        )}
      </div>
      <svg viewBox={`0 0 ${L} ${A}`} role="img" aria-label={descricao} onMouseLeave={() => setAtivo(null)}>
        {marcas.map((v) => (
          <g key={v}>
            <line className="eixo" x1={m.e} x2={L - m.d} y1={y(v)} y2={y(v)} strokeWidth={v ? 0.5 : 1} />
            <text x={m.e - 6} y={y(v) + 4} textAnchor="end">{FORMATO[unidade].eixo(v)}</text>
          </g>
        ))}
        {rotulos.map((r, i) => (i % cadaRotulo === 0 ? <text key={i} x={x(i)} y={A - 6} textAnchor="middle">{r}</text> : null))}
        {ativo !== null && <line className="eixo" x1={x(ativo)} x2={x(ativo)} y1={m.t} y2={m.t + h} strokeWidth={1} />}
        {ordenadas.map((s) => (
          <path key={s.nome} d={caminho(s.valores)} fill="none" strokeLinejoin="round" strokeLinecap="round"
            stroke={s.destaque ? "var(--serie-pro)" : "var(--serie-contexto)"} strokeWidth={s.destaque ? 3 : 2} />
        ))}
        {ativo !== null && dica.map(({ s, v }) => (
          <circle key={s.nome} cx={x(ativo)} cy={y(v as number)} r={4} stroke="var(--cartao)" strokeWidth={2}
            fill={s.destaque ? "var(--serie-pro)" : "var(--serie-contexto)"} />
        ))}
        {pontas.map(({ s, i, yv }) => (
          <text key={s.nome} x={x(i) + 6} y={yv + 4} className={s.destaque ? "rotulo-destaque" : undefined}>{s.nome}</text>
        ))}
        {rotulos.map((_, i) => (
          <rect key={i} x={x(i) - passo / 2} y={m.t} width={passo} height={h} fill="transparent"
            onMouseEnter={() => setAtivo(i)} onTouchStart={() => setAtivo(i)} />
        ))}
      </svg>
      {ativo !== null && dica.length > 0 && (
        <div className="dica" style={{ left: `min(calc(${(x(ativo) / L) * 100}% + 8px), calc(100% - 200px))`, top: 30 }}>
          <strong>{rotulos[ativo]}</strong>
          {dica.map(({ s, v }) => (
            <div key={s.nome}>{s.destaque ? <strong>{s.nome}</strong> : s.nome}: {formato(v as number)}</div>
          ))}
        </div>
      )}
    </div>
  );
}
