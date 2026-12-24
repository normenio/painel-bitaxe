# Painel Bitaxe

Extensão do GNOME Shell (46) que encontra sozinha as Bitaxes da rede local e
mostra na barra superior: **quantidade • hashrate total • consumo**. O menu traz
gráficos das últimas 24 h, eficiência, temperaturas e um cartão por Bitaxe. Em
português, inglês e espanhol.

*GNOME Shell extension (46) that finds the Bitaxe miners on your local network
by itself and shows how many there are, the total hashrate and the power draw in
the top bar, with 24 h charts and one card per miner. Available in English,
Portuguese and Spanish.*

Inspirada na [Bitaxe Monitor](https://github.com/Gingerbreadfork/bitaxe-monitor-gnome).
Projeto independente, sem vínculo com o projeto Bitaxe.

## Privacidade

Para encontrar as Bitaxes, a extensão testa de tempos em tempos a porta 80 de
cada endereço da rede local e pede a página de informações do AxeOS. Em
Configurações, o intervalo 0 desliga a busca automática. Nada é enviado para a
internet: a lista de Bitaxes e o histórico ficam só no seu computador.

## Instalar a partir do código

```bash
./instalar.sh
```

No Wayland, saia da sessão e entre de novo para o GNOME carregar a extensão.

## Como funciona

- **Busca** (`bitaxe.js`): ao iniciar, ao trocar de rede e a cada 10 min, testa a
  porta 80 de cada endereço da rede da rota padrão e pede `/api/system/info`
  (API do AxeOS). Redes do Docker, de máquinas virtuais e VPNs ficam de fora.
  Redes maiores que /22 são reduzidas ao /24 deste computador.
- **Leitura**: a cada 15 s, só nas Bitaxes já conhecidas.
- Cada Bitaxe é identificada pelo MAC: se o IP mudar, continua a mesma.
- Duas falhas seguidas = offline; a barra passa a mostrar `6/7`. A lixeira na
  linha esquece a Bitaxe (se ela voltar, a busca a encontra de novo).
- Menu: **Resumo** (hashrate e consumo com gráfico, eficiência, Bitaxe mais
  quente e divisão do hashrate) e **Bitaxes** (um cartão por Bitaxe; o clique
  abre o AxeOS). "% do esperado" compara com o `expectedHashrate` do firmware.
- Lâmpada no cartão: mostra "Hi!" na tela daquela Bitaxe por 30 s; clicar de novo
  apaga. Usa `POST /api/system/identify`, que existe a partir do AxeOS 2.12.
- Cores de alerta: ASIC a partir de 65 °C (amarelo) e 70 °C (vermelho); VRM, 85
  e 95 °C; hashrate abaixo de 90% (amarelo) e de 70% (vermelho) do esperado.
- A ventoinha da barra gira enquanto houver Bitaxe online, mesmo com as animações do
  sistema desligadas; dá para parar em Configurações. Nos cartões, a ventoinha
  gira se a Bitaxe estiver online e fica parada e apagada se estiver offline.
- Idiomas (`i18n.js`): português, inglês e espanhol. Segue o do sistema (inglês
  se não houver tradução) ou o escolhido em Configurações.
- Histórico (`historico.js`): um ponto por minuto, últimas 24 h, em
  `~/.cache/painel-bitaxe/historico.json`, gravado a cada 2 min.
- Hashrate: média de 1 min (`hashRate_1m`); em firmwares sem esse campo, o atual.

## Desenvolvimento

- Testes: `gjs -m testes/testar.js`; com `--rede`, faz também uma busca real.
- Pacote para o extensions.gnome.org: `./empacotar.sh [pasta]`.

## Licença

GPL-2.0-or-later. Veja [LICENSE](LICENSE).
