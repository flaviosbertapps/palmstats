# Brasileirão 2027: acompanhamento e projeção

> Plano aberto em 03/12/2026. Decisão do dono: **xG da liga inteira é requisito**; modelo só com gols foi descartado por ser fraco demais com amostra curta.

## Objetivo

Seção do site que acompanha o Palmeiras no Brasileirão 2027 rodada a rodada:

1. Aproveitamento atual.
2. Projeção de pontos e probabilidades (título, G4/Libertadores, rebaixamento) do Palmeiras e dos rivais, considerando a força dos adversários restantes.
3. Destaques do time no campeonato.
4. Alertas (estatísticas coletivas e individuais se deteriorando).
5. Outros acompanhamentos (ver abaixo).

## Bloqueio atual (03/12/2026): FotMob exige cabeçalho assinado

Desde **02/12/2026** toda chamada a `www.fotmob.com/api/data/*` responde **401** com `x-mas-rejected: missing`. Vale para o endpoint de time que a carga já usava, não só para o de liga.

- A carga diária segue "verde" porque o passo do FotMob não derruba o workflow; `xg.py` reaproveita o cache. **O xG de jogos do Palmeiras a partir de 02/12 não está sendo coletado.**
- O cabeçalho `x-mas` é uma assinatura gerada pelo JavaScript do site. Reproduzi-lo é contornar um controle de acesso deliberado do FotMob, e foi deixado para decisão do dono (ver "Opções").
- Até essa decisão, o endpoint de liga (`leagues?id=268`) não pôde ser testado: não se sabe se lista temporadas anteriores nem se traz xG de todos os jogos.

### Opções

| Opção | Prós | Contras |
|---|---|---|
| A. Reproduzir o `x-mas` | Mantém o FotMob (xG por jogo, por jogador e mapa de chutes) | Contorna proteção explícita; pode quebrar a qualquer atualização do site; risco de bloqueio do IP do Actions |
| B. Outra fonte de xG da liga | Sem contornar nada | Sofascore e FBref bloqueiam IP de datacenter; Understat não cobre o Brasil; não há fonte aberta conhecida com xG do Brasileirão |
| C. Fonte paga/cadastrada (API-Football, etc.) | Uso permitido | Contraria "sem custos" se o plano gratuito não trouxer xG; precisa testar |
| D. Coleta manual/semiautomática fora do datacenter | Sem contornar nada | Trabalho recorrente; não escala para 380 jogos |

**football-data.org testada em 03/12/2026 (conta gratuita):** traz o Brasileirão (380 jogos de 2025, placar, rodada, intervalo), mas nenhuma estatística de jogo: sem xG, chutes ou escalação. Descartada para xG; o placar a ESPN já dá.

**API-Football testada em 03/12/2026 (plano Free, 100 req/dia):** `fixtures/statistics` traz `expected_goals` por time em jogos do Brasileirão (liga 71), além de chutes, chutes na área e posse. **O plano Free só libera as temporadas 2022–2024**; 2025, 2026 e 2027 exigem plano pago. Com o Free dá para fazer o backtest (3 temporadas × 380 jogos ≈ 1.140 requisições, ~12 dias no limite diário), mas não o acompanhamento de 2027.

Sem xG da liga, a projeção fica suspensa (decisão do dono). As partes 1, 3, 4 (com o xG que existir) e 5 seguem possíveis.

## Dados necessários

- **Placar de todos os jogos da liga**: ESPN, liga `bra.1` (scoreboard por data). Tabela nova `liga_partidas` (mandante, visitante, data, rodada, placar, `espn_id`, `fotmob_id`), separada de `partidas` para não misturar com as regras de participações.
- **xG de todos os jogos da liga**: tabela `liga_xg` (partida, xG mandante, xG visitante, fonte). NULL quando ausente.
- **Temporada 2026 completa**, com xG, para backtest e para o ponto de partida (prior) de 2027. Urgente: se a fonte só listar a temporada corrente, perde-se quando 2027 começar.
- **Pré-requisito operacional**: a carga diária já leva 30–40 min por reprocessar todos os brutos. Corrigir isso antes de somar 380 jogos por temporada.

