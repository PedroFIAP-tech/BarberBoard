# Produção: ambientes, deploy, migrations e rollback

Como o BarberBoard vai para produção e como se mantém lá. Arquitetura em [ARQUITETURA.md](ARQUITETURA.md).

Regras que valem sempre:

- **Migration em produção só pelo workflow "Migrations de produção"** (GitHub Actions, com aprovação). Nunca
  `prisma migrate dev`, `prisma db push`, `migrate reset` nem o seed (`pnpm db:seed`) em produção.
- **Nunca editar uma migration que já rodou**: o conserto é sempre uma migration nova.
- **Os dados iniciais** vêm do `pnpm setup:producao` (só cria o que falta, nunca apaga) e os papéis do
  `pnpm set-role`. Zerar o movimento do piloto: `pnpm reset:piloto` (seção 9, com backup antes). Nada de SQL à
  mão no painel do Supabase.
- **A main só recebe PR com o CI verde** (abaixo, "Proteger a main").

## 1. Os 3 ambientes

| | Local (Docker) | Preview (Vercel) | Production (Vercel) |
|---|---|---|---|
| Para quê | desenvolver, testes, `pnpm demo`, prints, e2e | ver um PR rodando antes de mesclar | a barbearia usando |
| Código | sua cópia | cada branch ou PR (URL `*.vercel.app` própria) | a `main` |
| Banco | Postgres 17 em Docker, descartável, com o seed fictício | Supabase de **desenvolvimento** (o projeto atual) | Supabase de **produção** (projeto separado, São Paulo) |
| Login | DevAuth (logins de teste) | Supabase dev (Google e telefone, se configurados) | Supabase prod |
| Dados | fictícios | de teste | reais (clientes) |

O Preview **nunca** aponta para o banco de produção: um PR com bug gravaria em dados reais.

## 2. Variáveis de ambiente

Na Vercel: Project → Settings → Environment Variables. Cada variável é marcada para **Production**,
**Preview** e/ou **Development**; as de produção ficam **só** em Production.

| Variável | Production | Preview | Local (`.env`) | Para quê |
|---|---|---|---|---|
| `DATABASE_URL` | Supabase prod, pooler **transaction** (porta 6543) | Supabase dev, pooler 6543 | Docker (o `pnpm demo` define sozinho) | o app lendo e gravando |
| `DIRECT_URL` | não precisa | não precisa | quando for rodar o Prisma CLI | migrations e os scripts `setup:producao` / `set-role` (conexão direta ou session pooler, porta 5432) |
| `NEXT_PUBLIC_SUPABASE_URL` | URL do projeto prod | URL do projeto dev | vazio (login desligado) ou dev | login (Supabase Auth) e comprovantes (Storage) |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | chave publicável prod | chave publicável dev | idem | idem |
| `SUPABASE_SMS_HOOK_SECRET` | segredo do hook prod (`v1,whsec_...`) | segredo do hook dev | opcional | rota `/api/auth/otp-hook` (código por telefone) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | gerados com `pnpm vapid:keys` (subject `mailto:<e-mail>`) | não precisa (sem push no Preview) | opcional (gere um par só seu) | avisos no celular (Web Push). Gere UMA vez: trocar as chaves obriga todo mundo a ligar os avisos de novo |
| `WAITLIST_CRON_SECRET` | `openssl rand -hex 32` (pelo menos 32 caracteres) | não precisa | opcional | rota `/api/lista-espera/tick` da lista de espera. O mesmo valor vai no GitHub (abaixo) |
| `BARBERBOARD_DEV_AUTH` | **nunca** | **nunca** | `1` só no Docker | logins de teste (o app ainda recusa na Vercel e com banco não local) |
| `SEED_ALLOW_RESET` | **nunca** | **nunca** | `true` só no Docker | o seed apaga tudo (e recusa banco não local) |

Fora da Vercel:

