# Marca Natação · site

Site da Marca Natação, ao estilo do canal DouroAlive: ecrã **Em direto** com vídeos de natação do YouTube a passar seguidos, grelha do **dia de provas**, faixa de **publicidade**, **notícias**, **rubricas** (empresas e os seus atletas), **videoteca**, **inscrições** e **o projeto**.

Esta versão não tem base de dados: as inscrições aparecem como "abre em breve". A ligação ao Supabase fica para a fase seguinte.

## Onde se muda o quê
| O quê | Ficheiro |
|---|---|
| Notícias | `publico/dados/noticias.json` |
| Equipas e atletas (rubricas) | `publico/dados/equipas.json` |
| Anúncios da faixa | `publico/dados/anuncios.json` (imagens opcionais em `publico/anuncios/`, 4:1) |
| Canais do YouTube do ecrã | `fontes.json` |
| Grelha do dia de provas | `PROG` no `publico/index.html` |
| Regulamento (PDF) | `publico/docs/Marca-Natacao-proposta.pdf` |

## Vídeos do ecrã
`videos.mjs` lê os feeds públicos dos canais em `fontes.json` (Federação Portuguesa de Natação, World Aquatics, USA Swimming), põe de parte Shorts, pólo aquático, saltos e moda, intercala os canais e grava `publico/dados/videos.json`.
No site, cada vídeo fica no ar até 5 minutos (`SEG` no `index.html`) e passa ao seguinte. Nas transmissões longas (sessões de campeonatos), o ecrã entra a meio da sessão. O leitor usa `youtube-nocookie.com`.

## Publicação (grátis)
`.github/workflows/site.yml` corre a cada 3 horas e a cada `push`: recolhe os vídeos e publica `publico/` no GitHub Pages.
Para ligar o domínio: em Settings › Pages › Custom domain, escrever `marcanatacao.pt` e criar no registo do domínio os registos DNS que o GitHub indica.

## Correr no computador
```
node videos.mjs        # recolhe os vídeos (Node 18 ou mais recente)
npx serve publico      # ou qualquer servidor estático
```
