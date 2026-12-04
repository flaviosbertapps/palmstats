"""Projeção diária do Brasileirão: lê `liga_jogos`, simula o restante da temporada
e grava `liga_projecoes`.

Usa o modelo validado em docs/brasileirao-2027.md: alvo = 70% xG do FotMob +
30% gols (só gols quando o jogo não tem xG), meia-vida 180 dias, ridge 1, ruído
0,10 nas forças, promovidos em 25% da força dos rebaixados.

Uso:
  DATABASE_URL=... python analise/projetar.py                  # temporada mais recente, data-base de hoje
  DATABASE_URL=... python analise/projetar.py --historico      # uma data-base por dia de jogo da temporada
  DATABASE_URL=... python analise/projetar.py --temporada 2026 --historico
"""
import argparse
import os
import sys
from datetime import datetime, time, timedelta, timezone

import numpy as np
import psycopg

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from backtest import tabela  # noqa: E402
from liga import Jogo  # noqa: E402
from modelo import Base, ajustar  # noqa: E402
from modelo import Config  # noqa: E402
from simulacao import FATOR_PROMOVIDOS, simular  # noqa: E402

CFG = Config(meia_vida=180, peso_chutes=0.7, ridge=1.0, indicador="xg")

BRT = timezone(timedelta(hours=-3))
FINAIS = ("STATUS_FULL_TIME", "STATUS_FINAL_AET", "STATUS_FINAL_PEN")
SIMS = 10000
RUIDO = 0.10


def ler(conn):
    finais, pendentes = [], []
    for r in conn.execute("""
        select fonte_id, temporada, data, neutro, mandante_fonte_id, visitante_fonte_id,
               mandante, visitante, gols_mandante, gols_visitante, status, xg_mandante, xg_visitante
        from liga_jogos where competicao = 'brasileirao' order by data, fonte_id"""):
        j = Jogo(id=str(r[0]), temporada=r[1], data=r[2], neutro=r[3],
                 mandante=str(r[4]), visitante=str(r[5]), nome_m=r[6], nome_v=r[7],
                 gols_m=r[8], gols_v=r[9], est_m=None, est_v=None,
                 xg_m=float(r[11]) if r[11] is not None else None,
                 xg_v=float(r[12]) if r[12] is not None else None)
        (finais if r[10] in FINAIS else pendentes).append(j)
    # Adiado que já foi remarcado aparece de novo com outro id: o confronto
    # (mandante, visitante) já encerrado na temporada não fica pendente.
    feitos = {(j.temporada, j.mandante, j.visitante) for j in finais}
    pendentes = [j for j in pendentes if (j.temporada, j.mandante, j.visitante) not in feitos]
    return finais, pendentes


def previo(finais, temp, inicio, base):
    ant = [j for j in finais if j.temporada == temp - 1]
    if not ant:
        return {}
    pts, _ = tabela(ant)
    rebaixados = sorted(pts, key=pts.get)[:4]
    f = ajustar(finais, inicio, CFG, None, base=base)
    media = tuple(FATOR_PROMOVIDOS * np.mean([f.get(t)[k] for t in rebaixados]) for k in (0, 1))
    return media, {j.mandante for j in ant} | {j.visitante for j in ant}


def projetar(finais, pendentes, temp, data_base, base, rng):
    """Projeção com os jogos da temporada até o fim de `data_base` (horário de Brasília)."""
    corte = datetime.combine(data_base + timedelta(days=1), time(0), BRT)
    da_temp = [j for j in finais + pendentes if j.temporada == temp]
    inicio = min(j.data for j in da_temp)
    times = {j.mandante for j in da_temp} | {j.visitante for j in da_temp}
    pv = previo(finais, temp, inicio, base)
    previos = {t: pv[0] for t in times - pv[1]} if pv else {}
    jogados = [j for j in finais if j.temporada == temp and j.data < corte]
    ids = {j.id for j in jogados}
    restantes = [j for j in da_temp if j.id not in ids]   # a simulação só usa times e mando
    f = ajustar(finais, corte, CFG, None, previos, base)
    res = simular(jogados, restantes, f, SIMS, RUIDO, rng)
    pts, jg = tabela(jogados)
    vit, sal, gp = {}, {}, {}
    for j in jogados:
        for t, a, b in ((j.mandante, j.gols_m, j.gols_v), (j.visitante, j.gols_v, j.gols_m)):
            vit[t] = vit.get(t, 0) + (a > b); sal[t] = sal.get(t, 0) + a - b; gp[t] = gp.get(t, 0) + a
    nomes = {}
    for j in da_temp:
        nomes[j.mandante], nomes[j.visitante] = j.nome_m, j.nome_v
    out = []
    for t, r in res.items():
        at, de = f.get(t)
        out.append({"time_fonte_id": int(t), "time": nomes[t], "jogos": jg.get(t, 0), "pontos": pts.get(t, 0),
                    "vitorias": vit.get(t, 0), "saldo": sal.get(t, 0), "gols_pro": gp.get(t, 0),
                    "pontos_esperados": r["pontos"], "pontos_p10": r["p10"], "pontos_p90": r["p90"],
                    "p_titulo": r["titulo"], "p_g4": r["g4"], "p_g6": r["g6"], "p_z4": r["z4"],
                    "ataque": float(at), "defesa": float(de)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--temporada", type=int)
    ap.add_argument("--historico", action="store_true")
    a = ap.parse_args()
    if "DATABASE_URL" not in os.environ:
        sys.exit(__doc__)
    rng = np.random.default_rng(2027)
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        finais, pendentes = ler(conn)
        if not finais:
            sys.exit("liga_jogos vazia: rode coleta/liga.py antes")
        temp = a.temporada or max(j.temporada for j in finais + pendentes)
        da_temp_finais = [j for j in finais if j.temporada == temp]
        if not da_temp_finais and not any(j.temporada == temp for j in pendentes):
            sys.exit(f"sem jogos de {temp}")
        base = Base(finais, CFG, None)
        hoje = datetime.now(BRT).date()
        if a.historico:
            datas = sorted({j.data.astimezone(BRT).date() for j in da_temp_finais})
        else:
            ultimo = max((j.data.astimezone(BRT).date() for j in da_temp_finais), default=None)
            datas = [min(hoje, ultimo) if ultimo else hoje]
        n = 0
        with conn.pipeline():
            for d in datas:
                for r in projetar(finais, pendentes, temp, d, base, rng):
                    r.update(competicao="brasileirao", temporada=temp, data_base=d)
                    cols = list(r)
                    conn.execute(
                        f"insert into liga_projecoes ({', '.join(cols)}) values ({', '.join(['%s'] * len(cols))}) "
                        "on conflict (competicao, temporada, data_base, time_fonte_id) do update set "
                        + ", ".join(f"{c} = excluded.{c}" for c in cols) + ", calculado_em = now()",
                        [r[c] for c in cols])
                    n += 1
    print(f"projeções: temporada {temp}, {len(datas)} data(s)-base, {n} linhas")


if __name__ == "__main__":
    main()
