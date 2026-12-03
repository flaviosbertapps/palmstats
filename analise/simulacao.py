"""Simulação Monte Carlo do restante do Brasileirão e calibração das probabilidades.

Em cada marco (5, 10, 19 e 29 rodadas) das temporadas testadas, ajusta as
forças com os jogos já disputados, sorteia os placares dos jogos restantes
(Poisson) e conta título, G4, G6 e rebaixamento (Z4). Critérios de desempate:
pontos, vitórias, saldo, gols pró (confronto direto ignorado).

Incerteza das forças: a cada temporada simulada, ataque e defesa de cada time
recebem um ruído normal de desvio `ruido` (0 = forças tratadas como exatas,
o que tende a dar probabilidades confiantes demais).

Uso:  python analise/simulacao.py dados/brutos [--de 2021 --ate 2025] [--sims 10000]
"""
import argparse
import sys
from collections import defaultdict

import numpy as np

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from backtest import MARCOS, resultado  # noqa: E402
from liga import ler  # noqa: E402
from modelo import Base, Config, ajustar, ajustar_pesos_chutes  # noqa: E402
from backtest import previo_temporada  # noqa: E402

CFG = Config(meia_vida=365, peso_chutes=0.0, ridge=4.0)
FATOR_PROMOVIDOS = 0.25  # promovidos começam em fator × média dos rebaixados
FAIXAS = {"titulo": (1, 1), "g4": (1, 4), "g6": (1, 6), "z4": (17, 20)}


def simular(jogados, restantes, forcas, sims, ruido, rng):
    """Probabilidade de cada time terminar em cada faixa e pontos esperados."""
    times = sorted({j.mandante for j in jogados + restantes} | {j.visitante for j in jogados + restantes})
    ix = {t: i for i, t in enumerate(times)}
    n = len(times)
    pts = np.zeros(n); vit = np.zeros(n); sal = np.zeros(n); gp = np.zeros(n)
    for j in jogados:
        m, v = ix[j.mandante], ix[j.visitante]
        r = resultado(j)
        pts[m] += (3, 1, 0)[r]; pts[v] += (0, 1, 3)[r]
        vit[m] += r == 0; vit[v] += r == 2
        sal[m] += j.gols_m - j.gols_v; sal[v] += j.gols_v - j.gols_m
        gp[m] += j.gols_m; gp[v] += j.gols_v
    at = np.array([forcas.get(t)[0] for t in times])
    de = np.array([forcas.get(t)[1] for t in times])
    at = at + rng.normal(0, ruido, (sims, n)) if ruido else np.tile(at, (sims, 1))
    de = de + rng.normal(0, ruido, (sims, n)) if ruido else np.tile(de, (sims, 1))
    P = np.tile(pts, (sims, 1)); V = np.tile(vit, (sims, 1))
    S = np.tile(sal, (sims, 1)); G = np.tile(gp, (sims, 1))
    linhas = np.arange(sims)
    for j in restantes:
        m, v = ix[j.mandante], ix[j.visitante]
        h = 0.0 if j.neutro else forcas.mando
        gm = rng.poisson(np.exp(forcas.mu + h + at[:, m] - de[:, v]))
        gv = rng.poisson(np.exp(forcas.mu + at[:, v] - de[:, m]))
        P[:, m] += np.where(gm > gv, 3, np.where(gm == gv, 1, 0))
        P[:, v] += np.where(gv > gm, 3, np.where(gm == gv, 1, 0))
        V[:, m] += gm > gv; V[:, v] += gv > gm
        S[:, m] += gm - gv; S[:, v] += gv - gm
        G[:, m] += gm; G[:, v] += gv
    chave = P * 1e9 + V * 1e6 + (S + 500) * 1e3 + G + rng.random((sims, n)) * 1e-3
    pos = np.empty_like(chave, dtype=int)
    pos[linhas[:, None], np.argsort(-chave, axis=1)] = np.arange(1, n + 1)
    out = {}
    for t, i in ix.items():
        out[t] = {f: float(np.mean((pos[:, i] >= a) & (pos[:, i] <= b))) for f, (a, b) in FAIXAS.items()}
        out[t]["pontos"] = float(P[:, i].mean())
        out[t]["p10"], out[t]["p90"] = (float(x) for x in np.percentile(P[:, i], [10, 90]))
    return out


def posicoes_finais(jt):
    pts, vit, sal, gp = (defaultdict(int) for _ in range(4))
    for j in jt:
        r = resultado(j)
        pts[j.mandante] += (3, 1, 0)[r]; pts[j.visitante] += (0, 1, 3)[r]
        vit[j.mandante] += r == 0; vit[j.visitante] += r == 2
        sal[j.mandante] += j.gols_m - j.gols_v; sal[j.visitante] += j.gols_v - j.gols_m
        gp[j.mandante] += j.gols_m; gp[j.visitante] += j.gols_v
    ordem = sorted(pts, key=lambda t: (pts[t], vit[t], sal[t], gp[t]), reverse=True)
    return {t: i + 1 for i, t in enumerate(ordem)}, pts


