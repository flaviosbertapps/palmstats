import type { Metadata } from "next";
import Link from "next/link";
import { umDe } from "@/lib/db";
import { COMP, DADOS, PREMIACOES, campanhaTexto, resumo, type Escopo, type Temporada } from "@/lib/temporadas";

export const metadata: Metadata = {
  title: "Melhores temporadas de clubes brasileiros",
  description: "Qual clube brasileiro teve o ano mais vitorioso desde 2013: títulos ponderados, campanha, vitórias, aproveitamento e premiação.",
};

type Busca = Promise<Record<string, string | string[] | undefined>>;

const ORDENS = ["campanha", "titulos", "vitorias", "aprov", "ajustado"] as const;
type Ordem = (typeof ORDENS)[number];
const NOME_ORDEM: Record<Ordem, string> = {
  campanha: "Pontos de campanha",
  titulos: "Pontos de títulos",
  vitorias: "Vitórias",
  aprov: "Aproveitamento",
  ajustado: "Aproveitamento ajustado",
};
const ESCOPOS = ["comparavel", "todas"] as const;
const PRINCIPAIS = ["mundial", "intercontinental", "libertadores", "brasileirao", "copa_do_brasil", "sul_americana"];
// Aproveitamento ajustado: soma JOGOS_FICTICIOS na média de todas as temporadas.
const JOGOS_FICTICIOS = 10;

const f1 = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const f2 = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

function Link2({ q, muda, children }: { q: Record<string, string>; muda: Record<string, string>; children: React.ReactNode }) {
  const p = new URLSearchParams({ ...q, ...muda });
  return <Link href={`/temporadas?${p}`}>{children}</Link>;
}

