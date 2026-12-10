import type { Metadata } from "next";
import { sql } from "@/lib/db";
import { chance as chanceNum, n, num } from "@/lib/format";
import { Numero } from "@/components/ui";
import { AMARELOS_SUSPENSAO, situacaoCartoes } from "@/lib/cartoes";
import { JANELA, MIN_MINUTOS, Z_ALERTA, destaquesJogadores, destaquesTime, type Ranking } from "@/lib/destaques";
import { GraficoLinhas, type Serie } from "@/components/GraficoLinhas";

export const metadata: Metadata = {
  title: "Brasileirão: projeção",
  description: "Tabela do Brasileirão com pontos projetados e chances de título, G4 e rebaixamento, e o ritmo do Palmeiras comparado às campanhas de título.",
};
export const revalidate = 3600;

const PALMEIRAS_ESPN = 2029;
const TITULOS = [2016, 2018, 2022, 2023];
const DOC = "https://github.com/flaviosbertapps/palmstats/blob/main/docs/brasileirao-2027.md";

type Linha = {
  time_fonte_id: string; time: string; jogos: number; pontos: number; vitorias: number; saldo: number;
  gols_pro: number; pontos_esperados: string; pontos_p10: string; pontos_p90: string;
  p_titulo: string; p_g4: string; p_z4: string;
};

const chance = (v: unknown) => chanceNum(num(v) ?? 0);

/** "2026-12-02" → "02/12" (ou "02/12/2026"). Datas-base vêm como texto: sem fuso. */
const dia = (s: string, ano = false) => `${s.slice(8, 10)}/${s.slice(5, 7)}${ano ? `/${s.slice(0, 4)}` : ""}`;

