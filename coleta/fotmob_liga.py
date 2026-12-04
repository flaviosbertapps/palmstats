"""Coletor FotMob: xG de todos os jogos do Brasileirão (liga 268), por temporada.

Guarda só um resumo por jogo (placar, xG, xGOT, chutes) em
<saida>/fotmob_liga/<ano>/<id>.json; a resposta completa (~200 KB) não é
guardada. Jogo já resumido não é pedido de novo. O xG do FotMob é completo a
partir de 2023; 2020–2022 têm parte dos jogos; antes disso não há.

Uso:  python coleta/fotmob_liga.py --de 2023 --ate 2026 --saida dados/brutos [--max 300] [--pausa 1.5]
"""
import argparse
import datetime as dt
import json
import pathlib
import sys
import time

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from fotmob_assinatura import SITE, Sessao  # noqa: E402

LIGA = 268
UA = "Mozilla/5.0 (palmstats; projeto de torcedor, sem fins comerciais)"
CHAVES = {"expected_goals": "xg", "expected_goals_on_target": "xgot", "total_shots": "chutes",
          "ShotsOnTarget": "chutes_gol"}


def resumo(fixture, content):
    est = {}
    stats = (content.get("stats") or {}).get("Periods", {}).get("All", {}).get("stats", []) if content.get("stats") else []
    for g in stats:
        for s in g.get("stats", []):
            k = CHAVES.get(s.get("key"))
            if k and k not in est and isinstance(s.get("stats"), list) and len(s["stats"]) == 2:
                est[k] = s["stats"]
    num = lambda v: None if v in (None, "") else float(str(v).split()[0])
    st = fixture["status"]
    gm, gv = (int(x) for x in st["scoreStr"].split(" - ")) if st.get("scoreStr") else (None, None)
    out = {"id": fixture["id"], "data": st.get("utcTime"), "rodada": fixture.get("round"),
           "mandante": fixture["home"]["name"], "visitante": fixture["away"]["name"],
           "mandante_id": fixture["home"]["id"], "visitante_id": fixture["away"]["id"],
           "gols_mandante": gm, "gols_visitante": gv}
    for k in CHAVES.values():
        v = est.get(k)
        out[f"{k}_mandante"], out[f"{k}_visitante"] = (num(v[0]), num(v[1])) if v else (None, None)
    return out


def main():
    ap = argparse.ArgumentParser()
    ano = dt.date.today().year
    ap.add_argument("--de", type=int, default=ano)
    ap.add_argument("--ate", type=int, default=ano)
    ap.add_argument("--saida", required=True)
    ap.add_argument("--max", type=int, default=10**9, help="teto de detalhes de jogo por execução")
    ap.add_argument("--pausa", type=float, default=1.5)
    a = ap.parse_args()
    s = Sessao(UA)
    pedidos = 0
    for temp in range(a.de, a.ate + 1):
        raiz = pathlib.Path(a.saida) / "fotmob_liga" / str(temp)
        raiz.mkdir(parents=True, exist_ok=True)
        r = s.get(f"{SITE}/api/data/leagues?id={LIGA}&season={temp}", timeout=30)
        r.raise_for_status()
        jogos = [m for m in r.json()["fixtures"]["allMatches"] if m["status"].get("finished")]
        novos = 0
        for m in jogos:
            dest = raiz / f"{m['id']}.json"
            if dest.exists():
                continue
            if pedidos >= a.max:
                break
            for tentativa in range(4):
                d = s.get(f"{SITE}/api/data/matchDetails?matchId={m['id']}", timeout=30)
                pedidos += 1
                time.sleep(a.pausa)
                if d.status_code == 200:
                    break
                time.sleep(10 * (tentativa + 1))
            else:
                raise RuntimeError(f"{d.status_code} em matchDetails {m['id']}")
            dest.write_text(json.dumps(resumo(m, d.json().get("content") or {}), ensure_ascii=False))
            novos += 1
        com_xg = sum(1 for f in raiz.glob("*.json") if json.loads(f.read_text())["xg_mandante"] is not None)
        print(f"{temp}: {len(jogos)} jogos encerrados, {novos} novos, {com_xg} com xG")
        if pedidos >= a.max:
            print(f"teto de {a.max} pedidos atingido; continua na próxima execução")
            break


if __name__ == "__main__":
    main()
