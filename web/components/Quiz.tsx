"use client";
import { useEffect, useRef, useState } from "react";
import { NOME_NIVEL, PONTOS, nivelJogador, TOTAL, type Pergunta } from "@/lib/quiz-jogo";

type Resposta = { pergunta: Pergunta; escolha: string; certa: boolean; pontos: number };

const CHAVE_NOME = "palmstats-quiz-nome";
const chaveTentativas = (ano: number) => `palmstats-quiz-${ano}-tentativas`;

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
        <p className="sub">Que essa foi uma das melhores temporadas da história, todo mundo já sabe. Vamos ver quem lembra dos detalhes.</p>
        <form className="cartao quiz-entrada" onSubmit={(e) => { e.preventDefault(); comecar(); }}>
          <label htmlFor="quiz-nome">Seu nome</label>
          <input id="quiz-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={24} required autoComplete="given-name" />
          <button type="submit" className="quiz-botao">Começar</button>
          <p className="aviso">Ao terminar, seu nome e sua pontuação ficam guardados. Só o dono do site vê a lista.</p>
        </form>
        <p>São {TOTAL} perguntas. Cada acerto vale {PONTOS.facil}, {PONTOS.media} ou {PONTOS.dificil} pontos, conforme a dificuldade. Errar não tira pontos.</p>
        <p className="aviso">As perguntas são as mesmas para todo mundo, então dá para comparar com os amigos. No fim sai um cartão com seus pontos, que mostra se foi sua 1ª tentativa. Base: {base}.</p>
      </div>
    );
  }

  const total = respostas.reduce((s, r) => s + r.pontos, 0);
  if (atual >= jogo.length) return <Final nome={nome} ano={ano} tentativa={tentativa} respostas={respostas} foco={foco} denovo={comecar} />;

  const p = jogo[atual];
  const r = respondida ? respostas[atual] : null;
  const responder = (escolha: string) => {
    if (respondida) return;
    const certa = p.todasCertas || escolha === p.certa;
    const novas = [...respostas, { pergunta: p, escolha, certa, pontos: certa ? PONTOS[p.nivel] : 0 }];
    setRespostas(novas);
    if (novas.length < jogo.length) return;
    // Última resposta: guarda já, porque a pessoa pode fechar antes do cartão. Se falhar, o jogo segue.
    fetch("/quiz/resultado", {
      method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ano, nome, tentativa, pontos: novas.reduce((s, r) => s + r.pontos, 0), acertos: novas.filter((r) => r.certa).length }),
    }).catch(() => {});
  };

  return (
    <div className="quiz">
      <div className="quiz-topo">
        <span>Pergunta {atual + 1} de {jogo.length}</span>
        <span>{total} pontos</span>
      </div>
      <div className="barra"><span style={{ width: `${(100 * respostas.length) / jogo.length}%` }} /></div>
      <p className="aviso quiz-nivel">{p.rotulo ?? NOME_NIVEL[p.nivel]}: vale {PONTOS[p.nivel]} pontos</p>
      <h1 className="quiz-pergunta" ref={foco} tabIndex={-1}>{p.texto}</h1>
      <div className="quiz-opcoes">
        {p.opcoes.map((o) => {
          const marca = !r ? "" : p.todasCertas || o === p.certa ? "certa" : o === r.escolha ? "errada" : "apagada";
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
            <strong className={r.certa ? "pos" : "neg"}>{r.certa ? `Acertou (+${r.pontos}).` : "Errou."}</strong>{" "}
            {p.explicacao}
          </p>
        )}
      </div>
      {r && (
        <button type="button" ref={proxima} className="quiz-botao" onClick={() => setAtual(atual + 1)}>
          {atual + 1 < jogo.length ? "Próxima" : "Ver resultado"}
        </button>
      )}
    </div>
  );
}

function Final({ nome, ano, tentativa, respostas, foco, denovo }: {
  nome: string; ano: number; tentativa: number | null; respostas: Resposta[]; foco: React.RefObject<HTMLHeadingElement | null>; denovo: () => void;
}) {
  const [aviso, setAviso] = useState("");
  const total = respostas.reduce((s, r) => s + r.pontos, 0);
  const maximo = respostas.reduce((s, r) => s + PONTOS[r.pergunta.nivel], 0);
  const certas = respostas.filter((r) => r.certa).length;
  const endereco = `${window.location.origin}/quiz`;

  const compartilhar = async () => {
    const texto = `Fiz ${total} de ${maximo} pontos no Quiz do Palmeiras ${ano} do PalmStats${tentativa ? `, na ${tentativa}ª tentativa` : ""}: nível ${nivelJogador(total)}.\n` +
      `${respostas.map((r) => (r.certa ? "🟩" : "🟥")).join("")}\nFaz mais que eu?`;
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
        <p className="quiz-pontos"><strong>{total}</strong><span>de {maximo} pontos</span></p>
        <p className="quiz-titulo">Nível {nivelJogador(total)}</p>
        <div className="quiz-grade" aria-hidden="true">
          {respostas.map((r, i) => <i key={i} className={r.certa ? "certa" : "errada"}>{r.certa ? "✓" : "✗"}</i>)}
        </div>
        <p className="quiz-contas">{certas} de {respostas.length} certas{tentativa && <><br />{tentativa}ª tentativa</>}</p>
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
            <div><strong>{r.certa ? r.escolha : r.pergunta.certa}</strong> <span className={r.certa ? "pos" : "neg"}>
              {r.certa ? `você acertou (+${r.pontos})` : `você marcou ${r.escolha}`}
            </span></div>
          </li>
        ))}
      </ol>
    </div>
  );
}
