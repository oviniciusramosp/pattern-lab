# Matéria · Laboratório de Padrões

## Respiração no Aro do Magnético Circular · 27/11/2026

- [x] Tamanho e opacidade em loop, bem leves, enquanto a partícula espera no aro.
- [x] Segurar o aro por 1,5 s para o loop ser visível.

Reaproveitado: a onda e os fatores de tamanho e opacidade do Símbolos em Loop (`loopDensityWave`, `loopSizeFactor`, `loopAlphaFactor`), com intensidade 0,3 × (1 − atração) e ciclo de 1,8 s em tempo real. Antes o aro durava 0,6 s em 6 s, menos de meio ciclo; o repouso passou a `1,5 s`, limitado entre 10% e 30% da formação.

Exceção consciente à regra de tamanho final desde o primeiro quadro (ver lessons): só o Magnético Circular varia tamanho, só no aro, por pedido do usuário. Ele saiu do teste geral de tamanho e ganhou verificações próprias.

Verificação: 105 testes passaram, com tamanho entre 85% e 107% no aro, variação acima de 10 pontos, e tamanho final exato depois da captura. No navegador, o aro não se move entre 10% e 24% da formação e os pixels acesos variam de 28.284 a 29.978 (soma de brilho ±1,8%). Sem erros no console. Não publicado no Site privado.

## Magnético Circular · 27/11/2026

- [x] Criar o movimento `magnetic-ring`: aro de limalha e ímã subindo por baixo.
- [x] Registrar no menu, na normalização do projeto, na timeline e nos testes.
- [x] Conferir quadros, medir velocidades.

Pedido: versão circular do Magnético, começando num aro, com as partículas correndo até seus pontos no centro, como se o logo viesse do z-index 0 para cima se aproximando delas.

Modelo: o ímã não desliza, sobe. Em vista de cima isso vira escala (`1 − 0,45 × afastamento`) e alcance do campo (`1,35 × raio do aro × (1 − afastamento)`), com o mesmo `afastamento = (1 − τ)^1,6` do Magnético. A distância usada na atração é a radial entre a partícula no aro e o seu ponto no ímã, dividida pelo alcance atual.

Verificação: 105 testes passaram, com o novo teste conferindo partida no aro, direção do próprio lugar, borda capturada antes do centro, queda brusca de velocidade ao grudar e as partículas na mesma escala do ímã depois. Medição em 6 s: borda gruda perto de 0,92 s (pico de 1.829 px/s), meio perto de 1,12 s (1.569 px/s), centro perto de 1,42 s (1.496 px/s); depois seguem a no máximo 137 px/s enquanto o ímã cresce. No navegador, Paradigma Gradiente/Poeira em 10%, 14%, 17%, 20%, 24% e 30%: aro limpo, contorno do cabelo primeiro, rosto por último, cabeça montada em tamanho menor e crescendo. Saída, Looping e Comparar sem erros no console. Não publicado no Site privado.

## Ímã Preenche Primeiro o Lado que Chega · 27/11/2026

- [x] Fazer o lado da frente do desenho preencher antes do lado de trás.
- [x] Manter a partícula grudada depois que o ponto do ímã passa por ela.
- [x] Reescrever o teste, medir e conferir quadros.

Retorno do usuário: melhorou, mas os pontos precisam se atrair e preencher primeiro o lado da imagem que se aproxima. Causa: cada partícula repousava em volta do seu próprio lugar final, então todos os pontos do ímã estavam à mesma distância das suas partículas e o desenho inteiro preenchia junto, sem relação com o lado que chegava.

Mudança: a partícula repousa atrás do seu lugar, no caminho do ímã, deslocada `0,3 × espalhamento + 0,55 × largura × frente` (frente = 0 no lado de trás, 1 no lado que chega primeiro). A distância usada na atração passou a ser `hypot(max(0, quanto falta para o ponto passar), desvio vertical)`, que nunca volta a crescer, então a captura não se desfaz. Aproximação de 1,3 s para 1,6 s com `(1 − τ)^1,6`.

