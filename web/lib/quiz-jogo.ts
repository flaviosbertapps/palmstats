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

/** Pontuação mínima de cada nível (máximo 300; o presente garante 30 e chutar tudo rende uns 98). */
const JOGADORES: [number, string][] = [
  [270, "Gustavo Gómez"],
  [220, "Flaco López"],
  [170, "Marlon Freitas"],
  [120, "Carlos Miguel"],
  [70, "Felipe Anderson"],
  [0, "Khellven"],
];

export const nivelJogador = (pontos: number) => JOGADORES.find(([min]) => pontos >= min)![1];
