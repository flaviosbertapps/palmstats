"""Temporada dos clubes brasileiros: títulos, campanhas, vitórias e aproveitamento.

Baixa o calendário de cada competição na ESPN (só placares, sem resumo de
partida), monta jogos por temporada (season.year da ESPN, não ano civil: o
Brasileirão 2020 terminou em 2021), apura campeões e fase alcançada e grava
web/data/temporadas.json, lido pela página /temporadas.

Uso:  python analise/temporadas.py --saida dados/brutos [--de 2013] [--ate 2026]
"""
import argparse
import collections
import datetime as dt
import json
import pathlib
import time

import requests

UA = "Mozilla/5.0 (palmstats; projeto de torcedor, sem fins comerciais)"
RAIZ = pathlib.Path(__file__).resolve().parent.parent

# slug ESPN -> (código, nome, peso do título, tipo)
COMPETICOES = {
    "fifa.cwc": ("mundial", "Mundial de Clubes", 10, "mata"),
    "fifa.intercontinental_cup": ("intercontinental", "Copa Intercontinental", 10, "mata"),
    "conmebol.libertadores": ("libertadores", "Libertadores", 8, "mata"),
    "bra.1": ("brasileirao", "Brasileirão", 6, "pontos"),
    "bra.copa_do_brazil": ("copa_do_brasil", "Copa do Brasil", 4, "mata"),
    "conmebol.sudamericana": ("sul_americana", "Sul-Americana", 3, "mata"),
    "conmebol.recopa": ("recopa", "Recopa", 2, "mata"),
    "bra.supercopa_do_brazil": ("supercopa", "Supercopa do Brasil", 1.5, "mata"),
    "bra.copa_do_nordeste": ("nordeste", "Copa do Nordeste", 1, "mata"),
    "bra.camp.paulista": ("paulista", "Paulista", 1, "estadual"),
    "bra.camp.carioca": ("carioca", "Carioca", 1, "estadual"),
    "bra.camp.mineiro": ("mineiro", "Mineiro", 1, "estadual"),
    "bra.camp.gaucho": ("gaucho", "Gaúcho", 1, "estadual"),
}
# Recorte comparável: competições que todo clube da Série A disputa nas mesmas
# condições. Estaduais e Nordeste ficam fora (a ESPN cobre só 4 estados).
COMPARAVEL = {"mundial", "intercontinental", "libertadores", "brasileirao",
              "copa_do_brasil", "sul_americana", "recopa", "supercopa"}

# Crédito de campanha (fração do peso do título) pela fase alcançada.
CREDITO_FASE = {"campeao": 1.0, "final": 0.5, "semi": 0.25, "quartas": 0.1}
# Brasileirão por posição.
CREDITO_POSICAO = {1: 1.0, 2: 0.5, 3: 0.25, 4: 0.25, 5: 0.1, 6: 0.1}

# Lacunas da ESPN (competição sem calendário naquele ano): campeão conferido à mão.
CAMPEOES_MANUAIS = {
    ("mineiro", 2013): "Atlético-MG", ("mineiro", 2014): "Cruzeiro",
    ("mineiro", 2015): "Atlético-MG", ("mineiro", 2016): "América-MG",
    ("gaucho", 2013): "Internacional",
    ("recopa", 2013): "Corinthians", ("recopa", 2014): "Atlético-MG",
    ("mineiro", 2021): "Atlético-MG",  # ESPN não tem as fases finais
    ("sul_americana", 2016): "Chapecoense",  # final não disputada (acidente aéreo); título dado pela Conmebol
}
# Carioca: a ESPN mistura turnos (Taça Guanabara, Taça Rio) e final geral, com
# rótulos que mudam a cada ano. Todos os campeões vêm daqui.
CAMPEOES_MANUAIS.update({("carioca", ano): nome for ano, nome in {
    2013: "Botafogo", 2014: "Flamengo", 2015: "Vasco da Gama", 2016: "Vasco da Gama",
    2017: "Flamengo", 2018: "Botafogo", 2019: "Flamengo", 2020: "Flamengo",
    2021: "Flamengo", 2022: "Fluminense", 2023: "Fluminense", 2024: "Flamengo",
    2025: "Flamengo", 2026: "Flamengo"}.items()})