Verificação: 104 testes passaram, incluindo o lado da frente capturado antes do de trás. Medição em 6 s com âncoras em x = 250, 480 e 700: ordem trás, meio, frente invertida como esperado: a frente gruda perto de 1,0 s, o meio perto de 1,2 s e o de trás perto de 1,45 s. Amostras a cada 0,05 s registram 1.049, 979 e 1.144 px/s logo antes do contato e queda imediata para a velocidade do ímã (cerca de 650 a 840 px/s). No navegador, Paradigma Gradiente/Poeira: em 21,5% o rosto (lado direito) já está montado e o cabelo (lado esquerdo) ainda é névoa; em 25% a cabeça está completa e deslizando. Saída, Looping e Comparar sem erros no console. Não publicado no Site privado.

## Ímã que se Move, pelo Modelo do magnetic-elements · 27/11/2026

- [x] Ler o repo ToonRombaut/magnetic-elements (MIT, commit 2abe713).
- [x] Reescrever o Magnético com ímã em movimento, área de atração e deslocamento até a posição atual do ímã.
- [x] Reescrever o teste, medir velocidades, conferir quadros.

O que o repo faz: cada elemento tem um ponto de repouso. Se o cursor entra na `triggerArea` (200 px), o alvo vira `(cursor − centro) × magneticForce` (0,3); fora dela, zero. A posição persegue o alvo com lerp ciente de fps (`1 − fator^(Δ/100 ms)`). Não tem física: é um ímã que se move e um deslocamento proporcional na direção dele.

O que faltava nas quatro versões anteriores: o ímã nunca se movia. As partículas só convergiam no lugar, cada uma numa direção sorteada, sem nada que se lesse como um ímã chegando.

O que foi adaptado: o ímã é o desenho, entra pela esquerda com `(1 − τ)²` em 1,3 s. Em vez de força constante com gatilho binário, a atração é `((1/r² − 1/R²) / (1/rc² − 1/R²))²`, função só da posição do ímã, o que mantém busca e vídeo determinísticos sem o lerp com estado do repo.

Verificação: 104 testes passaram, com repouso até a aproximação, salto de mais de 100 px ao encontro do ímã, aceleração crescente até o contato, queda brusca de velocidade ao grudar, as duas partículas andando como um corpo rígido depois, 1,3 s reais em 6 s e 12 s e chegada exata. Partícula medida em 6 s: 30, 81, 162, 295, 517, 900 e 1.583 px/s a cada 0,05 s, depois 547 px/s grudada no ímã. No navegador, quadros em 10%, 17%, 20%, 23,5% e 28%; Saída, Looping e Comparar sem erros no console. Não publicado no Site privado.

## Ímã com Largada Simultânea e Campo de Atração · 27/11/2026

- [x] Soltar todas as partículas no mesmo instante, sem fila de captura.
- [x] Tempo de queda pela distância (campo do inverso do quadrado) e teste novo.

Retorno do usuário: os pontos devem ir ao encontro do desenho ao mesmo tempo; quem está longe resiste mais a sair da inércia, quem está perto chega muito rápido. Antes cada partícula esperava sua vez (até 87% da formação) e todas voavam por 0,24 a 0,40 s. Agora todas largam em 10% da formação, o percurso é `(1 − τ²)^(2/3)` e o tempo de queda é `2 s × (distância / 440)^1,5`.

Verificação: 104 testes passaram, com largada conjunta, razão de tempo ~8 para 4× a distância, queda de 1,24 s igual em 6 s e 12 s, compressão em formação de 1 s e chegada exata. Medição em 6 s, largada em 0,60 s: 80 px pousa em 0,16 s (pico 1.189 px/s), 200 px em 0,61 s (1.041 px/s), 320 px em 1,24 s (974 px/s); 0,05 s após a largada as velocidades são 190, 30 e 11 px/s. No navegador, quadros em 10%, 13%, 18% e 25%, Saída e Looping sem erros no console. Com a turbulência padrão tudo pousa até 1,84 s e o resto da duração fica parado.

## Salto do Ímã em Tempo Real · 27/11/2026

- [x] Fazer o salto durar segundos reais, sem esticar com a Duração.
- [x] Levar o tempo da formação da timeline até o desenho (`formationSpan` → `formationSeconds`).

Retorno do usuário: em 6 s a aproximação estava lenta demais para parecer física real. Causa: o salto valia 10–26% da formação, ou 0,6 a 1,6 s em 6 s. Agora vale 0,24 a 0,40 s fixos e a curva é `τ^3,5`.

