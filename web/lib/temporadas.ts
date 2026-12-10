import dados from "@/data/temporadas.json";
import premiacoes from "@/data/premiacoes.json";

export type Linha = { j: number; v: number; e: number; d: number; gp: number; gc: number; campanha: string | null };
export type Temporada = {
  time: string; nome: string; temporada: number; titulos: string[];
  pontos_titulos: number; pontos_campanha: number; competicoes: Record<string, Linha>;
};
export type Competicao = { cod: string; nome: string; peso: number; comparavel: boolean };

export const DADOS = dados as unknown as {
  gerado_em: string; de: number; ate: number; competicoes: Competicao[];
  credito_fase: Record<string, number>; credito_posicao: Record<string, number>;
  em_andamento: string[];
  campeoes: { comp: string; temporada: number; id: string | null; nome: string; brasileiro: boolean; fonte: string }[];
  temporadas: Temporada[];
};
export const PREMIACOES = premiacoes;

export const COMP = Object.fromEntries(DADOS.competicoes.map((c) => [c.cod, c])) as Record<string, Competicao>;

export type Escopo = "comparavel" | "todas";

/** Soma os jogos da temporada no escopo pedido. */
export function resumo(t: Temporada, escopo: Escopo) {
  const s = { j: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0 };
  for (const [cod, l] of Object.entries(t.competicoes)) {
    if (escopo === "comparavel" && !COMP[cod]?.comparavel) continue;
    s.j += l.j; s.v += l.v; s.e += l.e; s.d += l.d; s.gp += l.gp; s.gc += l.gc;
  }
  const aprov = s.j ? (100 * (3 * s.v + s.e)) / (3 * s.j) : null;
  return { ...s, aprov };
}

/** Rótulo curto da campanha numa competição. */
export function campanhaTexto(r: string | null) {
  if (!r) return null;
  if (r.endsWith("º")) return r;
  return { campeao: "Campeão", final: "Vice", semi: "Semi", quartas: "Quartas" }[r] ?? r;
}
