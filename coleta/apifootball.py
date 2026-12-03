"""Coletor API-Football: jogos e estatísticas (xG) do Brasileirão inteiro.

Grava direto em `liga_jogos` (Supabase). Respeita a cota diária do plano:
consulta /status, gasta até a cota menos uma margem e para; a próxima
execução continua de onde parou (jogos com `estatisticas_em` NULL).

Uso:  DATABASE_URL=... API_FOOTBALL_KEY=... python coleta/apifootball.py --temporadas 2022 2023 2024

Plano Free: só temporadas 2022–2024, 100 requisições/dia, ~10/minuto.
"""
import argparse
import os
import sys
import time

import psycopg
import requests
from psycopg.types.json import Jsonb

BASE = "https://v3.football.api-sports.io"
BRASILEIRAO = 71
PAUSA = 6.5   # ~9 requisições/minuto
MARGEM = 3


class Api:
    def __init__(self, chave):
        self.s = requests.Session()
        self.s.headers["x-apisports-key"] = chave
        self.gastas = 0

    def get(self, caminho, **params):
        for tentativa in range(3):
            r = self.s.get(f"{BASE}/{caminho}", params=params, timeout=30)
            self.gastas += 1
            time.sleep(PAUSA)
            if r.status_code == 200:
                d = r.json()
                erros = d.get("errors")
                if erros and "rateLimit" in str(erros):
                    time.sleep(60)
                    continue
                if erros:
                    raise RuntimeError(f"{caminho} {params}: {erros}")
                return d
            time.sleep(10 * (tentativa + 1))
        raise RuntimeError(f"{r.status_code} em {caminho} {params}")


def num(v):
    if v in (None, ""):
        return None
    try:
        return float(str(v).rstrip("%"))
    except ValueError:
        return None


def estat(times, i, tipo):
    for s in times[i]["statistics"]:
        if s["type"] == tipo:
            return num(s["value"])
    return None


def inteiro(v):
    return None if v is None else int(v)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--temporadas", nargs="+", type=int, required=True)
    ap.add_argument("--max", type=int, help="teto de requisições nesta execução (testes)")
    a = ap.parse_args()
    chave, url = os.environ.get("API_FOOTBALL_KEY"), os.environ.get("DATABASE_URL")
    if not chave or not url:
        sys.exit("Defina API_FOOTBALL_KEY e DATABASE_URL")
    api = Api(chave)
    st = api.get("status")["response"]["requests"]
    cota = st["limit_day"] - st["current"] - MARGEM
    if a.max is not None:
        cota = min(cota, a.max)
    print(f"Cota: {st['current']}/{st['limit_day']} usadas; vou gastar até {cota}")

    with psycopg.connect(url) as db:
        for temp in a.temporadas:
            tem = db.execute("select count(*) from liga_jogos where fonte='api-football' "
                             "and competicao='brasileirao' and temporada=%s", (temp,)).fetchone()[0]
            if tem or api.gastas >= cota:
                continue
            jogos = api.get("fixtures", league=BRASILEIRAO, season=temp)["response"]
            with db.cursor() as c:
                for j in jogos:
                    f, t, g = j["fixture"], j["teams"], j["goals"]
                    c.execute("""
                      insert into liga_jogos (fonte, fonte_id, competicao, temporada, rodada, data, status,
                        mandante, visitante, mandante_fonte_id, visitante_fonte_id, gols_mandante, gols_visitante)
                      values ('api-football', %s, 'brasileirao', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                      on conflict (fonte, fonte_id) do update set status = excluded.status,
                        data = excluded.data, gols_mandante = excluded.gols_mandante,
                        gols_visitante = excluded.gols_visitante""",
                      (f["id"], temp, j["league"]["round"], f["date"], f["status"]["short"],
                       t["home"]["name"], t["away"]["name"], t["home"]["id"], t["away"]["id"],
                       g["home"], g["away"]))
            db.commit()
            print(f"{temp}: {len(jogos)} jogos cadastrados")

        pend = db.execute("""
          select fonte_id, mandante_fonte_id from liga_jogos
          where fonte='api-football' and competicao='brasileirao' and temporada = any(%s)
            and status in ('FT','AET','PEN') and estatisticas_em is null
          order by data""", (a.temporadas,)).fetchall()
        feitos = 0
        for fid, mand in pend:
            if api.gastas >= cota:
                break
            times = api.get("fixtures/statistics", fixture=fid)["response"]
            if len(times) == 2 and times[1]["team"]["id"] == mand:
                times = times[::-1]
            ok = len(times) == 2
            g = (lambda i, k: estat(times, i, k)) if ok else (lambda i, k: None)
            db.execute("""
              update liga_jogos set xg_mandante=%s, xg_visitante=%s,
                chutes_mandante=%s, chutes_visitante=%s, chutes_gol_mandante=%s, chutes_gol_visitante=%s,
                chutes_area_mandante=%s, chutes_area_visitante=%s, posse_mandante=%s,
                estatisticas=%s, estatisticas_em=now()
              where fonte='api-football' and fonte_id=%s""",
              (g(0, "expected_goals"), g(1, "expected_goals"),
               inteiro(g(0, "Total Shots")), inteiro(g(1, "Total Shots")),
               inteiro(g(0, "Shots on Goal")), inteiro(g(1, "Shots on Goal")),
               inteiro(g(0, "Shots insidebox")), inteiro(g(1, "Shots insidebox")),
               g(0, "Ball Possession"), Jsonb(times), fid))
            db.commit()
            feitos += 1

        resta = db.execute("""
          select temporada, count(*) filter (where estatisticas_em is null),
                 count(*) filter (where estatisticas_em is not null and xg_mandante is null)
          from liga_jogos where fonte='api-football' and temporada = any(%s)
          group by 1 order by 1""", (a.temporadas,)).fetchall()
    print(f"Estatísticas coletadas nesta execução: {feitos}; requisições: {api.gastas}")
    for temp, falta, sem_xg in resta:
        print(f"  {temp}: faltam {falta}; sem xG na fonte: {sem_xg}")


if __name__ == "__main__":
    main()
