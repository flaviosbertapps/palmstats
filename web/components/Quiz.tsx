"use client";
import { useEffect, useRef, useState } from "react";
import { NOME_NIVEL, NIVEIS, PONTOS, titulo, TOTAL, type Pergunta } from "@/lib/quiz-jogo";

type Situacao = "certa" | "errada" | "pulada";
type Resposta = { pergunta: Pergunta; escolha: string | null; situacao: Situacao; pontos: number };

const CHAVE_NOME = "palmstats-quiz-nome";
const chaveTentativas = (ano: number) => `palmstats-quiz-${ano}-tentativas`;
const QUADRADO: Record<Situacao, string> = { certa: "🟩", errada: "🟥", pulada: "⬜" };
const comSinal = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0");
const semSinal = (v: number) => (v < 0 ? `−${-v}` : `${v}`);

export function Quiz({ perguntas: jogo, ano, base }: { perguntas: Pergunta[]; ano: number; base: string }) {
  const [nome, setNome] = useState("");
  const [comecou, setComecou] = useState(false);
  /** Null quando o navegador não deixa guardar a contagem. */
  const [tentativa, setTentativa] = useState<number | null>(null);
  const [respostas, setRespostas] = useState<Resposta[]>([]);
  const [atual, setAtual] = useState(0);
  const foco = useRef<HTMLHeadingElement>(null);
  const proxima = useRef<HTMLButtonElement>(null);

  // O navegador pode bloquear o armazenamento (modo privado): o quiz funciona sem ele.
  useEffect(() => {
    try { setNome(localStorage.getItem(CHAVE_NOME) ?? ""); } catch {}
  }, []);
  useEffect(() => {
    if (!comecou) return;
    foco.current?.focus({ preventScroll: true });
    // Tira o cabeçalho do site da tela: no celular ele cortaria o cartão no print.
    foco.current?.closest(".quiz")?.scrollIntoView();
  }, [comecou, atual, tentativa]);
  const respondida = respostas.length > atual;
  useEffect(() => { if (respondida) proxima.current?.focus({ preventScroll: true }); }, [respondida]);

  const comecar = () => {
    const limpo = nome.trim();
    if (!limpo) return;
    setNome(limpo);
    try { localStorage.setItem(CHAVE_NOME, limpo); } catch {}
    // Conta ao começar, não ao terminar: senão bastaria abandonar no meio e refazer como "1ª".
    try {
      const t = Number(localStorage.getItem(chaveTentativas(ano)) ?? 0) + 1;
      localStorage.setItem(chaveTentativas(ano), String(t));
      setTentativa(t);
    } catch { setTentativa(null); }
    setRespostas([]);
    setAtual(0);
    setComecou(true);
  };

  if (!comecou) {
    return (
      <div className="quiz">
        <h1>Quiz do Palmeiras {ano}</h1>
        <p className="sub">{TOTAL} perguntas sobre a temporada, das fáceis às difíceis. No fim, um cartão com sua pontuação para mandar aos amigos.</p>
        <form className="cartao quiz-entrada" onSubmit={(e) => { e.preventDefault(); comecar(); }}>
          <label htmlFor="quiz-nome">Seu nome</label>
          <input id="quiz-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={24} required autoComplete="given-name" />
          <button type="submit" className="quiz-botao">Começar</button>
          <p className="aviso">O nome só aparece no seu cartão. Ele fica neste aparelho e não é enviado para nós.</p>
        </form>
        <h2>Pontuação</h2>
        <div className="tabela">
          <table>
            <thead><tr><th>Pergunta</th><th className="num">Acerto</th><th className="num">Erro</th><th className="num">Pular</th></tr></thead>
            <tbody>
              {NIVEIS.map((v) => (
                <tr key={v}><td>{NOME_NIVEL[v]}</td><td className="num">{comSinal(PONTOS[v].acerto)}</td><td className="num">{comSinal(PONTOS[v].erro)}</td><td className="num">0</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="aviso">As perguntas são as mesmas para todo mundo, então dá para comparar com os amigos. O cartão mostra se foi sua 1ª tentativa. Base: {base}.</p>
      </div>
    );
  }

  const total = respostas.reduce((s, r) => s + r.pontos, 0);
  if (atual >= jogo.length) return <Final nome={nome} ano={ano} tentativa={tentativa} respostas={respostas} foco={foco} denovo={comecar} />;

  const p = jogo[atual];
  const r = respondida ? respostas[atual] : null;
  const responder = (escolha: string | null) => {
    if (respondida) return;
    const situacao: Situacao = escolha === null ? "pulada" : escolha === p.certa ? "certa" : "errada";
    const pontos = situacao === "certa" ? PONTOS[p.nivel].acerto : situacao === "errada" ? PONTOS[p.nivel].erro : 0;
    setRespostas([...respostas, { pergunta: p, escolha, situacao, pontos }]);
  };

  return (
    <div className="quiz">
      <div className="quiz-topo">
        <span>Pergunta {atual + 1} de {jogo.length}</span>
        <span>{semSinal(total)} pontos</span>
      </div>
      <div className="barra"><span style={{ width: `${(100 * respostas.length) / jogo.length}%` }} /></div>
      <p className="aviso quiz-nivel">{NOME_NIVEL[p.nivel]}: acerto {comSinal(PONTOS[p.nivel].acerto)}, erro {comSinal(PONTOS[p.nivel].erro)}</p>
      <h1 className="quiz-pergunta" ref={foco} tabIndex={-1}>{p.texto}</h1>
      <div className="quiz-opcoes">
        {p.opcoes.map((o) => {
          const marca = !r ? "" : o === p.certa ? "certa" : o === r.escolha ? "errada" : "apagada";
          return (
            <button key={o} type="button" className={`quiz-opcao ${marca}`} disabled={!!r} onClick={() => responder(o)}>
              <span>{o}</span>
              {marca === "certa" && <span aria-label="resposta certa">✓</span>}
              {marca === "errada" && <span aria-label="sua resposta, errada">✗</span>}
            </button>
          );
        })}
      </div>
      <div aria-live="polite">
        {r && (
          <p className="quiz-retorno">
            <strong className={r.situacao === "certa" ? "pos" : r.situacao === "errada" ? "neg" : ""}>
              {r.situacao === "certa" ? "Acertou" : r.situacao === "errada" ? "Errou" : "Pulou"} ({comSinal(r.pontos)}).
            </strong>{" "}
            {p.explicacao}
          </p>
        )}
      </div>
      {r
        ? <button type="button" ref={proxima} className="quiz-botao" onClick={() => setAtual(atual + 1)}>{atual + 1 < jogo.length ? "Próxima" : "Ver resultado"}</button>
        : <button type="button" className="quiz-botao secundario" onClick={() => responder(null)}>Pular</button>}
    </div>
  );
}

function Final({ nome, ano, tentativa, respostas, foco, denovo }: {
  nome: string; ano: number; tentativa: number | null; respostas: Resposta[]; foco: React.RefObject<HTMLHeadingElement | null>; denovo: () => void;
}) {
  const [aviso, setAviso] = useState("");
  const total = respostas.reduce((s, r) => s + r.pontos, 0);
  const maximo = respostas.reduce((s, r) => s + PONTOS[r.pergunta.nivel].acerto, 0);
  const conta = (s: Situacao) => respostas.filter((r) => r.situacao === s).length;
  const contas = ([["certa", "certas"], ["errada", "erradas"], ["pulada", "puladas"]] as [Situacao, string][])
    .map(([um, varias]) => `${conta(um)} ${conta(um) === 1 ? um : varias}`).join(" · ");
  const endereco = `${window.location.origin}/quiz`;

  const compartilhar = async () => {
    const texto = `Fiz ${semSinal(total)} de ${maximo} pontos no Quiz do Palmeiras ${ano} do PalmStats${tentativa ? `, na ${tentativa}ª tentativa` : ""}: ${titulo(total, maximo)}.\n` +
      `${respostas.map((r) => QUADRADO[r.situacao]).join("")}\nFaz mais que eu?`;
    try {
      if (navigator.share) { await navigator.share({ text: texto, url: endereco }); return; }
      await navigator.clipboard.writeText(`${texto}\n${endereco}`);
      setAviso("Texto copiado. É só colar na conversa.");
    } catch (e) {
      if ((e as Error).name !== "AbortError") setAviso("Não deu para compartilhar daqui. Tire um print do cartão.");
    }
  };

  return (
    <div className="quiz">
      <section className="quiz-cartao" aria-label="Seu resultado">
        <div className="quiz-marca"><strong>PalmStats</strong><span>Quiz do Palmeiras {ano}</span></div>
        <h1 ref={foco} tabIndex={-1}>{nome}</h1>
        <p className="quiz-pontos"><strong>{semSinal(total)}</strong><span>de {maximo} pontos</span></p>
        <p className="quiz-titulo">{titulo(total, maximo)}</p>
        <div className="quiz-grade" aria-hidden="true">
          {respostas.map((r, i) => <i key={i} className={r.situacao}>{r.situacao === "certa" ? "✓" : r.situacao === "errada" ? "✗" : "–"}</i>)}
        </div>
        <p className="quiz-contas">{contas}{tentativa && <><br />{tentativa}ª tentativa</>}</p>
        <p className="quiz-endereco">{endereco.replace(/^https?:\/\//, "")}</p>
      </section>
      <div className="quiz-acoes">
        <button type="button" className="quiz-botao" onClick={compartilhar}>Compartilhar</button>
        <button type="button" className="quiz-botao secundario" onClick={denovo}>Jogar de novo</button>
      </div>
      <p className="aviso" role="status">{aviso || "Tire um print do cartão ou compartilhe o resultado em texto."}</p>
      <h2>Suas respostas</h2>
      <ol className="quiz-gabarito">
        {respostas.map((r) => (
          <li key={r.pergunta.id}>
            <div>{r.pergunta.texto}</div>
            <div><strong>{r.pergunta.certa}</strong> <span className={r.situacao === "certa" ? "pos" : r.situacao === "errada" ? "neg" : "aviso"}>
              {r.situacao === "certa" ? "você acertou" : r.situacao === "errada" ? `você marcou ${r.escolha}` : "você pulou"} ({comSinal(r.pontos)})
            </span></div>
          </li>
        ))}
      </ol>
    </div>
  );
}
