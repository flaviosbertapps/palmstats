import { sql } from "@/lib/db";
import { num } from "@/lib/format";

/**
 * Destaques e alertas do Palmeiras no Brasileirão.
 *
 * Alerta coletivo (validado em 2023–2026 com os 20 times; ver docs/brasileirao-2027.md):
 * para cada jogo, resíduo = xG do time − média de xG que o adversário cedeu nos jogos
 * anteriores da temporada (para a defesa, xG sofrido − média que o adversário produziu).
 * Compara a média dos últimos JANELA jogos com a média dos anteriores da temporada;
 * alerta quando a piora passa de Z_ALERTA desvios-padrão.
 */
export const JANELA = 5;
export const Z_ALERTA = 2;
export const MIN_MINUTOS = 900;
const MIN_ADV = 3;     // jogos do adversário antes de usar a média dele
const MIN_BASE = 5;    // jogos na linha de base antes de avaliar

type JogoLiga = { data: string; m: string; v: string; xm: number | null; xv: number | null; gm: number; gv: number };

function poisson(l: number, k: number) {
  let p = Math.exp(-l);
  for (let i = 1; i <= k; i++) p *= l / i;
  return p;
}

/** Pontos esperados pelo xG do jogo (dois Poisson independentes, até 10 gols). */
function pontosEsperados(a: number, b: number) {
  let v = 0, e = 0;
  for (let i = 0; i <= 10; i++)
    for (let j = 0; j <= 10; j++) {
      const p = poisson(a, i) * poisson(b, j);
      if (i > j) v += p; else if (i === j) e += p;
    }
  return 3 * v + e;
}

export type Ranking = { valor: number; posicao: number; total: number };
export type Alerta = { setor: "ataque" | "defesa"; recente: number; base: number; z: number };