export default async function Temporadas({ searchParams }: { searchParams: Busca }) {
  const q = await searchParams;
  const ordem = umDe(q.ordem, ORDENS) ?? "campanha";
  const escopo: Escopo = umDe(q.escopo, ESCOPOS) ?? "comparavel";
  const de = Math.max(DADOS.de, Math.min(DADOS.ate, Number(q.de) || DADOS.de));
  const atual = { ordem, escopo, de: String(de) };

  const todas = DADOS.temporadas.map((t) => ({ t, r: resumo(t, escopo) })).filter((x) => x.t.competicoes.brasileirao?.j);
  // Só temporadas na Série A: o clube que estava na B aparece com 1 a 30 jogos
  // (Copa do Brasil, Sul-Americana) e distorce o aproveitamento.
  const tv = todas.reduce((a, x) => a + 3 * x.r.v + x.r.e, 0);
  const tj = todas.reduce((a, x) => a + x.r.j, 0);
  const media = (100 * tv) / (3 * tj);
  const linhas = todas
    .filter((x) => x.t.temporada >= de)
    .map((x) => ({
      ...x,
      ajustado: (100 * (3 * x.r.v + x.r.e) + media * 3 * JOGOS_FICTICIOS) / (3 * (x.r.j + JOGOS_FICTICIOS)),
    }));
  const chave = (x: (typeof linhas)[number]): number[] => {
    switch (ordem) {
      case "titulos": return [x.t.pontos_titulos, x.t.pontos_campanha];
      case "vitorias": return [x.r.v, x.r.aprov ?? 0];
      case "aprov": return [x.r.aprov ?? 0, x.r.j];
      case "ajustado": return [x.ajustado, x.r.j];
      default: return [x.t.pontos_campanha, x.t.pontos_titulos];
    }
  };
  linhas.sort((a, b) => {
    const ka = chave(a), kb = chave(b);
    return kb[0] - ka[0] || kb[1] - ka[1] || b.t.temporada - a.t.temporada;
  });
  const topo = linhas.slice(0, 30);
  const pal = linhas.findIndex((x) => x.t.nome === "Palmeiras" && x.t.temporada === DADOS.ate);
  if (pal >= 30) topo.push(linhas[pal]);

  // Posição de Palmeiras 2026 em cada critério (escopo atual, desde 2013).
  const posicoes = ORDENS.map((o) => {
    const k = (x: (typeof linhas)[number]) =>
      o === "titulos" ? x.t.pontos_titulos : o === "vitorias" ? x.r.v : o === "aprov" ? x.r.aprov ?? 0 : o === "ajustado" ? x.ajustado : x.t.pontos_campanha;
    const base = todas.map((x) => ({ ...x, ajustado: (100 * (3 * x.r.v + x.r.e) + media * 3 * JOGOS_FICTICIOS) / (3 * (x.r.j + JOGOS_FICTICIOS)) }));
    const p = base.find((x) => x.t.nome === "Palmeiras" && x.t.temporada === DADOS.ate);
    if (!p) return null;
    const v = k(p);
    return { o, pos: 1 + base.filter((x) => k(x) > v).length, empate: base.filter((x) => k(x) === v).length > 1 };
  });

  const anos = Array.from({ length: DADOS.ate - DADOS.de + 1 }, (_, i) => DADOS.ate - i);
  const campeao = (cod: string, ano: number) => DADOS.campeoes.find((c) => c.comp === cod && c.temporada === ano);
  const andamento = DADOS.em_andamento.map((c) => COMP[c]?.nome).filter(Boolean);
  const pesos = DADOS.competicoes.slice().sort((a, b) => b.peso - a.peso);
  const titulos = (t: Temporada) => t.titulos.map((c) => COMP[c]?.nome ?? c).join(", ");
  const pal26 = DADOS.temporadas.find((t) => t.nome === "Palmeiras" && t.temporada === DADOS.ate);

  return (
    <>
      <h1>Melhores temporadas de clubes brasileiros</h1>
      <p className="sub">
        Os anos de {DADOS.de} a {DADOS.ate} de todos os clubes, só nas temporadas em que estavam na Série A, comparados por títulos,
        campanha, vitórias e aproveitamento.
        {andamento.length > 0 && <> {DADOS.ate} ainda em andamento: {andamento.join(", ")}.</>}
      </p>

      {pal26 && (
        <div className="numeros">
          {posicoes.map((p) => p && (
            <div className="numero" key={p.o}>
              <div className="v">{p.pos}º{p.empate ? "*" : ""}</div>
              <div className="r">Palmeiras {DADOS.ate} em {NOME_ORDEM[p.o].toLowerCase()}</div>
            </div>
          ))}
        </div>
      )}
      <p className="aviso">
        Entre {todas.length} temporadas de clubes ({escopo === "comparavel" ? "competições nacionais, continentais e mundiais" : "todas as competições cobertas"}). * empatado.
      </p>

      <h2>Ranking</h2>
      <div className="filtros">
        <span>Ordenar por:</span>
        {ORDENS.map((o) => (
          <Link2 key={o} q={atual} muda={{ ordem: o }}>{o === ordem ? <b>{NOME_ORDEM[o]}</b> : NOME_ORDEM[o]}</Link2>
        ))}
      </div>
      <div className="filtros">
        <span>Jogos de:</span>
        <Link2 q={atual} muda={{ escopo: "comparavel" }}>{escopo === "comparavel" ? <b>competições comparáveis</b> : "competições comparáveis"}</Link2>
        <Link2 q={atual} muda={{ escopo: "todas" }}>{escopo === "todas" ? <b>todas (com estaduais e Nordeste)</b> : "todas (com estaduais e Nordeste)"}</Link2>
        <span>· Desde:</span>
        {[DADOS.de, 2015, 2019].map((a) => (
          <Link2 key={a} q={atual} muda={{ de: String(a) }}>{a === de ? <b>{a}</b> : a}</Link2>
        ))}
      </div>
      <div className="tabela">
        <table>
          <thead>
            <tr>
              <th className="num">#</th><th>Temporada</th><th>Títulos</th>
              <th className="num">Campanha</th><th className="num">Títulos (pts)</th>
              <th className="num">J</th><th className="num">V</th><th className="num">E</th><th className="num">D</th>
              <th className="num">Aprov.</th><th className="num">Ajust.</th><th>Principais campanhas</th>
            </tr>
          </thead>
          <tbody>
            {topo.map((x) => {
              const i = linhas.indexOf(x);
              const destaque = x.t.nome === "Palmeiras" && x.t.temporada === DADOS.ate;
              return (
                <tr key={`${x.t.time}-${x.t.temporada}`} className={destaque ? "destaque" : undefined}>
                  <td className="num">{i + 1}</td>
                  <td>{x.t.nome} {x.t.temporada}</td>
                  <td>{titulos(x.t) || "–"}</td>
                  <td className="num">{f2(x.t.pontos_campanha)}</td>
                  <td className="num">{f2(x.t.pontos_titulos)}</td>
                  <td className="num">{x.r.j}</td><td className="num">{x.r.v}</td><td className="num">{x.r.e}</td><td className="num">{x.r.d}</td>
                  <td className="num">{x.r.aprov === null ? "–" : `${f1(x.r.aprov)}%`}</td>
                  <td className="num">{f1(x.ajustado)}%</td>
                  <td className="aviso">
                    {PRINCIPAIS.filter((c) => x.t.competicoes[c]?.campanha)
                      .map((c) => `${COMP[c].nome}: ${campanhaTexto(x.t.competicoes[c].campanha)}`)
                      .join(" · ") || "–"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <h2>Como se calcula</h2>
      <div className="grade">
        <div className="cartao">
          <h2>Pesos dos títulos</h2>
          <ul className="lista">
            {pesos.map((c) => (
              <li key={c.cod}><span>{c.nome}</span><b>{f2(c.peso)}</b></li>
            ))}
          </ul>
          <p className="aviso">Mundial e Intercontinental: o torneio da FIFA de cada ano, com o mesmo peso. Estaduais só de SP, RJ, MG e RS (os que a ESPN cobre).</p>
        </div>
        <div className="cartao">
          <h2>Pontos de campanha</h2>
          <p>
            O peso da competição vezes a fase alcançada: campeão 100%, vice 50%, semifinal 25%, quartas 10%. No
            Brasileirão vale a posição: 1º 100%, 2º 50%, 3º e 4º 25%, 5º e 6º 10%. Nos estaduais só o título conta.
          </p>
          <p>
            Assim o vice do Brasileirão ou do Mundial pesa alguma coisa, e um ano com três finais não empata com um ano de
            um título e nada mais.
          </p>
        </div>
        <div className="cartao">
          <h2>Vitórias e aproveitamento</h2>
          <p>
            Pênaltis contam como empate. O recorte comparável usa Mundial, Intercontinental, Libertadores, Brasileirão,
            Copa do Brasil, Sul-Americana, Recopa e Supercopa, que todo clube da Série A disputa nas mesmas condições.
          </p>
          <p>
            O aproveitamento ajustado soma {JOGOS_FICTICIOS} jogos fictícios na média geral ({f1(media)}%), para que um ano
            curto não lidere por acaso. Vitórias brutas favorecem quem joga mais; aproveitamento favorece quem joga menos. Por
            isso as duas aparecem.
          </p>
        </div>
      </div>

      <h2>Premiação (estimativa da imprensa)</h2>
      <p className="aviso">{PREMIACOES.nota}</p>
      <div className="tabela">
        <table>
          <thead><tr><th>Temporada</th><th className="num">R$ milhões</th><th>Observação</th><th>Fonte</th></tr></thead>
          <tbody>
            {PREMIACOES.itens.slice().sort((a, b) => b.milhoes - a.milhoes).map((p) => (
              <tr key={`${p.nome}${p.temporada}`} className={p.nome === "Palmeiras" && p.temporada === DADOS.ate ? "destaque" : undefined}>
                <td>{p.nome} {p.temporada}</td>
                <td className="num">~{p.milhoes}</td>
                <td className="aviso" style={{ whiteSpace: "normal" }}>{p.obs}</td>
                <td><a href={p.fonte} rel="noopener noreferrer">link</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="aviso">
        Não entra no ranking: o valor da Libertadores triplicou em dólar desde 2019 e o Mundial de 2025 pagou dezenas de
        milhões só pela participação, então a premiação mede mais o ano do calendário do que o tamanho da conquista.
      </p>

      <h2>Campeões por ano</h2>
      <div className="tabela">
        <table>
          <thead>
            <tr><th>Ano</th>{PRINCIPAIS.concat(["paulista", "carioca"]).map((c) => <th key={c}>{COMP[c].nome}</th>)}</tr>
          </thead>
          <tbody>
            {anos.map((a) => (
              <tr key={a}>
                <td>{a}</td>
                {PRINCIPAIS.concat(["paulista", "carioca"]).map((c) => {
                  const x = campeao(c, a);
                  const temJogo = DADOS.temporadas.some((t) => t.temporada === a && t.competicoes[c]);
                  return (
                    <td key={c} className={x && !x.brasileiro ? "aviso" : undefined}>
                      {x ? x.nome : temJogo && DADOS.em_andamento.includes(c) && a === DADOS.ate ? "em andamento" : "–"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="aviso">
        Em cinza, campeão estrangeiro ou de fora da Série A. O Mundial de fevereiro (2020 e 2021) conta no ano da Libertadores que o classificou;
        o Brasileirão 2020, terminado em 2021, conta em 2020. Campeões apurados pela final ou tabela da ESPN; Carioca e
        lacunas da ESPN (Mineiro até 2016 e 2021, Gaúcho 2013, Recopa 2013–2014) conferidos à mão. Dados de{" "}
        {DADOS.gerado_em.slice(0, 10).split("-").reverse().join("/")}.
      </p>
    </>
  );
}
