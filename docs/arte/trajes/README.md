# Guarda-roupa da Colmeia

Estudos originais para a [P5](../../roadmap/painel/P5.md). A coleção [FoxSwarm](https://github.com/YanisYK/foxswarm/tree/main/assets/mascots) inspira a separação por especialidade e repouso. As pranchas orientam volume e materiais. Os GIFs são desenhos independentes para a grade compacta, com fundo azul fixo.

## Oficina

![Trajes de oficina](oficina.png)

![Em atividade](grupo1-0.gif)
![Em repouso](grupo1-1.gif)

## Expedição

![Trajes de expedição](aventura.png)

![Em atividade](grupo2-0.gif)
![Em repouso](grupo2-1.gif)

## Catálogo individual

|Papel|Gesto|Atividade|Repouso|
|---|---|---|---|
|Coordenação|Dá a entrada com a batuta|[Maestrina](Maestrina.gif)|[Dormindo](Maestrina-sono.gif)|
|Código|Digita com as mãos alternadas|[Dev](Dev.gif)|[Dormindo](Dev-sono.gif)|
|Revisão|Percorre o detalhe com a lupa|[Revisora](Revisora.gif)|[Dormindo](Revisora-sono.gif)|
|Testes|Observa o frasco borbulhar|[Cientista](Cientista.gif)|[Dormindo](Cientista-sono.gif)|
|Design|Experimenta a pincelada|[Artista](Artista.gif)|[Dormindo](Artista-sono.gif)|
|Build|Gira a chave|[Engenheira](Engenheira.gif)|[Dormindo](Engenheira-sono.gif)|
|Passagem de tarefa|Oferece um envelope|[Carteira](Carteira.gif)|[Dormindo](Carteira-sono.gif)|
|Pesquisa|Segue uma pista no mapa|[Exploradora](Exploradora.gif)|[Dormindo](Exploradora-sono.gif)|
|Documentação|Sustenta um livro flutuante|[Arquivista](Arquivista.gif)|[Dormindo](Arquivista-sono.gif)|
|Permissões|Ergue o escudo|[Guarda](Guarda.gif)|[Dormindo](Guarda-sono.gif)|
|Correção de falhas|Direciona o jato|[Bombeira](Bombeira.gif)|[Dormindo](Bombeira-sono.gif)|
|Distribuição|Acompanha uma pequena sonda|[Astronauta](Astronauta.gif)|[Dormindo](Astronauta-sono.gif)|

## Uso no painel

Manter o papel e a roupa durante toda a tentativa. Escolher pelo trabalho real, independentemente do modelo. Mostrar somente agentes presentes. Reservar sono para repouso confirmado. Espera por decisão exige indicação de bloqueio, e ausência de sinal exige estado desconhecido. A animação da astronauta não confirma publicação.

Grades de 64 × 64 ampliadas 4×. Ciclos de 24 amostras a 70 ms em atividade e 120 ms em repouso. Com movimento reduzido usar a pose inicial e texto de estado. Regerar com Python e Pillow executando [desenhar.py](desenhar.py).
