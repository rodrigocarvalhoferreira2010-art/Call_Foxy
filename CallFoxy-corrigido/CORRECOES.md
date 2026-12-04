# Correções do CallFoxy

## A tua lista
1. **Crashes**
   - O servidor caía todo quando um único WebSocket dava erro, porque faltava o `ws.on('error')`. Agora as mensagens são processadas dentro de try/catch e as promessas rejeitadas ficam registadas em vez de derrubarem o processo.
   - No browser, um erro numa página já não deita abaixo a app inteira, incluindo a sessão e a chamada. Aparece um aviso com "Reload View" e "Reload Page".
   - Respostas do servidor que não são JSON já não rebentam a app (acontecia quando o Render estava a arrancar ou dava 502).
   - Um `addTrack` que falhe já não derruba o ecrã da sala.
2. **Telemóvel**
   - A sala usa `100dvh`, por isso a barra do micro e da câmara já não fica escondida atrás da barra do navegador.
   - Os inputs passaram a 16px, para o iPhone não fazer zoom ao escrever.
   - A barra de baixo respeita a zona segura do ecrã, e os botões ficam mais compactos em ecrãs pequenos.
   - O botão de partilhar ecrã fica desativado nos telemóveis, porque não o suportam.
3. **Ecrã cheio**: há um botão na partilha de ecrã e em cada vídeo, e também funciona com duplo clique. No telemóvel tenta rodar para horizontal, e no iPhone usa o ecrã cheio nativo do vídeo.
4. **Fotos de perfil**
   - As imagens são reduzidas para 512px antes de enviar. Antes, as fotos do telemóvel passavam do limite de 1,5 MB.
   - A foto nova aparece logo aos outros na sala.
   - Se a imagem se perder no servidor, aparece a raposa em vez de uma imagem partida.
5. **MP3**: o limite passou de 3 MB para 10 MB.
6. **Câmara do telemóvel travada**
   - Os vídeos dos outros não estavam silenciados, por isso o telemóvel bloqueava a reprodução automática e a imagem ficava parada.
   - Os filtros congelavam com o separador em segundo plano e no iPhone.
   - A câmara usa uma resolução mais leve no telemóvel e acompanha a rotação.
   - Aparece um botão "Tap to enable audio" quando o navegador bloqueia o som.
7. **Parar efeito sonoro**: o "parar" é enviado a toda a sala. Quem tocou o som, ou o anfitrião, pode pará-lo para todos.
8. **Notificações**: o volume e o botão de silenciar já não mostram "Profile saved." (gravam em silêncio, só quando paras de mexer), e as notificações repetidas deixaram de aparecer em fila.

## Bugs encontrados na revisão
- **Voz em duplicado** quando alguém tinha a câmara ligada.
- **A cada 45 minutos** a renovação do login do Google fechava a ligação e tirava toda a gente da chamada.
- **Ligações presas em "Connecting peer..."**: as ofertas WebRTC eram enviadas antes de o servidor confirmar a entrada na sala. Depois de uma quebra de rede, as ligações também não eram recriadas.
- **Convidados perdiam a sessão** ao atualizar a página e passavam a ser um convidado novo, perdendo as salas e os sons.
- **Sem servidor TURN**: em dados móveis ou em redes de empresa, as pessoas não se conseguiam ligar. Já está preparado; basta configurar as variáveis do `.env.example`.
- **Numa sala cheia**, quem já estava lá dentro não conseguia voltar a entrar.
- **Mudar o código da sala** não tirava o acesso a quem tinha entrado com o código antigo.

## No Render (importante)
- Define `SESSION_SECRET` com um valor fixo, senão cada reinício desliga todos os convidados.
- O disco do Render (plano grátis) apaga-se a cada reinício ou deploy. As salas criadas, os perfis, as fotos e os MP3 em `.data/` perdem-se. Para guardar a sério é preciso um "Persistent Disk" (pago) ou uma base de dados.
