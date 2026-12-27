// Regras do quiz (sem banco): usado no navegador e no servidor.

export type Nivel = "facil" | "media" | "dificil";

export type Pergunta = {
  id: string;
  nivel: Nivel;
  /** Perguntas do mesmo tema se parecem (ou uma entrega a outra): ver `limite`. */
  tema: string;
  /** Quantas do mesmo tema podem cair num jogo. */
  limite: number;
  /** Entra em todos os jogos. */
  fixa?: boolean;
  /** Partida citada: duas perguntas sobre o mesmo jogo não caem juntas. */
  partida?: string;
  texto: string;
  opcoes: string[];
  /** Opções numéricas ou cronológicas: não embaralhar. */
  ordenada?: boolean;
  certa: string;
  explicacao: string;
};

export const NIVEIS: Nivel[] = ["facil", "media", "dificil"];
export const NOME_NIVEL: Record<Nivel, string> = { facil: "Fácil", media: "Média", dificil: "Difícil" };

/** O erro custa metade do acerto: com 4 opções, chutar no escuro perde pontos na média. */
export const PONTOS: Record<Nivel, { acerto: number; erro: number }> = {
  facil: { acerto: 10, erro: -5 },
  media: { acerto: 20, erro: -10 },
  dificil: { acerto: 30, erro: -15 },
};

export const TOTAL = 15;
const POR_NIVEL = TOTAL / NIVEIS.length;

export function embaralhar<T>(itens: readonly T[], sorteio: () => number = Math.random): T[] {
  const a = [...itens];
  for (let i = a.length - 1; i > 0; i--) {
    const k = Math.floor(sorteio() * (i + 1));
    [a[i], a[k]] = [a[k], a[i]];
  }
  return a;
}

/** Sorteia um jogo: 5 perguntas por nível, das fáceis às difíceis. */
export function sortear(banco: Pergunta[]): Pergunta[] {
  const escolhidas: Pergunta[] = [];
  const cabe = (p: Pergunta) =>
    !escolhidas.includes(p) &&
    escolhidas.filter((q) => q.tema === p.tema).length < p.limite &&
    !(p.partida && escolhidas.some((q) => q.partida === p.partida));

  const fila = embaralhar(banco).sort((a, b) => Number(!!b.fixa) - Number(!!a.fixa));
  for (const nivel of NIVEIS) {
    let faltam = POR_NIVEL;
    for (const p of fila) if (faltam && p.nivel === nivel && cabe(p)) { escolhidas.push(p); faltam--; }
  }
  // Nível com poucas perguntas (muitos empates na temporada): completa com os outros.
  for (const p of fila) if (escolhidas.length < TOTAL && cabe(p)) escolhidas.push(p);

  return embaralhar(escolhidas)
    .sort((a, b) => NIVEIS.indexOf(a.nivel) - NIVEIS.indexOf(b.nivel))
    .map((p) => (p.ordenada ? p : { ...p, opcoes: embaralhar(p.opcoes) }));
}

export function titulo(pontos: number, maximo: number) {
  const f = pontos / maximo;
  if (f >= 0.95) return "Enciclopédia alviverde";
  if (f >= 0.75) return "Craque da arquibancada";
  if (f >= 0.5) return "Titular absoluto";
  if (f >= 0.25) return "Reserva de luxo";
  if (f >= 0) return "Ainda no aquecimento";
  return "Rival infiltrado";
}
