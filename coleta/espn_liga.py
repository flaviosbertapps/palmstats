"""Coletor ESPN: todos os jogos do Brasileirão (liga bra.1), para o modelo de projeção.

Salva o calendário de cada temporada e o resumo de cada jogo encerrado em
<saida>/espn_liga/<ano>/. Resumo já baixado não é baixado de novo.

Uso:  python coleta/espn_liga.py --de 2015 --ate 2025 --saida dados/brutos
"""
import argparse
import datetime as dt
import json
import pathlib
import time
from concurrent.futures import ThreadPoolExecutor

import requests

BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer/bra.1"
UA = "Mozilla/5.0 (palmstats; projeto de torcedor, sem fins comerciais)"
PAUSA = 0.3


def baixar(sess, url, params, destino, forcar=False):
    if destino.exists() and not forcar:
        return json.loads(destino.read_text())
    for tentativa in range(4):
        r = sess.get(url, params=params, timeout=30)
        if r.status_code == 200:
            destino.parent.mkdir(parents=True, exist_ok=True)
            destino.write_text(r.text)
            time.sleep(PAUSA)
            return r.json()
        time.sleep(2 ** (tentativa + 1))
    raise RuntimeError(f"{r.status_code} em {url} {params}")


def main():
    ap = argparse.ArgumentParser()
    ano = dt.date.today().year
    ap.add_argument("--de", type=int, default=ano)
    ap.add_argument("--ate", type=int, default=ano)
    ap.add_argument("--saida", required=True)
    a = ap.parse_args()
    sess = requests.Session()
    sess.headers["User-Agent"] = UA
    for temp in range(a.de, a.ate + 1):
        raiz = pathlib.Path(a.saida) / "espn_liga" / str(temp)
        cal = baixar(sess, f"{BASE}/scoreboard", {"dates": temp, "limit": 1000},
                     raiz / "calendario.json", forcar=True)
        ids = [ev["id"] for ev in cal.get("events", []) if ev["status"]["type"].get("completed")]
        # 4 conexões em paralelo: ~4x mais rápido, ainda gentil com a ESPN.
        with ThreadPoolExecutor(4) as ex:
            list(ex.map(lambda i: baixar(sess, f"{BASE}/summary", {"event": i},
                                         raiz / "jogos" / f"{i}.json"), ids))
        n = len(ids)
        print(f"{temp}: {len(cal.get('events', []))} jogos no calendário, {n} encerrados baixados")


if __name__ == "__main__":
    main()
