"""Carrega em `liga_jogos` os jogos do Brasileirão baixados por coleta/espn_liga.py.

Usa o calendário (todos os jogos, inclusive os ainda não disputados) e, para os
encerrados, o resumo da partida (chutes, chutes no gol, posse). Estatística
zerada para os dois times fica NULL (NULL ≠ 0). Idempotente.

Uso:  DATABASE_URL=... python coleta/liga.py dados/brutos
"""
import json
import os
import pathlib
import sys
from datetime import datetime

import psycopg
from psycopg.types.json import Jsonb

ENCERRADOS = ("STATUS_FULL_TIME", "STATUS_FINAL_AET", "STATUS_FINAL_PEN")


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def estatisticas(resumo):
    est = {}
    for t in (resumo or {}).get("boxscore", {}).get("teams", []):
        v = {s["name"]: _num(s.get("displayValue")) for s in t.get("statistics", [])}
        est[t["team"]["id"]] = v
    return est


def linhas(raiz):
    for pasta in sorted(pathlib.Path(raiz, "espn_liga").iterdir()):
        cal = pasta / "calendario.json"
        if not cal.exists():
            continue
        for ev in json.loads(cal.read_text()).get("events", []):
            c = ev["competitions"][0]
            lado = {x["homeAway"]: x for x in c["competitors"]}
            m, v = lado["home"], lado["away"]
            status = ev["status"]["type"]["name"]
            final = status in ENCERRADOS
            f = pasta / "jogos" / f"{ev['id']}.json"
            est = estatisticas(json.loads(f.read_text())) if final and f.exists() else {}
            em, evv = est.get(m["team"]["id"], {}), est.get(v["team"]["id"], {})
            tem = bool(em.get("totalShots") or evv.get("totalShots"))
            g = lambda e, k: (int(e[k]) if e.get(k) is not None else None) if tem else None
            yield {
                "fonte": "espn", "fonte_id": int(ev["id"]), "competicao": "brasileirao",
                "temporada": int(ev.get("season", {}).get("year") or pasta.name),
                "rodada": None,
                "data": datetime.fromisoformat(ev["date"].replace("Z", "+00:00")),
                "status": status, "neutro": bool(c.get("neutralSite")),
                "mandante": m["team"]["displayName"], "visitante": v["team"]["displayName"],
                "mandante_fonte_id": int(m["team"]["id"]), "visitante_fonte_id": int(v["team"]["id"]),
                "gols_mandante": int(m["score"]) if final else None,
                "gols_visitante": int(v["score"]) if final else None,
                "chutes_mandante": g(em, "totalShots"), "chutes_visitante": g(evv, "totalShots"),
                "chutes_gol_mandante": g(em, "shotsOnTarget"), "chutes_gol_visitante": g(evv, "shotsOnTarget"),
                "posse_mandante": em.get("possessionPct") if tem else None,
                "estatisticas": Jsonb({"mandante": em, "visitante": evv}) if tem else None,
                "estatisticas_em": datetime.now().astimezone() if tem else None,
            }


def anexar_xg(rows, raiz):
    """xG do FotMob (coleta/fotmob_liga.py) casado com os jogos da ESPN; ver analise/liga.anexar_xg."""
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "analise"))
    from liga import Jogo, anexar_xg as casar
    jogos = {r["fonte_id"]: Jogo(id=str(r["fonte_id"]), temporada=r["temporada"], data=r["data"], neutro=r["neutro"],
                                 mandante=str(r["mandante_fonte_id"]), visitante=str(r["visitante_fonte_id"]),
                                 nome_m=r["mandante"], nome_v=r["visitante"], gols_m=r["gols_mandante"],
                                 gols_v=r["gols_visitante"], est_m=None, est_v=None)
             for r in rows if r["gols_mandante"] is not None}
    casados, sem_par = casar(list(jogos.values()), raiz)
    for r in rows:
        j = jogos.get(r["fonte_id"])
        r["xg_mandante"], r["xg_visitante"] = (j.xg_m, j.xg_v) if j else (None, None)
    return casados, sem_par


def main():
    if len(sys.argv) != 2 or "DATABASE_URL" not in os.environ:
        sys.exit(__doc__)
    n = 0
    rows = list(linhas(sys.argv[1]))
    casados, sem_par = anexar_xg(rows, sys.argv[1])
    print(f"liga: xG do FotMob em {casados} jogos ({sem_par} do FotMob sem par na ESPN)")
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn, conn.pipeline():
        for r in rows:
            cols = list(r)
            conn.execute(
                f"insert into liga_jogos ({', '.join(cols)}) values ({', '.join(['%s'] * len(cols))}) "
                "on conflict (fonte, fonte_id) do update set "
                + ", ".join(f"{c} = excluded.{c}" for c in cols if c not in ("fonte", "fonte_id")),
                [r[c] for c in cols])
            n += 1
    print(f"liga: {n} jogos gravados")


if __name__ == "__main__":
    main()
