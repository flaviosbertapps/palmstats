import type { Metadata } from "next";
import { Quiz } from "@/components/Quiz";
import { data } from "@/lib/format";
import { perguntas } from "@/lib/quiz";
import { TOTAL } from "@/lib/quiz-jogo";

const ANO = 2026;

export const metadata: Metadata = {
  title: `Quiz ${ANO}`,
  description: `${TOTAL} perguntas sobre a temporada ${ANO} do Palmeiras. Quantos pontos você faz?`,
};
export const revalidate = 3600;

export default async function PaginaQuiz() {
  const { banco, jogos, ate } = await perguntas(ANO);
  if (banco.length < TOTAL || !ate) {
    return (<><h1>Quiz {ANO}</h1><p className="sub">Ainda não há jogos suficientes de {ANO} no banco para montar o quiz.</p></>);
  }
  return <Quiz banco={banco} ano={ANO} base={`${jogos} jogos oficiais, até ${data(ate)}`} />;
}
