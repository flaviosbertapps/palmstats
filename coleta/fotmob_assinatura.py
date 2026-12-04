"""Cabeçalho `x-mas` exigido pela API do FotMob desde 02/12/2026.

O site assina cada chamada com um JSON {url, code (hora em ms), foo (versão),
buildTime} e o MD5 (maiúsculo) desse JSON concatenado a uma chave embutida no
JavaScript. Versão, buildTime e chave mudam a cada deploy do FotMob, então são
lidos do bundle atual (`_app-*.js`) a cada execução, em vez de fixados aqui.

Contorna uma proteção posta pelo FotMob: decisão do dono do projeto, ciente de
que pode violar os termos de uso e parar de funcionar a qualquer momento.
"""
import base64
import hashlib
import json
import re
import time

import requests

SITE = "https://www.fotmob.com"
_PADRAO = re.compile(
    r'foo:"(?P<foo>[^"]+)",buildTime:"(?P<build>\d+)"\},o=u\(`\$\{JSON\.stringify\(n\)\}(?P<chave>[0-9a-f]{32,})`\)')


def parametros(sess):
    html = sess.get(SITE + "/", timeout=30).text
    for js in sorted(set(re.findall(r'/_next/static/[^"]*/_app-[^"]*\.js', html))):
        m = _PADRAO.search(sess.get(SITE + js, timeout=30).text)
        if m:
            return m.group("foo"), m.group("build"), m.group("chave")
    raise RuntimeError("assinatura do FotMob não encontrada no JavaScript do site (o método mudou)")


def cabecalho(caminho, foo, build, chave):
    """`caminho` como o site usa: relativo, com a query (ex.: /api/data/teams?id=1)."""
    corpo = {"url": caminho, "code": int(time.time() * 1000), "foo": foo, "buildTime": build}
    texto = json.dumps(corpo, separators=(",", ":"), ensure_ascii=False)
    assinatura = hashlib.md5((texto + chave).encode()).hexdigest().upper()
    pacote = json.dumps({"body": corpo, "signature": assinatura}, separators=(",", ":"), ensure_ascii=False)
    return base64.b64encode(pacote.encode()).decode()


class Sessao:
    """requests.Session que assina as chamadas a /api/ do FotMob."""
    def __init__(self, ua):
        self.s = requests.Session()
        self.s.headers["User-Agent"] = ua
        self.params = parametros(self.s)

    def get(self, url, **kw):
        caminho = url.removeprefix(SITE)
        h = dict(kw.pop("headers", {}) or {})
        h["x-mas"] = cabecalho(caminho, *self.params)
        return self.s.get(url, headers=h, **kw)
