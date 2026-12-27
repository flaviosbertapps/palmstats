// Regras do quiz (sem banco): usado no navegador e no servidor.

export type Nivel = "facil" | "media" | "dificil";

export type Pergunta = {
  id: string;
  nivel: Nivel;
  /** Perguntas do mesmo tema se parecem: uma reserva nunca repete tema já usado. */
  tema: string;
  /** Partida citada: duas perguntas sobre o mesmo jogo não caem juntas. */
  partida?: string;
  texto: string;
  opcoes: string[];
  /** Opções numéricas ou cronológicas: não embaralhar. */
  ordenada?: boolean;
  certa: string;
  /** Presente: qualquer alternativa vale. */
  todasCertas?: boolean;
  /** Aparece no lugar do nome do nível. */
  rotulo?: string;
  explicacao: string;
};

export const NIVEIS: Nivel[] = ["facil", "media", "dificil"];
export const NOME_NIVEL: Record<Nivel, string> = { facil: "Fácil", media: "Média", dificil: "Difícil" };

/** Só o acerto pontua; errar vale zero. */
export const PONTOS: Record<Nivel, number> = { facil: 10, media: 20, dificil: 30 };

export const TOTAL = 15;

export function embaralhar<T>(itens: readonly T[], sorteio: () => number): T[] {
  const a = [...itens];
  for (let i = a.length - 1; i > 0; i--) {
    const k = Math.floor(sorteio() * (i + 1));
    [a[i], a[k]] = [a[k], a[i]];
  }
  return a;
}

/** Chutar tudo rende uns 25% dos pontos: as duas faixas de baixo ficam em volta disso. */
export function titulo(pontos: number, maximo: number) {
  const f = pontos / maximo;
  if (f >= 0.95) return "Enciclopédia alviverde";
  if (f >= 0.75) return "Craque da arquibancada";
  if (f >= 0.55) return "Titular absoluto";
  if (f >= 0.35) return "Reserva de luxo";
  if (f >= 0.15) return "Ainda no aquecimento";
  return "Rival infiltrado";
}
