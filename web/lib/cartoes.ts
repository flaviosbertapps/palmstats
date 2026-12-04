import { sql } from "@/lib/db";

/**
 * Regra de suspensão usada no Brasileirão (conferir no regulamento de cada ano):
 * a cada AMARELOS_SUSPENSAO amarelos, 1 jogo; expulsão, 1 jogo automático (o STJD
 * pode dar mais, e isso não aparece nos dados). A ESPN registra o segundo amarelo
 * como amarelo + vermelho e não permite separar do vermelho direto depois de um
 * amarelo: em jogo com expulsão, os amarelos do jogador não entram na contagem.
 * A suspensão é cumprida no jogo seguinte do Palmeiras no campeonato.
 */
export const AMARELOS_SUSPENSAO = 3;
export const COMPETICAO = "bra.1";

export type SituacaoCartoes = {
  jogador_id: string;
  nome: string;
  amarelos: number;
  vermelhos: number;
  ciclo: number;          // amarelos desde a última suspensão por amarelos
  suspenso: "amarelos" | "expulsao" | null;   // suspenso no próximo jogo
  jogosSuspenso: number;  // jogos já cumpridos de suspensão na temporada
};

export async function situacaoCartoes(temporada: number) {
  const [partidas, cartoes, recentes] = await Promise.all([
    sql<{ id: string; data: Date }[]>`
      select id, data from partidas
      where competicao_id = ${COMPETICAO} and temporada = ${temporada} and encerrada
      order by data`,
    sql<{ partida_id: string; jogador_id: string; nome: string; tipo: string }[]>`
      select e.partida_id, e.jogador_id, j.nome, e.tipo
      from eventos e
      join partidas p on p.id = e.partida_id
      join jogadores j on j.id = e.jogador_id
      where p.competicao_id = ${COMPETICAO} and p.temporada = ${temporada} and p.encerrada
        and e.do_palmeiras and e.tipo in ('amarelo', 'vermelho') and not e.disputa_penaltis`,
    // Quem entrou em campo em alguma das 5 partidas mais recentes do Palmeiras (qualquer competição).
    sql<{ jogador_id: string }[]>`
      select distinct x.jogador_id from participacoes x
      where x.jogou and x.partida_id in (select id from partidas where encerrada order by data desc limit 5)`,
  ]);
  const ativos = new Set(recentes.map((r) => r.jogador_id));
  type Cartao = { partida_id: string; jogador_id: string; nome: string; tipo: string };
  const porPartida = new Map<string, Cartao[]>();
  for (const c of cartoes) {
    const l = porPartida.get(c.partida_id) ?? [];
    l.push(c);
    porPartida.set(c.partida_id, l);
  }

  const sit = new Map<string, SituacaoCartoes>();
  const pega = (id: string, nome: string) => {
    let s = sit.get(id);
    if (!s) sit.set(id, (s = { jogador_id: id, nome, amarelos: 0, vermelhos: 0, ciclo: 0, suspenso: null, jogosSuspenso: 0 }));
    return s;
  };
  for (const p of partidas) {
    // Quem estava suspenso cumpre neste jogo.
    for (const s of sit.values()) if (s.suspenso) { s.suspenso = null; s.jogosSuspenso++; }
    const cs = porPartida.get(p.id) ?? [];
    const expulsos = new Set(cs.filter((c) => c.tipo === "vermelho").map((c) => c.jogador_id));
    for (const c of cs) {
      const s = pega(c.jogador_id, c.nome);
      if (c.tipo === "vermelho") { s.vermelhos++; s.suspenso = "expulsao"; continue; }
      s.amarelos++;
      if (expulsos.has(c.jogador_id)) continue;
      s.ciclo++;
      if (s.ciclo >= AMARELOS_SUSPENSAO) { s.ciclo = 0; s.suspenso = "amarelos"; }
    }
  }
  const lista = [...sit.values()].filter((s) => ativos.has(s.jogador_id));
  return {
    jogos: partidas.length,
    suspensos: lista.filter((s) => s.suspenso),
    pendurados: lista.filter((s) => !s.suspenso && s.ciclo === AMARELOS_SUSPENSAO - 1),
    todos: lista.sort((a, b) => b.amarelos + 3 * b.vermelhos - (a.amarelos + 3 * a.vermelhos) || a.nome.localeCompare(b.nome)),
  };
}
