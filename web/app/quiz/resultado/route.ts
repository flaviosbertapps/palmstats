import { sql } from "@/lib/db";
import { TOTAL } from "@/lib/quiz-jogo";

/** Endereço público: acima disso numa hora é abuso, e o banco gratuito é pequeno. */
const MAX_POR_HORA = 500;

const inteiro = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

/** Guarda o resultado de uma partida. Os pontos vêm do navegador: dá para forjar, e para brincadeira basta. */
export async function POST(req: Request) {
  const r = await req.json().catch(() => null);
  const nome = typeof r?.nome === "string" ? r.nome.replace(/[\u0000-\u001f]/g, "").trim() : "";
  const tentativa = r?.tentativa ?? null;
  if (!nome || [...nome].length > 24 || !inteiro(r.ano, 2015, 2100) || !inteiro(r.pontos, 0, 300) || !inteiro(r.acertos, 0, TOTAL) ||
    (tentativa !== null && !inteiro(tentativa, 1, 9999))) {
    return new Response(null, { status: 400 });
  }
  const gravadas = await sql`
    insert into quiz_resultados (ano, nome, pontos, acertos, tentativa)
    select ${r.ano}::int, ${nome}::text, ${r.pontos}::int, ${r.acertos}::int, ${tentativa}::int
    where (select count(*) from quiz_resultados where criado_em > now() - interval '1 hour') < ${MAX_POR_HORA}
    returning id`;
  return new Response(null, { status: gravadas.length ? 204 : 429 });
}