- **GitHub → Settings → Secrets and variables → Actions**: secret `WAITLIST_CRON_SECRET` (o mesmo valor da Vercel)
  e variable `APP_URL` (endereço de produção, sem barra no fim). O workflow "Lista de espera (prazos)" chama a
  rota a cada 5 min; sem os dois, ele termina sem fazer nada.
- **GitHub → Settings → Environments → `production` → secret `PROD_DIRECT_URL`**: a `DIRECT_URL` do Supabase
  de produção (porta 5432). Só o workflow de migrations lê. Não existe cópia dela na Vercel.
- **Supabase prod → Authentication**: Providers (Google com o client id/secret do Google Cloud; Phone),
  URL Configuration (Site URL `https://<domínio>` e Redirect URL `https://<domínio>/auth/callback`), Hooks →
  Send SMS (`https://<domínio>/api/auth/otp-hook`, o mesmo segredo de `SUPABASE_SMS_HOOK_SECRET`).
- **Google Cloud → tela de consentimento OAuth**: página inicial `https://<domínio>/`, política de
  privacidade `https://<domínio>/privacidade`, termos `https://<domínio>/termos`. O Google exige as duas
  páginas para publicar o login.

Mudou uma variável na Vercel: ela só vale no próximo deploy (Deployments → ⋯ → Redeploy).

## 3. Proteger a main (uma vez)

GitHub → repositório → Settings → Rules → Rulesets → New branch ruleset:

1. Nome "main protegida", Enforcement **Active**, Target branches → Add target → **Include default branch**.
2. Marque **Restrict deletions** e **Block force pushes**.
3. Marque **Require a pull request before merging** (com 1 aprovação se houver mais alguém revisando; sozinho,
   deixe 0 aprovações: o PR continua obrigatório).
4. Marque **Require status checks to pass** → **Require branches to be up to date before merging** → Add
   checks → **"Typecheck, lint, testes e build"** (o job do `.github/workflows/ci.yml`; ele só aparece na
   lista depois de rodar uma vez, por isso este PR já o executa).
5. Bypass list: vazia (nem o dono pula o CI).

Plano gratuito com repositório privado: Rulesets e Branch protection só valem em repositório público ou nos
planos pagos (GitHub Pro/Team). Sem isso, a regra fica combinada: nunca `git push` direto na main, sempre PR
com o CI verde.

## 4. Primeira subida (uma vez)

1. **Supabase prod**: crie o projeto (região São Paulo), anote as URLs do banco (pooler 6543 e direta 5432),
   a URL do projeto e a chave publicável.
2. **GitHub Environment**: Settings → Environments → New environment `production`:
   - **Required reviewers**: você (marque também "Prevent self-review" só se houver outro revisor);
   - **Deployment branches and tags**: "Selected branches" → `main`;
   - **Environment secrets**: `PROD_DIRECT_URL`.
3. **Migrations**: rode o workflow (seção 6) com `aplicar` desmarcado para ver o status, e depois marcado.
4. **Vercel**: importe o repositório, região `gru1`, preencha as variáveis (seção 2) e faça o deploy da main.
5. **Dados iniciais**: no seu terminal (Codespace), com a `DIRECT_URL` de produção só nesse comando:
   ```bash
   DIRECT_URL='postgresql://...:5432/postgres' pnpm setup:producao
   ```
   Ele mostra para qual banco vai, lista o que já existe (`=`), o que vai criar (`+`) e o que vai completar
   (`~`), e só grava se você digitar `CRIAR`. Rodar de novo não cria nada. Nunca apaga nem muda preço.
   Os combos entram com preço "a confirmar"; ajuste no Catálogo.
