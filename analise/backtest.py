"""Backtest do modelo de projeção do Brasileirão, rodada a rodada.

Para cada data de jogo de uma temporada, ajusta as forças só com jogos
anteriores e prevê os jogos daquela data. Mede:
  - RPS e log-loss por jogo (vitória/empate/derrota), contra a frequência
    histórica de resultados e contra o mesmo modelo só com gols;
  - erro médio absoluto dos pontos finais projetados após 5, 10, 19 e 29
    rodadas, contra "pontos por jogo até ali" extrapolado.

Uso:  python analise/backtest.py dados/brutos [--grade] [--de 2017 --ate 2025]
"""
import argparse
import itertools
import sys
from collections import defaultdict

import numpy as np

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from liga import ler  # noqa: E402
from modelo import Base, Config, ajustar, ajustar_pesos_chutes, probabilidades  # noqa: E402

MARCOS = (5, 10, 19, 29)


def resultado(j):
    return 0 if j.gols_m > j.gols_v else 1 if j.gols_m == j.gols_v else 2


def rps(p, o):
    e = np.zeros(3); e[o] = 1
    return 0.5 * ((p[0] - e[0]) ** 2 + (p[0] + p[1] - e[0] - e[1]) ** 2)


def tabela(jogos):
    pts, jg = defaultdict(int), defaultdict(int)
    for j in jogos:
        r = resultado(j)
        pts[j.mandante] += (3, 1, 0)[r]; pts[j.visitante] += (0, 1, 3)[r]
        jg[j.mandante] += 1; jg[j.visitante] += 1
    return pts, jg


def previo_temporada(todos, temp, cfg, pesos, base, fator=1.0):
    """Promovidos começam na média das forças finais dos 4 rebaixados da temporada anterior."""
    ant = [j for j in todos if j.temporada == temp - 1]
    atual = {j.mandante for j in todos if j.temporada == temp}
    if not ant:
        return {}
    pts, _ = tabela(ant)
    rebaixados = sorted(pts, key=pts.get)[:4]
    f = ajustar(todos, min(j.data for j in todos if j.temporada == temp), cfg, pesos, base=base)
    media = tuple(fator * np.mean([f.get(t)[k] for t in rebaixados]) for k in (0, 1))
    promovidos = atual - {j.mandante for j in ant}
    return {t: media for t in promovidos}


def rodar(todos, temporadas, cfg, detalhe=False):
    met = defaultdict(list)
    erros = {k: defaultdict(list) for k in MARCOS}
    for temp in temporadas:
        jt = [j for j in todos if j.temporada == temp]
        if not jt:
            continue
        hist = [j for j in todos if j.temporada < temp]
        pesos = ajustar_pesos_chutes(hist)
        base = Base(todos, cfg, pesos)
        previo = previo_temporada(todos, temp, cfg, pesos, base)
        freq = np.bincount([resultado(j) for j in hist], minlength=3) / len(hist)
        datas = sorted({j.data.date() for j in jt})
        prob = {}
        marcos_feitos = set()
        pts_finais, jg_finais = tabela(jt)
        for d in datas:
            do_dia = [j for j in jt if j.data.date() == d]
            ate = min(j.data for j in do_dia)
            jogados = [j for j in jt if j.data < ate]
            f = ajustar(todos, ate, cfg, pesos, previo, base)
            for j in do_dia:
                p, _ = probabilidades(*f.lambdas(j.mandante, j.visitante, j.neutro), cfg.inflar_empate)
                prob[j.id] = p
                o = resultado(j)
                met["rps"].append(rps(p, o)); met["ll"].append(-np.log(max(p[o], 1e-12)))
                met["rps_freq"].append(rps(freq, o)); met["ll_freq"].append(-np.log(freq[o]))
            # marcos de projeção de pontos: quando a média de jogos por time atinge k
            k_atual = len(jogados) * 2 / 20
            for k in MARCOS:
                if k in marcos_feitos or k_atual < k:
                    continue
                marcos_feitos.add(k)
                pts, jg = tabela(jogados)
                proj = defaultdict(float, pts)
                for j in jt:
                    if j.data >= ate:
                        p, _ = probabilidades(*f.lambdas(j.mandante, j.visitante, j.neutro), cfg.inflar_empate)
                        proj[j.mandante] += 3 * p[0] + p[1]; proj[j.visitante] += 3 * p[2] + p[1]
                for t in pts_finais:
                    ppg = pts[t] / jg[t] if jg[t] else 1.35
                    erros[k]["modelo"].append(abs(proj[t] - pts_finais[t]))
                    erros[k]["ppg"].append(abs(pts[t] + ppg * (jg_finais[t] - jg[t]) - pts_finais[t]))
    if detalhe:
        return met
    return {k: float(np.mean(v)) for k, v in met.items()}, \
        {k: {m: float(np.mean(v)) for m, v in e.items()} for k, e in erros.items()}, len(met["rps"])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("raiz")
    ap.add_argument("--de", type=int, default=2021)
    ap.add_argument("--ate", type=int, default=2025)
    ap.add_argument("--grade", action="store_true", help="busca de parâmetros em 2017–2020")
    a = ap.parse_args()
    todos = ler(a.raiz)

    if a.grade:
        val = range(2017, 2021)
        from concurrent.futures import ProcessPoolExecutor
        cfgs = [Config(*c) for c in itertools.product((90, 180, 365), (0.0, 0.5, 0.8, 1.0), (1.0, 4.0, 10.0), (0.0, 0.1))]
        res = []
        with ProcessPoolExecutor() as ex:
            for cfg, (m, _, n) in zip(cfgs, ex.map(rodar, [todos] * len(cfgs), [val] * len(cfgs), cfgs)):
                res.append((m["rps"], m["ll"], cfg))
                print(f"{cfg}  RPS {m['rps']:.4f}  LL {m['ll']:.4f}", flush=True)
        res.sort(key=lambda r: r[0])
        print("\nMelhores (validação 2017–2020):")
        for r in res[:5]:
            print(f"  RPS {r[0]:.4f} LL {r[1]:.4f} {r[2]}")
        return

    for nome, cfg in (("chutes+gols", Config(180, 0.5, 1.0)), ("só gols", Config(365, 0.0, 4.0))):
        m, e, n = rodar(todos, range(a.de, a.ate + 1), cfg)
        print(f"\n== {nome} {cfg} — {n} jogos, {a.de}–{a.ate}")
        print(f"RPS {m['rps']:.4f} (frequência histórica {m['rps_freq']:.4f})   "
              f"log-loss {m['ll']:.4f} (frequência {m['ll_freq']:.4f})")
        for k in MARCOS:
            print(f"  após {k:2d} rodadas: erro médio dos pontos finais {e[k]['modelo']:.2f} (pontos por jogo: {e[k]['ppg']:.2f})")


if __name__ == "__main__":
    main()
