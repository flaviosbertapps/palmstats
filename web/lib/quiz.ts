import { sql } from "@/lib/db";
import { comp, data, fase, n, num } from "@/lib/format";
import { CLASSICOS } from "@/lib/comparar";
import { embaralhar, TOTAL, type Nivel, type Pergunta } from "@/lib/quiz-jogo";

const PALMEIRAS_ESPN = 2029;
const JOGOS_BRASILEIRAO = 380;

/**
 * O quiz de 2026: as mesmas perguntas, na mesma ordem, para todo mundo (os amigos comparam pontos).
 * Trocar a lista muda o quiz no ar e invalida as comparações já feitas.
 */
const ESCOLHIDAS = [
  "vice-minutos", "gols", "assistencias", "goleada", "pior-derrota",
  "dois-gols-11/10/2026", "penaltis", "gol-unico-21/03/2026", "sem-gol", "dois-gols-02/04/2026",
  "primeiro-gol", "vermelhos", "gol-unico-31/05/2026", "garcom", "presente",
];

type Partida = {
  id: string; data: Date; competicao_id: string; fase: string | null; mando: string; adversario: string;
  gols_pro: number; gols_contra: number; resultado: string;
  penaltis_pro: number | null; penaltis_contra: number | null;
};
type Participacao = {
  partida_id: string; jogador_id: string; nome: string; posicao: string | null; dias: number | null;
  titular: boolean; minutos: number | null; gols: number; assistencias: number; amarelos: number; vermelhos: number;
};
type Gol = {
  partida_id: string; tipo: string; minuto: number | null;
  jogador_id: string | null; jogador2_id: string | null; jogador_nome: string | null;
};
type LinhaLiga = { id: string; pontos: number; vitorias: number; saldo: number; gols: number; jogos: number };
type Item = { nome: string; v: number };