export async function destaquesTime(temporada: number, time: string) {
  const linhas = await sql<{ data: string; m: string; v: string; xm: string | null; xv: string | null; gm: number; gv: number }[]>`
    select data::text as data, mandante_fonte_id::text as m, visitante_fonte_id::text as v,
           xg_mandante as xm, xg_visitante as xv, gols_mandante as gm, gols_visitante as gv
    from liga_jogos
    where competicao = 'brasileirao' and temporada = ${temporada}
      and status in ('STATUS_FULL_TIME', 'STATUS_FINAL_AET', 'STATUS_FINAL_PEN')
    order by data`;
  const jogos: JogoLiga[] = linhas.map((l) => ({ ...l, xm: num(l.xm), xv: num(l.xv) }));

  // Agregados por time para o ranking da liga (só jogos com xG nas médias de xG).
  type Ag = { j: number; jx: number; xgp: number; xgc: number; pts: number; xpts: number };
  const ag = new Map<string, Ag>();
  const pega = (t: string) => ag.get(t) ?? (ag.set(t, { j: 0, jx: 0, xgp: 0, xgc: 0, pts: 0, xpts: 0 }), ag.get(t)!);
  // Resíduos do time escolhido, na ordem dos jogos.
  const feito = new Map<string, number[]>(), cedido = new Map<string, number[]>();
  const media = (a?: number[]) => (a && a.length >= MIN_ADV ? a.reduce((s, x) => s + x, 0) / a.length : null);
  const res: { ata: number; def: number }[] = [];

  for (const g of jogos) {
    for (const [eu, op, gp, gc, xp, xc] of [[g.m, g.v, g.gm, g.gv, g.xm, g.xv], [g.v, g.m, g.gv, g.gm, g.xv, g.xm]] as const) {
      const a = pega(eu);
      a.j++; a.pts += gp > gc ? 3 : gp === gc ? 1 : 0;
      if (xp != null && xc != null) {
        a.jx++; a.xgp += xp; a.xgc += xc; a.xpts += pontosEsperados(xp, xc);
        if (eu === time) {
          const ced = media(cedido.get(op)), fez = media(feito.get(op));
          if (ced != null && fez != null) res.push({ ata: xp - ced, def: xc - fez });
        }
      }
    }
    if (g.xm != null && g.xv != null) {
      for (const [t, f, c] of [[g.m, g.xm, g.xv], [g.v, g.xv, g.xm]] as const) {
        feito.set(t, [...(feito.get(t) ?? []), f]);
        cedido.set(t, [...(cedido.get(t) ?? []), c]);
      }
    }
  }

  const rank = (f: (a: Ag) => number | null, maiorMelhor: boolean): Ranking | null => {
    const vals = [...ag.entries()].map(([t, a]) => [t, f(a)] as const).filter((x): x is readonly [string, number] => x[1] != null);
    const meu = vals.find(([t]) => t === time);
    if (!meu) return null;
    const melhores = vals.filter(([, v]) => (maiorMelhor ? v > meu[1] : v < meu[1])).length;
    return { valor: meu[1], posicao: melhores + 1, total: vals.length };
  };
  const porJogoX = (k: "xgp" | "xgc") => (a: Ag) => (a.jx ? a[k] / a.jx : null);
  const meu = ag.get(time);

  const alertas: Alerta[] = [];
  if (res.length >= MIN_BASE + JANELA) {
    for (const setor of ["ataque", "defesa"] as const) {
      const v = res.map((r) => (setor === "ataque" ? r.ata : r.def));
      const base = v.slice(0, -JANELA), rec = v.slice(-JANELA);
      const m = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
      const mv = m(v);
      const sd = Math.sqrt(v.reduce((s, x) => s + (x - mv) ** 2, 0) / (v.length - 1));
      const z = (m(rec) - m(base)) / (sd * Math.sqrt(1 / JANELA + 1 / base.length));
      const piora = setor === "ataque" ? -z : z;
      if (piora > Z_ALERTA) alertas.push({ setor, recente: m(rec), base: m(base), z: piora });
    }
  }

  return {
    xgPro: rank(porJogoX("xgp"), true),
    xgContra: rank(porJogoX("xgc"), false),
    saldoXg: rank((a) => (a.jx ? (a.xgp - a.xgc) / a.jx : null), true),
    pontos: meu ? meu.pts : null,
    pontosXg: meu && meu.jx === meu.j ? meu.xpts : null,   // só quando todos os jogos têm xG
    alertas,
    jogosAvaliados: res.length,
  };
}

export type DestaqueJogador = {
  jogador_id: string; nome: string; jogos: number; minutos: number;
  gols: number; assistencias: number; xg: number | null; xa: number | null; min_xg: number;
};

/** Jogadores do Palmeiras no Brasileirão da temporada, com xG/xA só dos jogos em que o FotMob tem o dado. */
export async function destaquesJogadores(temporada: number) {
  const r = await sql<{ jogador_id: string; nome: string; jogos: string; minutos: string; gols: string; assistencias: string;
    xg: string | null; xa: string | null; min_xg: string }[]>`
    select x.jogador_id::text, j.nome, count(*) as jogos, coalesce(sum(x.minutos), 0) as minutos,
           coalesce(sum(x.gols), 0) as gols, coalesce(sum(x.assistencias), 0) as assistencias,
           sum(f.xg) as xg, sum(f.xa) as xa, coalesce(sum(x.minutos) filter (where f.xg is not null), 0) as min_xg
    from participacoes x
    join partidas p on p.id = x.partida_id
    join jogadores j on j.id = x.jogador_id
    left join xg_participacao f on f.partida_id = x.partida_id and f.jogador_id = x.jogador_id
    where p.competicao_id = 'bra.1' and p.temporada = ${temporada} and p.encerrada and x.jogou
    group by x.jogador_id, j.nome`;
  return r.map<DestaqueJogador>((l) => ({
    jogador_id: l.jogador_id, nome: l.nome, jogos: Number(l.jogos), minutos: Number(l.minutos),
    gols: Number(l.gols), assistencias: Number(l.assistencias), xg: num(l.xg), xa: num(l.xa), min_xg: Number(l.min_xg),
  }));
}
