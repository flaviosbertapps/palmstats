"""Baixa da Wikidata (CC0) os futebolistas candidatos aos atletas da ESPN.

Muitos jogadores do Palmeiras não têm o clube cadastrado na Wikidata, então a
busca é por data de nascimento (±1 dia) entre todos os futebolistas; o
normalizador casa depois pelo nome.

Uso:  python coleta/wikidata.py --saida dados/brutos   (depois de coleta/espn.py)
Grava <saida>/wikidata/jogadores.json

Cache: <saida>/wikidata/por_data.json guarda a resposta de cada data. Só são
consultadas as datas novas e as com mais de VALIDADE dias (para pegar edições
da Wikidata aos poucos); antes, toda execução refazia todas as consultas.
"""
import argparse
import datetime as dt
import json
import pathlib
import time

import requests

VALIDADE = 30  # dias

CONSULTA = """
SELECT ?p ?nomePt ?nomeEn ?nomeCompleto ?nasc ?espn ?pal WHERE {
  VALUES ?nasc { %s }
  ?p wdt:P569 ?nasc; wdt:P106 wd:Q937857.
  OPTIONAL { ?p wdt:P1477 ?nomeCompleto }
  OPTIONAL { ?p wdt:P3681 ?espn }
  OPTIONAL { ?p wdt:P54 ?pal FILTER(?pal = wd:Q80964) }
  OPTIONAL { ?p rdfs:label ?nomePt FILTER(LANG(?nomePt) = "pt") }
  OPTIONAL { ?p rdfs:label ?nomeEn FILTER(LANG(?nomeEn) = "en") }
}"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", default="dados/brutos")
    a = ap.parse_args()
    raiz = pathlib.Path(a.saida)
    datas = set()
    for f in (raiz / "espn/atletas").glob("*.json"):
        n = (json.loads(f.read_text()).get("dateOfBirth") or "")[:10]
        if n:
            d = dt.date.fromisoformat(n)
            datas |= {d + dt.timedelta(days=k) for k in (-1, 0, 1)}
    datas = sorted(datas)
    arq_cache = raiz / "wikidata" / "por_data.json"
    cache = json.loads(arq_cache.read_text()) if arq_cache.exists() else {}
    hoje = dt.date.today()
    vencida = lambda d: (d not in cache
                         or (hoje - dt.date.fromisoformat(cache[d]["em"])).days > VALIDADE)
    faltam = [d for d in datas if vencida(str(d))]
    print(f"{len(datas)} datas; {len(faltam)} a consultar (novas ou com mais de {VALIDADE} dias)")
    for i in range(0, len(faltam), 15):
        lote_datas = faltam[i:i + 15]
        lote = " ".join(f'"{d}T00:00:00Z"^^xsd:dateTime' for d in lote_datas)
        for tentativa in range(5):
            try:
                r = requests.get("https://query.wikidata.org/sparql",
                                 params={"query": CONSULTA % lote, "format": "json"},
                                 headers={"User-Agent": "palmstats/0.1 (projeto de torcedor)"}, timeout=180)
                r.raise_for_status()
                linhas = r.json()["results"]["bindings"]
                break
            except (requests.RequestException, ValueError):
                if tentativa == 4:
                    raise
                time.sleep(5 * (tentativa + 1))
        por_data = {str(d): [] for d in lote_datas}
        for b in linhas:
            por_data.setdefault(b["nasc"]["value"][:10], []).append(b)
        for d, bs in por_data.items():
            cache[d] = {"em": str(hoje), "linhas": bs}
        arq_cache.parent.mkdir(parents=True, exist_ok=True)
        arq_cache.write_text(json.dumps(cache, ensure_ascii=False))
        time.sleep(1)
    out = {}
    for d in datas:
        for b in cache.get(str(d), {}).get("linhas", []):
            qid = b["p"]["value"].rsplit("/", 1)[1]
            o = out.setdefault(qid, {"qid": qid, "nascimentos": set(), "palmeiras": False})
            for k in ("nomeCompleto", "espn"):
                if k in b:
                    o[k] = b[k]["value"]
            nome = b.get("nomePt") or b.get("nomeEn")
            if nome and ("nome" not in o or "nomePt" in b):
                o["nome"] = nome["value"]
            o["nascimentos"].add(b["nasc"]["value"][:10])
            o["palmeiras"] |= "pal" in b
    for o in out.values():
        o["nascimentos"] = sorted(o["nascimentos"])
    dest = raiz / "wikidata" / "jogadores.json"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json.dumps(list(out.values()), ensure_ascii=False, indent=1))
    print(len(out), "futebolistas candidatos na Wikidata")


if __name__ == "__main__":
    main()