Verificação: 104 testes passaram, incluindo salto abaixo de 0,45 s e mesma duração real em 6 s e 12 s. Partícula a 200 px, quadro a quadro em 60 fps: sai em 2,68 s, passa por 201, 598, 1.077 e 1.494 px/s e chega a 1.995 px/s no último quadro antes de parar em 2,95 s. No navegador, Entrada, Saída e Looping sem erros no console.

Observação da medição: a soma de pixels do quadro completo alternou entre dois valores (15.601.316 e 15.652.704) em todos os movimentos, inclusive Posições Fixas e Fluido. Não vem do Magnético. Suposição não confirmada: troca de rasterização do canvas após leituras com `getImageData`. A igualdade do quadro final é garantida pelos testes de posição, não por essa soma.

## Magnético com Resistência e Parada Seca · 27/11/2026

- [x] Trocar a curva do salto por resistência, arranque, aceleração e parada brusca.
- [x] Remover o recuo no contato e ajustar o teste.

Retorno do usuário: a primeira versão não lembrava ímã, faltava vencer a inércia, acelerar e parar bruscamente. Causa: a curva `(1 − τ²)^(2/3)` já andava 17% na metade do salto e o recuo de até 3 px amaciava a parada. Agora o percurso é `τ^4,5` e não há recuo.

Verificação: 104 testes passaram. Uma partícula a 200 px, em animação de 6 s: parada até 1,9 s, depois 8, 21, 44, 79, 133, 207, 309, 441 e 609 px/s a cada 0,1 s, e zero a partir de 2,9 s. No navegador o quadro em 100% é idêntico à Estática (35.252 pixels acesos, mesma soma). Não publicado no Site privado.

## Magnético como Ímã e Limalha · 27/11/2026

- [x] Trocar o estiramento radial com rebote por limalha espalhada capturada pelo desenho.
- [x] Reescrever o teste do movimento para o novo comportamento.
- [x] Conferir quadros no navegador e atualizar README e grafo.

Antes: as marcas partiam de um estiramento ao longo do raio a partir do centro, voltavam com rebote de até 10% e paravam em 60% da formação. Agora cada marca parte de um ponto sorteado a 25–100% do alcance (140 + 300 × turbulência px), espera conforme a distância, percorre o caminho com `(1 − τ²)^(2/3)` e pousa entre 22% e 90% da formação.

Verificação: 104 testes passaram; o do Magnético confere partida afastada, aproximação sem recuo, velocidade máxima no contato, a partícula próxima pousando antes e chegada exata. No navegador (`?qa`), Paradigma Gradiente/Poeira em 9%, 30%, 48% e 68%: névoa de limalha, depois a cabeça surgindo de dentro para fora, sem erros no console. Não publicado no Site privado.

## Comparação Lado a Lado · 27/11/2026

- [x] Conferir o visual bitmap em pixel existente (Bayer com quadrados).
- [x] Criar o modo Comparar com Pontilhismo e Bitmap no mesmo relógio.
- [x] Testar estática, animada com Grafo, adoção do visual e largura de celular.

Verificação: 104 testes passaram. No navegador (`?qa`), Paradigma Gradiente mostrou Pontilhismo com 2.951 marcas e Bitmap com 1.705. Reprodução com Grafo nos dois lados: 301 quadros em 2,5 s, desenho médio de 2,2 a 2,4 ms. Usar Bitmap aplicou Bayer, Quadrado e tamanho adaptativo 0 e fechou a comparação. Em 375 px o palco ficou 343 × 686, sem rolagem horizontal. Sem erros no console. Não publicado no Site privado.

## Pontilhismo da Colorpong e Movimento Grafo · 27/11/2026

- [x] Diagnosticar por que o Pontilhado não chega na referência (esfera pontilhada da Colorpong).
- [x] Criar a família Poeira: ruído azul com diâmetro único e espaçamento pela luz.
- [x] Criar o movimento Grafo, com núcleos, molas e ligações, e a opção Ligações.
- [x] Testar, conferir no navegador e atualizar README e grafo.

Diagnóstico: no Pontilhado o diâmetro vale `step × 0,62`, preso ao espaçamento da grade. No Volume, densidade 65% gera 2.090 pontos em grade sorteada; a 160% são 26.344 pontos menores que um pixel, que viram névoa cinza. A referência mantém o diâmetro e varia só a distância.