export default async function Brasileirao() {
  const [ref] = await sql<{ temporada: number; data_base: string }[]>`
    select temporada, max(data_base)::text as data_base from liga_projecoes
    where competicao = 'brasileirao' and temporada = (select max(temporada) from liga_projecoes)
    group by temporada`;
  if (!ref) {
    return <main><h1>Brasileirão</h1><p>Projeção ainda não calculada.</p></main>;
  }
  const temp = ref.temporada;

  const [tabela, evolucao, ritmo, cartoes, time, jogadores] = await Promise.all([
    sql<Linha[]>`
      select * from liga_projecoes
      where competicao = 'brasileirao' and temporada = ${temp} and data_base = ${ref.data_base}::date
      order by pontos desc, vitorias desc, saldo desc, gols_pro desc, pontos_esperados desc`,
    sql<{ data_base: string; time_fonte_id: string; time: string; p_titulo: string }[]>`
      select data_base::text as data_base, time_fonte_id, time, p_titulo from liga_projecoes
      where competicao = 'brasileirao' and temporada = ${temp} order by data_base`,
    sql<{ temporada: number; n: number; pontos: number }[]>`
      with j as (
        select temporada, data,
               case when mandante_fonte_id = ${PALMEIRAS_ESPN}
                    then case when gols_mandante > gols_visitante then 3 when gols_mandante = gols_visitante then 1 else 0 end
                    else case when gols_visitante > gols_mandante then 3 when gols_mandante = gols_visitante then 1 else 0 end
               end as pts
        from liga_jogos
        where competicao = 'brasileirao' and gols_mandante is not null
          and ${PALMEIRAS_ESPN} in (mandante_fonte_id, visitante_fonte_id)
          and temporada = any(${[temp, ...TITULOS]}))
      select temporada, (row_number() over w)::int as n, (sum(pts) over w)::int as pontos
      from j window w as (partition by temporada order by data)
      order by temporada, n`,
    situacaoCartoes(temp),
    destaquesTime(temp, String(PALMEIRAS_ESPN)),
    destaquesJogadores(temp),
  ]);

  const destaques = jogadores.filter((d) => d.minutos >= MIN_MINUTOS)
    .sort((a, b) => (b.gols + b.assistencias) / b.minutos - (a.gols + a.assistencias) / a.minutos);
  const sinal = (r: Ranking) => (r.valor > 0 ? "+" : "") + n(r.valor, 2);
  const encerrado = tabela.length > 0 && tabela.every((l) => l.jogos === 38);
  const comecou = tabela.some((l) => l.jogos > 0);
  const pal = tabela.find((l) => Number(l.time_fonte_id) === PALMEIRAS_ESPN);

  // Evolução da chance de título: Palmeiras e os rivais que passaram de 10% em algum momento.
  const datas = [...new Set(evolucao.map((e) => e.data_base))].sort();
  const idx = new Map(datas.map((d, i) => [d, i]));
  const porTime = new Map<string, { nome: string; v: (number | null)[]; max: number }>();
  for (const e of evolucao) {
    const t = porTime.get(e.time_fonte_id) ?? { nome: e.time, v: datas.map(() => null), max: 0 };
    const p = num(e.p_titulo) ?? 0;
    t.v[idx.get(e.data_base)!] = p;
    t.max = Math.max(t.max, p);
    porTime.set(e.time_fonte_id, t);
  }
  const seriesTitulo: Serie[] = [...porTime.entries()]
    .filter(([id, t]) => Number(id) === PALMEIRAS_ESPN || t.max >= 0.1)
    .sort((a, b) => b[1].max - a[1].max)
    .slice(0, 5)
    .map(([id, t]) => ({ nome: t.nome, valores: t.v, destaque: Number(id) === PALMEIRAS_ESPN }));

  // Ritmo: pontos acumulados jogo a jogo, temporada atual × campanhas de título.
  const ritmoPor = new Map<number, number[]>();
  for (const r of ritmo) (ritmoPor.get(r.temporada) ?? ritmoPor.set(r.temporada, []).get(r.temporada)!).push(r.pontos);
  const nMax = Math.max(38, ...[...ritmoPor.values()].map((v) => v.length));
  const seriesRitmo: Serie[] = [...ritmoPor.entries()]
    .sort((a, b) => Number(a[0] === temp) - Number(b[0] === temp))
    .map(([t, v]) => ({
      nome: t === temp ? `${t}` : `${t} (campeão)`,
      valores: Array.from({ length: nMax }, (_, i) => v[i] ?? null),
      destaque: t === temp,
    }));
  const atual = ritmoPor.get(temp) ?? [];
  const k = atual.length;
  const comparacao = TITULOS.map((t) => ({ t, p: ritmoPor.get(t)?.[k - 1] ?? null }));

  return (
    <main>
      <h1>Brasileirão {temp}: projeção</h1>
      <p className="aviso">
        {encerrado ? "Campeonato encerrado: o gráfico mostra como as chances evoluíram ao longo do ano." : comecou ? `Jogos até ${dia(ref.data_base, true)}.` : "Antes da 1ª rodada: projeção feita só com a força dos times no fim da temporada anterior."}
        {" "}Probabilidades de 10 mil simulações do restante do campeonato, com a força de ataque e defesa de cada time estimada pelos gols esperados (xG, estimativa do FotMob) e pelos gols de todos os jogos da Série A, com mais peso para os recentes.{" "}
        <a href={DOC}>Como o modelo foi testado</a>.
      </p>

      {pal && comecou && !encerrado && (
        <div className="numeros">
          <Numero v={pal.pontos} r={`pontos em ${pal.jogos} jogos`} />
          <Numero v={Math.round(num(pal.pontos_esperados) ?? 0)} r={`pontos projetados (de ${Math.round(num(pal.pontos_p10) ?? 0)} a ${Math.round(num(pal.pontos_p90) ?? 0)})`} />
          <Numero v={chance(pal.p_titulo)} r="chance de título" />
          <Numero v={chance(pal.p_g4)} r="chance de G4" />
        </div>
      )}

      <h2>{encerrado ? "Tabela final" : "Tabela e projeção"}</h2>
      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th>#</th><th>Time</th><th className="num">J</th><th className="num">Pts</th><th className="num">V</th><th className="num">SG</th>
              {!encerrado && (<>
                <th className="num">Pts projetados</th><th className="num">Faixa provável</th>
                <th className="num">Título</th><th className="num">G4</th><th className="num">Rebaixamento</th>
              </>)}
            </tr>
          </thead>
          <tbody>
            {tabela.map((l, i) => (
              <tr key={l.time_fonte_id} className={Number(l.time_fonte_id) === PALMEIRAS_ESPN ? "destaque" : undefined}>
                <td>{i + 1}</td><td>{l.time}</td>
                <td className="num">{l.jogos}</td><td className="num">{l.pontos}</td><td className="num">{l.vitorias}</td>
                <td className="num">{l.saldo > 0 ? `+${l.saldo}` : l.saldo}</td>
                {!encerrado && (<>
                  <td className="num">{Math.round(num(l.pontos_esperados) ?? 0)}</td>
                  <td className="num">{Math.round(num(l.pontos_p10) ?? 0)}–{Math.round(num(l.pontos_p90) ?? 0)}</td>
                  <td className="num">{chance(l.p_titulo)}</td><td className="num">{chance(l.p_g4)}</td><td className="num">{chance(l.p_z4)}</td>
                </>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="aviso">
        Faixa provável: 8 em cada 10 simulações terminam dentro dela. Desempate da tabela: pontos, vitórias, saldo e gols pró (sem confronto direto).
        No teste com 2025–2026, o modelo errou o total final por cerca de 7 pontos por time após 5 rodadas e 5 pontos após 19.
        O rebaixamento se mostrou mais imprevisível que o modelo indica, e times que mudam de patamar no meio do ano (Cruzeiro e Botafogo em 2026) demoram a aparecer.
      </p>

      {datas.length > 1 && (
        <>
          <h2>Chance de título ao longo do campeonato</h2>
          <GraficoLinhas
            series={seriesTitulo}
            rotulos={datas.map((d) => dia(d))}
            max={1}
            unidade="chance"
            descricao={`Chance de título no Brasileirão ${temp}, dia a dia, do Palmeiras e dos rivais que passaram de 10%`}
            cadaRotulo={Math.max(1, Math.ceil(datas.length / 8))}
          />
        </>
      )}

      {k > 0 && (
        <>
          <h2>Ritmo do Palmeiras × campanhas de título</h2>
          <p>
            Após {k} {k === 1 ? "jogo" : "jogos"} em {temp}: <strong>{atual[k - 1]} pontos</strong>.{" "}
            {comparacao.filter((c) => c.p !== null).map((c, i, a) => (
              <span key={c.t}>{c.t}: {c.p}{i < a.length - 1 ? " · " : "."}</span>
            ))}
          </p>
          <GraficoLinhas
            series={seriesRitmo}
            rotulos={Array.from({ length: nMax }, (_, i) => `${i + 1}º jogo`)}
            max={Math.ceil(Math.max(...ritmo.map((r) => r.pontos), 10) / 10) * 10}
            unidade="pontos"
            descricao={`Pontos acumulados do Palmeiras no Brasileirão ${temp} comparados às campanhas de título de ${TITULOS.join(", ")}`}
            cadaRotulo={5}
          />
          <p className="aviso">Ordem dos jogos do Palmeiras em cada edição (não a rodada oficial, que muda com adiamentos).</p>
        </>
      )}

      {time.xgPro && (
        <>
          <h2>Destaques do Palmeiras no Brasileirão {temp}</h2>
          <div className="numeros">
            <Numero v={`${n(time.xgPro.valor, 2)} (${time.xgPro.posicao}º)`} r="xG a favor por jogo (posição na liga)" />
            <Numero v={`${n(time.xgContra!.valor, 2)} (${time.xgContra!.posicao}º)`} r="xG sofrido por jogo (1º = menos sofrido)" />
            <Numero v={`${sinal(time.saldoXg!)} (${time.saldoXg!.posicao}º)`} r="saldo de xG por jogo" />
            {time.pontosXg != null && (
              <Numero v={`${time.pontos} × ${n(time.pontosXg, 1)}`} r="pontos reais × pontos esperados pelo xG dos jogos" />
            )}
          </div>
          {!encerrado && time.jogosAvaliados >= JANELA + 5 && (
            time.alertas.length ? (
              <ul className="alertas">
                {time.alertas.map((a) => (
                  <li key={a.setor}>
                    <strong>Alerta de {a.setor === "ataque" ? "ataque" : "defesa"}:</strong>{" "}
                    nos últimos {JANELA} jogos o Palmeiras {a.setor === "ataque" ? "criou" : "cedeu"}{" "}
                    {n(Math.abs(a.recente), 2)} xG por jogo {a.recente >= 0 ? "acima" : "abaixo"} do que os adversários costumam{" "}
                    {a.setor === "ataque" ? "ceder" : "criar"}; antes, {n(Math.abs(a.base), 2)} {a.base >= 0 ? "acima" : "abaixo"}.
                  </li>
                ))}
              </ul>
            ) : (
              <p>Sem alerta: nos últimos {JANELA} jogos, ataque e defesa estão dentro da variação normal da temporada.</p>
            )
          )}
          {destaques.length > 0 && (
            <div className="tabela">
              <table>
                <thead>
                  <tr>
                    <th>Jogador</th><th className="num">Jogos</th><th className="num">Min</th><th className="num">Gols</th>
                    <th className="num">Assist.</th><th className="num">G+A /90</th><th className="num">xG /90</th><th className="num">xA /90</th>
                  </tr>
                </thead>
                <tbody>
                  {destaques.map((d) => (
                    <tr key={d.jogador_id}>
                      <td>{d.nome}</td><td className="num">{d.jogos}</td><td className="num">{d.minutos}</td>
                      <td className="num">{d.gols}</td><td className="num">{d.assistencias}</td>
                      <td className="num">{n((90 * (d.gols + d.assistencias)) / d.minutos, 2)}</td>
                      <td className="num">{d.xg != null && d.min_xg >= MIN_MINUTOS ? n((90 * d.xg) / d.min_xg, 2) : "–"}</td>
                      <td className="num">{d.xa != null && d.min_xg >= MIN_MINUTOS ? n((90 * d.xa) / d.min_xg, 2) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="aviso">
            xG é estimativa do modelo do FotMob. Jogadores com pelo menos {MIN_MINUTOS} minutos no campeonato; xG e xA por 90 usam
            só os minutos dos jogos em que o FotMob tem o dado. O alerta compara os últimos {JANELA} jogos com os anteriores da
            temporada, descontando a força de cada adversário, e só aparece quando a piora passa de {Z_ALERTA} desvios-padrão.
            Em 2023–2026, com os 20 times, a piora apontada continuou nos 5 jogos seguintes em 74% dos alertas; é sinal, não certeza.
          </p>
        </>
      )}

      {cartoes.jogos > 0 && (
        <>
          <h2>Cartões do Palmeiras no Brasileirão {temp}</h2>
          {!encerrado && (
            <div className="numeros">
              <Numero v={cartoes.suspensos.length ? cartoes.suspensos.map((s) => s.nome).join(", ") : "ninguém"}
                r="suspensos para o próximo jogo" />
              <Numero v={cartoes.pendurados.length ? cartoes.pendurados.map((s) => s.nome).join(", ") : "ninguém"}
                r={`pendurados (${AMARELOS_SUSPENSAO - 1} amarelos: o próximo suspende)`} />
            </div>
          )}
          {cartoes.todos.length > 0 && (
            <div className="tabela">
              <table>
                <thead>
                  <tr>
                    <th>Jogador</th><th className="num">Amarelos</th><th className="num">Vermelhos</th>
                    <th className="num">Na contagem</th><th className="num">Jogos suspenso</th>{!encerrado && <th>Situação</th>}
                  </tr>
                </thead>
                <tbody>
                  {cartoes.todos.map((s) => (
                    <tr key={s.jogador_id}>
                      <td>{s.nome}</td><td className="num">{s.amarelos}</td><td className="num">{s.vermelhos}</td>
                      <td className="num">{s.ciclo}/{AMARELOS_SUSPENSAO}</td><td className="num">{s.jogosSuspenso}</td>
                      {!encerrado && (
                        <td>{s.suspenso === "expulsao" ? "suspenso (expulsão)" : s.suspenso === "amarelos" ? "suspenso (amarelos)"
                          : s.ciclo === AMARELOS_SUSPENSAO - 1 ? "pendurado" : ""}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="aviso">
            Regra usada: {AMARELOS_SUSPENSAO} amarelos dão 1 jogo de suspensão, e a contagem recomeça; expulsão dá 1 jogo automático.
            Suspensões extras do STJD não aparecem aqui. Em jogo com expulsão, os amarelos do jogador não entram na contagem
            (a fonte não separa segundo amarelo de vermelho direto). Só jogadores que entraram em campo nas 5 partidas mais recentes
            do Palmeiras. Confira o regulamento da CBF do ano.
          </p>
        </>
      )}
    </main>
  );
}