def coletar(todos, temporadas, sims, ruido, seed=1, fator=FATOR_PROMOVIDOS):
    rng = np.random.default_rng(seed)
    registros = []   # (temporada, marco, time, faixa, prob, aconteceu)
    pontos = []      # (temporada, marco, time, esperado, p10, p90, real)
    for temp in temporadas:
        jt = [j for j in todos if j.temporada == temp]
        hist = [j for j in todos if j.temporada < temp]
        pesos = ajustar_pesos_chutes(hist)
        base = Base(todos, CFG, pesos)
        previo = previo_temporada(todos, temp, CFG, pesos, base, fator)
        final, pts_final = posicoes_finais(jt)
        datas = sorted({j.data for j in jt})
        for k in MARCOS:
            # primeira data em que a média de jogos por time chega a k
            corte = next(d for d in datas if sum(j.data < d for j in jt) * 2 / 20 >= k)
            jogados = [j for j in jt if j.data < corte]
            restantes = [j for j in jt if j.data >= corte]
            f = ajustar(todos, corte, CFG, pesos, previo, base)
            res = simular(jogados, restantes, f, sims, ruido, rng)
            for t, r in res.items():
                for fx, (a, b) in FAIXAS.items():
                    registros.append((temp, k, t, fx, r[fx], a <= final[t] <= b))
                pontos.append((temp, k, t, r["pontos"], r["p10"], r["p90"], pts_final[t]))
    return registros, pontos


def resumo(registros, pontos):
    out = {}
    for fx in FAIXAS:
        rs = [(p, o) for (_, _, _, f, p, o) in registros if f == fx]
        p = np.array([r[0] for r in rs]); o = np.array([r[1] for r in rs], float)
        eps = 1e-4
        out[fx] = {
            "brier": float(np.mean((p - o) ** 2)),
            "brier_base": float(np.mean((o.mean() - o) ** 2)),   # sem informação: taxa média
            "ll": float(-np.mean(o * np.log(np.clip(p, eps, 1)) + (1 - o) * np.log(np.clip(1 - p, eps, 1)))),
            "n": len(rs), "eventos": int(o.sum()),
        }
    cob = np.mean([p10 <= real <= p90 for (_, _, _, _, p10, p90, real) in pontos])
    out["faixa_80_cobertura"] = float(cob)
    return out


def tabela_calibracao(registros, faixa, cortes=(0, .05, .2, .4, .6, .8, .95, 1.0001)):
    rs = [(p, o) for (_, _, _, f, p, o) in registros if f == faixa]
    linhas = []
    for a, b in zip(cortes[:-1], cortes[1:]):
        sel = [(p, o) for p, o in rs if a <= p < b]
        if sel:
            linhas.append((a, b, len(sel), np.mean([p for p, _ in sel]), np.mean([o for _, o in sel])))
    return linhas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("raiz")
    ap.add_argument("--de", type=int, default=2021)
    ap.add_argument("--ate", type=int, default=2025)
    ap.add_argument("--sims", type=int, default=10000)
    ap.add_argument("--ruidos", type=float, nargs="+", default=[0.15])
    ap.add_argument("--validacao", action="store_true", help="usa 2017–2020")
    a = ap.parse_args()
    todos = ler(a.raiz)
    temps = range(2017, 2021) if a.validacao else range(a.de, a.ate + 1)
    for ruido in a.ruidos:
        reg, pts = coletar(todos, temps, a.sims, ruido)
        r = resumo(reg, pts)
        print(f"\n== ruído {ruido} — temporadas {temps.start}–{temps.stop - 1}")
        for fx in FAIXAS:
            x = r[fx]
            print(f"  {fx:6s} Brier {x['brier']:.4f} (sem informação {x['brier_base']:.4f})  "
                  f"log-loss {x['ll']:.4f}  n={x['n']} eventos={x['eventos']}")
        print(f"  faixa de 80% dos pontos finais contém o real em {r['faixa_80_cobertura']:.0%} dos casos")
        for fx in ("titulo", "z4"):
            print(f"  calibração {fx}: faixa de prob. | n | prob. média | frequência real")
            for a_, b_, n, pm, fr in tabela_calibracao(reg, fx):
                print(f"    {a_:.2f}–{min(b_, 1):.2f} | {n:4d} | {pm:.3f} | {fr:.3f}")


if __name__ == "__main__":
    main()