## Modelo de projeção

1. **Forças por time**: regressão de Poisson ajustando todos os times ao mesmo tempo (família Dixon-Coles):
   `xG_pró(i contra j) ≈ exp(base + ataque_i − defesa_j + mando)`.
   O ajuste pela qualidade do adversário sai do próprio modelo, sem ponderação manual (resolve a circularidade "a força do adversário depende de quem ele enfrentou").
2. **Recência**: decaimento exponencial dos pesos por data (meia-vida a calibrar no backtest), não janela fixa.
3. **Prior**: força no fim de 2026 encolhida para a média; promovidos com prior próprio abaixo da média da Série A. O dado de 2027 assume aos poucos.
4. **Gols + xG**: calibrar no backtest se vale misturar gols reais ao xG (ex.: 70/30).
5. **Simulação**: Monte Carlo (10 mil temporadas) dos jogos restantes com Poisson pelas forças → pontos esperados, distribuição de posição, P(título), P(G4), P(rebaixamento), "pontos necessários".
6. **Validação obrigatória antes de publicar**: backtest rodada a rodada em 2026, Brier score/log-loss contra (a) pontos por jogo até a rodada e (b) odds de mercado se houver. Se não bater (a), não publica.
7. **Limites declarados na página**: não modela rodízio por Libertadores/Copa do Brasil, lesões nem troca de técnico; xG é estimativa de modelo próprio da fonte.

## Destaques

Por 90 minutos com mínimo de minutos, seguindo as convenções do site (amostra pequena, NULL ≠ 0, xG como estimativa). Base: gols, assistências, xG, xA, minutos, participações em gols, saldo de xG em campo (`lib/escalacao.ts`). A ESPN não traz passes nem desarmes por jogador.

## Alertas

Regra geral: comparar com a própria linha de base do time/jogador e com faixa de incerteza, nunca só com a sequência recente.

- Coletivos: xG pró e contra ajustados ao adversário (resíduo do modelo) nas últimas N rodadas fora da faixa da temporada.
- Individuais: queda de volume (xG + xA por 90, minutos), não gols abaixo do xG (instável demais).
- Antes de publicar, rodar as regras sobre 2026 e contar falsos alarmes.

## Outros acompanhamentos (ordem de valor)

1. Ritmo comparado às campanhas de título (2016, 2018, 2022, 2023) rodada a rodada. Dados já existem.
2. Pendurados e suspensos (cartões já no banco; conferir regra de suspensão de 2027).
3. Pontos − pontos esperados por xG ("sorte") do Palmeiras e dos rivais.
4. Dificuldade da tabela restante.
5. Dias de descanso antes de cada jogo vs. adversário.

## Fases

1. **Até o fim de 2026**: resolver a fonte de xG (bloqueio acima); coletar a liga 2026 completa; acelerar a carga diária.
2. **Antes de 2027**: modelo + backtest em 2026; `tecnicos.csv` de 2026/27 conferido.
3. **Estreia**: aproveitamento, ritmo vs. campanhas de título, pendurados, destaques.
4. **~5ª rodada**: projeção, se o backtest passou.
5. **Depois**: alertas, validados contra 2026.

## Backtest com ESPN (03/12/2026)

Dados: `coleta/espn_liga.py` baixou os 380 jogos de cada temporada 2015–2025 (resumos em `dados/brutos/espn_liga/`). A temporada é lida do cabeçalho do jogo (2020 terminou em fev/2021). Jogos sem estatística (chutes = 0 para os dois lados) usam só gols: 6 (2015), 24 (2016), 68 (2020), 36 (2021), 42 (2025), poucos nos demais anos.