6. **Auth**: configure Google, Phone, URLs e o hook (seção 2).
7. **Papéis**: o Paulo e o Luiz entram uma vez no app (viram CLIENT), e então:
   ```bash
   DIRECT_URL='...' pnpm set-role <email-do-paulo> OWNER Paulo
   DIRECT_URL='...' pnpm set-role <email-do-luiz> BARBER Luiz
   ```
   Só funciona para quem já entrou. Mostra antes e depois e pede `SIM`.
   Administrador do sistema (o dev, sem barbeiro): `pnpm set-role <email> ADMIN`. Se essa conta estava
   como `OWNER Paulo`, o comando desfaz o vínculo e o Paulo de verdade pode ser ligado depois.
8. Abra o app no celular, confira a Agenda e o Caixa, e instale na tela inicial.

Nunca deixe a `DIRECT_URL` de produção no `.env` do Codespace: um `pnpm db:seed` esquecido seria recusado
pelo seed (só banco local), mas não vale arriscar outros comandos.

## 5. Deploy do dia a dia

1. Branch nova → commits → PR para a main. O CI roda (typecheck, lint, testes, testes de banco, build) e a
   Vercel cria um Preview.
2. Revise o Preview no celular. CI verde → mescle.
3. A Vercel faz o deploy de produção da main sozinha.
4. **O PR tem migration nova?** Rode o workflow de migrations **antes** de mesclar (a migration precisa ser
   compatível com o código que está no ar: só adicionar tabela/coluna opcional; renomear ou apagar coluna
   em dois PRs, primeiro o código que para de usar, depois a migration). Se a migration depender do código
   novo, mescle primeiro e rode o workflow logo em seguida.

## 6. Migrations em produção

GitHub → Actions → **Migrations de produção** → Run workflow (branch `main`):

1. **`aplicar` desmarcado**: só o job "1. Status" roda, depois da sua aprovação no Environment. Ele mostra no
   resumo do run quais migrations faltam. Não muda nada.
2. **`aplicar` marcado**: o job "1. Status" roda e mostra o que falta; depois o job "2. Aplicar" pede **outra
   aprovação** (leia o status antes de aprovar), roda `prisma migrate deploy` e mostra o status depois.

O workflow só roda a partir da main, um de cada vez, e nunca roda seed, reset nem `migrate dev`.

Antes de aplicar uma migration que mexe em dados (UPDATE, DELETE, DROP), faça um backup: Supabase →
Database → Backups (no plano pago há backup diário e point-in-time; no gratuito, `pg_dump` pela conexão
direta antes de aprovar).

## 7. Voltar uma versão (rollback)

