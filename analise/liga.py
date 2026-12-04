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
    xg_m: float | None = None   # xG do FotMob (anexar_xg); None = sem xG
    xg_v: float | None = None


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


def anexar_xg(jogos, raiz):
    """Copia o xG do FotMob (coleta/fotmob_liga.py) para os jogos da ESPN.

    A correspondência entre ids de time das duas fontes é aprendida por voto
    nos jogos de mesma data (±1 dia) e mesmo placar; depois cada jogo é casado
    pelo par de times e pela data (±3 dias, por causa de remarcações).
    Devolve (casados, jogos do FotMob sem par).
    """
    from collections import Counter, defaultdict
    from datetime import timedelta
    pasta = pathlib.Path(raiz, "fotmob_liga")
    if not pasta.exists():
        return 0, 0
    fm = []
    for f in pasta.glob("*/*.json"):
        r = json.loads(f.read_text())
        r["dt"] = datetime.fromisoformat(r["data"].replace("Z", "+00:00"))
        r["temporada"] = int(f.parent.name)
        fm.append(r)
    por_temp = defaultdict(list)
    for j in jogos:
        por_temp[j.temporada].append(j)
    votos = Counter()
    for r in fm:
        for j in por_temp[r["temporada"]]:
            if abs(j.data - r["dt"]) <= timedelta(days=1) and (j.gols_m, j.gols_v) == (r["gols_mandante"], r["gols_visitante"]):
                votos[(j.mandante, r["mandante_id"])] += 1
                votos[(j.visitante, r["visitante_id"])] += 1
    mapa = {}
    for (espn, fmid), n in votos.most_common():
        if fmid not in mapa and espn not in mapa.values() and n >= 3:
            mapa[fmid] = espn
    idx = defaultdict(list)
    for j in jogos:
        idx[(j.temporada, j.mandante, j.visitante)].append(j)
    casados = sem_par = 0
    for r in fm:
        cands = [j for j in idx.get((r["temporada"], mapa.get(r["mandante_id"]), mapa.get(r["visitante_id"])), [])
                 if abs(j.data - r["dt"]) <= timedelta(days=3)]
        if len(cands) != 1:
            sem_par += 1
            continue
        j = cands[0]
        if r["xg_mandante"] is not None and r["xg_visitante"] is not None:
            j.xg_m, j.xg_v = r["xg_mandante"], r["xg_visitante"]
            casados += 1
    return casados, sem_par


if __name__ == "__main__":
    import sys
    from collections import Counter
    js = ler(sys.argv[1])
    tot, sem = Counter(j.temporada for j in js), Counter(j.temporada for j in js if j.est_m is None)
    for t in sorted(tot):
        print(t, tot[t], "jogos;", sem[t], "sem estatística")
