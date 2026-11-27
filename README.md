# Laboratório de Padrões

Ferramenta de exploração visual para branding. O upload e todo o processamento acontecem no navegador, sem serviços de conversão. O visualizador 3D inclui uma cópia local do Three.js, sem CDN.

## Abrir Localmente

Na pasta `pattern-lab`:

```sh
node build.mjs
python3 -m http.server 5293 --bind 127.0.0.1 --directory dist
```

Acesse <http://127.0.0.1:5293/>. O manifesto `.openai/hosting.json`, que identifica o Site privado publicado pelo plugin Sites, fica fora do repositório.

## Explorações

- Estática mostra o padrão completo de frente, sem fase do loop ou giro. Oculta transporte, opções de animação, alternância na entrada, rotação e exportação de vídeo. Os ajustes de Animada permanecem guardados ao alternar entre modos, e a escolha de modo é salva no rascunho.
- Estudos de Volume, Símbolo e logo da Paradigma disponíveis em menu, com seleção visível e Paradigma Gradiente como opção inicial. A origem selecionada mantém miniatura à esquerda e ação Trocar Imagem. O SVG original da Paradigma está em `src/assets/paradigma.svg` e mantém a proporção original.
- O acesso a Paradigma 3D está oculto temporariamente na interface. O visualizador preservado abre dois modelos reais: um relevo com o contorno do SVG e um busto estilizado com cabeça, cabelo e óculos. O busto interpreta a anatomia que o desenho não informa. Oferece vistas de frente, perfil e costas, giro de 360°, GLB e OBJ.
- Usar Modelo em 3D transfere a geometria GLB para o laboratório. Todas as famílias distribuem marcas diretamente nos triângulos da superfície, incluindo frente, laterais e verso. A miniatura é apenas visual; não participa da geração dos pontos ou da profundidade.
- Nove famílias: Poeira, Pontilhado, Retícula, Bayer, Difusão, Grade, Hachuras, Nuvem e Mosaico de Símbolos.
- Poeira é pontilhismo de ruído azul: todos os pontos têm o mesmo diâmetro e nenhum encosta no vizinho. A luz muda só a distância entre eles, o que dá volume sem grade aparente. Não tem identidade de célula, então mudar a densidade redistribui os pontos. Em fontes 3D usa a distribuição do Pontilhado.
- Cinco módulos individuais: círculo, quadrado, losango, traço e cruz.
- Mosaico com repertório geométrico ou caracteres ASCII editáveis. Os símbolos alternam durante a formação e se estabilizam na versão final. A alternância pode ser desligada.
- Bitmap Tonal usa níveis de uma matriz Bayer 8 × 8. Tramas Modulares oferece 18 módulos com xadrezes, cruzes, grades, faixas, diagonais, dispersão e quadrados concêntricos. A mistura tonal escolhe módulos pela luminosidade, e cada módulo também pode ser escolhido como resultado final.
- Preenchimento controla a presença da trama, inclusive em logos de cor sólida. O tamanho dos módulos bitmap fica entre 0,4× e 1× e é lembrado separadamente do tamanho usado nos demais repertórios.
- A grade de densidade expande e contrai em torno do centro. A célula central, os índices, as sementes e as fases dos padrões usam essa mesma origem, inclusive nas superfícies 3D.
- Densidade até 300%: a escala original é preservada até 100%; acima disso o espaçamento continua diminuindo. Tamanho Adaptativo mantém marcas maiores em regiões uniformes e reduz as marcas nos detalhes. Em imagens, usa variação local de luminosidade; em malhas, curvatura das normais. Contraste, exposição, meios-tons, inversão, cores e redistribuição continuam disponíveis.
- Na formação, cada marca já usa seu tamanho final adaptativo desde o primeiro quadro. Movimento, evolução entre padrões e revelação alteram posições, formatos e opacidade, sem crescimento ou encolhimento de entrada/saída. Prévia e vídeo usam a mesma referência final.
- Duração numérica de 0,5 a 20 segundos, preservada na prévia, reabertura de projetos e vídeo.
- Comparar mostra dois visuais lado a lado, Pontilhismo (Poeira com círculos) e Bitmap (Bayer com quadrados, sem tamanho adaptativo). Os dois usam a mesma imagem, densidade, tom, cores, movimento e relógio da animação. Usar Pontilhismo ou Usar Bitmap adota o visual e fecha a comparação. Escolher uma família ou um formato também fecha. As exportações continuam usando o ajuste atual, não a comparação. Cada lado vai direto ao seu visual, sem Evoluir Padrões.
- Movimento Magnético: segue o modelo de [ToonRombaut/magnetic-elements](https://github.com/ToonRombaut/magnetic-elements): um ímã que se move, uma área de atração em volta dele e um deslocamento em direção à posição atual do ímã. Aqui o ímã é o desenho inteiro, que entra pela esquerda, passa por cima de uma névoa de limalha em repouso e freia até parar no lugar. Cada ponto do ímã recolhe a sua partícula quando passa por ela, então o lado da frente do desenho (o que chega primeiro) preenche primeiro e o de trás por último. Para isso a partícula repousa atrás do seu lugar no caminho do ímã, tanto mais atrás quanto mais à frente ela fica no desenho (até 55% da largura da imagem). A atração cresce com o inverso do quadrado da distância até o ímã, elevada ao quadrado: de longe a limalha quase não se mexe, de perto ela salta ao encontro do ímã, gruda e continua grudada depois que o ponto passa. No contato perde a velocidade do salto de uma vez e segue na velocidade do ímã. A aproximação dura 1,6 s reais depois de um repouso de 10% da formação; a Duração não a estica, só uma formação curta demais a comprime. Turbulência controla o espalhamento (60 a 160 px) e, com ele, o raio de captura (1,1×) e o alcance do campo (2,6×). Partículas que cairiam fora do quadro são dobradas para dentro.
- Movimento Magnético Circular: a limalha espera num aro (raio de 44% do quadro), cada partícula na direção do seu próprio lugar. O desenho é o ímã e vem de baixo, como se subisse do z-index 0 até o plano das partículas: visto de cima ele cresce de 55% para 100% do tamanho, e o alcance do campo cresce junto. A borda do desenho é a parte mais próxima do aro e preenche primeiro; o centro é o mais distante e preenche por último. A curva de atração é a mesma do Magnético: quase nada de longe, salto acelerado de perto, e no contato a partícula gruda e segue com o ímã enquanto ele termina de subir. Enquanto espera no aro, cada partícula respira de leve em tamanho (87% a 106%) e opacidade (até 13% a menos), num ciclo de 1,8 s que percorre o aro como onda; a respiração some conforme a partícula é capturada, e a marca grudada tem o tamanho final exato. É a única formação em que o tamanho varia antes do quadro final, por pedido. O aro fica parado por 1,5 s reais (entre 10% e 30% da formação) e a aproximação dura 1,6 s. Turbulência engrossa o aro (6% a 20% do raio) e solta a mira (até 0,3 rad).
- Movimento Grafo: os pontos se agrupam em núcleos que estouram do centro, passam do alvo, voltam e se acomodam, como um grafo de notas visto de longe. Ligações desenha as arestas entre pontos e núcleos durante a formação; elas somem antes do quadro final. Turbulência controla o balanço e o giro. Não combina com Evoluir Padrões.
- Formação fluida, ondas, vórtice ou posições fixas. No movimento fixo, a densidade cresce sem deslocar as coordenadas das marcas. No Mosaico, os quatro repertórios alternam seus formatos durante a formação, acomodando o símbolo final apenas nos últimos 10%.
- Entrada, Saída e Looping são etapas combináveis. Looping desabilita Saída e executa Entrada apenas uma vez, quando selecionada. A entrada forma diretamente o primeiro quadro real do loop, com os mesmos símbolos, dimensões e densidade, sem uma conversão intermediária. Sem entrada, a composição já aparece formada.
- Revelar Imagem distribui a redução dos módulos por toda a duração. O detalhe avança por oitavas em vez de concentrar o refinamento nos primeiros quadros. Novos módulos surgem por crescimento geométrico escalonado, mantendo os anteriores por baixo; as passagens entre níveis permanecem contínuas, sem fade para a imagem original. Prévia e vídeo compartilham a mesma composição. Em loop, o caminho se repete de forma reversível. Com giro após a revelação, a imagem se revela uma vez e permanece revelada durante o giro.
- Símbolos em Loop funciona nas oito famílias e mantém as coordenadas fixas na alternância contínua. A entrada é opcional. Preserva a distribuição da família escolhida enquanto alterna formatos e varia tamanho/presença pelo controle Variação de Densidade. Hachuras preservam sua orientação e linguagem de traços. O controle Ciclo determina o período; Pausar congela a fase, guardada no projeto e nas variações. Nas fontes 3D, o ângulo manual e o giro continuam disponíveis; iniciar um giro pausa o loop na fase atual.
- Giro de 360°, ângulo manual e giro após a formação. Fontes 3D usam XYZ e normais reais, iluminação e seleção das faces visíveis; profundidade estimada é ocultada. Fontes de imagem mantêm a projeção de relevo estimado. A vista a 360° coincide com a vista a 0°.
- Com Revelar Imagem, Girar 360° ativa o loop de rotação: entrada opcional, revelação única e voltas contínuas com a imagem completa. A opção Após a Revelação também pode ser combinada com uma reprodução finita ou saída. A imagem gira como superfície texturizada com relevo, com verso espelhado, sem reconversão em pontos.
- A interface de variações está comentada temporariamente. As variações existentes continuam no rascunho e nos projetos salvos para futura reativação.

## Exportações e Persistência

Abrir é a ação de importação. Salvar Projeto e Exportar usam botões de ícone com o mesmo raio. Exportar, à direita, abre as opções de PNG, SVG, vídeo, resolução e transparência. Os seletores usam menus popover personalizados, com seleção, navegação por teclado e previews dos repertórios de Construção. O painel de controles é recolhível e rola separado da prévia. Sliders de Construção usam a versão compacta, mantendo valores editáveis.

- PNG final em 1080, 1920 ou 2160 px, com fundo ou transparência.
- SVG final com marcas individuais e caracteres editáveis, inclusive na projeção rotacionada.
- Vídeo via MediaRecorder, em WebM ou MP4 conforme o navegador. Inclui formação, alternância e giro quando selecionados. Gravação requer aba visível e usa fundo opaco.
- Projeto `.materia.json` incorpora imagem, ajustes e variações. Fontes 3D guardam o identificador da malha incluída no aplicativo e a orientação; reabrir carrega novamente a geometria, sem usar a miniatura como fonte.
- Rascunho salvo em IndexedDB na origem atual. Não é sincronizado entre localhost e o Site publicado. Use o projeto para transferir.

Em Estática, PNG e SVG exportam o padrão completo de frente, igual à prévia. Em Animada, preservam o ângulo escolhido. Vídeo registra a sequência. O quadro inicial da formação pode ser examinado pelo controle de formação em Animada.

Em Símbolos em Loop, PNG e SVG pausam e exportam o quadro exibido. Sem entrada, o vídeo de loop percorre um ciclo completo a partir da fase configurada, sem pausa no final. Com entrada, inclui a entrada uma vez e depois um ciclo completo. Projetos e variações preservam a posição pausada da reprodução.

## Estrutura

- `src/index.html`, `src/style.css`: interface responsiva em português.
- `src/app.mjs`: upload, edição, reprodução, variações e persistência.
- `src/engine.mjs`: análise de luminosidade, retículas, projeção e desenho.
- `src/exporters.mjs`: downloads e gravação com cancelamento.
- `src/timeline.mjs`: composição de entrada, saída, loop, revelação e busca, compartilhada pela prévia e pelo vídeo.
- `src/presentation.mjs`: composição compartilhada pela prévia e pelo vídeo, entrada, loops e revelação fiel do original.
- `src/density-reveal.mjs`: subdivisão espacial progressiva, emergência geométrica dos módulos e renderização GPU com ancestrais preservados, sem reconstruir campos a cada quadro.
- `src/dropdowns.mjs`: menus popover de seleção com previews e controles nativos preservados para compatibilidade com projetos.
- `src/mosaic-tiles.mjs`: geometria dos módulos e atlas de desenho compartilhado, com cache limitado por cor. O SVG mantém retângulos editáveis em definições e instâncias vetoriais.
- `src/modelo.html`, `src/modelo.mjs`, `src/modelo.css`: visualizador das malhas 3D e transferência da referência da geometria para o laboratório.
- `src/mesh-field.mjs`: extração dos triângulos transformados do GLB, amostragem baricêntrica no plano dominante, normais/material, curvatura e campos de padrões 3D; caches limitados.
- `src/assets/models/`: GLB, OBJ e metadados das esculturas. `tools/build-paradigma-relief.py` e `tools/build-paradigma-bust.py` reproduzem os modelos com Python. As dependências de geração estão fixadas em `tools/requirements-models.txt`.
- `src/assets/vendor/three/`: Three.js 0.187.0 e addons, distribuídos sob a licença MIT incluída. A biblioteca de terceiros fica fora do grafo de código autoral.
- `build.mjs`: copia a fonte canônica para `dist/` sem dependências.
- `tests/engine.test.mjs`: regressões determinísticas sem dependências.

## Verificação

```sh
node --test tests/*.test.mjs
node --check src/app.mjs
node --check src/engine.mjs
node --check src/exporters.mjs
```

Cobertura: nove distribuições, espaçamento mínimo e tamanho único da Poeira, formação em grafo com chegada exata, mosaico com múltiplos símbolos, ASCII/escape de SVG, alternância com resultado final estável, âncoras fixas, projeção 0°/360°, espessura lateral, campos vazios, difusão sobre pixels pretos e logos pretas transparentes.

Regressões da animação verificam continuidade de posição e velocidade nas trocas de padrão, inclusive com relevo, e o avanço integral do tempo após quadros lentos. As marcas interpolam também os dados de turbulência e profundidade. Logs `DEBUG:animation:playback` resumem o tempo por fase e permanecem disponíveis até a confirmação da correção.

## Licença

O código é distribuído sob a licença MIT, em [LICENSE](LICENSE).

Ficam fora dessa licença:

- A marca da Paradigma: os arquivos `src/assets/paradigma.svg`, `src/assets/paradigma-gradiente.svg` e os modelos em `src/assets/models/`. Eles estão aqui como exemplo da ferramenta e continuam com todos os direitos reservados à Paradigma Education.
- O Three.js em `src/assets/vendor/three/`, que segue a licença MIT dos seus autores, incluída na mesma pasta.

Suporte: hello@viniciusramos.com

## SVG com Gradiente

O exemplo Gradiente usa `src/assets/paradigma-gradiente.svg`, uma cópia exata do arquivo fornecido. O gradiente radial varia a transparência do branco. A amostragem multiplica a luminosidade pela transparência, preservando essa diferença na densidade e nos módulos em vez de transformar o desenho em uma silhueta sólida.
