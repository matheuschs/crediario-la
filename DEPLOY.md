# Deploy

- **Railway (recomendado, serviço único):** app + PostgreSQL no mesmo lugar, sem Vercel, Render ou Neon — veja [Deploy único na Railway](#deploy-único-na-railway-recomendado) no fim deste arquivo.
- **Vercel + Render + Neon:** três serviços separados, descritos abaixo.

---

# Deploy em três serviços: Vercel + Render + Neon

```
Navegador ──▶ Vercel (frontend estático, HTTPS)
                  │  /api/*  → rewrite transparente
                  ▼
              Render (Express, HTTPS, *.onrender.com)
                  │  DATABASE_URL (com pooler)
                  ▼
              Neon PostgreSQL (região São Paulo)
```

O navegador fala **somente** com a Vercel. O `vercel.json` redireciona `/api/*` para o Render, então não há CORS entre domínios e o cookie continua "same-site" — `COOKIE_SAMESITE` permanece `strict`.

Nenhuma mudança de código é necessária: o backend já lê `DATABASE_URL`, `PORT` e as demais variáveis do ambiente, e o `pg` aceita a URL do Neon com `sslmode=require`.

> **Planos:** os três free são utilizáveis sem cartão. A Render dorme após 15 min ocioso (~1 min para acordar); o Neon faz scale-to-zero e volta sozinho na próxima conexão. O Hobby da Vercel é apenas para uso pessoal/não-comercial — para uma loja, use Vercel Pro. Fontes: [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Render Free](https://render.com/docs/free), [Neon Free](https://neon.com/docs/introduction/plans).

---

## 1. Neon — banco de dados

1. Crie conta em [neon.com](https://neon.com) (login com GitHub funciona; **cartão não é exigido**).
2. **New Project**:
   - Nome: `sistema-gerenciamento`
   - Region: **`aws-sa-east-1` (São Paulo)**
   - Postgres: deixe a versão padrão.
3. No painel do projeto, abra **Connection Details** e copie **duas** strings:
   - **Pooled connection** → hostname com `-pooler`. É a que o backend usa.
   - **Direct connection** → hostname sem `-pooler`. É a usada nas migrations e backups.
4. As strings já vêm com `?sslmode=require`. Se quiser, inclua também `&channel_binding=require` (o `pg` 8 ignora esse parâmetro, mas não atrapalha; o TLS é negociado por `sslmode`).
   - Exemplo pooled: `postgresql://USUARIO:SENHA@ep-xxxx-pooler.aws-sa-east-1.neon.tech/neondb?sslmode=require`
   - Exemplo direta: `postgresql://USUARIO:SENHA@ep-xxxx.aws-sa-east-1.neon.tech/neondb?sslmode=require`
5. Anote as duas URLs em local seguro. **Não coloque no frontend nem commite.**

Limites do free: 1 GB por projeto, 100 CU-horas/mês, até ~8 GB de RAM, pooler com 10.000 conexões. Se estourar CU-h ou 5 GB de egress, o compute é suspenso até o próximo ciclo, mas os dados não são apagados.

---

## 2. Render — backend

1. Crie conta em [render.com](https://render.com) com GitHub (**cartão não é exigido** para o free).
2. **New → Web Service** → conecte o repositório do projeto.
3. Preencha:
   - **Branch:** `main`
   - **Root Directory:** `backend`
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Plan:** Free
   - Região: escolha a disponível mais próxima (a Render não tem São Paulo; Oregon EUA é a escolha comum).
4. Em **Environment**, adicione:

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` | URL **pooled** do Neon (com `sslmode=require`) |
   | `DATABASE_URL_UNPOOLED` | URL **direta** do Neon (usada por `migrate.js`) |
   | `JWT_SECRET` | gere com `openssl rand -hex 48` |
   | `COOKIE_SECURE` | `true` |
   | `COOKIE_SAMESITE` | `strict` |
   | `NODE_ENV` | `production` |
   | `STORE_TIMEZONE` | `America/Sao_Paulo` |
   | `DB_POOL_MAX` | `5` |
   | `CORS_ORIGIN` | `https://SEU-APP.vercel.app` (preencha no passo 4) |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | opcional, para notificações push: gere com `cd backend && node -e "console.log(require('web-push').generateVAPIDKeys())"` e use `mailto:seu@email.com` no subject |

   **Não defina `PORT`**: a Render injeta a porta e o código já usa `process.env.PORT`.

5. Clique em **Create Web Service**. Quando terminar, teste:

   ```bash
   curl https://SEU-BACKEND.onrender.com/healthz
   # {"ok":true}
   ```

   Se estiver dormindo, a primeira chamada demora ~1 minuto. Aguarde e repita.

---

## 3. Migrations e administrador (na sua máquina)

Rode com a **URL direta** do Neon — não use a pooled para DDL (advisory lock e `SET` de sessão não funcionam bem em pooler transaction mode):

```bash
cd backend
DATABASE_URL='postgresql://...direct...?sslmode=require' npm run migrate
ADMIN_NAME='Seu Nome' ADMIN_EMAIL='voce@exemplo.com' ADMIN_PASSWORD='uma-senha-forte' \
  DATABASE_URL='postgresql://...direct...?sslmode=require' npm run seed:admin
```

Depois do seed, **remova `ADMIN_PASSWORD`** das variáveis da Render (ela só é usada por `seed:admin`).

> Se preferir, crie um `.env` local em `backend/` com a URL direta e rode `npm run migrate` / `npm run seed:admin` normalmente. O `.env` é ignorado pelo Git.

---

## 4. Vercel — frontend

1. Faça push do código para o GitHub.
2. Em [vercel.com](https://vercel.com): **Add New → Project** → importe o repositório.
3. **Root Directory: deixe na raiz** (não use `frontend`). O `vercel.json` da raiz já define:
   - install: `npm ci --prefix frontend`
   - build: `npm run build --prefix frontend`
   - output: `frontend/dist`
   - `/api/*` → `${BACKEND_URL}/api/*`
   - fallback de SPA para `index.html`
4. **Settings → Environment Variables** (Production):

   | Variável | Valor |
   |---|---|
   | `BACKEND_URL` | `https://SEU-BACKEND.onrender.com` (sem `/` final e sem `/api`) |

5. Deploy. Acesse `https://SEU-APP.vercel.app/api/healthz` — deve retornar `{"ok":true}` **passando pela Vercel**.
6. Volte à Render e ajuste `CORS_ORIGIN` para a URL final da Vercel, depois faça um novo deploy da Render. (Com o proxy isso não é estritamente necessário, mas mantém a config coerente.)

---

## 5. Checklist final

- [ ] `curl https://BACKEND.onrender.com/healthz` → `{"ok":true}`
- [ ] `curl https://APP.vercel.app/api/healthz` → `{"ok":true}` (proxy funcionando)
- [ ] Login no site da Vercel funciona e o cookie persiste após recarregar
- [ ] Administrador criado pelo `seed:admin`
- [ ] Nenhum `.env` foi enviado ao GitHub (`git ls-files | grep "\.env$"`)

## Atualizações

`git push` dispara automaticamente o deploy na Vercel e na Render. Quando houver migration nova em `backend/src/database/migrations/`, rode `npm run migrate` (passo 3) **antes** de publicar o código que depende dela.

## Solução de problemas

- **502 / `Application failed to respond` na Vercel:** confira `BACKEND_URL`, o domínio `.onrender.com` e os logs da Render. Se o serviço estava dormindo, aguarde o boot e tente de novo.
- **Erro de conexão com o banco:** o app usa a URL **pooled**; migrations usam a **direta**. Ambas precisam de SSL (`sslmode=require`). `DB_POOL_MAX=5` é seguro no pooler do Neon.
- **Login desloga ao recarregar:** confirme `COOKIE_SECURE=true` e use o domínio da Vercel. Se chamar a Render direto pelo navegador, aí seria preciso `COOKIE_SAMESITE=none` e CORS explícito.
- **Erro de CORS:** não deve acontecer com o proxy. Verifique se o frontend está chamando `/api/...` na Vercel.
- **Primeira requisição lenta:** normal (Render acorda + Neon retoma do scale-to-zero). Se quiser evitar, configure um monitor externo fazendo GET em `/healthz` a cada 10 minutos — cuidado: isso mantém a Render ligada quase o mês inteiro e consome ~720 das 750 horas gratuitas.
- **Migrations falham com erro de pooler:** use a URL **direta** do Neon, nunca a `-pooler`.

## Deploy único na Railway (recomendado)

Um único serviço na Railway roda **backend + frontend + PostgreSQL**, com HTTPS em `*.up.railway.app` (ou domínio próprio). Não precisa de Vercel, Render nem Neon, e o `railway.json` da raiz já define build por `Dockerfile`, migrations automáticas no boot e `/healthz`.

1. Crie conta em [railway.app](https://railway.app) (login com GitHub) → **New Project → Deploy from GitHub repo** → selecione `matheuschs/credit-system`.
2. No projeto, **+ New → Database → Add PostgreSQL**. A Railway cria um serviço `Postgres` e injeta `DATABASE_URL` no projeto.
3. Selecione o serviço da aplicação → **Variables → + Add Variable → Add Reference** → `DATABASE_URL` = `${{ Postgres.DATABASE_URL }}` (a Railway conecta pela rede interna; **não** use URL pooler e **não** defina `DATABASE_URL_UNPOOLED`).
4. Ainda em **Variables** do serviço da aplicação, adicione:

   | Variável | Valor |
   |---|---|
   | `JWT_SECRET` | gere com `openssl rand -hex 48` |
   | `NODE_ENV` | `production` |
   | `COOKIE_SECURE` | `true` |
   | `COOKIE_SAMESITE` | `strict` |
   | `TRUST_PROXY` | `true` |
   | `STORE_TIMEZONE` | `America/Sao_Paulo` |
   | `CORS_ORIGIN` | `https://SEU-APP.up.railway.app` (ou seu domínio final) |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | opcionais, para notificações push: gere com `cd backend && node -e "console.log(require('web-push').generateVAPIDKeys())"` e use `mailto:seu@email.com` |

   **Não defina `PORT`**: a Railway injeta a porta e o backend já usa `process.env.PORT`.

5. Em **Settings → Networking → Generate Domain**, pegue `https://SEU-APP.up.railway.app`. Se quiser domínio próprio, clique em **Add Custom Domain** e aponte o CNAME conforme instruído.
6. O deploy dispara sozinho a cada `git push`. O `startCommand` roda `npm run migrate --prefix backend && npm start --prefix backend`, então **as migrations são aplicadas automaticamente antes de abrir o servidor** (é idempotente; se o Postgres ainda estiver subindo, a política de reinício tenta de novo).
7. Teste:

   ```bash
   curl https://SEU-APP.up.railway.app/healthz
   # {"ok":true}
   ```

   Entre no domínio, faça login e confira que o frontend, o Caixa e os Alertas carregam normalmente.

> **Se quiser manter a Vercel na frente da Railway:** configure `BACKEND_URL=https://SEU-APP.up.railway.app` na Vercel e `CORS_ORIGIN=https://SEU-APP.vercel.app` na Railway; o `vercel.json` não precisa mudar. Nesse caso o deploy único acima já entrega o frontend também, então a Vercel é opcional.

> **Se usar o Neon com a Railway:** defina `DATABASE_URL` para a URL **pooled** do Neon e `DATABASE_URL_UNPOOLED` para a URL **direta** (usada pelas migrations no boot). Com o Postgres da Railway, nenhuma dessas distinções é necessária.