/** Sorteio fixo por texto: as alternativas não mudam a cada atualização da página. */
function semente(texto: string) {
  let h = 2166136261;
  for (const c of texto) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const plural = (v: number, um: string, varios: string) => `${n(v)} ${v === 1 ? um : varios}`;

/** "Paulistão" → "o Paulistão"; "Libertadores" → "a Libertadores". */
const artigo = (c: string) => `${/^(Copa|Libertadores|Recopa|Supercopa)/.test(c) ? "a" : "o"} ${c}`;

/** Líder isolado (por mais de `folga`) e os três seguintes; null se houver empate ou faltar gente. */
function ranking(itens: Item[], folga = 0) {
  const r = itens.filter((i) => i.v > 0).sort((a, b) => b.v - a.v || a.nome.localeCompare(b.nome));
  if (r.length < 3 || r[0].v - r[1].v <= folga) return null;
  const nomes = [...new Set(r.map((i) => i.nome))].slice(0, 4);
  return nomes.length < 3 ? null : { certa: r[0].nome, v: r[0].v, opcoes: nomes };
}

/** Quatro números em ordem, com o certo em posição variável. */
function numeros(id: string, certo: number, passo: number, min: number, max = Infinity) {
  const baixo = Math.min(3, Math.floor((certo - min) / passo));
  const alto = Math.min(3, Math.floor((max - certo) / passo));
  const ini = Math.max(0, 3 - alto);
  const pos = ini + Math.floor(semente(id)() * (baixo - ini + 1));
  return [0, 1, 2, 3].map((i) => certo + (i - pos) * passo);
}

async function carregar(ano: number) {
  const oficiais = sql`p.temporada = ${ano} and p.encerrada and p.resultado is not null and p.competicao_id <> 'club.friendly'`;
  const [partidas, participacoes, gols, liga, xg] = await Promise.all([
    sql<Partida[]>`
      select p.id, p.data, p.competicao_id, p.fase, p.mando, c.nome as adversario, p.gols_pro, p.gols_contra,
             p.resultado, p.penaltis_pro, p.penaltis_contra
      from partidas p join clubes c on c.id = p.adversario_id
      where ${oficiais} order by p.data`,
    sql<Participacao[]>`
      select x.partida_id, x.jogador_id, j.nome, j.posicao, (p.data::date - j.nascimento) as dias, x.titular, x.minutos,
             coalesce(x.gols, 0) as gols, coalesce(x.assistencias, 0) as assistencias,
             coalesce(x.amarelos, 0) as amarelos, coalesce(x.vermelhos, 0) as vermelhos
      from participacoes x join partidas p on p.id = x.partida_id join jogadores j on j.id = x.jogador_id
      where ${oficiais} and x.jogou`,
    // Só gols a favor do Palmeiras, na ordem em que saíram.
    sql<Gol[]>`
      select e.partida_id, e.tipo, e.minuto, e.jogador_id, e.jogador2_id, coalesce(j.nome, e.jogador_nome) as jogador_nome
      from eventos e join partidas p on p.id = e.partida_id left join jogadores j on j.id = e.jogador_id
      where ${oficiais} and e.do_palmeiras and not e.disputa_penaltis
        and e.tipo in ('gol', 'penalti_convertido', 'gol_contra')
      order by p.data, e.periodo, e.minuto, coalesce(e.acrescimo, 0), e.id`,
    sql<LinhaLiga[]>`
      with l as (
        select mandante_fonte_id as id, gols_mandante as gp, gols_visitante as gc from liga_jogos
        where competicao = 'brasileirao' and temporada = ${ano} and gols_mandante is not null
        union all
        select visitante_fonte_id, gols_visitante, gols_mandante from liga_jogos
        where competicao = 'brasileirao' and temporada = ${ano} and gols_mandante is not null)
      select id, sum(case when gp > gc then 3 when gp = gc then 1 else 0 end)::int as pontos,
             count(*) filter (where gp > gc)::int as vitorias, sum(gp - gc)::int as saldo, sum(gp)::int as gols,
             count(*)::int as jogos
      from l group by id order by pontos desc, vitorias desc, saldo desc, gols desc`,
    sql<{ nome: string; xg: string }[]>`
      select j.nome, sum(g.xg) as xg
      from xg_participacao g join partidas p on p.id = g.partida_id join jogadores j on j.id = g.jogador_id
      where ${oficiais} and g.xg is not null group by j.id`,
  ]);
  return { partidas: [...partidas], participacoes: [...participacoes], gols: [...gols], liga: [...liga], xg: [...xg] };
}

export type DadosQuiz = Awaited<ReturnType<typeof carregar>>;

/** Todas as perguntas que os dados sustentam. Empate ou dado incompleto elimina a pergunta. */
export function montarPerguntas(d: DadosQuiz, ano: number): Pergunta[] {
  const banco: Pergunta[] = [];
  const por = (p: Pergunta) => banco.push(p);

  // --- Totais por jogador ---
  type Total = { id: string; nome: string; goleiro: boolean; dias: number | null; minutos: number; gols: number; assistencias: number;
    amarelos: number; vermelhos: number; banco: number; pontos: number; partidas: Set<string> };
  const partida = new Map(d.partidas.map((p) => [p.id, p]));
  const elenco = new Map<string, Participacao[]>();
  const totais = new Map<string, Total>();
  const pts = (saldo: number) => (saldo > 0 ? 3 : saldo === 0 ? 1 : 0);
  for (const x of d.participacoes) {
    elenco.set(x.partida_id, [...(elenco.get(x.partida_id) ?? []), x]);
    const t = totais.get(x.jogador_id) ?? {
      id: x.jogador_id, nome: x.nome, goleiro: x.posicao === "Goalkeeper", dias: x.dias, minutos: 0, gols: 0, assistencias: 0,
      amarelos: 0, vermelhos: 0, banco: 0, pontos: 0, partidas: new Set<string>(),
    };
    const p = partida.get(x.partida_id)!;
    const saldo = p.gols_pro - p.gols_contra;
    t.minutos += x.minutos ?? 0;
    t.gols += x.gols;
    t.assistencias += x.assistencias;
    t.amarelos += x.amarelos;
    t.vermelhos += x.vermelhos;
    if (!x.titular) t.banco += x.gols;
    t.pontos += pts(saldo) - pts(saldo - x.gols);
    if (x.dias !== null && (t.dias === null || x.dias < t.dias)) t.dias = x.dias;
    t.partidas.add(x.partida_id);
    totais.set(x.jogador_id, t);
  }
  const jogadores = [...totais.values()];
  const itens = (f: (t: Total) => number, quem = jogadores): Item[] => quem.map((t) => ({ nome: t.nome, v: f(t) }));

  // --- Conferência: os gols atribuídos fecham com o placar? ---
  const golsDe = (id: string) => d.gols.filter((g) => g.partida_id === id);
  const semAutor = (p: Partida) => {
    const doElenco = (elenco.get(p.id) ?? []).reduce((s, x) => s + x.gols, 0);
    return Math.abs(p.gols_pro - doElenco - golsDe(p.id).filter((g) => g.tipo === "gol_contra").length);
  };
  const fecha = (p: Partida) => semAutor(p) === 0 && golsDe(p.id).length === p.gols_pro;
  const perdidos = d.partidas.reduce((s, p) => s + semAutor(p), 0);

  // --- Textos ---
  const placar = (p: Partida) =>
    p.mando === "fora" ? `${p.adversario} ${p.gols_contra}–${p.gols_pro} Palmeiras` : `Palmeiras ${p.gols_pro}–${p.gols_contra} ${p.adversario}`;
  const quando = (p: Partida) => `${comp(p.competicao_id)}, ${data(p.data, false)}`;
  const ident = (p: Partida) => {
    const pen = p.penaltis_pro === null ? "" : `, ${p.penaltis_pro}–${p.penaltis_contra} nos pênaltis`;
    return `${placar(p)} (${quando(p)}${pen})`;
  };

  const lider = (id: string, nivel: Nivel, texto: string, itens: Item[], explica: (nome: string, v: number) => string,
    extra: Partial<Pergunta> & { folga?: number } = {}) => {
    const { folga, ...resto } = extra;
    const r = ranking(itens, folga);
    if (r) por({ id, nivel, tema: id, texto, opcoes: r.opcoes, certa: r.certa, explicacao: explica(r.certa, r.v), ...resto });
  };

  // --- Ranking de jogadores ---
  // O líder em minutos é óbvio (goleiro titular): pergunta-se quem vem depois dele.
  const maisMinutos = ranking(itens((t) => t.minutos));
  if (maisMinutos)
    lider("vice-minutos", "facil", `Depois do ${maisMinutos.certa}, quem ficou mais minutos em campo pelo Palmeiras em ${ano}?`,
      itens((t) => t.minutos).filter((i) => i.nome !== maisMinutos.certa),
      (nome, v) => `${nome} jogou ${n(v)} minutos, contra ${n(maisMinutos.v)} do ${maisMinutos.certa}, sem contar acréscimos.`);
  lider("gols", "facil", `Quem foi o artilheiro do Palmeiras em ${ano}?`, itens((t) => t.gols),
    (nome, v) => `${nome} fez ${plural(v, "gol", "gols")}.`, { folga: perdidos });
  lider("assistencias", "facil", `Quem deu mais assistências pelo Palmeiras em ${ano}?`, itens((t) => t.assistencias),
    (nome, v) => `${nome} deu ${plural(v, "assistência", "assistências")}.`);
  lider("amarelos", "media", `Quem levou mais cartões amarelos em ${ano}?`, itens((t) => t.amarelos),
    (nome, v) => `${nome} levou ${plural(v, "amarelo", "amarelos")}.`);
  lider("vermelhos", "dificil", `Quem foi expulso mais vezes em ${ano}?`, itens((t) => t.vermelhos),
    (nome, v) => `${nome} foi expulso ${plural(v, "vez", "vezes")}.`);
  lider("banco", "dificil", `Quem fez mais gols saindo do banco de reservas em ${ano}?`, itens((t) => t.banco),
    (nome, v) => `${nome} fez ${plural(v, "gol", "gols")} entrando no decorrer do jogo.`, { folga: perdidos });
  lider("pontos-gols", "dificil", "Sem os gols de qual jogador o Palmeiras teria somado menos pontos no ano (3 por vitória, 1 por empate, em todos os jogos)?",
    itens((t) => t.pontos), (nome, v) => `Tirando os gols de ${nome} de cada jogo, seriam ${plural(v, "ponto", "pontos")} a menos.`, { folga: 3 * perdidos });
  lider("xg", "dificil", `Quem somou mais gols esperados (xG) em ${ano}, ou seja, teve as melhores chances para marcar?`,
    d.xg.map((x) => ({ nome: x.nome, v: num(x.xg) ?? 0 })), (nome, v) => `${nome} somou ${n(v, 1)} de xG, pela estimativa do FotMob nos jogos que ele cobre.`);

  const contar = (gs: Gol[], chave: (g: Gol) => string | null) => {
    const m = new Map<string, number>();
    for (const g of gs) { const k = chave(g); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m].map(([id, v]) => ({ nome: totais.get(id)?.nome ?? "", v })).filter((i) => i.nome);
  };
  lider("penaltis", "media", `Quem converteu mais pênaltis em ${ano}, sem contar disputas?`,
    contar(d.gols.filter((g) => g.tipo === "penalti_convertido"), (g) => g.jogador_id),
    (nome, v) => `${nome} converteu ${plural(v, "pênalti", "pênaltis")}.`);
  const artilheiro = ranking(itens((t) => t.gols), perdidos) && [...jogadores].sort((a, b) => b.gols - a.gols)[0];
  if (artilheiro)
    // Deve vir depois da pergunta da artilharia: citar o nome dele entregaria a resposta.
    lider("garcom", "dificil", `Quem mais deu assistências para gols de ${artilheiro.nome} em ${ano}?`,
      contar(d.gols.filter((g) => g.jogador_id === artilheiro.id), (g) => g.jogador2_id),
      (nome, v) => `${nome} deu ${plural(v, "passe", "passes")} para gols de ${artilheiro.nome}.`);

  // Data de nascimento faltando costuma ser justamente a de garoto da base: aí não dá para afirmar.
  if (jogadores.length && jogadores.every((t) => t.dias !== null)) {
    const jovens = [...jogadores].sort((a, b) => a.dias! - b.dias!);
    if (jovens.length >= 4 && jovens[0].dias! < jovens[1].dias!)
      por({
        id: "mais-novo", nivel: "dificil", tema: "mais-novo", texto: `Quem foi o jogador mais novo a entrar em campo pelo Palmeiras em ${ano}?`,
        opcoes: jovens.slice(0, 4).map((t) => t.nome), certa: jovens[0].nome,
        explicacao: `${jovens[0].nome} tinha ${Math.floor(jovens[0].dias! / 365.25)} anos no primeiro jogo dele no ano.`,
      });
  }

  // Quem jogou muito e não marcou, contra quem marcou pouco. Fora: quem esteve em jogo com gol sem autor.
  const semGol = jogadores
    .filter((t) => !t.goleiro && t.gols === 0 && t.minutos >= 900 && [...t.partidas].every((id) => semAutor(partida.get(id)!) === 0))
    .sort((a, b) => b.minutos - a.minutos)[0];
  const marcaramPouco = jogadores.filter((t) => !t.goleiro && t.gols > 0 && t.minutos >= 900).sort((a, b) => a.gols - b.gols || b.minutos - a.minutos).slice(0, 3);
  if (semGol && marcaramPouco.length === 3)
    por({
      id: "sem-gol", nivel: "media", tema: "sem-gol", texto: `Qual destes jogadores NÃO fez nenhum gol pelo Palmeiras em ${ano}?`,
      opcoes: [semGol.nome, ...marcaramPouco.map((t) => t.nome)], certa: semGol.nome,
      explicacao: `${semGol.nome} jogou ${n(semGol.minutos)} minutos e passou o ano em branco.`,
    });

  // --- Jogos específicos ---
  // Alternativas: quem jogou aquela partida, a começar pelos que mais marcaram no ano.
  const colegas = (p: Partida, fora: string[]) =>
    [...new Set((elenco.get(p.id) ?? []).map((x) => totais.get(x.jogador_id)!)
      .filter((t) => !t.goleiro && !fora.includes(t.nome)).sort((a, b) => b.gols - a.gols || b.minutos - a.minutos).map((t) => t.nome))].slice(0, 3);

  for (const p of d.partidas.filter(fecha)) {
    const multiplos = (elenco.get(p.id) ?? []).filter((x) => x.gols >= 2);
    if (multiplos.length === 1) {
      const [x] = multiplos;
      por({
        id: `dois-gols-${data(p.data)}`, nivel: "media", tema: "dois-gols", partida: p.id,
        texto: `${ident(p)}: quem fez ${x.gols} gols para o Palmeiras nesse jogo?`,
        opcoes: [x.nome, ...colegas(p, [x.nome])], certa: x.nome, explicacao: x.gols === p.gols_pro ? `${x.nome} fez todos os gols do Palmeiras no jogo.` : `${x.nome} marcou ${x.gols} dos ${p.gols_pro} gols.`,
      });
    }
    const [g] = golsDe(p.id);
    if (p.gols_pro === 1 && p.gols_contra === 0 && g.tipo !== "gol_contra" && g.jogador_nome)
      por({
        id: `gol-unico-${data(p.data)}`, nivel: CLASSICOS.includes(p.adversario) ? "media" : "dificil", tema: "gol-unico", partida: p.id,
        texto: `${ident(p)}: quem fez o gol da vitória?`,
        opcoes: [g.jogador_nome, ...colegas(p, [g.jogador_nome])], certa: g.jogador_nome,
        explicacao: `${g.jogador_nome} fez o único gol do jogo${g.minuto === null ? "" : `, aos ${g.minuto} minutos`}.`,
      });
  }

  const PLACARES = [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2], [2, 0], [0, 2], [0, 0], [2, 2], [3, 1]];
  for (const p of d.partidas.filter((p) => CLASSICOS.includes(p.adversario))) {
    const texto = ([a, b]: number[]) => (p.mando === "fora" ? `${p.adversario} ${b}–${a} Palmeiras` : `Palmeiras ${a}–${b} ${p.adversario}`);
    const outros = embaralhar(PLACARES.filter(([a, b]) => a !== p.gols_pro || b !== p.gols_contra), semente(`placar-${p.adversario}-${data(p.data)}`));
    por({
      id: `placar-${data(p.data)}`, nivel: "media", tema: "placar", partida: p.id,
      texto: `Como terminou o clássico contra o ${p.adversario} de ${data(p.data, false)}, pel${artigo(comp(p.competicao_id))}?`,
      opcoes: [placar(p), ...outros.slice(0, 3).map(texto)], certa: placar(p), explicacao: `${ident(p)}.`,
    });
  }

  const primeiro = d.partidas.find((p) => p.gols_pro > 0);
  if (primeiro && fecha(primeiro)) {
    const [g] = golsDe(primeiro.id);
    if (g.tipo !== "gol_contra" && g.jogador_nome)
      por({
        id: "primeiro-gol", nivel: "dificil", tema: "primeiro-gol", partida: primeiro.id, texto: `Quem fez o primeiro gol do Palmeiras em ${ano}?`,
        opcoes: [g.jogador_nome, ...colegas(primeiro, [g.jogador_nome])], certa: g.jogador_nome, explicacao: `${g.jogador_nome} marcou em ${ident(primeiro)}.`,
      });
  }

  // O gol do título da Libertadores. O texto é escrito à mão; minuto e placar vêm do banco.
  const decisao = d.partidas.find((p) => p.competicao_id === "conmebol.libertadores" && fase(p.fase) === "Final" && fecha(p));
  const doTitulo = decisao && golsDe(decisao.id)[0];
  if (decisao && doTitulo?.jogador_nome === "Ramón Sosa")
    por({
      id: "presente", nivel: "dificil", tema: "presente", rotulo: "Presente de Natal", partida: decisao.id,
      texto: "Marlon, Arthur, Arias, Sosa, gol. Que gol é esse?",
      opcoes: ["O gol do título da Libertadores", "O gol do tetra da América", "O gol que fez o prédio inteiro tremer", "Aquele que eu já revi umas 300 vezes"],
      ordenada: true, todasCertas: true, certa: "O gol do título da Libertadores",
      explicacao: `Não tinha como errar: ${doTitulo.jogador_nome}, aos ${doTitulo.minuto} minutos, ${ident(decisao)}. Feliz Natal, campeão da América!`,
    });

  // --- Adversários ---
  const extremo = (id: string, nivel: Nivel, texto: string, jogos: Partida[], saldo: (p: Partida) => number) => {
    const o = [...jogos].sort((a, b) => saldo(b) - saldo(a));
    if (!o.length || saldo(o[0]) < 2 || (o[1] && saldo(o[1]) === saldo(o[0]))) return;
    const opcoes = [...new Set(o.map((p) => p.adversario))].slice(0, 4);
    if (opcoes.length >= 3) por({ id, nivel, tema: id, partida: o[0].id, texto, opcoes, certa: o[0].adversario, explicacao: `${ident(o[0])}.` });
  };
  extremo("goleada", "facil", `Contra qual adversário o Palmeiras conseguiu a vitória mais larga (maior diferença de gols) de ${ano}?`,
    d.partidas.filter((p) => p.resultado === "V"), (p) => p.gols_pro - p.gols_contra);
  extremo("pior-derrota", "facil", `Para qual adversário o Palmeiras sofreu a derrota mais larga (maior diferença de gols) de ${ano}?`,
    d.partidas.filter((p) => p.resultado === "D"), (p) => p.gols_contra - p.gols_pro);

  // --- Números do time ---
  const numero = (id: string, nivel: Nivel, texto: string, certo: number, passo: number, explicacao: string,
    { min = 0, max, sufixo = "", tema = id }: { min?: number; max?: number; sufixo?: string; tema?: string } = {}) =>
    por({
      id, nivel, tema, texto, ordenada: true, certa: `${certo}${sufixo}`, explicacao,
      opcoes: numeros(`${id}-${ano}-${certo}`, certo, passo, min, max).map((v) => `${v}${sufixo}`),
    });

  const jogos = d.partidas.length;
  if (jogos) {
    const vit = d.partidas.filter((p) => p.resultado === "V").length;
    const pro = d.partidas.reduce((s, p) => s + p.gols_pro, 0);
    const contra = d.partidas.reduce((s, p) => s + p.gols_contra, 0);
    numero("vitorias", "media", `Quantos jogos oficiais o Palmeiras venceu em ${ano}?`, vit, 4, `Foram ${plural(vit, "vitória", "vitórias")} em ${jogos} jogos.`);
    numero("gols-time", "media", `Quantos gols o Palmeiras fez em ${ano}, somando todas as competições?`, pro, 9, `Foram ${n(pro)} gols em ${jogos} jogos.`);
    numero("gols-sofridos", "dificil", `Quantos gols o Palmeiras sofreu em ${ano}, somando todas as competições?`, contra, 6, `Foram ${n(contra)} gols em ${jogos} jogos.`);
    let atual = 0, maior = 0;
    for (const p of d.partidas) { atual = p.resultado === "D" ? 0 : atual + 1; maior = Math.max(maior, atual); }
    numero("invicto", "dificil", `Qual foi a maior sequência sem derrota do Palmeiras em ${ano}?`, maior, 3,
      `Foram ${plural(maior, "jogo", "jogos")} seguidos. Decisão nos pênaltis conta como empate.`, { sufixo: " jogos", min: 2 });
  }

  const FAIXAS = ["1 a 15 min", "16 a 30 min", "31 a 45 min (com acréscimos)", "46 a 60 min", "61 a 75 min", "76 a 90 min (com acréscimos)"];
  const porFaixa = FAIXAS.map((nome, i) => ({
    nome, v: d.gols.filter((g) => g.minuto !== null && g.minuto <= 90 && Math.min(5, Math.floor((Math.max(1, g.minuto) - 1) / 15)) === i).length,
  }));
  const faixa = ranking(porFaixa, perdidos);
  if (faixa)
    por({
      id: "faixa", nivel: "dificil", tema: "faixa", ordenada: true, texto: `Em que parte do jogo o Palmeiras fez mais gols em ${ano}?`,
      opcoes: FAIXAS.filter((f) => faixa.opcoes.includes(f)), certa: faixa.certa, explicacao: `Foram ${plural(faixa.v, "gol", "gols")} de ${faixa.certa}.`,
    });

  const aprov = [...new Set(d.partidas.map((p) => p.competicao_id))].map((c) => {
    const js = d.partidas.filter((p) => p.competicao_id === c);
    return { nome: comp(c), jogos: js.length, v: (100 * js.reduce((s, p) => s + pts(p.gols_pro - p.gols_contra), 0)) / (3 * js.length) };
  }).filter((c) => c.jogos >= 4); // Recopa, Supercopa e afins têm jogos de menos para comparar
  lider("aproveitamento", "media", `Em qual destas competições o Palmeiras teve o melhor aproveitamento em ${ano}?`, aprov,
    (nome, v) => `${nome}: ${n(v, 1)}% dos pontos possíveis.`);

  // Brasileirão só depois do último jogo da liga: antes disso a posição ainda muda.
  const encerrado = d.liga.reduce((s, l) => s + l.jogos, 0) === 2 * JOGOS_BRASILEIRAO;
  const i = d.liga.findIndex((l) => Number(l.id) === PALMEIRAS_ESPN);
  if (encerrado && i >= 0) {
    const l = d.liga[i];
    const igual = (o?: LinhaLiga) => !!o && o.pontos === l.pontos && o.vitorias === l.vitorias && o.saldo === l.saldo && o.gols === l.gols;
    if (!igual(d.liga[i - 1]) && !igual(d.liga[i + 1]))
      numero("posicao", "facil", `Em que posição o Palmeiras terminou o Brasileirão ${ano}?`, i + 1, 1,
        `${i + 1}º lugar.`, { min: 1, max: 20, sufixo: "º", tema: "brasileirao" });
    numero("pontos", "media", `Quantos pontos o Palmeiras fez no Brasileirão ${ano}?`, l.pontos, 4,
      `${l.pontos} pontos, com ${plural(l.vitorias, "vitória", "vitórias")} em ${l.jogos} jogos.`, { max: 114, tema: "pontos-brasileirao" });
  }

  return banco.filter((p) => p.opcoes.length >= 3 && new Set(p.opcoes).size === p.opcoes.length);
}

/** As 15 escolhidas. Se uma correção de dados derrubar alguma, entra a primeira reserva do mesmo nível. */
export function montarQuiz(banco: Pergunta[]): Pergunta[] {
  const NIVEL: Nivel[] = ["facil", "media", "dificil"];
  const quiz = ESCOLHIDAS.map((id) => banco.find((p) => p.id === id) ?? null);
  quiz.forEach((p, i) => {
    if (p) return;
    const nivel = NIVEL[Math.floor(i / (TOTAL / NIVEL.length))];
    quiz[i] = banco.find((r) => r.nivel === nivel && !quiz.some((q) => q && (q.tema === r.tema || (q.partida && q.partida === r.partida)))) ?? null;
  });
  // Alternativas também na mesma ordem para todos.
  return quiz.filter((p) => p !== null).map((p) => (p.ordenada ? p : { ...p, opcoes: embaralhar(p.opcoes, semente(`ordem-${p.id}`)) }));
}

export async function perguntas(ano: number) {
  const d = await carregar(ano);
  return { quiz: montarQuiz(montarPerguntas(d, ano)), jogos: d.partidas.length, ate: d.partidas.at(-1)?.data ?? null };
}
