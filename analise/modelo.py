"""Modelo de forças (ataque/defesa) por time e probabilidades de resultado.

Indicador de chutes ("xG de chutes"): gols esperados de um time num jogo a
partir de chutes no gol (sem pênalti), chutes para fora/bloqueados e pênaltis
cobrados. Os pesos saem de regressão dos gols nesses chutes, só com jogos
anteriores ao período previsto.

Forças: regressão de Poisson ponderada, ajustando todos os times juntos:
    λ(i contra j) = exp(μ + mando + ataque_i − defesa_j)
com alvo = mistura de gols reais e indicador de chutes, peso decaindo com a
idade do jogo e penalidade (ridge) puxando cada time para um valor prévio
(0 para quem estava na Série A; média dos rebaixados para promovidos).
"""
from dataclasses import dataclass

import math

import numpy as np
from scipy.optimize import minimize

GOLS_MAX = 10
_FAT = np.array([math.factorial(k) for k in range(GOLS_MAX + 1)], float)
_K = np.arange(GOLS_MAX + 1)


def _pmf(lam):
    return np.exp(-lam) * lam ** _K / _FAT


def matriz_chutes(e):
    """Variáveis do indicador para um lado: (chutes no gol sem pênalti, demais chutes, pênaltis)."""
    pen = e.get("penaltyKickShots") or 0.0
    no_gol = max(e["shotsOnTarget"] - pen, 0.0)
    fora = max(e["totalShots"] - e["shotsOnTarget"], 0.0)
    return no_gol, fora, pen


def ajustar_pesos_chutes(jogos):
    """Pesos (por chute no gol, por chute fora, por pênalti) via mínimos quadrados não negativos."""
    from scipy.optimize import nnls
    X, y = [], []
    for j in jogos:
        if j.est_m is None:
            continue
        X.append(matriz_chutes(j.est_m)); y.append(j.gols_m)
        X.append(matriz_chutes(j.est_v)); y.append(j.gols_v)
    if len(y) < 200:
        return np.array([0.30, 0.03, 0.76])
    return nnls(np.array(X), np.array(y, float))[0]


@dataclass
class Config:
    meia_vida: float = 180.0     # dias
    peso_chutes: float = 0.5     # 0 = só gols; 1 = só indicador de chutes
    ridge: float = 2.0
    inflar_empate: float = 0.0   # multiplica a diagonal por (1 + x) e renormaliza
    indicador: str = "chutes"     # "chutes" (ESPN) ou "xg" (FotMob) no lugar de peso_chutes


class Forcas:
    def __init__(self, times, ataque, defesa, mu, mando):
        self.idx = {t: i for i, t in enumerate(times)}
        self.ataque, self.defesa, self.mu, self.mando = ataque, defesa, mu, mando

    def get(self, t):
        i = self.idx.get(t)
        return (0.0, 0.0) if i is None else (self.ataque[i], self.defesa[i])

    def lambdas(self, m, v, neutro=False):
        am, dm = self.get(m)
        av, dv = self.get(v)
        h = 0.0 if neutro else self.mando
        return np.exp(self.mu + h + am - dv), np.exp(self.mu + av - dm)


class Base:
    """Jogos em arrays (uma linha por time por jogo), montados uma vez por configuração."""
    def __init__(self, jogos, cfg, pesos_chutes):
        self.times = sorted({j.mandante for j in jogos} | {j.visitante for j in jogos})
        self.idx = {t: i for i, t in enumerate(self.times)}
        a, d, y, h, t = [], [], [], [], []
        for j in jogos:
            for at, de, g, e, xg, casa in ((j.mandante, j.visitante, j.gols_m, j.est_m, j.xg_m, not j.neutro),
                                           (j.visitante, j.mandante, j.gols_v, j.est_v, j.xg_v, False)):
                if cfg.indicador == "xg":
                    alvo = g if xg is None else cfg.peso_chutes * xg + (1 - cfg.peso_chutes) * g
                elif e is None:
                    alvo = g
                else:
                    alvo = cfg.peso_chutes * float(np.dot(matriz_chutes(e), pesos_chutes)) + (1 - cfg.peso_chutes) * g
                a.append(self.idx[at]); d.append(self.idx[de]); y.append(alvo); h.append(casa)
                t.append(j.data.timestamp() / 86400)
        self.a, self.d, self.y = np.array(a), np.array(d), np.array(y)
        self.h, self.t = np.array(h, float), np.array(t)


def ajustar(jogos, ate, cfg, pesos_chutes, previo=None, base=None):
    """Ajusta forças com os jogos anteriores à data `ate`."""
    previo = previo or {}
    base = base or Base(jogos, cfg, pesos_chutes)
    idade = ate.timestamp() / 86400 - base.t
    sel = (idade > 0) & (idade < cfg.meia_vida * 10)
    atk_i, def_i, alvo, casa = base.a[sel], base.d[sel], base.y[sel], base.h[sel]
    peso = 0.5 ** (idade[sel] / cfg.meia_vida)
    times = base.times
    n = len(times)
    pa = np.array([previo.get(t, (0.0, 0.0))[0] for t in times])
    pd = np.array([previo.get(t, (0.0, 0.0))[1] for t in times])

    def f(x):
        at, de, mu, h = x[:n], x[n:2 * n], x[2 * n], x[2 * n + 1]
        eta = mu + h * casa + at[atk_i] - de[def_i]
        lam = np.exp(eta)
        perda = np.sum(peso * (lam - alvo * eta)) + cfg.ridge * (np.sum((at - pa) ** 2) + np.sum((de - pd) ** 2))
        r = peso * (lam - alvo)
        g = np.zeros_like(x)
        g[:n] = np.bincount(atk_i, r, n) + 2 * cfg.ridge * (at - pa)
        g[n:2 * n] = -np.bincount(def_i, r, n) + 2 * cfg.ridge * (de - pd)
        g[2 * n] = r.sum()
        g[2 * n + 1] = (r * casa).sum()
        return perda, g

    x0 = np.concatenate([pa, pd, [0.1, 0.25]])
    x = minimize(f, x0, jac=True, method="L-BFGS-B").x
    return Forcas(times, x[:n], x[n:2 * n], x[2 * n], x[2 * n + 1])


def probabilidades(lm, lv, inflar_empate=0.0):
    """P(vitória mandante), P(empate), P(vitória visitante) e a matriz de placares."""
    M = np.outer(_pmf(lm), _pmf(lv))
    if inflar_empate:
        M[np.diag_indices_from(M)] *= 1 + inflar_empate
    M /= M.sum()
    return np.array([np.tril(M, -1).sum(), np.trace(M), np.triu(M, 1).sum()]), M
