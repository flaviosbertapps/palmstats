"""Lê os brutos da ESPN (coleta/espn_liga.py) e devolve os jogos do Brasileirão.

Estatística zerada para os dois times (chutes e posse = 0) é tratada como
ausente (NULL ≠ 0).
"""
import json
import pathlib
from dataclasses import dataclass
from datetime import datetime

CAMPOS = ("totalShots", "shotsOnTarget", "penaltyKickShots", "penaltyKickGoals",
          "redCards", "possessionPct")


@dataclass
class Jogo:
    id: str
    temporada: int
    data: datetime
    neutro: bool
    mandante: str
    visitante: str
    nome_m: str
    nome_v: str
    gols_m: int
    gols_v: int
    est_m: dict | None   # None = sem estatística na fonte
    est_v: dict | None


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def ler(raiz, de=2015, ate=2100):
    jogos = []
    for pasta in sorted(pathlib.Path(raiz, "espn_liga").iterdir()):
        temp = int(pasta.name)
        if not de - 1 <= temp <= ate + 1:
            continue
        for f in (pasta / "jogos").glob("*.json"):
            d = json.loads(f.read_text())
            c = d["header"]["competitions"][0]
            if c.get("status", {}).get("type", {}).get("name") not in ("STATUS_FULL_TIME", "STATUS_FINAL_AET", "STATUS_FINAL_PEN"):
                continue
            # temporada do próprio jogo: 2020 foi de ago/2020 a fev/2021
            temp_jogo = int(d["header"].get("season", {}).get("year") or temp)
            lado = {x["homeAway"]: x for x in c["competitors"]}
            est = {}
            for t in d.get("boxscore", {}).get("teams", []):
                v = {s["name"]: _num(s.get("displayValue")) for s in t.get("statistics", [])}
                est[t["team"]["id"]] = {k: v.get(k) for k in CAMPOS}
            m, a = lado["home"], lado["away"]
            em, ea = est.get(m["team"]["id"]), est.get(a["team"]["id"])
            vazio = lambda e: e is None or e["totalShots"] is None or e["shotsOnTarget"] is None
            if vazio(em) or vazio(ea) or (em["totalShots"] == 0 and ea["totalShots"] == 0):
                em = ea = None
            jogos.append(Jogo(
                id=f.stem, temporada=temp_jogo,
                data=datetime.fromisoformat(c["date"].replace("Z", "+00:00")),
                neutro=bool(c.get("neutralSite")),
                mandante=m["team"]["id"], visitante=a["team"]["id"],
                nome_m=m["team"]["displayName"], nome_v=a["team"]["displayName"],
                gols_m=int(m["score"]), gols_v=int(a["score"]), est_m=em, est_v=ea))
    jogos = [j for j in {j.id: j for j in jogos}.values() if de <= j.temporada <= ate]
    jogos.sort(key=lambda j: (j.data, j.id))
    return jogos


if __name__ == "__main__":
    import sys
    from collections import Counter
    js = ler(sys.argv[1])
    tot, sem = Counter(j.temporada for j in js), Counter(j.temporada for j in js if j.est_m is None)
    for t in sorted(tot):
        print(t, tot[t], "jogos;", sem[t], "sem estatística")