Verificação: 104 testes passaram. No navegador (`?qa`), Volume/Poeira gerou 3.337 pontos e Paradigma Gradiente 2.951; a 110% foram 16.710 pontos com desenho médio de 11 a 15 ms por quadro no Grafo, sem erros no console. Quadros conferidos em 8%, 15%, 25%, 42% e 100%. Não publicado no Site privado.

## Modo Estática Frontal · 26/11/2026

- [x] Ocultar controles de animação, giro e exportação de vídeo no modo Estática.
- [x] Mostrar o padrão final de frente, sem fase de loop, na prévia e nas exportações estáticas.
- [x] Validar troca de modos, persistência, imagens/exportações e publicar preservando ajustes.

Concluído: 101 testes passaram com execução serial. No navegador, alternar após rotação145° ou Símbolos em Loop voltou ao mesmo hash frontal1005047597. Nenhum controle de animação ficou visível em Estática e os controles retornaram em Animada. PNG exportado pixel-exato à prévia; SVG frontal conferido, com diferença média de rasterização0,351/255. Estática persistiu após recarregar. Publicação privada concluída, fonte`898748753e18b5569a851862c04918e8fad898b8`, com31arquivos conferidos por hash. Ajustes/fonte/variações preservados, sem erros no console. Grafo AST atualizado. Captura: output/estatica-frontal.jpg.

## Transformação Gradual da Imagem · 24/11/2026

- [x] Distribuir o refinamento visual por toda a duração, sem concentrar a redução dos módulos no início.
- [x] Fazer novos módulos surgirem por geometria contínua, preservando os anteriores e o resultado original.
- [x] Comparar quadros próximos e etapas intermediárias, validar loop/giro/exportação e publicar preservando o estudo.

Verificação: 101 testes passaram. Na comparação GPU de60intervalos, o maior delta médio de luminosidade entre quadros caiu de8,749 para1,180 (86,5% menor); o primeiro caiu de8,749 para0,000119. Fronteiras das oitavas apresentaram erro médio menor que0,000062 e o endpoint foi pixel-exato em1080/2160. Renderização p95 de1,9ms em1080 e3,2ms em2160. Vídeo WEBM1080×1080 com181quadros para a transformação de6s, sem erros no console.

Publicado privadamente com fonte`0c433f7e97a6d0ef18b0861d251082f113370472`;31arquivos conferidos por hash e sem arquivos de QA. Fonte, ajustes, reprodução e duas variações idênticos antes/depois da atualização. Grafo AST atualizado. Registro visual em output/transformacao-gradual.jpg e vídeo em output/revelacao-gradual.webm.

## Plano de 18/11/2026

- [x] Consultar contratos, grafo existente e referências visuais da conversa.
- [x] Definir app independente em `pattern-lab`, sem alterar o dashboard existente.
- [x] Implementar oito conversões reais, módulos customizáveis e demos de volume/símbolo.
- [x] Implementar upload, controles de tom, comparação de variações e persistência local.
- [x] Implementar movimento fluido, ondas, vórtice, formação e evolução entre padrões.
- [x] Incluir mosaico geométrico/ASCII, alternância de símbolos e formação em posições fixas.
- [x] Incluir relevo, ângulo manual, giro de 360° e giro após a formação.
- [x] Exportar PNG, SVG, vídeo e projeto reeditável com a imagem incorporada.
- [x] Verificar upload, diferenças entre padrões, animação, exportação e responsividade.
- [x] Atualizar grafo do projeto, sincronizar fonte e publicar Site privado.

## Critérios de Aceite

Imagem processada no navegador, sem upload de conteúdo para servidor. Arquivo com transparência e logo preta devem gerar marcas visíveis. Cada padrão tem uma regra própria de distribuição. Formação 100% corresponde à exportação estática. Projeto reabre imagem e parâmetros. Falha de armazenamento ou codec aparece com mensagem acionável.

## Revisão

Onze testes determinísticos do motor passaram. No navegador: SVG preto transparente convertido em 6.247 caracteres ASCII, PNG1080×1080 e SVG com 6.247 elementos de texto exportados, projeto reaberto com os parâmetros preservados. Vídeo VP9/WebM1080×1080 gravado com formação em posições fixas e giro final. Giro avulso completou360° e voltou ao ângulo inicial. Quadro de teste de320px: largura interna320px, scrollWidth320px e nenhum elemento fora da tela. Console sem erros.

