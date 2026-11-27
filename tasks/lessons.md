# Aprendizados

## Modo Estática

- Estática é uma apresentação final própria: padrão completo, frontal e sem fase de loop. Não basta pausar a animação no último ângulo.
- Controles de entrada, loop, duração, giro e vídeo só aparecem em Animada. Prévia, PNG e SVG devem usar a mesma orientação estática.

## Suavidade Perceptual da Transformação

- Contagem linear de milhões de células não produz uma transformação visual uniforme: ela concentra quase toda a redução visível dos módulos nos primeiros quadros. Distribua as oitavas de detalhe pelo tempo e compare os quadros, além da fórmula.
- Uma subdivisão não deve trocar instantaneamente um módulo por quatro. Faça os filhos surgirem geometricamente em momentos escalonados e preserve os ancestrais; todos os filhos devem terminar antes do próximo nível.
- Valide início, fronteiras de níveis e endpoint com pixels reais da GPU. Um teste de contagem pode passar enquanto a animação continua visualmente drástica.

## Revelação e Giro da Imagem

- Ao girar uma imagem com relevo, derive a altura em uma textura suavizada separada da cor. Extrair Z diretamente de contornos duros cria degraus e serrilhas na superfície, mesmo com uma malha densa.
- Giro após a revelação deve preservar imageReveal=1 nos ciclos seguintes. A revelação é uma etapa inicial, e a rotação usa seu próprio período contínuo.
- Ao alterar a composição temporal, reabra projetos a partir do ângulo visível salvo e derive a origem da rotação da nova fase. Reutilizar apenas a origem antiga pode mostrar um ângulo diferente do controle.

## Fluidez da Formação · 18/11/2026

- Verificar tempo dos quadros ao longo de toda a formação, especialmente no meio e durante a alternância de símbolos. Uma imagem estática correta e um vídeo exportado não comprovam fluidez da prévia.
- Comparar desempenho com a imagem, o padrão e a densidade reais da sessão do usuário.

## Fonte 3D e Loop · 18/11/2026

- Um movimento disponível no seletor geral precisa respeitar a família escolhida. Não forçar Mosaico ao ativar um loop geral; testar todas as famílias e a variação de densidade.
- Para padrões com rotação 3D real, distribuir marcas diretamente na superfície da malha, incluindo laterais e verso. Uma captura sombreada pode servir de miniatura, mas não pode ser usada como fonte dos pontos ou da profundidade.
- Não tratar 100% como limite absoluto de densidade. Permitir resolução espacial mais alta e validar o efeito e o desempenho nas famílias mais esparsas.

## Tamanho na Formação · 18/11/2026

- O tamanho adaptativo pertence à composição final e deve estar presente desde o primeiro quadro da formação. Não acrescentar escala temporal de entrada, revelação ou desaparecimento; formar por posição e opacidade. O loop com variação de densidade é um movimento separado e mantém seu controle próprio.

## Pivô da Densidade

- Centralizar apenas a caixa da grade não fixa o pivô da densidade. Índices, sementes, jitter e fases dos padrões também precisam usar coordenadas assinadas relativas ao centro, com uma célula central estável. No 3D, usar o centro do modelo em cada plano de amostragem.

## Controles e Estados da Exploração · 24/11/2026

- Todo estudo e toda família precisam expor seleção inequívoca. Aumentar a escala do módulo dentro da miniatura, preservando a dimensão do componente.
- Controles numerosos pedem versão compacta e painéis com rolagem independente. Agrupar exportação em uma ação no topo.
- Entrada, saída e loop são etapas independentes. Loop desabilita saída e executa entrada uma única vez. Prévia, pausa, busca e exportação compartilham o mesmo relógio.
- Conferir o quadro original revelado contra a comparação nativa no navegador. Uma camada raster intermediária pode mudar o alfa mesmo com o desenho aparentemente igual.

## Continuidade da Entrada · 24/11/2026

- A entrada precisa ter como destino o primeiro quadro real do movimento seguinte. Suavizar uma troca depois da formação não garante encaixe: símbolos, tamanhos, opacidades e densidade do destino precisam ser iguais aos do loop.

## Economia e Clareza dos Controles · 24/11/2026

- Manter o mesmo raio nas ações de uma mesma barra e preferir ícones nas ações recorrentes de salvar, exportar e reproduzir.
- O nome de uma opção deve explicar o momento em que atua. A variação de símbolos da entrada não é o mesmo controle que o movimento contínuo do loop.
- Recursos suspensos devem sair do DOM ativo, preservando o código comentado e os dados existentes. Não deixar referências obrigatórias a elementos retirados da interface.

## Revelação por Densidade · 24/11/2026

- Aumentar a densidade não é misturar a textura com uma fotografia. A revelação precisa acrescentar/refinar geometria visível, com módulos menores e mais numerosos, mantendo opacidade e cor da amostra, sem crossfade global para a origem.
- Um seletor com preview só ajuda se a textura puder ser identificada. Mostrar amostras ampliadas no campo e no menu, e manter a miniatura real da origem disponível.

## Movimento de Ímã · 27/11/2026

- "Ímã" se reconhece pelo perfil de velocidade, não pela trajetória: parado resistindo, arranque, aceleração crescente e parada seca no contato. Qualquer desaceleração, recuo ou rebote no fim desfaz a leitura.
- Conferir o movimento medindo px/s de uma partícula ao longo do tempo. Quadros parados mostram posição, não aceleração.
- Movimento físico rápido (salto, impacto) dura segundos reais. Amarrar ao percentual da timeline faz o salto ficar lento quando a duração é longa; a duração deve espalhar os eventos, não esticá-los.
- Um ímã só se lê como ímã se ele se move. Partículas convergindo no lugar, por mais correta que seja a curva, parecem apenas uma formação. O que vende o efeito é a limalha saltar ao encontro de algo que chega e depois andar junto com ele.
- Quando o usuário rejeita o mesmo movimento várias vezes, parar de ajustar a curva e procurar o que falta no modelo. Pedir ou buscar uma referência em código antes da terceira tentativa.
- Exceção à regra de tamanho final desde o primeiro quadro: no Magnético Circular as partículas respiram em tamanho e opacidade enquanto esperam no aro (pedido do usuário em 27/11/2026). A respiração some com a captura; a marca grudada tem o tamanho final exato.