def baixar(sess, liga, ano, pasta):
    destino = pasta / f"{liga}.{ano}.json"
    atual = ano >= dt.date.today().year
    if destino.exists() and not atual:
        return json.loads(destino.read_text())
    url = f"https://site.api.espn.com/apis/site/v2/sports/soccer/{liga}/scoreboard"
    for tentativa in range(4):
        r = sess.get(url, params={"dates": ano, "limit": 1000}, timeout=30)
        if r.status_code == 200:
            destino.write_text(r.text)
            time.sleep(0.3)
            return r.json()
        time.sleep(2 ** (tentativa + 1))
    raise RuntimeError(f"{r.status_code} em {liga} {ano}")


# Fases que não valem o título (turnos do Carioca, troféu do interior do
# Mineiro, disputa de 3º lugar).
EXCLUIR = ("taca", "trofeu", "inconfidencia", "third", "3rd", "fifth", "place", "interior")


def fase(slug, cod):
    s = (slug or "").lower()
    if cod in ("recopa", "supercopa"):
        return "final"  # disputadas em jogo único ou ida e volta: tudo é final
    if any(x in s for x in EXCLUIR):
        return None
    if "semi" in s or (cod == "intercontinental" and s == "playoff"):
        return "semi"
    if "quarter" in s:
        return "quartas"
    if "final" in s:
        return "final"
    return None


def temporada(ev, liga):
    """Ano civil do jogo, com duas exceções: a temporada 2020, que terminou em
    2021, e o Mundial disputado em fevereiro (2020 e 2021), que vale para o ano
    da Libertadores que o classificou.

    O season.year da ESPN não serve: a Libertadores até 2015 e o Carioca 2020
    vêm com o ano anterior."""
    ano = int(ev["date"][:4])
    if liga.startswith("fifa.") and ev["date"][5:7] <= "03":
        return ano - 1
    if ano == 2021 and ev["date"][5:7] <= "03" and ev["season"]["year"] == 2020:
        return 2020
    return ano


def jogos_da_liga(dados, liga, agendados=None):
    """Jogos encerrados. Os agendados vão para `agendados` (contam só para a
    fase alcançada, ex.: quem já está na semifinal do Intercontinental)."""
    out = []
    for ev in dados.get("events", []):
        c = ev["competitions"][0]
        st = c["status"]["type"]
        if not st.get("completed"):
            if agendados is not None and st.get("state") == "pre":
                ids = [x["team"]["id"] for x in c["competitors"]]
                agendados.append({"liga": liga, "temporada": temporada(ev, liga),
                                  "slug": ev["season"].get("slug"), "times": ids})
            continue
        times = {x["homeAway"]: x for x in c["competitors"]}
        if len(times) != 2:
            continue
        try:
            gm, gv = int(times["home"]["score"]), int(times["away"]["score"])
        except (KeyError, ValueError):
            continue
        out.append({
            "id": ev["id"], "liga": liga, "temporada": temporada(ev, liga),
            "slug": ev["season"].get("slug"), "nota": c.get("altGameNote"),
            "data": ev["date"],
            "m": times["home"]["team"]["id"], "v": times["away"]["team"]["id"],
            "nm": times["home"]["team"]["displayName"], "nv": times["away"]["team"]["displayName"],
            "gm": gm, "gv": gv,
            "venc": next((x["team"]["id"] for x in c["competitors"] if x.get("winner")), None),
        })
    return out