Revisão funcional identificou e corrigiu duas condições de corrida: importações concorrentes agora só aplicam a seleção mais recente, e alterar o ângulo durante uma formação pausada passa a recalcular o ângulo-base da reprodução.

Grafo AST do projeto atualizado, sem chamadas de LLM. Fonte canônica emsrc/, indexada no grafo, e buildmjsreproduzdist/. Site privado publicado com sucesso em um Site privado (endereço omitido), versão2, fonte6d9c45591bd769125b9c406ddeed891e4cae45d5. Login do ChatGPT exigido pelo Site privado. Versão local mantida na porta5293 para preservar a sessão de edição aberta pelo usuário. Fonte canônica continua neste projeto, e a publicação usou uma cópia isolada para preservar o Git do dashboard.

Após a correção, continuando uma formação pausada a35%com ângulo90°o navegador manteve90°durante a formação. Projeto atual do usuário exportado como backup antes da abertura do link publicado.

## Logo da Paradigma · 18/11/2026

- [x] Incorporar o SVG fornecido como exemplo adicional, preservando Volume e Símbolo.
- [x] Copiar os assets no build e preservar proporção e seleção mais recente durante a carga assíncrona.
- [x] Abrir Paradigma na prévia e verificar conversão no navegador: 979 × 1.412, 2.535 marcas no mosaico com os ajustes atuais.
- [x] Atualizar a versão privada publicada.

SVG original, fonte e asset gerado idênticos. Sintaxe do app e build verificados. Botões dos três exemplos disponíveis no navegador. Publicação privada concluída com sucesso, fonte fe740db263156fe0e57d65fcf7b14f1f274a116f. Grafo AST atualizado.

## Fluidez da Formação · 18/11/2026

- [x] Instrumentar reprodução e desenho com tempos por quadro e por fase.
- [x] Reproduzir o engasgo com as configurações atuais e localizar a causa.
- [x] Corrigir o caminho responsável e comparar as mesmas configurações antes/depois.
- [x] Verificar resultado final, animação e exportação, atualizar o grafo e publicar.

Logs de diagnóstico identificados por `__DEBUG_LOG__` permanecem até confirmação do usuário.

Diagnóstico inicial: logo Paradigma, Pontilhado, cruzes, densidade83%, Vórtice e evolução habilitada. Reprodução6s,722quadros, desenho médio1,6ms/p951,8–2,0ms e intervalos máximos9,4ms. A descontinuidade era na trajetória entre padrões, em48%da formação: seed/depth/tone mudavam antes da posição e a curva desacelerava até parar em cada etapa. O relógio também descartava intervalos acima de64ms, amplificando engasgos em situações pesadas.

Correção: atributos do movimento e do relevo interpolados, trajetória spline com velocidade contínua nas passagens e suavização aplicada uma vez ao percurso inteiro. Relógio usa o intervalo completo entre quadros. Prévia e vídeo compartilham a mesma seleção de segmentos.

Verificação com o mesmo logo/configuração: 721 quadros em 6005,3 ms para 6 s, fase central com desenho médio de 1,75 ms, p95 de 2,1 ms e intervalo máximo de 9,3 ms. Sem erros no console. Vídeo WebM 1080 × 1080 exportado, 181 quadros codificados. Dezoito testes passaram, incluindo igualdade na fronteira, continuidade de velocidade e resultado final inalterado.

Grafo AST atualizado. Publicação privada concluída com sucesso, fonte b205eaabc4ea45c0d25132d199f8cf82561a8785. A sessão local foi recarregada com os ajustes do usuário preservados. Logs permanecem até confirmação da correção.

## Referências Bitmap no Mosaico · 18/11/2026

- [x] Definir repertórios Bitmap Tonal e Tramas Modulares dentro do Mosaico.
- [x] Implementar bitmap ordenado e biblioteca de 18 módulos com desenho compartilhado entre Canvas e SVG.
- [x] Integrar seleção visual de módulos e controle de preenchimento, preservando opções anteriores.
- [x] Verificar alternância, posições fixas, giro, persistência e exportação sem regressão de fluidez.
- [x] Atualizar o grafo e publicar a versão privada.

