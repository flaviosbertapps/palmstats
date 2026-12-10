"use client";

import Link from "next/link";
import { useState } from "react";
import { comp, n } from "@/lib/format";

export type LinhaTemporada = {
  temporada: number;
  competicao_id: string;
  jogos: number;
  minutos: number | null;
  gols: number | null;
  assistencias: number | null;
};

// Soma preservando NULL quando nenhuma linha tem o dado (NULL ≠ 0).
function soma(a: number | null, b: number | null) {
  return a === null ? b : b === null ? a : a + b;
}

export default function TabelaTemporadas({ linhas }: { linhas: LinhaTemporada[] }) {
  const [porAno, setPorAno] = useState(false);

  const exibidas: (LinhaTemporada & { nComp?: number })[] = porAno
    ? Object.values(
        linhas.reduce<Record<number, LinhaTemporada & { nComp: number }>>((acc, r) => {
          const a = acc[r.temporada];
          acc[r.temporada] = a
            ? { ...a, jogos: a.jogos + r.jogos, minutos: soma(a.minutos, r.minutos), gols: soma(a.gols, r.gols),
                assistencias: soma(a.assistencias, r.assistencias), nComp: a.nComp + 1 }
            : { ...r, nComp: 1 };
          return acc;
        }, {}),
      ).sort((x, y) => y.temporada - x.temporada)
    : linhas;

  return (
    <>
      <div className="filtros">
        <label>
          Agrupar por
          <select value={porAno ? "ano" : "competicao"} onChange={(e) => setPorAno(e.target.value === "ano")}>
            <option value="competicao">Temporada e competição</option>
            <option value="ano">Temporada</option>
          </select>
        </label>
      </div>
      <div className="tabela">
        <table>
          <thead>
            <tr><th>Temporada</th><th>{porAno ? "Competições" : "Competição"}</th><th className="num">Jogos</th>
              <th className="num">Minutos</th><th className="num">Gols</th><th className="num">Assist.</th></tr>
          </thead>
          <tbody>
            {exibidas.map((r) => (
              <tr key={porAno ? r.temporada : `${r.temporada}-${r.competicao_id}`}>
                <td>{r.temporada}</td>
                <td>
                  {porAno
                    ? <Link href={`/partidas?temporada=${r.temporada}`}>{n(r.nComp)}</Link>
                    : <Link href={`/partidas?temporada=${r.temporada}&competicao=${r.competicao_id}`}>{comp(r.competicao_id)}</Link>}
                </td>
                <td className="num">{n(r.jogos)}</td><td className="num">{n(r.minutos)}</td>
                <td className="num">{n(r.gols)}</td><td className="num">{n(r.assistencias)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
