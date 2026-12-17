# Recriar o soulchat-proxy (Vercel)

O projeto Vercel antigo foi apagado numa limpeza — hoje
`https://soulchat-proxy.vercel.app/api/proxy` responde **404
DEPLOYMENT_NOT_FOUND** (conferido 2026-12-17). O código está íntegro
nesta pasta; falta só recriar o projeto com as chaves do Lucas.

## Passo a passo (Lucas, no painel da Vercel)

1. **Add New → Project** e importar o repo `lucsdevgg/soulchat`
   (ou deploy desta pasta `proxy/`).
2. **Project Name:** `soulchat-proxy` — é esse nome que gera o domínio
   `soulchat-proxy.vercel.app` que o app já chama. Se o nome estiver
   ocupado, o domínio muda e o `PROXY_DEFAULT` do `index.html` precisa
   ser atualizado junto.
3. **Root Directory:** `proxy` ← **crítico**. Sem isso a rota
   `/api/proxy` não existe (o `api/proxy.js` fica fora da raiz) e volta 404.
4. **Framework Preset:** Other. Sem build command, sem install command
   (é uma Edge Function solta, zero dependências).
5. **Environment Variables** (Production + Preview + Development),
   exatamente estas duas — os valores são as chaves do Lucas, nunca
   vão pro repo:

   | Nome | O que é |
   |---|---|
   | `OR_KEY` | chave OpenRouter (a que o proxy usa nos modelos free da allowlist) |
   | `NV_KEY` | chave NVIDIA (idem, fila NVIDIA) |

   Nenhuma outra env é lida pelo código. Sem uma delas, aquele
   provedor responde 500 "chave do provedor não configurada" e a fila
   do app cai pro próximo (Pollinations por último).
6. **Deploy.** Depois conferir sem credencial:
   - `POST /api/proxy` sem `Origin` do site → `403 origem não autorizada`
     (proxy vivo, CORS fechado — é o esperado).
   - Do site `https://lucsdevgg.github.io/soulchat` a IA volta a
     responder pela fila proxy→OpenRouter/NVIDIA.

## CORS

Origens aceitas: `https://lucsdevgg.github.io` (atual),
`https://lucasgabrieldevgg.github.io` (transição/páginas em cache),
`localhost`/`127.0.0.1` qualquer porta e `file://` (teste local).
Comparação exata de origem — subdomínio parecido não passa.