Verificação: 26 testes passaram. No navegador, Bitmap Tonal no volume reproduziu 480 quadros em 4.011,8 ms, com p95 de desenho até 2 ms. Tramas Modulares no logo, em posições fixas e alternância ativa, reproduziu 477 quadros em 4.016,1 ms, com p95 até 1,2 ms. Sem erros no console. SVG exportado com geometria vetorial e sem imagens raster. Projeto reaberto preservando repertório, módulo e preenchimento. Prévia mantém o logo Paradigma, os três exemplos anteriores e as 18 miniaturas disponíveis.

SVG verificado: 693 instâncias vetoriais, uma definição de módulo, nenhuma imagem incorporada. Grafo AST atualizado e publicação privada concluída com sucesso, fonte 017f2d332af63ac58900b16d427b982d0defaae0.

## Volume da Efígie da Paradigma · 18/11/2026

- [x] Examinar o SVG e definir o tipo de volume preservando perfil e óculos.
- [x] Gerar uma geometria com volume e uma prévia verificável.
- [x] Integrar como exemplo adicional na ferramenta e disponibilizar o arquivo do modelo.
- [x] Verificar desenho, giro e artefatos e atualizar o grafo.
- [x] Publicar os modelos na versão privada.

## Gradiente e Alternância Contínua · 18/11/2026

- [x] Adicionar o SVG com gradiente como exemplo, preservando as versões anteriores.
- [x] Implementar Símbolos em Loop com posições fixas e imagem completa desde o início.
- [x] Verificar pausa, ciclo contínuo, exportação e persistência.
- [x] Atualizar o grafo e a publicação privada com os modelos e a nova animação.

Revisão: relevo com 44.316 faces/9 componentes e busto estilizado com 92.864 faces/25 componentes. GLB e OBJ verificados, geometria fechada e finita; GLB baixado pelo navegador idêntico ao asset. Relevo preserva silhueta e vazios do SVG. Busto com rosto, cabelo e óculos; anatomia oculta interpretada. Perfil do relevo suavizado por Poisson e normais recuperadas para remover cristas; abertura do cabelo do busto ajustada para eliminar uma borda serrilhada no rosto.

32 testes passaram. Viewer conferido em 320 px e desktop, giro completo, transferência de vista PNG para o laboratório e seleção dos exemplos anteriores disponíveis. Gradiente é cópia exata do SVG fornecido e conserva o canal alfa. Loop conferido por vários períodos, com imagem completa, pausa e reabertura do projeto na mesma fase (55%). SVG vetorial exportado com 694 instâncias/18 definições e sem imagem raster; PNG e WebM 1080 × 1080 exportados, vídeo com 121 quadros. Sem erros no console no fluxo do gradiente/loop. Ajustes atuais do usuário e sua variação anterior preservados no recarregamento. Grafo AST atualizado com 3.142 nós, excluindo a biblioteca Three.js de terceiros.

Publicação privada concluída com sucesso em 18/11/2026, fonte `976d4e5ea70d96e50ad8387373a376b537eda91f`. Pacote verificado contra os hashes dos assets canônicos, sem arquivos de QA ou runtime Python. Audiência permaneceu restrita ao proprietário.

## Loop Universal, Mais Densidade e Fonte 3D Real · 18/11/2026

- [x] Ampliar o loop às oito famílias e adicionar variação de densidade controlável.
- [x] Aumentar densidade até 300%, mantendo a escala anterior até 100%.
- [x] Distribuir marcas diretamente nos triângulos das malhas, com frente, laterais e verso.
- [x] Integrar seleção da malha, rotação XYZ real, persistência e exportações.
- [x] Verificar os oito padrões, volume, giro, loop e alta densidade; atualizar grafo e publicação privada.

- [x] Adicionar Tamanho Adaptativo com detecção de detalhes em imagens e curvatura da malha.
- [x] Manter troca de repertórios no Mosaico até os últimos 10% da formação.

Verificação parcial: 48 testes passaram. No navegador, todas as oito famílias mantêm Símbolos em Loop; reabertura de projeto recupera type=mesh/modelId=relief, e a vista lateral mostra espessura real. Retícula 3D com 37.730 marcas em loop apresentou desenho médio ~8 ms, p95 até 13,3 ms e intervalos máximos ~25 ms. Sem erros no console.

Verificação final de exportação: projeto denso salvo com source.type=mesh, modelId=relief, density=300 e adaptiveSize=0.7; 132.010 marcas no campo, SVG com 65.983 círculos visíveis e sem imagem raster incorporada. WebM nativo 1080 × 1080 com formação, alternância Bitmap e giro, 121 quadros. Estudo anterior do usuário preservado como Pontilhado · Cruz e projeto de backup em Downloads.