- **O app**: Vercel → Deployments → escolha o último deploy bom → ⋯ → **Instant Rollback** (ou "Promote to
  Production"). Leva segundos. Depois corrija na main com um PR novo; enquanto houver rollback ativo, a Vercel
  não promove deploys novos sozinha (Undo Rollback quando a correção estiver no ar).
- **O banco não volta junto.** Migrations só andam para frente. Por isso migration sempre compatível com a
  versão anterior do app (seção 5): o rollback do app funciona com o banco novo.
- Se for mesmo preciso desfazer uma migration: escreva uma migration **nova** que desfaz a mudança e passe
  pelo fluxo normal (PR → CI → workflow).

## 8. Se uma migration falhar

O `prisma migrate deploy` roda cada migration numa transação: se falhou, quase sempre nada dela ficou no banco,
mas o Prisma marca a migration como **failed** e recusa as próximas até você resolver.

1. Leia o erro no log do job "2. Aplicar" e rode o workflow de novo com `aplicar` desmarcado: o status mostra
   a migration que falhou.
2. Confira no banco (Supabase → SQL Editor, **só leitura**) se alguma parte foi aplicada.
3. Resolva com o Prisma, do seu terminal com a `DIRECT_URL` de produção:
   - nada ficou aplicado → `pnpm exec prisma migrate resolve --rolled-back <nome_da_migration>`; corrija o
     problema **com uma migration nova** (ou, se a que falhou nunca rodou em lugar nenhum, conserte-a no PR
     antes de rodar de novo) e rode o workflow outra vez;
   - ela foi aplicada por inteiro (ex.: você aplicou o resto à mão) →
     `pnpm exec prisma migrate resolve --applied <nome_da_migration>`.
4. O app no ar continua funcionando com o banco anterior (migrations compatíveis); se não, faça o rollback do
   app (seção 7) enquanto corrige.
5. Nunca apague linhas da tabela `_prisma_migrations` à mão nem edite uma migration que já rodou em produção.

## 9. Reset do piloto (`pnpm reset:piloto`)

Para começar o uso de verdade depois do piloto: apaga o **movimento de teste** e mantém cadastros, configuração e
**todas as contas**. Roda uma vez, quando o dono pedir; é seguro rodar de novo (num banco já zerado não apaga nada).

| Sai | Fica |
|---|---|
| clientes e tudo ligado a eles; agendamentos; comandas, itens e pagamentos; bloqueios da agenda e folgas que já passaram; fechamentos de caixa; despesas (e os arquivos do bucket `receipts`); despesas fixas [a confirmar]; assinaturas e mensalidades do Clube; metas; avisos do sininho; histórico do App Barber (`import_batches`, `pending_confirmations` e as comandas APP_BARBER) | barbeiros, catálogo (serviços, combos, produtos e preços), regras de valor, horários, folgas futuras, taxas, categorias de despesa, plano do Clube (R$ 89 / 2 cortes), dados da barbearia e **todas as contas** (`profiles` e `auth.users`: cliente, barbeiro, dono e administrador; a conta de cliente só perde o vínculo com o cadastro apagado e ganha um novo no próximo login) |

1. **Backup antes** (o reset não tem volta). Supabase → Database → Backups (plano pago) ou, do seu terminal:
   ```bash
   pg_dump 'postgresql://...:5432/postgres' --schema=public --schema=auth -Fc -f backup-antes-do-reset.dump
   ```
   Confira que o arquivo não está vazio (`ls -lh backup-antes-do-reset.dump`). Os comprovantes do bucket: baixe
   pelo painel (Storage → receipts) se quiser guardar.
2. Rode com a `DIRECT_URL` de produção só nesse comando. Para apagar também os comprovantes do bucket, passe a
   URL e a chave secreta do **mesmo** projeto:
   ```bash
   DIRECT_URL='postgresql://...:5432/postgres' NEXT_PUBLIC_SUPABASE_URL='https://<projeto>.supabase.co' \
     SUPABASE_SECRET_KEY='sb_secret_...' pnpm reset:piloto
   ```
3. O script mostra o banco de destino e a tabela "tabela → sai / fica" e só apaga se você digitar `ZERAR`. Tudo
   numa **única transação**: um erro no meio desfaz tudo. Se o banco tiver uma tabela que não está nas listas
   (ex.: migration nova), ele **para** antes de apagar e pede para classificar a tabela em
   `src/server/setup/reset-piloto.ts`.
4. Depois do commit, esvazia o bucket `receipts` pela API do Storage (o Supabase não deixa apagar arquivos por
   SQL). Sem a URL e a chave, ele avisa: esvazie o bucket no painel. Se essa etapa falhar, rode o reset de novo.
5. No fim, mostra a contagem final e **as contas que existem, com o papel de cada uma**: confira que o Pedro está
   como ADMIN, o Paulo como OWNER (barbeiro Paulo) e o Luiz como BARBER (barbeiro Luiz). Se algo estiver errado,
   corrija com `pnpm set-role`.
6. Abra o app: Agenda vazia, Caixa zerado, Metas com "Definir metas", Clientes vazio.

## 10. Checklist de cada subida

- [ ] CI verde no PR e Preview conferido no celular
- [ ] Migration nova? Compatível com o app no ar, backup feito se mexe em dados, workflow rodado
- [ ] Variável nova? Criada na Vercel (Production e Preview) antes do deploy
- [ ] Depois do deploy: abrir Agenda, Caixa e o agendamento do cliente em produção