Código: `analise/liga.py` (leitura), `analise/modelo.py` (forças + probabilidades), `analise/backtest.py`.
Indicador de chutes = pesos ajustados por mínimos quadrados sobre chutes no gol sem pênalti, demais chutes e pênaltis cobrados (≈ 0,25 por chute no gol, ≈ 0 por chute para fora, ≈ 1 por pênalti).

Protocolo: parâmetros escolhidos em 2017–2020 (meia-vida 90/180/365 dias, peso dos chutes 0/0,5/0,8/1, ridge 1/4/10, inflação de empates 0/0,1); resultado medido em **2021–2025 (1.899 jogos, fora da escolha)**. A cada data, ajuste só com jogos anteriores.

| Modelo (2021–2025) | RPS | log-loss | Erro dos pontos finais após 5 / 10 / 19 / 29 rodadas |
|---|---|---|---|
| Frequência histórica (V/E/D) | 0,2204 | 1,0600 | – |
| Pontos por jogo extrapolado | – | – | 16,8 / 10,4 / 6,0 / 3,4 |
| Só gols (meia-vida 365, ridge 4) | **0,2087** | 1,0243 | **8,3 / 7,0 / 5,1 / 3,3** |
| Gols + chutes 50/50 (meia-vida 180, ridge 1) | 0,2087 | 1,0243 | 8,6 / 7,1 / 5,2 / 3,4 |
| Só chutes | 0,2100 | 1,0282 | – |

Conclusões:
- O modelo bate os dois modelos simples: ~5% melhor que a frequência por jogo e, nas projeções de pontos, erro bem menor até o meio do campeonato (no começo, metade do erro de "pontos por jogo"). Perto do fim, os dois se igualam, como esperado.
- **Contagem de chutes não acrescenta nada aos gols** e, sozinha, é pior. Chute sem qualidade (distância, ângulo, tipo) é sinal fraco. Isso **não** mostra que xG seria inútil: o xG mede justamente a qualidade que falta aqui. A pergunta "quanto o xG ganharia" continua sem resposta com os dados disponíveis.
- Decisão prática: usar o modelo **só com gols** (mais simples, mesmo desempenho). Os chutes ficam para exibição, não para a projeção.
- Limites: sem comparação com odds de mercado; empates não precisaram de ajuste (inflação 0,1 não melhorou).

Próximos passos: simulação Monte Carlo (P título/G4/rebaixamento) e checagem de calibração dessas probabilidades no mesmo período; depois, carga em `liga_jogos` e página.

## Simulação e calibração (03/12/2026)

Código: `analise/simulacao.py`. Em cada marco (5, 10, 19, 29 rodadas) ajusta as forças (modelo só com gols) e sorteia os jogos restantes 10 mil vezes; desempate por pontos, vitórias, saldo, gols pró. Duas escolhas feitas em 2017–2020:
- **Ruído nas forças** (desvio 0,15 em ataque e defesa por simulação), para levar em conta que as forças são estimadas. Sem ele, a faixa de 80% dos pontos finais só acertava 70% das vezes; com ele, 78–80%.
- **Promovidos** começam em 25% da força média dos rebaixados do ano anterior (antes 100%). Motivo: no primeiro teste em 2021–2025 o modelo dava 65–80% de rebaixamento a promovidos que escaparam (América-MG e Juventude 2021, Vitória 2024). A troca foi escolhida em 2017–2020, mas **foi motivada por olhar 2021–2025**, então o resultado abaixo é levemente otimista.

Resultado em 2021–2025 (5 temporadas × 4 marcos × 20 times = 400 previsões por faixa):

| Faixa | Brier | Sem informação (taxa média) | Eventos |
|---|---|---|---|
| Título | 0,035 | 0,048 | 20 |
| G4 | 0,083 | 0,160 | 80 |
| G6 | 0,093 | 0,210 | 120 |
| Z4 | 0,109 | 0,160 | 80 |

Faixa de 80% dos pontos finais contém o real em 78% dos casos.