def tabela(jogos):
    t = collections.defaultdict(lambda: [0, 0, 0, 0])  # pts, v, sg, gp
    for j in jogos:
        for a, b, ga, gb in ((j["m"], j["v"], j["gm"], j["gv"]), (j["v"], j["m"], j["gv"], j["gm"])):
            t[a][0] += 3 if ga > gb else 1 if ga == gb else 0
            t[a][1] += ga > gb
            t[a][2] += ga - gb
            t[a][3] += ga
    ordem = sorted(t, key=lambda k: tuple(t[k]), reverse=True)
    return {k: i + 1 for i, k in enumerate(ordem)}, t


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--saida", required=True)
    ap.add_argument("--de", type=int, default=2013)
    ap.add_argument("--ate", type=int, default=dt.date.today().year)
    ap.add_argument("--json", default=str(RAIZ / "web" / "data" / "temporadas.json"))
    a = ap.parse_args()
    pasta = pathlib.Path(a.saida) / "espn_temporadas"
    pasta.mkdir(parents=True, exist_ok=True)
    sess = requests.Session()
    sess.headers["User-Agent"] = UA

    jogos, vistos, agendados = [], set(), []
    for liga in COMPETICOES:
        for ano in range(a.de, a.ate + 2 if a.ate < dt.date.today().year else a.ate + 1):
            for j in jogos_da_liga(baixar(sess, liga, ano, pasta), liga, agendados):
                if a.de <= j["temporada"] <= a.ate and (liga, j["id"]) not in vistos:
                    vistos.add((liga, j["id"]))
                    jogos.append(j)

    # Clubes brasileiros = quem disputou a Série A em algum ano do recorte.
    br = {}
    for j in jogos:
        if j["liga"] == "bra.1":
            br[j["m"]], br[j["v"]] = j["nm"], j["nv"]
    nome_para_id = {v: k for k, v in br.items()}

    por_comp = collections.defaultdict(list)
    for j in jogos:
        por_comp[(COMPETICOES[j["liga"]][0], j["temporada"])].append(j)

    # Desempenho: clube x temporada x competição.
    linhas = collections.defaultdict(lambda: {"j": 0, "v": 0, "e": 0, "d": 0, "gp": 0, "gc": 0})
    for j in jogos:
        cod = COMPETICOES[j["liga"]][0]
        for lado, gp, gc in (("m", j["gm"], j["gv"]), ("v", j["gv"], j["gm"])):
            t = j[lado]
            if t not in br:
                continue
            l = linhas[(t, j["temporada"], cod)]
            l["j"] += 1
            l["gp"] += gp
            l["gc"] += gc
            l["v" if gp > gc else "e" if gp == gc else "d"] += 1

    # Campanha: fase alcançada / posição, e campeões.
    campanha = {}  # (time, temp, cod) -> rótulo
    campeoes = []
    for (cod, temp), js in sorted(por_comp.items()):
        liga = next(k for k, v in COMPETICOES.items() if v[0] == cod)
        tipo = COMPETICOES[liga][3]
        if tipo == "pontos":
            pos, _ = tabela(js)
            encerrado = len(js) >= 379  # 2016: Chapecoense x Atlético-MG não foi jogado
            for t, p in pos.items():
                if t in br:
                    campanha[(t, temp, cod)] = f"{p}º"
            if encerrado:
                campeao = min(pos, key=pos.get)
                campeoes.append({"comp": cod, "temporada": temp, "id": campeao, "fonte": "tabela"})
            continue
        js = sorted(js, key=lambda j: j["data"])
        nivel = {"final": 3, "semi": 2, "quartas": 1}
        melhor = {}
        for j in js:
            f = fase(j["slug"], cod)
            if not f:
                continue
            for t in (j["m"], j["v"]):
                if nivel[f] > nivel.get(melhor.get(t), 0):
                    melhor[t] = f
        for g in agendados:
            f = fase(g["slug"], cod)
            if COMPETICOES[g["liga"]][0] == cod and g["temporada"] == temp and f:
                for t in g["times"]:
                    if nivel[f] > nivel.get(melhor.get(t), 0):
                        melhor[t] = f
        finais = [j for j in js if fase(j["slug"], cod) == "final"]
        campeao = None
        if finais:
            ult = finais[-1]
            campeao = ult["venc"]
            # Final de ida e volta sem bandeira de vencedor: agregado.
            if campeao is None:
                pares = [x for x in finais if {x["m"], x["v"]} == {ult["m"], ult["v"]}]
                g = collections.Counter()
                for x in pares:
                    g[x["m"]] += x["gm"]
                    g[x["v"]] += x["gv"]
                (t1, g1), (t2, g2) = g.most_common(2)
                campeao = t1 if g1 != g2 else None
        if (cod, temp) in CAMPEOES_MANUAIS:
            campeao = None
        elif campeao:
            campeoes.append({"comp": cod, "temporada": temp, "id": campeao, "fonte": "final"})
            if tipo == "estadual" and campeao in br:
                campanha[(campeao, temp, cod)] = "campeao"
        for t, f in melhor.items():
            # Estadual: só o título conta (as fases da ESPN não são confiáveis).
            if t in br and tipo != "estadual":
                campanha[(t, temp, cod)] = "campeao" if t == campeao else f
        # Sem final registrada: competição em andamento.
    for (cod, temp), nome in CAMPEOES_MANUAIS.items():
        campeoes.append({"comp": cod, "temporada": temp, "id": nome_para_id.get(nome), "nome": nome, "fonte": "manual"})
        if nome_para_id.get(nome):
            campanha[(nome_para_id[nome], temp, cod)] = "campeao"

    nome_comp = {v[0]: v[1] for v in COMPETICOES.values()}
    peso = {v[0]: v[2] for v in COMPETICOES.values()}
    for c in campeoes:
        c["nome"] = c.get("nome") or br.get(c["id"]) or next(
            (j["nm"] if j["m"] == c["id"] else j["nv"] for j in jogos if c["id"] in (j["m"], j["v"])), c["id"])
        c["brasileiro"] = c["id"] in br

    # Em andamento: competições do último ano sem campeão apurado.
    andamento = sorted({cod for (cod, temp) in por_comp if temp == a.ate} -
                       {c["comp"] for c in campeoes if c["temporada"] == a.ate})

    temporadas = []
    chaves = sorted({(t, temp) for (t, temp, _) in linhas})
    for t, temp in chaves:
        comps = {}
        for (tt, te, cod), l in linhas.items():
            if tt == t and te == temp:
                comps[cod] = dict(l, campanha=campanha.get((t, temp, cod)))
        titulos = [c["comp"] for c in campeoes if c["id"] == t and c["temporada"] == temp]
        for (cod, te), nome in CAMPEOES_MANUAIS.items():
            if te == temp and nome_para_id.get(nome) == t and cod not in comps:
                comps[cod] = {"j": 0, "v": 0, "e": 0, "d": 0, "gp": 0, "gc": 0, "campanha": "campeao"}
        pts_tit = sum(peso[c] for c in titulos)
        pts_camp = 0.0
        for cod, l in comps.items():
            r = l["campanha"]
            if not r:
                continue
            if r.endswith("º"):
                pts_camp += peso[cod] * CREDITO_POSICAO.get(int(r[:-1]), 0)
            else:
                pts_camp += peso[cod] * CREDITO_FASE[r]
        temporadas.append({"time": t, "nome": br[t], "temporada": temp,
                           "titulos": sorted(titulos, key=lambda c: -peso[c]),
                           "pontos_titulos": pts_tit, "pontos_campanha": round(pts_camp, 3),
                           "competicoes": comps})

    saida = {
        "gerado_em": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "de": a.de, "ate": a.ate,
        "competicoes": [{"cod": v[0], "nome": v[1], "peso": v[2], "comparavel": v[0] in COMPARAVEL}
                        for v in COMPETICOES.values()],
        "credito_fase": CREDITO_FASE, "credito_posicao": CREDITO_POSICAO,
        "em_andamento": andamento,
        "campeoes": sorted(campeoes, key=lambda c: (c["temporada"], -peso[c["comp"]])),
        "temporadas": temporadas,
    }
    pathlib.Path(a.json).parent.mkdir(parents=True, exist_ok=True)
    pathlib.Path(a.json).write_text(json.dumps(saida, ensure_ascii=False, separators=(",", ":")))
    print(f"{len(jogos)} jogos, {len(br)} clubes, {len(temporadas)} temporadas, "
          f"{len(campeoes)} campeões; em andamento em {a.ate}: {andamento}")


if __name__ == "__main__":
    main()
