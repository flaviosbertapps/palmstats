"""Backtest do modelo com xG do FotMob contra o modelo só com gols (o de produção).

O xG da liga é completo só a partir de 2023 (parcial em 2020–2022). Parâmetros
escolhidos em 2024; resultado medido em 2025–2026, fora da escolha.

Uso:  python analise/backtest_xg.py dados/brutos
"""
import itertools
import sys
from concurrent.futures import ProcessPoolExecutor

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from backtest import MARCOS, rodar  # noqa: E402
from liga import anexar_xg, ler  # noqa: E402
from modelo import Config  # noqa: E402

PRODUCAO = Config(meia_vida=365, peso_chutes=0.0, ridge=4.0)


def _rodar(args):
    todos, temps, cfg = args
    return cfg, rodar(todos, temps, cfg)


def main():
    raiz = sys.argv[1]
    todos = ler(raiz)
    casados, sem_par = anexar_xg(todos, raiz)
    print(f"xG anexado a {casados} jogos ({sem_par} jogos do FotMob sem par na ESPN)")
    for t in range(2020, 2027):
        js = [j for j in todos if j.temporada == t]
        print(f"  {t}: {sum(j.xg_m is not None for j in js)}/{len(js)} com xG")

    grade = [Config(mv, pc, rg, indicador="xg")
             for mv, pc, rg in itertools.product((180, 365), (0.3, 0.5, 0.7, 1.0), (1.0, 4.0, 10.0))]
    with ProcessPoolExecutor() as ex:
        res = list(ex.map(_rodar, [(todos, [2024], c) for c in grade + [PRODUCAO]]))
    base = res[-1][1][0]["rps"]
    print(f"\nEscolha em 2024 (RPS; só gols = {base:.4f}):")
    res = sorted(res[:-1], key=lambda r: r[1][0]["rps"])
    for cfg, (m, _, _) in res[:5]:
        print(f"  {m['rps']:.4f}  {cfg}")
    melhor = res[0][0]

    print("\nTeste 2025–2026:")
    for nome, cfg in (("só gols (produção)", PRODUCAO), ("com xG (melhor em 2024)", melhor),
                      ("com xG 50/50, meia-vida 365, ridge 4", Config(365, 0.5, 4.0, indicador="xg"))):
        m, e, n = rodar(todos, [2025, 2026], cfg)
        print(f"  {nome:38s} RPS {m['rps']:.5f}  log-loss {m['ll']:.5f}  n={n}  "
              + "  ".join(f"erro pts após {k}: {e[k]['modelo']:.2f}" for k in MARCOS))


if __name__ == "__main__":
    main()