Calibração:
- **G4/G6 e título**: boa onde há amostra (5–60%). Título tem só 20 eventos; acima de 60% há 4 casos (um erro: Botafogo 2023, 83% após 29 rodadas).
- **Z4**: o rebaixamento é mais aleatório que o modelo acha. Previsões de 5–20% aconteceram 18%; de 60–80%, 54%. Na página, mostrar Z4 com aviso e sem casas decimais; considerar encolher essas probabilidades se a amostra de 2026 confirmar.

Veredito: publicável como estimativa, com faixas e probabilidades arredondadas, nunca como número único. Próximo: rodar 2026 inteira como teste final às cegas (os parâmetros estão fixados), carregar `liga_jogos` na carga diária e desenhar a página.

## Teste às cegas em 2026 (04/12/2026, dia seguinte ao fim do campeonato)

Parâmetros congelados (só gols, meia-vida 365, ridge 4, ruído 0,15, promovidos 0,25). 380 jogos, todos com estatística.

- Por jogo: RPS 0,2051 (frequência histórica 0,2187). O modelo gols + chutes teve 0,2039, melhor em uma temporada só; em 2021–2025 os dois empataram. Manter só gols, reavaliar com 2027.
- Pontos finais, erro médio após 5/10/19/29 rodadas: 7,7 / 6,1 / 5,5 / 3,2 (pontos por jogo: 17,3 / 11,3 / 6,5 / 3,4).
- Brier: título 0,033 (sem informação 0,048), G4 0,070 (0,160), G6 0,091 (0,210), Z4 0,108 (0,160). Faixa de 80% dos pontos contém o real em 82%.
- Acertos: Flamengo × Palmeiras como disputa do título desde a 5ª rodada (42% e 32%); Remo e Chapecoense no Z4 cedo.
- Erros: **Cruzeiro** (3º, 72 pts) projetado em 48–55 pts até a 19ª rodada; **Botafogo** (17º, 43 pts) projetado em 56–61 pts e 22–41% de G4 até a 19ª. Times que mudam de patamar no meio do ano demoram a ser captados (meia-vida de 365 dias pesa o ano anterior).
- Z4: 4 dos 33 times com menos de 5% caíram ou ficaram perto disso, de novo sugerindo que o rebaixamento é mais incerto que o modelo diz. Amostra de 16 eventos: não justifica mexer.

Veredito: confirma o backtest. Publicar com faixas, probabilidades arredondadas e avisos (Z4; virada de patamar no meio do ano).

## Produção (04/12/2026)

- Carga diária: `coleta/espn_liga.py` (ano corrente) → `coleta/liga.py` grava `liga_jogos` (inclui jogos ainda não disputados) → `analise/projetar.py` grava `liga_projecoes` (uma linha por time por data-base; data-base = último dia com jogo encerrado, horário de Brasília).
- Disparo manual com `projecao_historica` recalcula todas as datas-base da temporada (usado para preencher 2026).
- Adiado remarcado: o confronto já encerrado na temporada não conta como pendente.
- Antes do primeiro jogo de 2027, a projeção usa só as forças do fim de 2026 (e promovidos em 25% da força dos rebaixados).

## FotMob de volta, com assinatura (04/12/2026)

`coleta/fotmob_assinatura.py` reproduz o cabeçalho `x-mas` (decisão do dono do projeto, ciente do risco de violar os termos e de bloqueio). Com ele, o endpoint de liga (`leagues?id=268`) responde e lista **as temporadas 2010–2026**, e o `matchDetails` de qualquer jogo traz xG dos dois times e mapa de chutes. Isso destrava o que faltava: backtest do modelo com xG real em 2015–2026 e xG na projeção de 2027. Custo: ~4.500 requisições de detalhe (uma por jogo), a fazer aos poucos.

## Backtest com xG do FotMob (04/12/2026)