Concluído: 48 testes passaram; controles em 320 px sem transbordamento (campo de variação 288 px), fonte geométrica e duas variações preservadas no editor do usuário, giro 360° nativo concluído e retornando ao ângulo inicial. Captura final em output/real-3d-interface.jpg. Grafo AST atualizado (3.187 nós). Publicação privada concluída com sucesso, fonte `7374f7e086107d65e05eec58a83b24d97cfeb9e1`; pacote verificado por hashes contra fonte canônica e sem arquivos de QA/runtime.

## Tamanho Final desde o Início da Formação · 18/11/2026

- [x] Retirar crescimento e encolhimento da formação e das transições entre famílias.
- [x] Usar os tamanhos finais adaptativos como referência da prévia e do vídeo.
- [x] Verificar posições fixas, movimentos fluidos, mosaico e malha 3D; atualizar grafo e publicação.

Verificação: 51 testes passaram, incluindo raios finais desde o primeiro quadro visível nas oito famílias/quatro movimentos, transições com tamanhos distintos, surgimento/desaparecimento por opacidade, malhas 3D e células ASCII/Bitmap/Tramas. Limites entre campos continuam sem salto, usando a mesma referência final da aplicação. Prévia e exportação de vídeo conferidas no navegador sem erros; sessão do usuário recarregada com Retícula/Paradigma e formação pausada em33% preservadas. Grafo AST atualizado.

Publicação privada concluída com sucesso em 18/11/2026, fonte `f6b6304f480bed413e17f41cc9af86e57f64a2fd`. Pacote conferido contra os hashes da fonte canônica, sem arquivos de QA ou runtime.

## Origem Central da Densidade

- [x] Fixar origem, índices e sementes da grade 2D no centro da imagem.
- [x] Centralizar a amostragem 3D nos eixos do modelo, preservando a superfície.
- [x] Verificar centro estável entre densidades, atualizar grafo e publicar.

Verificação: 56 testes passaram. Regressões verificam célula0:0 fixa em480,480; coordenadas normalizadas pelo espaçamento, IDs e sementes estáveis entre densidades; fases Bayer/Grade negativas; difusão dentro dos limites e pivô3D480,480,0 com amostras na superfície. No navegador, Gradiente/Mosaico/Bloco conferido em150%,255%,300% e retorno255% com5.055marcas, sem erros no console.

Publicação privada concluída, fonte `4cfa7cb0d63f86becdc734511fe95bfb59eb3d39`. Versão publicada recarregada com Gradiente/Mosaico/Bloco, densidade255%, formação100% e ajustes do usuário preservados. Captura em output/densidade-centralizada.jpg. Grafo AST atualizado.

## Interface Compacta e Composição da Animação · 24/11/2026

- [x] Reunir exportações no topo, salvar por ícone e tornar lateral independente/recolhível.
- [x] Compactar origem/construção, realçar Estudos e módulos dos previews, ocultar exemplo 3D.
- [x] Combinar entrada, saída e loop contínuo com persistência e uma timeline compartilhada.
- [x] Adicionar revelação da imagem por densidade, com o mesmo resultado no vídeo.
- [x] Verificar controles, combinações, exportação e responsividade, atualizar grafo e publicar.

Verificação: 76 testes passaram. No navegador, origem compacta e troca por arquivo verificadas; estudos mudam seleção sem perder exemplos, miniaturas permanecem24×24 com módulos ampliados, laterais rolam separadas e recolhem. Entrada+saída termina com zero pixels fora do fundo. Loop atravessou três períodos mantendo a composição e retomou projeto na fase idêntica (hash do canvas igual). Quadro100% Revelar Imagem idêntico à comparação Original (hash345538534 nos dois). Vídeo WEBM1080×1080 exportado com entrada e um ciclo completo. Layout e popover sem transbordamento em390px.

Publicação privada concluída com sucesso, fonte`3cef3ab88bbece956d359eaaebac2731a31f266c`. Pacote conferido contra fonte canônica e sem artefatos de QA/runtime. Sessão publicada preservou Gradiente/Nuvem/Traço, densidade106%, tamanho1,51×, movimento fixo e ausência de variações. Popover publicado conferido e fechado, sem erros no console. Capturas em output/interface-compacta.jpg e output/exportar-popover.jpg. Grafo AST atualizado. Vídeo de entrada+loop4s conferido com163quadros/5,413s.

