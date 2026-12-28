import { createHmac, timingSafeEqual } from "node:crypto";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sql } from "@/lib/db";
import { n } from "@/lib/format";
import { nivelJogador } from "@/lib/quiz-jogo";

export const metadata: Metadata = { title: "Admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const COOKIE = "palmstats-admin";
// O repositório é público: a senha fica só na variável de ambiente (Vercel). Sem ela, ninguém entra.
const senha = () => process.env.ADMIN_SENHA ?? "";
const marca = (s: string) => createHmac("sha256", s).update("palmstats-admin").digest("hex");
const iguais = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

async function entrar(form: FormData) {
  "use server";
  if (!senha() || !iguais(marca(String(form.get("senha") ?? "")), marca(senha()))) {
    await new Promise((ok) => setTimeout(ok, 1000)); // atrasa quem tenta adivinhar
    redirect("/admin?erro=1");
  }
  (await cookies()).set(COOKIE, marca(senha()), {
    httpOnly: true, sameSite: "strict", secure: process.env.NODE_ENV === "production", path: "/admin", maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/admin");
}

export default async function Admin({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  if (!senha()) return (<><h1>Admin</h1><p className="sub">Falta criar a variável ADMIN_SENHA na Vercel e publicar de novo.</p></>);

  const cookie = (await cookies()).get(COOKIE)?.value ?? "";
  if (!iguais(cookie, marca(senha()))) {
    const { erro } = await searchParams;
    return (
      <div className="quiz">
        <h1>Admin</h1>
        <form className="cartao quiz-entrada" action={entrar}>
          <label htmlFor="senha">Senha</label>
          <input id="senha" name="senha" type="password" required autoComplete="current-password" />
          {erro && <p className="alerta" role="alert">Senha errada.</p>}
          <button type="submit" className="quiz-botao">Entrar</button>
        </form>
      </div>
    );
  }

  const linhas = await sql<{ id: string; nome: string; pontos: number; acertos: number; tentativa: number | null; criado_em: Date; total: string }[]>`
    select id, nome, pontos, acertos, tentativa, criado_em, count(*) over () as total
    from quiz_resultados order by pontos desc, criado_em limit 1000`;
  const quando = (d: Date) => d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <>
      <h1>Resultados do quiz</h1>
      <p className="sub">
        {linhas.length === 0 ? "Ninguém terminou o quiz ainda." : `${n(linhas[0].total)} ${Number(linhas[0].total) === 1 ? "partida" : "partidas"}, da maior pontuação para a menor. Cada nova tentativa é uma linha.`}
      </p>
      {linhas.length > 0 && (
        <div className="tabela">
          <table>
            <thead>
              <tr><th className="num">#</th><th>Nome</th><th className="num">Pontos</th><th className="num">Tent.</th><th className="num">Certas</th><th>Nível</th><th>Quando</th></tr>
            </thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.id}>
                  <td className="num">{i + 1}</td>
                  <td>{l.nome}</td>
                  <td className="num"><strong>{l.pontos}</strong></td>
                  <td className="num">{l.tentativa === null ? "–" : `${l.tentativa}ª`}</td>
                  <td className="num">{l.acertos}</td>
                  <td>{nivelJogador(l.pontos)}</td>
                  <td>{quando(l.criado_em)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