`coleta/fotmob_liga.py` baixou o resumo (xG, xGOT, chutes) de cada jogo da liga. Cobertura de xG: 2023–2026 completas (1.517 de 1.520 jogos); 2020 só 5 jogos; 2021–2022 nenhum; antes não existe. O casamento com a ESPN (`analise/liga.anexar_xg`) aprende os ids de time por voto em jogos de mesma data e placar: 1.544 jogos casados, nenhum sem par.

Protocolo (`analise/backtest_xg.py`): parâmetros escolhidos em 2024, teste em 2025–2026 (760 jogos). Jogos sem xG usam só gols.

| Modelo (2025–2026) | RPS | log-loss | Erro dos pontos finais após 5 / 10 / 19 / 29 |
|---|---|---|---|
| Só gols (produção até hoje) | 0,2023 | 0,9997 | 7,8 / 6,2 / 4,7 / 3,1 |
| **70% xG + 30% gols, meia-vida 180, ridge 1** | **0,2000** | **0,9935** | **7,0 / 5,8 / 4,8 / 3,1** |

- Diferença de RPS 0,0022 por jogo; bootstrap pareado: IC 95% [0,0002; 0,0042], 1,5% de chance de o xG ser pior. Melhor nos dois anos (2025: 0,1995 → 0,1983; 2026: 0,2051 → 0,2018).
- Ganho modesto: cerca de um quinto da vantagem que o modelo tem sobre a frequência histórica. Diferente da contagem de chutes da ESPN, que não acrescentou nada.
- Simulação (2025–2026): Brier de título 0,031 → 0,029, G6 0,091 → 0,082, Z4 0,104 → 0,103; G4 0,062 → 0,064. Ruído nas forças 0,10 (faixa de 80% cobre 82%). O ruído foi escolhido olhando 2025–2026; a diferença entre 0,10 e 0,15 é pequena.
- **Produção passa a usar o modelo com xG** (`analise/projetar.py`). A carga diária baixa o xG da liga (até 300 jogos por dia: o histórico 2023+ entra em ~5 dias pelo Actions; depois só os jogos novos). Sem xG, o jogo entra só com gols.

## Pendurados e suspensos (04/12/2026)

`web/lib/cartoes.ts` reconstrói a situação de cartões do Palmeiras no Brasileirão a partir dos eventos. As regras: 3 amarelos dão 1 jogo; expulsão dá 1 jogo; em jogo com expulsão, os amarelos do jogador não entram no ciclo; a suspensão é cumprida no jogo seguinte do campeonato. Conferência em 2023–2026: das 72 suspensões por amarelo previstas, a regra errou 1 (Alexander Barboza, 2026: jogou a partida seguinte ao 3º amarelo, sem explicação encontrada nos dados). Das 20 por expulsão previstas, não errou nenhuma. A regra não captura gancho extra do STJD nem o regulamento de 2027, que ainda precisa ser conferido.

## Destaques e alertas (10/12/2026)

`web/lib/destaques.ts`. **Destaques**: posição do Palmeiras na liga em xG pró, xG sofrido e saldo de xG por jogo; pontos reais × pontos esperados (Poisson com o xG de cada jogo); tabela de jogadores com ≥ 900 minutos (G+A, xG e xA por 90).

**Alerta coletivo**: o resíduo de cada jogo é o xG do time menos a média que o adversário cedeu nos jogos anteriores da temporada. Na defesa, é o xG sofrido menos a média que o adversário criou. Os últimos 5 jogos são comparados com os anteriores da temporada, e o alerta sai quando a piora passa de z > 2. Validação em 2023–2026, com os 20 times (3.188 pontos de avaliação):
- regressão dos 5 jogos seguintes sobre os 5 recentes: inclinação 0,38;
- com z > 2 houve 88 alertas; em 74% a piora continuou nos 5 jogos seguintes (≈ 0,3 xG/jogo), contra 61% sem alerta;
- só o Palmeiras teve 0, 2, 1 e 1 alertas por temporada.

**Alerta individual**: não foi feito. O xG por jogador só existe em 2026, e uma temporada não basta para validar a regra.