## Encontro da Entrada com o Loop · 24/11/2026

- [x] Formar diretamente para o primeiro quadro real do loop, incluindo símbolos, tamanho e densidade.
- [x] Remover a troca posterior à formação e validar continuidade nas famílias e repertórios.
- [x] Conferir prévia/vídeo, atualizar grafo e publicar preservando ajustes.

Verificação de continuidade no navegador:22 combinações das oito famílias/quatro repertórios, com e sem relevo estimado, produziram zero diferenças de pixel entre a última entrada e o primeiro loop.

Concluído:80 testes passaram, incluindo endpoint idêntico para8famílias/4repertórios, fontes2D/3D, fases e densidades distintas. Prévia e vídeo usam o mesmo compositor corrigido. Publicação privada concluída, fonte`575dc02bb323b00ef89e885618b21d5ccd180201`, pacote verificado por hashes. Sessão preservou Mosaico Geométrico, densidade51%, entrada+loop, posição31% e duas variações. Sem erros no console. Captura em output/entrada-loop-continuo.jpg. Grafo AST atualizado.

## Refinamento da Interface por Comentários · 24/11/2026

- [x] Renomear para Laboratório de Padrões e simplificar ações do cabeçalho.
- [x] Converter Estudos em dropdown e esclarecer os controles de símbolos.
- [x] Remover controles/textos dispensáveis e comentar a interface de variações sem perder dados.
- [x] Usar duração numérica, animação/movimento inline e transporte com ícones.
- [x] Verificar edição, duração, persistência, responsividade e publicação.

Verificação:82 testes passaram. Três ações do cabeçalho com44px/raio12, Estudos por mouse/teclado e seleção acessível conferidos. Animação/Movimento/Duração alinhados em950px, sem transbordamento em320px; Play/timeline/Restart na ordem solicitada. Duração2,7s reaberta sem arredondar para os presets antigos. Duas variações sobreviveram ao ciclo abrir/salvar com interface comentada. Vídeo nativo0,5s exportado (16quadros, timestampfinal0,524s). Sem erros no console.

Publicação privada e renomeação do Site concluídas, fonte`315d4c959ef8cad948e53707ae4041f31350df02`. Pacote conferido por hashes, sem arquivos de QA. Sessão publicada preservou Mosaico Geométrico/densidade51%/duração6s/entrada+loop/posição31%. Projeto salvo da versão publicada confirmou duas variações preservadas apesar da seção comentada. Captura em output/laboratorio-refinado.jpg. Grafo AST atualizado.

## Menus, Previews e Densificação Real · 24/11/2026

- [x] Usar popovers custom em todos os seletores, com previews de construção e miniatura da origem.
- [x] Remover a legenda do loop e preservar acessibilidade/seleção nos novos menus.
- [x] Substituir fade por refinamento geométrico com orçamento linear de densidade.
- [x] Combinar Revelar Imagem e Girar 360° para revelar uma vez e continuar girando a imagem revelada.
- [x] Verificar início/fim, loop reversível, desempenho, exportação e preservar os estudos antes de publicar.

Concluído: 101 testes passaram. Menus personalizados com previews e seleção por teclado conferidos, miniatura48px restaurada e legenda do loop removida. Densificação GPU com partições lineares, retorno idêntico ao buscar a mesma fase e sem apagamento inicial dos pontos. Giro mantém a imagem original revelada sobre superfície com altura suavizada, sem serrilhas em45°/180°; hashes0°/360° idênticos. Mediana1ms/p952,4ms para40quadros de giro1080px no navegador de QA. Vídeo nativo1080×1080 exportado com84quadros, entrada+revelação+volta completa, sem erros no console.

Publicação privada concluída, fonte`3706d4c3ee11acf95e8596bec032396b97316cb4`. Pacote com31arquivos funcionais conferidos por hash, sem metadados do sistema nem artefatos de QA. Projeto publicado preservou fonte, todos os ajustes, tempo decorrido e duas variações. Ângulo salvo de23,492° permanece coerente ao reabrir projetos com a nova sequência. Grafo AST atualizado. Capturas: output/menus-construcao-publicados.jpg e output/logo-revelado-giro.jpg.
