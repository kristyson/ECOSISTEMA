# Movimento e cena tridimensional

Publicação Cloudflare a7eb7ea7-9596-432e-9296-05a2957a3352. Rolagem desktop com Lenis 1.3.29, toque nativo preservado. Âncoras com compensação do cabeçalho, modais excluídos da interpolação. Instância destruída ao sair do portal e quando o dispositivo solicita movimento reduzido.

Pavilhão com bordas suavizadas, grão procedural de calcário, materiais físicos de bronze e laca, ambiente de estúdio PMREM gerado localmente, esfera translúcida e sombras PCF no desktop. Modelo de amonite original em BufferGeometry com nervuras, geometria reduzida no celular. Sem modelos externos, HDRs ou imagens geradas por IA. Cena continua ilustrativa, sem representar acervo ou edifício reais.

Câmera com curva Catmull-Rom e aproximação em duas etapas no Explorar. Troca de textos em opacidade sem sobreposição simultânea, seções com entrada progressiva e microinteração das fotos. Render suspende fora da tela ou em aba oculta; resolução e detalhes limitados em telas pequenas. Movimento reduzido usa cena estática e remove animação das entradas.

Compilação passou. Prévia inspecionada em desktop e 390 × 844; ajustados enquadramento, cabeçalho e transição. Em produção: wheel avançou 720 pixels com Lenis ativo e selecionou o segundo texto sem sobreposição; canvas renderizou sem fallback; Explorar aproximou a escultura e link da loja carregou catálogo. Console sem erros/avisos na conferência publicada. Não foi realizado benchmark em aparelhos físicos; fluidez depende do hardware e navegador.

## Correção do modelo

Faces invertidas e extremidades abertas corrigidas. Modelo fechado com normais externas, validado em duas resoluções por tests/ammonite.test.mjs. Rotação substituída por oscilação e inclinação suaves para preservar a leitura da espiral. Entradas escalonadas e brilho de passagem nos cartões refinados; movimento reduzido preservado. Compilação e dois testes passaram. Cena publicada conferida visualmente sem erros no console. Versão 0053f543-c83b-4987-8ae4-019ffba81087.

## Giro completo

Oscilação substituída por rotação contínua em um único sentido, velocidade de 2π/20 rad/s (aproximadamente 20 segundos por volta em renderização normal), sem alternar o sentido. Botão de pausar e retomar na visualização ampliada. Movimento reduzido mantém a cena estática. Geometria fechada preservada; dois testes e compilação passaram. Publicado no principal e na demonstração. Giro observado e controles conferidos no navegador da demonstração.
