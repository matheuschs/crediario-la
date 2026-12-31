# Instalação (licença para loja única)

O sistema é entregue para **uma loja por instalação**, hospedada na própria VPS do comprador (Node 22 + PostgreSQL 16 + HTTPS). Não depende de Vercel nem de Railway.

## Requisitos

- VPS Linux com Docker e Docker Compose (ou Node 22 + PostgreSQL 16 instalados diretamente)
- Domínio próprio apontando para a VPS, com portas 80/443 liberadas
- Espaço para o banco e para `backups/`

## 1. Segredos

```bash
cp backend/.env.example backend/.env
chmod 600 backend/.env
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"  # JWT_SECRET
```

Preencha no `backend/.env`: `JWT_SECRET`, `CORS_ORIGIN=https://seu-dominio.com`, `STORE_TIMEZONE`, `COOKIE_SECURE=true`, `TRUST_PROXY=true`. Defina também `POSTGRES_PASSWORD` (senha forte e única) no comando de subida ou em `.env` da raiz. **Nunca commite nem envie `backend/.env`.**

## 2. Subir

```bash
POSTGRES_PASSWORD='senha-forte-do-banco' docker compose up -d --build
```

O backend sobe em `127.0.0.1:3001`, servindo a API e o frontend compilado no mesmo domínio (sem CORS entre domínios).

## 3. Migrations e primeiro administrador

```bash
docker compose exec app npm run migrate --prefix backend
docker compose exec app env ADMIN_NAME='Seu Nome' ADMIN_EMAIL='admin@loja.com' \
  ADMIN_PASSWORD='senha-com-16-ou-mais-caracteres' npm run seed:admin --prefix backend
# apague ADMIN_PASSWORD de backend/.env depois do seed
```

A senha do administrador deve ser longa e única. Troque-a em **Minha senha** periodicamente.

## 4. HTTPS obrigatório

Exemplo de `Caddyfile` na VPS (substitua o domínio):

```caddyfile
seu-dominio.com {
    reverse_proxy 127.0.0.1:3001
}
```

Rode `caddy run --config Caddyfile` (ou instale o pacote do Caddy). O Caddy emite e renova o certificado automaticamente. Sem HTTPS o cookie `Secure` não é enviado e o login não funciona.

## 5. Backup e restauração

```bash
./scripts/backup.sh                        # grava backups/loja-DATA.dump (mantém 30 dias)
./scripts/restore.sh backups/loja-XXX.dump # substitui os dados atuais (pede confirmação SIM)
```

Agende no cron (ex.: todo dia às 22h): `0 22 * * * /caminho/scripts/backup.sh >> /caminho/backups/backup.log 2>&1`. Copie os `.dump` para outro disco/servidor e **teste a restauração** periodicamente em ambiente de cópia.

## 6. Atualização

```bash
git pull
POSTGRES_PASSWORD='...' docker compose up -d --build
docker compose exec app npm run migrate --prefix backend
```

Rode as migrations **antes** de liberar o código novo, quando houver arquivos `.sql` novos.

## Alertas e notificações no celular

A aba **Alertas** (somente empresário) reúne avisos de **parcelas de clientes vencidas** e **contas a pagar vencidas ou a vencer em até 7 dias**. Não há alerta de estoque baixo.

- Para receber notificações push no celular ou desktop, clique em **Ativar notificações** na aba Alertas e permita no navegador. O sistema usa **Web Push com chaves VAPID próprias**, sem Firebase pago e sem enviar dados dos clientes na notificação.
- **Android (Chrome):** funciona com o site em HTTPS, mesmo sem instalar.
- **iPhone (Safari):** exige iOS 16.4+ e o site **adicionado à Tela de Início** (Compartilhar → Adicionar à Tela de Início).
- Configuração opcional no `backend/.env`: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT` (gere o par com `cd backend && node -e "console.log(require('web-push').generateVAPIDKeys())"`). Sem as chaves, a aba de alertas continua funcionando, só não envia push.
- Ao sair do sistema, as inscrições push daquele usuário são removidas.

## Dinheiro único

Não há mais separação entre "Dinheiro na loja" e "Banco": todas as entradas e saídas compõem **um único saldo total** exibido no Caixa. A migration `015_dinheiro_unico.sql` consolida os lançamentos existentes e a abertura de saldo; após ela, novos lançamentos usam sempre o local único.

## Uso offline no celular (PWA)

O sistema pode ser instalado na Tela de Início do celular (Android e iPhone) e continua utilizável sem internet:

- **Consulta:** as telas já carregadas ficam disponíveis com os últimos dados salvos no aparelho (IndexedDB), com o aviso “Sem conexão — exibindo dados salvos”.
- **Lançamentos:** vendas, recebimentos, compras, gastos, contas etc. registrados offline entram numa fila local com `Idempotency-Key` e são enviados automaticamente ao reconectar, **sem duplicar**. O servidor revalida cada lançamento (estoque, saldo, CPF, permissões); se algum for recusado, aparece na tela **Sincronização offline** para corrigir ou descartar.
- No topo, o indicador de pendências mostra quantos lançamentos aguardam envio; nele também há **Sincronizar agora**, **Tentar novamente**, **Descartar** e **Apagar dados locais** (LGPD).
- Ao trocar de usuário ou sair do sistema, o cache e a fila daquele perfil são apagados do aparelho.
- No iPhone, para receber notificações push com o app fechado, instale via **Compartilhar → Adicionar à Tela de Início** (iOS 16.4+).

## Segurança operacional

- Mantenha o sistema operacional, Docker e PostgreSQL atualizados.
- Não exponha a porta 3001 publicamente; só o proxy HTTPS (80/443).
- Use firewall (UFW) liberando apenas SSH, 80 e 443.
- Revise periodicamente os usuários (`ADMIN`/`OPERATOR`) e desative contas que não são mais usadas.
- Este sistema trata CPF e dados financeiros: conforme a LGPD, informe a política de privacidade aos clientes e limite o acesso físico à VPS e aos backups.
