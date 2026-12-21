# Arquitetura do BarberBoard

Documento vivo: toda etapa que mudar a arquitetura atualiza este arquivo no mesmo commit.
Regras de negócio e forma de trabalhar ficam no [CLAUDE.md](../CLAUDE.md); o plano das etapas, em
[PLANO-MVP.md](PLANO-MVP.md).

## 1. Visão geral

O BarberBoard substitui a planilha de fechamento de caixa da barbearia. Ele guarda as **visitas**
(cada cliente atendido, com seus itens), as **despesas** e a **conferência de caixa** de cada dia, e
calcula faturamento, taxas, líquido, ticket médio e margem.

As visitas têm duas fontes:

- **Importação do App Barber** (Luiz, que fecha todas as comandas dele): exporta o Histórico de
  Comandas em .xlsx e envia em `/importar`. Cada comanda Fechada vira uma visita (source APP_BARBER).
  Como o arquivo só traz o total, a visita entra com itens pela regra de valor ou fica "a classificar".
- **Comandas a confirmar** (Paulo, que nunca fecha comanda no App Barber): as comandas dele vêm na
  mesma importação, mas viram `PendingConfirmation`, não visita. Ele confirma cada uma (pagamento,
  clube ou "não veio") na tela `/lancar`; só então nasce o `Appointment`.
- **Lançamento manual** (cliente sem agendamento): no `/lancar`, um toque no serviço e um no pagamento
  (source MANUAL); para outro valor ou vários itens, `/visitas/nova`.

Fechamento e dashboard leem só `Appointment`, sem distinguir a fonte. `PendingConfirmation` nunca
entra em nenhuma soma (por isso é uma tabela à parte, e não um status de `Appointment`: um filtro
esquecido inflaria o faturamento).

```
  App Barber (.xlsx)                          Barbeiro no celular
        │                                            │
        ▼                                            ▼
  /importar ── leitor .xlsx ── prévia ──┬──────────────► PendingConfirmation (Paulo, "a confirmar")
  (importers/)   (domain/)    confirmar │                     │ confirmar / clube (/lancar)
                                        │            ┌────────┘
                                        │            │     /lancar (sem agendamento) · /visitas/nova
                                        ▼            ▼            │
                                        ┌─────────────────────────┘
                         ┌──────────────────────────────────┐
                         │  Appointment + AppointmentItem   │
                         │  (Postgres / Supabase)           │
                         └──────────────────────────────────┘
                              │              ▲
           PENDING (sem itens)│              │ itens (regra, um toque ou editor)
                              ▼              │
                         /classificar ───────┘
                              │
                              ▼
        /fechamento (dia) · /despesas (mês) · /dashboard (mês/ano, Etapa 6)
```

## 2. Stack e versões

| Item | Versão | Observação |
|---|---|---|
| Node.js | 24 | o mesmo no CI e nos workflows |
| pnpm | 12.16.1 | `packageManager` no package.json; scripts de build liberados em `pnpm-workspace.yaml` |
| Next.js | 16.4.6 | App Router, `cacheComponents` e `partialPrefetching` ligados |
| React | 19.3.0 | |
| Prisma (CLI e client) | 7.10.1 (fixado) | client gerado em `src/generated/prisma` (gitignored); adapter `@prisma/adapter-pg` 7.10.1 |
| PostgreSQL | Supabase (dev); 17 nos testes | |
| TypeScript | 5 | |
| Tailwind CSS | 4 | shadcn/ui (estilo base-nova, `@base-ui/react`) |
| zod | 4 | validação das Server Actions |
| @dnd-kit/core | 6 | arrastar para remarcar na Agenda (toque longo, mouse e teclado) |
| date-fns / @date-fns/tz | 4 / 1 | fuso `America/Sao_Paulo` |
| fflate / fast-xml-parser | 0.8.3 / 5.12.1 (fixados) | leitor .xlsx próprio |
| exceljs | 4.4 | só gera o .xlsx da exportação; `uuid` e `unzipper` dele forçados para versões corrigidas em `pnpm-workspace.yaml` (`overrides`) |
| Recharts | 3 | gráficos do dashboard (Etapa 6) |
| tsx | 4 | seed e test runner |
| Playwright | 1.63.0 (fixado) | só `pnpm screenshots` (dev); fixado na versão do Chromium instalado |
| Fontes | Barlow e Barlow Condensed | `next/font/google` (baixadas no build; nada em runtime) |

Versões com número exato (sem `^`) foram fixadas de propósito: Prisma porque a tag `latest` do npm
apontou para uma versão de teste (8.0 RC), e o leitor .xlsx para não mudar de comportamento sem aviso.

## 3. Estrutura de pastas

```
prisma/              schema.prisma, migrations/, seed.ts
prisma.config.ts     CLI do Prisma usa DIRECT_URL; seed configurado aqui
next.config.ts       redirects dos endereços antigos para /b/*, limite de upload, origens do Codespace
scripts/test-db.sh   Postgres temporário em Docker para pnpm test:db (no CI, o Postgres de serviço via TEST_DB_URL)
scripts/supabase-mimic.sql  imitação mínima dos schemas auth e storage do Supabase (pnpm test:db e CI)
scripts/vapid-keys.ts  pnpm vapid:keys: gera as chaves VAPID dos avisos no celular (só mostra na tela)
public/sw.js         service worker: só os avisos no celular (push e toque no aviso), sem cache
scripts/setup-producao.ts, set-role.ts, reset-piloto.ts, cli-db.ts  pnpm setup:producao, pnpm set-role e pnpm reset:piloto (ver docs/PRODUCAO.md)
.github/workflows/   ci.yml (todo PR), migrate-production.yml (migrations de produção, manual, com aprovação) e
                     waitlist-tick.yml (a cada 5 min: prazos da lista de espera)
scripts/screenshots.*  pnpm screenshots: Postgres em Docker + seed + build + Playwright → /screenshots/
docs/                ARQUITETURA.md, PRODUCAO.md, PLANO-MVP.md (versionados); referencia/ (NÃO versionado)
src/
  app/               rotas e Server Actions: (cliente)/ = visão do cliente na raiz; b/ = visão do barbeiro
  components/        componentes de tela, por área: client/ (visão do cliente), closing/, classify/, import/, items/, launch/, nav/;
                     ui-barber/ = peças visuais do "Balcão" (sem regra de negócio); ui/ = shadcn
                     remapeado para os tokens; parts.tsx e route-error.tsx = peças comuns
  domain/            cálculos e regras puras (sem Prisma, sem React, sem I/O)
  schemas/           schemas zod dos formulários (texto do form → dados tipados)
  server/            acesso ao banco (Prisma): leituras para as telas e escritas com regras
  importers/         leitura de arquivos externos (hoje: app-barber/)
  lib/               utilitários sem regra de negócio: db, money, dates, labels, log, utils
  generated/prisma/  client do Prisma (gerado; não editar, não versionado)
```

| Pasta | Responsabilidade |
|---|---|
| `app/` | Montar a tela e receber o formulário. Páginas leem o banco dentro de `<Suspense>`. Actions são finas: validam com zod, chamam `server/`, chamam `revalidatePath("/", "layout")` quando muda algo que a navegação mostra, e redirecionam ou devolvem `{ error }`. |
| `components/` | Exibição e interação. Client Components só quando precisam de estado (editor de itens, formulários com `useActionState`, navegação com `usePathname`). |
| `domain/` | Regras e contas: preço/taxa (`pricing`), regras de valor (`price-rules`), itens da visita (`visit-items`), prévia da importação (`import-preview`), relatórios (`reports`), fechamento (`closing`), barra do poste (`pole`), tela Lançar (`quick-launch`), catálogo, despesas. Fase ecossistema: WhatsApp (`phone`), horários livres e ocupação em minutos do dia (`availability`), comanda: desconto rateado, pagamentos, clube (`comanda`), clube: situação e ciclo (`subscription`), gaveta e ticket de quem pagou (`cash`), indicadores das planilhas do dono (`indicators`), mês a mês com média dos meses fechados (`monthly`), metas e dias de trabalho (`goals`). Fase 4: dia da agenda com livres, atual e números (`agenda-day`), totais do Caixa: entrou, clientes que pagaram, ticket de quem pagou, por forma, por barbeiro e gaveta (`cash-day`), itens do serviço do menu, colunas da comanda aberta e fechada, restante e oferta de clube (`comanda-flow`). Fase 5: períodos dia/semana/mês/ano e comparação (`periods`), indicadores de um trecho e ocupação (`period-indicators`), "O que mudou" do mês a mês (`monthly-note`). Fase 6: dia da despesa fixa no mês (`recurring`), sumidos e textos de clientes (`customers`), validar a semana e copiar dia dos Horários (`work-week`). Agenda em grade: blocos por horário em raias, faixas indisponíveis com o motivo e horário vazio tocado (`agenda-grid`), lotação do dia (fechado, lotado, quase cheio a partir de 70%, com vaga) e semanas do mês (`month-load`), atendimentos por dia do Mês no desktop (`agenda-month`), arrastar para remarcar: pode pegar, pode soltar e o motivo, confirmação só ao trocar de barbeiro ou de dia, mensagem do "Avisar no WhatsApp" (`agenda-move`). Avisos no celular: texto, aparelho e estado do botão (`push`). Lista de espera: fila, vez de 30 min, regra dos 60 min e textos (`waitlist`). Papéis: quem é equipe, quem tem acesso de dono (OWNER e ADMIN), o papel no arrastar e o nome na tela (`roles`). Calendário: limites, dias desabilitados com o motivo, teclado, texto e marcas de cada dia (`date-picker`). Comissão: quem recebe (só barbeiro com regra; dono e administrador nunca), regra do mês pela vigência, taxa rateada pelos itens, base líquida (produto com ou sem custo), clube por assinante, resumo do mês e trecho do ritmo (`commission`). Tudo testável sem banco. |
| `schemas/` | Conversão e validação da entrada (ex.: "45,90" → 4590; JSON do editor de itens → `ItemInput[]`). |
| `server/` | Única camada que usa o Prisma. Recebe o client como parâmetro (`db`), o que permite testar contra um Postgres temporário. Lança erros de negócio com mensagem pronta para a tela (`VisitItemsError`, `CatalogError`, `ExpenseError`, `ImportFileError`, `ImportStateError`, `ConfirmationError`, `ComandaError`, `GoalError`). Fase 4: `comanda.ts` (fluxo da comanda com travas FOR UPDATE e idempotência por `requestId`) e `agenda.ts` (dias da agenda lidos de uma vez para a lista, o Dia e a Semana; lotação dos dias; remarcar pelo arrastar com `moveBookingByStaff`; encaixe; bloqueios). Fase 5: `numbers.ts`, `goals.ts`, `export-xlsx.ts`. Comissão: `commissions.ts` (congela na finalização e na mensalidade, regras, telas e pagamento). Avisos no celular: `push/` (envio depois do commit, inscrições). Lista de espera: `waitlist.ts` (entrar, oferecer, passar a vez, aceitar, prazos, telas). Fase 6: `fees.ts`, `schedule.ts`, `club-admin.ts`, `customers.ts` e `receipts/` (interface `ReceiptStorage`: Supabase Storage no bucket privado "receipts" com link assinado de 60 s, disco local em `var/receipts` só em dev, ou desligado). |
| `importers/` | Ler o .xlsx do App Barber e normalizar as linhas. Não sabe nada de banco. |
| `lib/` | `getDb()` (client criado no primeiro uso), dinheiro, datas no fuso de Brasília, rótulos pt-BR, log de erro sem dados. |
| `prisma/` | Schema, migrations (nunca editar uma existente) e seed (só dev). |

## 4. Camadas e regras de dependência

```
componente (components/, app/ page)
   │  form action
   ▼
Server Action (app/**/actions.ts)
   │  valida com
   ▼
schema zod (schemas/)
   │  dados tipados
   ▼
server/ (Prisma, transações, erros de negócio)
   │  usa
   ▼
domain/ (puro)            importers/ (puro, lê arquivos)          lib/ (utilitários)
```

| Camada | Pode importar | Não pode importar |
|---|---|---|
| `domain/` | outros `domain/`, `lib/money`, `lib/dates` quando preciso; **tipos** de `importers/` (hoje só `import-preview.ts`) | Prisma, React, `server/`, `app/`, `components/`, qualquer I/O |
| `importers/` | `lib/`, `domain/payments` | Prisma, React, `server/` |
| `schemas/` | zod, `lib/`, `domain/` (constantes e tipos) | Prisma, `server/` |
| `server/` | Prisma (tipos gerados), `domain/`, `importers/`, `lib/` | React, `app/`, `components/` |
| `app/` (actions) | `server/`, `schemas/`, `lib/` | Prisma direto |
| `app/` (páginas) e `components/` | `server/` (leituras, em Server Components), `domain/`, `lib/` | Prisma direto |
| Client Components (`"use client"`) | `domain/`, `lib/`, actions; **apenas tipos** de `server/` (`import type`) | código de `server/` em tempo de execução, `getDb()` |

Outras regras:

- Função chamada por Server Component não pode morar em módulo `"use client"` (o Next proíbe). Ex.:
  as linhas do editor de itens estão em `components/items/editor-rows.ts`, sem `"use client"`.
- Erros inesperados vão para o log só com nome e código (`lib/log.ts`): mensagens do Prisma podem
  conter dados da consulta, inclusive a Obs (que pode ter nome de cliente).
- Server Actions: `TODO(login)` marca onde a sessão será verificada (Etapa 7).

## 5. Modelo de dados

Convenções de todas as tabelas:

- Dinheiro em **centavos** (`Int`). Taxas em **basis points** (`Int`, 199 = 1,99%).
- Instantes em `timestamptz`; dias de calendário em `@db.Date` (gravados como meia-noite UTC; ver
  `toDbDate`).
- Nomes em snake_case no banco (`@@map`), camelCase no código. IDs `cuid()`.
- **RLS habilitado em todas as tabelas** (migration `enable_rls`; tabela nova precisa do mesmo,
  `server/db-security.db.test.ts` falha se alguma ficar sem), com **policies por papel** desde a
  migration `roles_and_policies` (ver 5.1).

| Model | Papel | Invariantes |
|---|---|---|
| `Barber` | Barbeiro. `appBarberCode` liga à coluna Profissional do App Barber ("PH", "L.F"). `importsFromAppBarber = false` (Paulo) = as comandas dele viram `PendingConfirmation` na importação. | código único; desativar em vez de apagar |
| `Service` | Serviço do catálogo: `category` MAIN (Serviço), EXTRA (Extra) ou COMBO (o que o cliente agenda, ex. "Corte e barba"); preço padrão; `durationMin` (fim do agendamento). | nome único; **COMBO nunca é item de visita** (`itemServiceCategory` lança erro): na comanda vira os componentes |
| `ServiceComponent` | Componente de um combo, com o preço que assume nele (Corte e barba = Corte R$ 50 + Barba R$ 40). | único (combo, serviço); CHECK combo ≠ componente |
| `Product` | Produto vendido; `costCents` opcional. | nome único; sem custo = fora da margem |
| `PaymentFee` | Taxa da maquininha por forma e parcela (`installments` 1 = à vista; 2 a 12 só no crédito). | único (forma, parcela); CHECK parcela > 1 só no CREDIT |
| `Appointment` | Visita (um cliente atendido). `source` MANUAL ou APP_BARBER; `externalId` = nº da comanda (APP_BARBER) ou o `requestId` do toque no lançamento rápido (MANUAL, contra toque duplo). `performedAtApproximate = true` quando o horário não foi informado (lançamento de dia passado sem hora): conta em todos os totais, mas o dashboard o exclui do mapa de dias/horários. `subscriptionVisit = true` = visita de clube: total 0, itens da regra a preço 0; conta em clientes e no ranking, fica fora do ticket médio, das formas de pagamento e da barra do poste (a `paymentMethod` gravada é só um valor de preenchimento). | `totalCents` nunca muda depois de criada (exceto edição de visita MANUAL); `feeBps/feeCents/netCents` congelados; `@@unique([source, externalId])` impede importar duas vezes; **CLASSIFIED ⇒ itens somam o total; PENDING ⇒ nenhum item** |
| `Appointment` (comanda) | Desde a fase ecossistema a visita é a **comanda**: `status` OPEN (em atendimento, itens editáveis) ou CLOSED (paga; só a fechada entra no dia e nos números); `customerId`, `bookingId` (agendamento que a originou), `subscriptionId` (clube), `menuServiceId` (o que foi agendado, para "Mais pedidos"), `discountCents`, `openedAt`, `closedAt`. | visitas anteriores viraram CLOSED (backfill) |
| `AppointmentPayment` | Pagamento da comanda: forma, parcela, valor e taxa congelada. Comanda fechada tem 1 ou mais; total 0 (cortesia, clube) não tem. | CHECK valor > 0 e parcela só no crédito. **Transição**: os fluxos atuais ainda gravam `payment_method/fee_*` na visita e `server/payments.ts` (`syncSinglePayment`) espelha num pagamento; os relatórios já leem daqui. Na fase 4 a comanda grava os pagamentos direto. |
| `AppointmentItem` | Serviço ou produto da visita. | **CHECK escrita à mão**: exatamente um entre `service_id` e `product_id`; `unitPriceCents` e `unitCostCents` congelados |
| `PriceRule` / `PriceRuleItem` | Regra de valor: "comanda de R$ X = estes itens". Uma regra ativa para o valor → itens automáticos. | soma dos itens = `amountCents` (validado em `domain/price-rules.ts`); **CHECK escrita à mão** em `price_rule_items` (serviço XOR produto); editar regra não muda visitas já classificadas |
| `ExpenseCategory` | Categoria de despesa (Aluguel, Produtos, Luz, Comissão, Outros...); `kind` GENERAL ou COMMISSION. | nome único; desativar em vez de apagar |
| `Expense` | Despesa: dia (`@db.Date`), categoria, valor, barbeiro, forma de pagamento (em dinheiro abate a gaveta do dia), `recurringExpenseId`, `receiptPath` (comprovante no bucket privado `receipts`). | valor > 0; **trigger**: categoria COMMISSION exige barbeiro; único (recorrência, data) |
| `RecurringExpense` | Despesa fixa mensal (aluguel, luz): gera uma `Expense` por mês no `dayOfMonth` (31 em mês de 30 cai no último dia). | mesma trigger de comissão |
| `CashClosing` | Conferência de caixa do dia: fundo de troco, esperado, contado, diferença, `cashExpensesCents` (despesas em dinheiro no momento do fechamento). | um por dia (`date` único); o esperado é recalculado no servidor ao salvar |
| `Profile` | Usuário do Supabase Auth (`id` = `auth.users.id`) e o papel: CLIENT, BARBER, OWNER ou ADMIN (administrador do sistema, sem barbeiro); `barberId` ou `customerId`. | FK para `auth.users` só onde o schema existe (Supabase) |
| `Customer` | Cliente: nome, WhatsApp (E.164), e-mail opcional, `origin` (BOOKING, ACCOUNT, BARBER). | WhatsApp único; CHECK formato E.164 |
| `ShopSettings` | Configuração: nome, endereço, WhatsApp (só dígitos com DDI) e Instagram (sem "@") da barbearia, editados em Horários e mostrados na tela Barbearia ("Chamar no WhatsApp"), passo dos horários (15 min), horizonte de agendamento, aceita parcelado. | uma linha só (CHECK `id = 1`), criada pela migration |
| `WorkingHours` | Faixa de atendimento por barbeiro e dia da semana, em minutos desde 00:00 (terça 09:00–12:00 e 13:00–19:00 = 2 linhas). Dia sem faixa = fechado. | CHECK 0–1440; **EXCLUDE**: faixas do mesmo barbeiro e dia não se sobrepõem |
| `ScheduleBlock` | Folga, férias (TIME_OFF) ou bloqueio da agenda (BLOCK); `barberId` vazio = barbearia toda. | fim > início |
| `Booking` | Agendamento: cliente, barbeiro, serviço (ou combo), início e fim, preço e duração congelados, `status` (SCHEDULED, IN_PROGRESS, DONE, NO_SHOW, CANCELLED), `origin` (CLIENT_APP = o cliente pelo app; BARBER = o barbeiro marcou um horário; WALK_IN = "Encaixe agora", desde a migration `booking_origin_walk_in`, que preencheu os antigos com `origin = BARBER AND created_at >= starts_at`), `remindMe` (só a preferência), `accessTokenHash` (cookie do cliente sem conta), `requestId` (toque duplo). | **EXCLUDE com btree_gist**: dois agendamentos ativos (SCHEDULED, IN_PROGRESS, DONE) do mesmo barbeiro nunca se sobrepõem |
| `Notification` | Aviso para a equipe quando o CLIENTE agenda, remarca ou cancela pelo app: uma linha por destinatário (`profileId`), `kind` (BOOKED, RESCHEDULED, CANCELLED), agendamento, texto congelado, `readAt` (vazio = não lida). | gravada na mesma transação da ação; some junto com o agendamento ou o perfil |
| `Plan` | Plano do clube (2 cortes por mês por R$ 89). | preço ≥ 0, cortes > 0 |
| `Subscription` | Assinatura: cliente, plano, `status`, ciclo (`cycleStart`, `dueDate`), `responsibleBarberId` (barbeiro responsável: recebe a comissão da mensalidade; obrigatório nas novas pelo servidor, vazio nas antigas). Cortes usados = comandas de clube da assinatura no ciclo (contados, nunca digitados). | **índice parcial**: uma ACTIVE por cliente |
| `SubscriptionPayment` | Mensalidade paga (forma, parcela, valor, taxa congelada, ciclo). Entra como Recorrência nos números, fora do caixa do dia. | valor > 0 |
| `CommissionRule` | % de comissão de um barbeiro (serviços e produtos, em bps) com vigência: vale do mês `validFrom` até a próxima regra; `deductProductCost` (produto desconta o custo, a confirmar). Sem regra = sem comissão. | único (barbeiro, mês); CHECK dia 1 e 0–10000 bps; o servidor recusa regra para conta OWNER/ADMIN |
| `Commission` | Comissão congelada: `kind` COMANDA (comanda finalizada) ou CLUB (mensalidade do assinante de que o barbeiro é o responsável), `date` (dia em Brasília), bps e bases (bruto e líquido de serviços e de produtos) e os valores; `status` PENDING → PAID. | único por comanda e por mensalidade; CHECK origem (COMANDA ⇔ appointment, CLUB ⇔ mensalidade), total = serviço + produto, PAID ⇔ pagamento |
| `CommissionPayout` | "Registrar pagamento": paga as pendentes de um barbeiro no mês e liga a despesa Comissão criada junto (`expenseId`). | valor > 0; a despesa ligada não muda de valor nem sai em Despesas (fica fora do lucro: a comissão já entra pelo mês dela) |
| `UnitGoal` | Meta geral da Unidade no mês (faturamento total, com a recorrência). Sem linha = soma das metas gerais dos barbeiros. | único (mês); CHECK dia 1 |
| `Goal` | Meta do mês por barbeiro: a **geral** (`totalCents`, faturamento total, obrigatória; metas e ritmo diário usam esta) e, opcionais, Serviço, Extra e Produto (0 = sem meta do tipo; somadas não passam da geral), ajuste manual opcional dos dias de trabalho e os dias de trabalho congelados quando o mês fecha (`workDaysSnapshot` do barbeiro, `unitWorkDaysSnapshot` da Unidade). A meta da Unidade é a soma. | único (barbeiro, mês); CHECK mês no dia 1 |
| `PendingConfirmation` | Comanda "a confirmar" de barbeiro com `importsFromAppBarber = false`: comanda (`externalId`, único), horário, valor, Obs, pagamento sugerido (se veio Fechada), `status` (PENDING, CONFIRMED, CLUB, NO_SHOW, CANCELLED) e `appointmentId` quando vira visita. | **nunca entra em soma**; só PENDING muda na reimportação (horário/valor ou CANCELLED); os demais status nunca voltam |
| `ImportBatch` | Uma importação do App Barber: contagens (inclusive `toConfirmCount`) e, enquanto PENDING, as linhas normalizadas em `meta`. | ao concluir, as linhas saem do `meta` (ficam contagens, erros e avisos); nunca guarda Cliente/Cadastro/Finalização |

As CHECKs escritas à mão estão no fim das migrations `init`, `app_barber_import` e `ecosystem_model`
(esta também tem as EXCLUDE, o índice parcial, a trigger de comissão, a linha de `shop_settings` e o
backfill de `appointment_payments`). O Prisma não as
conhece; por isso o teste de "drift" (`prisma migrate diff`) não as acusa, e elas são cobertas por
testes de banco.

### 5.1 Papéis e RLS

- A autorização de verdade fica no **servidor** (o Prisma conecta como dono das tabelas e ignora RLS).
- As policies da migration `roles_and_policies` são a segunda barreira, para quem usar a chave publishable
  direto na API do Supabase. As funções `app.uid()`, `app.role()`, `app.customer_id()`, `app.is_staff()`
  e `app.is_owner()` leem o papel em `profiles` pelo `sub` do JWT.
- O que cada um pode:

  | Quem | Pode |
  |---|---|
  | `anon` e usuário sem perfil | nada |
  | CLIENT | lê o próprio perfil, cadastro, agendamentos, comandas, assinatura e mensalidades |
  | BARBER | lê tudo; grava clientes, agenda, bloqueios, comandas (itens e pagamentos), clube e caixa |
  | OWNER e ADMIN | tudo (`app.is_owner()`; o ADMIN entrou por uma migration nova que troca o corpo de `app.is_staff()` e `app.is_owner()`) |

- `notifications` foge da regra "a equipe lê tudo": cada um só lê as suas (`own_read`: `profile_id = app.uid()`
  e papel de equipe; nem o dono lê as dos outros) e não há policy de escrita. No servidor, toda consulta
  filtra pelo perfil da sessão.
- `push_subscriptions` (avisos no celular): cada um só lê as suas (`own_read`: `profile_id = app.uid()`); a do
  cliente sem conta (só `device_key_hash`) não é lida por ninguém fora do servidor. Sem policy de escrita.
  CHECK: tem dono (profile ou chave do aparelho) e endpoint https.
- `waitlist_entries` (lista de espera): a equipe lê (`staff_read`), o cliente com conta lê as suas
  (`client_own`); sem policy de escrita. CHECKs: tem dono dos avisos (profile ou chave do aparelho), "com a vez"
  tem horário/prazo/modo, "aceitou" tem o agendamento.
- **ADMIN** (administrador do sistema, sem barbeiro): os acessos do OWNER no servidor (`hasOwnerAccess`
  em `domain/roles.ts`, usado por `requireOwner` e pelas telas) e no RLS. Nunca aparece como barbeiro:
  colunas da Agenda, "Tanto faz", Números/Metas por barbeiro e filtros vêm da tabela `Barber`, onde ele
  não está; sem `barberId`, a Agenda abre em "Todos" e as Metas na Unidade.
- Comprovantes: bucket privado `receipts` no Supabase Storage, criado pela migration (só onde o schema
  `storage` existe). A equipe lê; OWNER e ADMIN enviam e apagam.
- `anon` e `authenticated` são criados pela migration quando não existem (Postgres comum, testes). No
  Supabase eles já existem.

## 6. Fluxos principais

### Importação (`/b/importar` → `/b/importar/[id]`)
1. **Upload** (Server Action, até 4 MB): `importers/app-barber/xlsx-reader.ts` lê só o workbook, os
   relacionamentos, o sharedStrings e a primeira aba (o `styles.xml` nunca é aberto).
2. **Normalização** (`normalize-row.ts`): colunas por nome, status, data no fuso de Brasília, valor em
   centavos, pagamento, profissionais; erros por linha (sem conteúdo da Obs).
3. **Prévia** (`domain/import-preview.ts`, puro): cada comanda vai para importar (com itens pela regra
   ou "a classificar"), já importada, cancelada, "a confirmar" (Aberta de qualquer data ou Fechada só
   de barbeiro com `importsFromAppBarber = false`; pendência existente PENDING é atualizada ou
   cancelada, resolvida nunca volta), pendente (Aberta de dia anterior), em andamento (Aberta de
   hoje com horário passado; só exibida, não gravada no lote), agendada, revisar (vários
   profissionais) ou erro. Comanda Fechada com "club" na Obs e valor > 0 gera aviso. Em vários profissionais, os barbeiros manuais saem da conta: se sobra um
   único que importa, a comanda entra com ele e gera um aviso ("confira se o Paulo também lançou").
   O "+N" sem nome só é resolvido assim quando não há outro barbeiro que importa. Grava um
   `ImportBatch` PENDING.
4. **Confirmação** (`server/import/service.ts`): numa transação que trava o lote, refaz a prévia com o
   banco atual, cria visitas e itens, congela a taxa do catálogo, cria/atualiza/cancela as
   `PendingConfirmation` e marca o lote COMPLETED.
   Reimportar não duplica; comanda que era Aberta e virou Fechada entra na próxima vez.

### Classificação e correção (`/classificar`, `/visitas/[id]`, `/regras`)
- Toda escrita de itens fora da importação passa por `server/appointments.ts`, em transação, com a
  visita travada (`FOR UPDATE`): os itens precisam fechar com o total, o custo do produto é congelado
  e a visita vira CLASSIFIED.
- Um toque: regra do valor ou serviço com o mesmo preço. "Aplicar a todas de R$ X" usa
  `updateManyAndReturn` filtrando PENDING, então cliques simultâneos não duplicam itens.
- "Salvar como regra" é recusado se o valor já tem regra ativa (evita ambiguidade na importação).

### Lançar (`/b/lancar?dia=aaaa-mm-dd&barbeiro=<id>`)
Padrão: hoje e o primeiro barbeiro ativo que não fecha comanda (Paulo). Leitura em
`server/launch.ts` (`getLaunchView`); interação em `components/launch/launch-board.tsx` (Client
Component), que chama as actions de `app/b/lancar/actions.ts` com objetos validados por
`schemas/launch.ts` (`quickLaunchSchema`, `confirmSchema`, `undoSchema`). As actions devolvem o texto
do toast e a referência para "Desfazer"; `revalidatePath` atualiza a tela.

1. **Agendados no App Barber**: `PendingConfirmation` PENDING do barbeiro no dia, por horário. Cada
   cartão: horário, serviço sugerido pela regra de valor, valor e 5 botões (Pix, Dinheiro, Débito,
   Crédito, Clube) + "Cliente não veio". Sugestão (borda couro, `domain/quick-launch.ts`
   `suggestedPayment`): Clube se a Obs contém "club"; senão a forma com que a comanda veio Fechada.
   A Obs nunca vai para o cliente.
2. **Confirmar** (`server/confirmations.ts`): numa transação com a pendência travada (`FOR UPDATE`),
   `planConfirmation` decide total, itens e classificação; cria a visita (APP_BARBER, `externalId` =
   comanda, `performedAt` = horário da comanda, itens pela regra ou "a classificar", taxa congelada) e
   marca CONFIRMED com `appointmentId`. Clube: CLUB, total 0, `subscriptionVisit`, itens da regra a
   preço 0. Não veio: NO_SHOW. Dois toques simultâneos: o segundo encontra a pendência resolvida e é
   recusado (`ConfirmationError`).
3. **Lote** (dias passados): seleção múltipla + mesma forma, Clube ou "não veio" (`resolveMany`), numa
   transação, travando as pendências em ordem de id; as já resolvidas são puladas e contadas.
4. **Cliente sem agendamento**: grade de serviços (`launchOptions`: regras ativas primeiro, depois
   serviços que não são item único de nenhuma regra, ex.: Barba) + "Outro valor ou mais itens"
   (`/visitas/nova` com dia e barbeiro). Serviço + pagamento = `createQuickVisit` (usa
   `createManualVisit`: MANUAL, sempre CLASSIFIED; Clube = mesmos itens a preço 0).
5. **Toque duplo**: botões desabilitados enquanto salva; cada lançamento leva um `requestId` (UUID,
   criado ao escolher o serviço) gravado em `externalId`; a restrição única (source, externalId)
   recusa o repetido, tratado como sucesso (devolve a visita já criada).
6. **Horário**: hoje = hora do toque; dia passado = hora opcional; sem hora, 12:00 com
   `performedAtApproximate = true`.
7. **Desfazer** (toast carvão, ~6 s, `aria-live`): lançamento rápido = apaga a visita; confirmação,
   clube ou não veio = apaga a visita (se houver) e a comanda volta para PENDING. Na lista "Lançados"
   as comandas confirmadas e os "não veio" têm "Desfazer"; as visitas abrem `/visitas/[id]`.

### Lançamento detalhado (`/visitas/nova`)
- `server/manual-visits.ts`: total = soma dos itens; taxa do catálogo congelada; source MANUAL e
  CLASSIFIED. Só visita MANUAL pode ser editada por inteiro ou excluída (a importada voltaria na
  próxima importação). Aceita `?dia=` e `?barbeiro=` (vindo do Lançar).

### Agendar (cliente: `/agendar` → `/agendar/confirmar` → `/agendar/pronto`)
- Tudo pela URL (`?servico=&barbeiro=&dia=&hora=`; `?remarcar=<id>` para remarcar): funciona por link.
- `server/booking.ts` `getBookingPicker`: os dias vêm de `server/shop.ts` `openRangesByDay` (faixas − folgas −
  bloqueios; dia aberto = há trecho em que o serviço cabe), até `ShopSettings.bookingHorizonDays`; os
  horários, de `server/availability.ts` `freeSlotsByBarber` (passo `slotIntervalMin`). "Tanto faz" =
  `domain/availability.anyBarberSlots`, com o barbeiro menos ocupado primeiro.
- "Que dia?": faixa de dias (`calendar/day-strip.tsx`: desliza no celular, setas a partir de 640 px, sem barra
  de rolagem) e o calendário, com cada dia livre, sem horário ou fechado (`getBookingDayMarks`, que lê a
  faixa toda em 3 consultas com `availability.freeDays`). O Remarcar usa a mesma tela.
- `createBooking` revalida o horário, faz o upsert do `Customer` pelo WhatsApp (o nome já cadastrado não
  muda; origin BOOKING) e cria o `Booking` (preço e duração congelados, CLIENT_APP, `requestId`) numa
  transação. A EXCLUDE (23P01) vira "Esse horário acabou de ser ocupado. Escolha outro." Toque duplo
  (mesmo `requestId` e mesma chave/conta) devolve o mesmo agendamento, inclusive em paralelo.
- **Sem conta**: a tela Confirmar gera (depois de `connection()`, nunca no cache) o `requestId` e uma chave
  aleatória; o banco guarda só `sha256(chave)` em `accessTokenHash` e a chave vai para o cookie httpOnly
  `bb_horarios` (até 40 chaves, 400 dias) — `server/booking-access.ts`.
- **Meus horários**: agendamentos das chaves do aparelho OU do `customerId` da sessão CLIENT. Remarcar e
  cancelar exigem esse acesso e status SCHEDULED antes do início (`domain/booking-rules`). Remarcar
  ignora o próprio horário na disponibilidade e só grava se o agendamento não mudou desde a leitura.

### Login (`/entrar`, `/auth/callback`, `/sair`)
- Sessão: `server/auth/session.ts` (`getSession`, `requireStaff`, `requireOwner`). Toda página e action de
  `/b` chama `requireStaff`/`requireOwner`; o layout de `/b` também. O `src/proxy.ts` renova a sessão do
  Supabase e manda para `/entrar` quem abre `/b` sem cookie de sessão (só atalho).
- Google (`signInWithOAuth`, volta em `/auth/callback`, que faz `exchangeCodeForSession`) ou código por
  telefone sem senha (`signInWithOtp` + `verifyOtp` type sms; o telefone digitado fica num cookie curto,
  nunca na URL). Os dois passam por `server/auth/link-profile.ts`: cria ou liga o `Profile` CLIENT a um
  `Customer` (pelo telefone; no Google, cliente sem WhatsApp), **nunca rebaixa BARBER/OWNER/ADMIN**, e se o
  WhatsApp já é de outra conta cria um cadastro sem WhatsApp (sem mesclar).
- Depois do login: staff vai para `/b/agenda`, cliente para `/meus-horarios` (ou um `?volta=` seguro). Por isso o
  `/entrar` não tem botão "Sou da barbearia": só o texto "É da barbearia? Entre com seu Google acima.".
- Google com `queryParams: { prompt: "select_account" }`: depois de Sair, o Google pergunta a conta (no celular ele
  entrava direto na mesma).
- **Sair** (`/sair`, GET ou POST): `signOut({ scope: "local" })` (só este aparelho), apaga na resposta os cookies do
  Supabase (`sb-*`: sessão em pedaços e code verifier), o do DevAuth e o do código por telefone, e vai para `/entrar`.
- Send SMS Hook (`/api/auth/otp-hook`): assinatura Standard Webhooks (HMAC-SHA256 de
  `id.timestamp.corpo`, tolerância de 5 min; segredo `SUPABASE_SMS_HOOK_SECRET="v1,whsec_..."`) e a
  interface `OtpSender`: `ConsoleOtpSender` só fora de produção e da Vercel (loga só os 2 últimos
  dígitos), `NotConfiguredOtpSender` nos demais até a escolha do canal (WhatsApp ou SMS).
- **DevAuth** (`server/auth/dev-auth.ts`): cookie `bb_dev_session` com o uuid de um perfil fictício do seed
  (`dev-users.ts`: Paulo OWNER, Luiz BARBER, um cliente assinante e um ADMIN sem barbeiro). Liga só com `BARBERBOARD_DEV_AUTH=1`
  **e** banco local **e** fora da Vercel (o `next start` dos prints roda com NODE_ENV=production, por isso
  a trava é o banco, não o NODE_ENV). `/entrar` mostra os botões só nesse caso.
- **Configurar no painel do Supabase (dono)**: Auth → Providers: Google (client id/secret do Google
  Cloud) e Phone; Auth → URL Configuration: Site URL e Redirect URL `https://<app>/auth/callback`;
  Auth → Hooks → Send SMS: `https://<app>/api/auth/otp-hook` e o segredo em `SUPABASE_SMS_HOOK_SECRET` na
  Vercel. Sem `NEXT_PUBLIC_SUPABASE_URL/PUBLISHABLE_KEY`, os botões de login aparecem desligados.
- `/privacidade` e `/termos` (públicas, com a barra do cliente): o que guardamos (nome, WhatsApp, e-mail,
  horários e atendimentos), para quê, com quem (Supabase, Vercel, Google), cookies, prazo e como pedir
  acesso ou exclusão (contato do ShopSettings). Link em `/entrar`, no Confirmar do agendamento e em
  Barbearia → Detalhes (`components/client/legal.tsx`). O Google exige as duas para publicar o login.

### Agenda e Comanda (`/b/agenda?dia=&barbeiro=<id>|todos&visao=dia|semana|mes|lista`, `/b/comanda/[id]`)
- **Visões** (`components/agenda/`): **Dia** (padrão) e **Semana** em grade (`agenda-grid.tsx`, 2 px por
  minuto no celular; `grid-scale.ts`: as contas são em px de base e viram CSS com `bp()` × `--agenda-scale`,
  1,125 no desktop do barbeiro; os gestos leem a escala na hora), eixo das horas preso à esquerda, cabeçalho preso em cima); **Mês** com a lotação de cada dia
  (tocar abre o Dia); **Lista** = a lista do dia de antes, também a alternativa acessível ("Ver em lista").
  - Dia: uma coluna por barbeiro; "Todos" = colunas lado a lado com largura mínima e rolagem lateral.
    Semana: 3 dias a partir do escolhido no celular, dom–sáb no desktop (a página manda a união e cada
    coluna se esconde por CSS); no desktop as setas do topo andam 7 dias e o meio mostra o intervalo
    (`formatDayRangeBR`: "13 a 19 de dez"); com "Todos", cada dia junta os barbeiros (expediente de qualquer um, só
    bloqueios da barbearia toda desenhados) e os blocos ficam em raias com o nome do barbeiro.
  - Bloco (`grid-event.tsx`): faixa com "10:00–10:45" (branca = principal/combo, cinza = extra, cor da
    forma de pagamento com o nome no finalizado), nome, WhatsApp e serviço; atalhos WhatsApp e Abrir/Ver
    comanda (toque de 44 px pela área estendida); tocar no resto abre o painel (detalhes, Não veio,
    Desfazer). Bloco estreito (container query) mostra só o início e o primeiro nome.
  - Indisponível = `hachurado` com o motivo escrito (`unavailableBands`); linha do agora em `alerta`, com a etiqueta
    da hora atual ("11:09", fundo `alerta`) no eixo das horas, na altura da linha (some com a coluna de hoje).
  - Tocar num horário vazio (`emptySlotAt`) ou no botão + (celular, preso sobre o eixo das horas, some ao
    rolar para baixo; no desktop, os botões da lateral via evento `agenda:acao`) abre o painel (`Sheet`,
    `<dialog>` nativo): Novo agendamento (`createWalkIn` com horário: nome ou WhatsApp, serviço, horários
    livres de `bookingSlotsOf`), Encaixe agora (só hoje, abre a comanda) e Bloquear (`openGapsOf`; o dia pode
    ser outro, escolhido no calendário: se não está na grade, `blockDayAction` lê a agenda dele).
  - Celular, no padrão do App Barber: faixa da semana com a lotação (setas andam uma semana; tocar no mês
    abre a visão Mês) e fila de avatares ("Todos" primeiro; todos em círculo do tamanho da futura foto, o
    escolhido com contorno e o nome em pílula). Desktop (≥ 1024 px): o topo preto ocupa a largura toda e,
    embaixo dele, a grade e a lateral começam na mesma altura (mini calendário com a lotação + legenda, a
    lista de barbeiros e as ações).
  - **Arrastar para remarcar** (`grid-drag.tsx`, @dnd-kit/core): celular = toque longo (~300 ms, tolerância
    8 px; deslizar antes disso rola a grade normalmente), desktop = arrastar com o mouse (6 px), teclado =
    espaço pega, setas mudam 15 min ou a coluna, espaço solta, Esc cancela (instruções e anúncios em
    pt-BR). A coluna e o minuto de destino saem da posição real na tela (início do bloco + deslocamento,
    `snapMinute` no passo de 15 min), então rolagem automática, toque e teclado dão o mesmo resultado.
    Enquanto arrasta, a prévia no destino mostra a nova hora, ou fica vermelha com o motivo de `canMove`
    (e não solta). Só arrasta o que `canDrag` deixa (marcado, sem comanda; o barbeiro só os próprios).
    Mesmo barbeiro e mesmo dia: move direto; outro barbeiro ou outro dia: painel "Remarcar?". Depois,
    aviso de 5 s com Desfazer e "Avisar no WhatsApp" (wa.me do cliente com `rescheduleMessage`; nada
    automático). A prévia "Salvando…" fica no destino até a agenda voltar com os dados novos (a resposta
    da action chega antes deles), para o bloco não piscar no lugar antigo. O clique que vem junto com o
    soltar não abre o painel do bloco.
  - **Mês no desktop** (≥ 1024 px, `agenda-month.tsx`; no celular o Mês é o calendário com a lotação):
    calendário de 7 colunas na largura toda, sem a lateral, com a barra Hoje / setas / mês / barbeiro. O
    domain (`agenda-month`) monta os dias (com os de fora do mês, esmaecidos), até 3 atendimentos por dia em
    ordem de hora, o "Ver mais (+N)" (abre o Dia) e o motivo do dia fechado. O calendário inteiro vem de uma
    chamada de `getAgendaDays`. Cor pelo estado: marcado = filete claro, em atendimento = branco, finalizado =
    cartão neutro com a faixa lateral na cor da forma de pagamento e o visto ao lado da hora, não veio = riscado. Arrastar para outro dia mantém hora e
    barbeiro. O painel, o gravar com Desfazer e o aviso são os mesmos da grade (`agenda-panel.tsx`), e o
    arrastar usa os mesmos sensores e o mesmo `checkDrop` (`grid-drag.tsx`).
  - Atualiza sozinha (`use-auto-refresh.ts`): `router.refresh()` a cada 30 s com a aba visível e ao
    voltar o foco, pausado com painel aberto ou durante o arrasto/desfazer.
- Agenda do dia por barbeiro ou "Todos": agendamentos, trechos livres (só de hoje em diante, a partir do
  próximo múltiplo de 15 min; trechos com menos de 15 min escondidos), bloqueios e o número do dia.
  CANCELLED some; NO_SHOW aparece, mas não conta. Qualquer barbeiro alterna entre os barbeiros.
- Agendamento → **Abrir comanda** (Booking IN_PROGRESS; serviço simples ao preço do agendamento, combo vira
  principal + extra com os preços dos componentes) → itens, produtos e desconto (rateado; limitado ao
  total quando um item sai) → **Finalizar** com 1 a 4 pagamentos que cobrem o total, ou **Clube**
  (Booking DONE) → entra no Caixa. Comanda aberta fica fora do caixa.
- **Encaixe**: "agora" cria Booking IN_PROGRESS (origem BARBER) + comanda; sem cliente, ou com sobreposição
  (23P01), vira comanda sem agendamento. Encaixe num horário futuro só cria o Booking SCHEDULED (nome e
  WhatsApp obrigatórios, validado com `freeSlotsByBarber`; cliente achado pelo WhatsApp ou criado).
- **Não veio** (só até hoje; desfaz) apaga a comanda aberta e marca NO_SHOW. **Desfazer a finalização** só no
  mesmo dia: volta para IN_PROGRESS.
- **Clube**: trava a assinatura (FOR UPDATE), conta os cortes do ciclo sem a própria comanda, exige o dia
  dentro do ciclo e a mensalidade em dia; comanda com produto é recusada; desfazer devolve o corte.
- **Bloqueio**: não sobrepõe agendamento SCHEDULED/IN_PROGRESS nem cai em dia passado.
- **Remarcar (arrastar)**: `moveBookingByStaff` só move agendamento SCHEDULED sem comanda; o barbeiro move
  só os próprios, o dono move todos (pode trocar de barbeiro e de dia). Revalida com `canMove` (expediente,
  intervalo, dia fechado, bloqueio/folga, conflito, passo de 15 min, horário que já passou) e grava só se o
  início ainda for o que a tela mostrava (`expectedStartsAt`), então toque duplo ou tela desatualizada não
  movem duas vezes; a EXCLUDE é a garantia final. O Desfazer chama a mesma função com `undo` (pode voltar
  a um horário que já começou). Devolve os dados do aviso (cliente, WhatsApp, barbeiro, nome da barbearia).
- **Lotação** (`getDaysLoad`): por dia, soma os barbeiros mostrados; "lotado" usa o serviço mais curto do
  catálogo ativo e, hoje, só o que falta do dia. Dia passado fica sem lotação (a tela o mostra esmaecido).
- Comanda do app = `menu_service_id` ou `booking_id` preenchido (o `opened_at` foi preenchido no histórico
  pela migration, então não serve). As colunas antigas da visita (forma, taxa, líquido) continuam NOT NULL:
  aberta = PIX/0; fechada = forma do maior pagamento, soma das taxas, total − taxas e
  `feeBps = round(taxa × 10000 / total)`; os pagamentos ficam em `appointment_payments`.

### Notificações (sininho em todas as telas de `/b`)
- **Gerar** (`server/notifications.ts`, `notifyClientAction`): `createBooking`, `rescheduleBooking` e
  `cancelBooking` (as ações do cliente) gravam os avisos na mesma transação. Recebem o barbeiro do horário,
  OWNER e ADMIN, uma vez cada (`recipientsOf`); na remarcação que troca de barbeiro, o de antes também. O que
  a equipe faz não avisa: a Agenda usa outras funções (`moveBookingByStaff`, `createWalkIn`...), e a equipe
  logada usando a tela do cliente entra como `actor: "STAFF"` (`bookingActor`).
- **Textos, destinatários e estado da tela** em `domain/notifications.ts` (puro, testado). O texto guarda a data
  escrita ("qui 18/12, 15:00"), nunca "hoje"; o link usa o dia e o barbeiro atuais do agendamento.
- **Tela** (`components/notifications/notification-center.tsx`, montado pelo `BarberNav`): sininho no topo
  preto no celular (`TopBell`; o `ScreenTop` reserva o lugar com `--bell-w`) e no menu lateral no desktop
  (`SideBell`), os dois com o total de não lidas. A lista mostra as 30 mais novas; tocar marca como lida e
  abre o dia na Agenda. "Marcar todas" vai só até a mais nova que estava na tela.
- **Chegar sozinho**: `useTick` (o relógio de ~30 s da Agenda: aba visível e volta do foco) lê
  `GET /b/notificacoes` sem recarregar a tela, então vale em qualquer tela e não atrapalha formulário nem
  arrastar. O que chega depois de abrir o app vira aviso no canto de cima por 8 s; o que já estava não lido
  fica só no contador. Sem Data API do Supabase.

### Avisos no celular (Web Push com VAPID; botão no Mais, no sininho, em Conta e em Meus horários)
- **Mesmos eventos do sininho**: `notifyClientAction` devolve o aviso do celular para os mesmos destinatários
  (`StaffPush`); `createBooking`, `rescheduleBooking` e `cancelBooking` chamam `pushStaff` **depois do commit**.
  Texto em `domain/push.ts` (`staffPushText`): título "Novo agendamento" e "João, Corte com Luiz, qui 18/12 às
  15:00" (só o primeiro nome do cliente: o aviso aparece na tela bloqueada). Tocar abre o dia na Agenda, na
  coluna do barbeiro. O que a equipe faz não gera push (mesma regra do sininho).
- **Envio** (`server/push/send.ts`, `sendPush`): nunca lança (falha vira log só com o nome do erro). 404/410
  do serviço de push = inscrição morta, a linha é apagada; outros erros ficam em `last_error`. O entregador
  (`server/push/sender.ts`) é a lib `web-push` com `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` e `VAPID_SUBJECT`;
  sem as 3, ninguém recebe e o botão mostra "ainda não configurado". Os testes trocam o entregador
  (`setPushSenderForTests`).
- **Inscrição** (`push_subscriptions`, `server/push/subscriptions.ts`, actions em `app/push/actions.ts`): uma linha
  por aparelho (endpoint único). Dono: o profile (equipe ou cliente com conta) ou, sem conta, o sha256 da chave
  do aparelho (cookie httpOnly `bb_aparelho`, `deviceKeyHash`). Inscrever de novo o mesmo endpoint troca o dono.
- **Tela** (`components/push/push-toggle.tsx`): só pede permissão no toque; registra o `public/sw.js` (só push,
  sem cache) e assina com a chave pública lida por Server Action. Estados (`pushUiState`): não configurado,
  iPhone fora da Tela de Início (explica Compartilhar → Adicionar à Tela de Início), navegador sem suporte,
  bloqueado (explica onde liberar), ligado ("Desligar neste aparelho") e desligado. Convite do cliente
  (`PushInvite`) no Pronto e em Meus horários depois de agendar.
- **App instalado**: `app/manifest.ts` (standalone, ícones `public/icon-192.png` e `icon-512.png`) e
  `appleWebApp.capable`: no iPhone o push só existe no app aberto pelo ícone da Tela de Início.

### Lista de espera (Agendar → Meus horários; Agenda, visão Dia e Lista)
- **Entrar** (`joinWaitlist`, `components/client/waitlist-join.tsx` no Agendar): só num dia aberto e SEM horário
  livre para o serviço e o barbeiro escolhidos (ou "Tanto faz"), e só com os avisos no celular ligados neste
  aparelho (o servidor confere a inscrição pelo endpoint). Nome + WhatsApp (sem conta; mesmo WhatsApp = mesmo
  cliente) ou o cadastro da conta. Um cliente fica uma vez só na lista ativa de cada dia (índice único parcial).
- **Horário vagou** (`releaseSlot`, depois do commit, nunca lança): cliente cancelou ou remarcou, barbeiro
  remarcou pelo arrastar ou descartou um encaixe marcado. "Não veio" não conta. Quem está aguardando e cabe no
  horário (mesmo barbeiro ou "qualquer um", e o serviço cabe ali agora) recebe o aviso; o primeiro da fila fica
  "com a vez" por 30 min (`OFFERED`, `offer_*`). Faltando menos de 60 min para o horário [a confirmar], não há
  fila: todos que cabem recebem a oferta e o primeiro que aceitar leva (`offer_mode = FIRST`).
- **Responder** (Meus horários): Aceitar cria o agendamento na hora (`acceptOffer`: horário livre agora +
  EXCLUDE; sem conta ganha o token do aparelho); se alguém pegou antes, "esse horário já foi preenchido" e a
  entrada volta a aguardar no mesmo lugar. Recusar ou sair com a vez passa a vez para o próximo que cabe, com
  novo prazo. Recusou, expirou e saiu são finais.
- **Prazos sem cron da Vercel**: `processDueOffers` roda ao abrir Meus horários, a Agenda (Dia/Lista) e o
  Agendar de um dia sem horário, antes de toda ação da lista e pela rota `POST /api/lista-espera/tick`
  (`Authorization: Bearer WAITLIST_CRON_SECRET`), chamada a cada 5 min por `.github/workflows/waitlist-tick.yml`.
  Dia que passou: as entradas ativas expiram (e as telas só mostram de hoje em diante).
- **Concorrência**: toda mudança na lista de um dia roda numa transação com `pg_advisory_xact_lock` do dia;
  dois aceitando o mesmo horário: a EXCLUDE de `bookings` deixa um só.
- Regras puras (ordem, posição, quem recebe, prazo, regra dos 60 min, textos) em `domain/waitlist.ts`.

### Comandas (`/b/comandas?dia=&barbeiro=<id>|todos&filtro=abertas|finalizadas|nao-veio|todas`)
- Lista das comandas do app do dia (`server/comandas.ts` → `listComandas`): abertas e finalizadas (comanda
  com agendamento ou serviço do cardápio; o histórico importado fica no Caixa) e os agendamentos "não
  veio" (sem comanda). Também conta as abertas de dias anteriores, com aviso.
- `domain/comandas-list.ts` (puro, testado): origem só pelo campo `Booking.origin` (sem agendamento =
  encaixe), rótulos ("Agendada pelo cliente no app", "Agendada pelo barbeiro", "Encaixe"), filtros (padrão
  Abertas), totais do dia (abertas e R$ em aberto; finalizadas e R$, clube a R$ 0) e resumo dos itens.
- Topo: dia (setas + seletor de data, hoje por padrão), avatares por barbeiro (barbeiro vê as dele; dono e
  administrador, todas) e os totais. "Nova comanda" = encaixe agora (mesmo `WalkInNowForm` da Agenda, num
  `Sheet`), só hoje. Linha: hora, cliente, barbeiro, itens, origem, situação (com a forma de pagamento) e
  total; abre `/b/comanda/[id]?de=comandas` (o voltar da comanda volta à lista); o não veio abre a Agenda
  em lista naquele dia, onde fica o Desfazer. No desktop, a lista vira tabela na largura toda, com os
  filtros e "Nova comanda" na mesma linha.
- Selo da aba (`openComandasCount`): comandas abertas de qualquer dia (do barbeiro; de todos para dono e
  administrador). O aviso do Caixa "Ver comandas abertas" leva a esta tela.

### Comissão (`/b/comissoes`, `/b/comissoes/regra`)
- **Quem recebe**: só barbeiro com `CommissionRule` (hoje, o Luiz: 60% serviços, 10% produtos). O Paulo é dono:
  conta OWNER (e ADMIN) nunca recebe, nem com regra (`domain/commission.effectiveRule`; o servidor recusa gravar).
- **Congelada** (`server/commissions.ts`): `finalizeComanda` (pagamento, não clube) chama `freezeComandaCommission`
  na mesma transação: base líquida por item = cobrado (com desconto rateado) − taxa dos pagamentos rateada pelos itens
  (`splitFee`, maior resto) e, no produto, − custo × quantidade quando a regra manda; % da regra do mês do atendimento.
  `undoFinalize` apaga a pendente e recusa se já foi paga. A mensalidade (novo assinante ou registrar) chama
  `freezeClubCommission`: % de serviços do responsável sobre a mensalidade − taxa. Visita de clube (R$ 0) não gera.
  Mudar a % depois não muda o que já foi congelado (mudança no meio do mês vale só dali em diante).
- **Telas**: barbeiro com regra vê "Minha comissão do mês" (Mais → Minha comissão): pendente e pago, bruto, líquido e
  comissão de serviços, produtos e clube, ritmo contra o mesmo trecho do mês passado (`paceRange`) e o detalhe por
  comanda e assinante. Dono e administrador (Mais → Comissões): todos os barbeiros no mês, o detalhe de cada um,
  "Editar %" (vigência a partir de um mês, 6 para trás a 3 para frente) e "Registrar pagamento" (forma de pagamento;
  `requestId` contra toque duplo; trava as pendentes FOR UPDATE; cria a despesa Comissão de hoje e o pagamento).
- **Números**: Lucro = entrou − taxas − custo dos produtos − **comissões do período (pendentes + pagas, pelo dia da
  comanda/mensalidade)** − despesas; as despesas excluem as ligadas a um `CommissionPayout`, então nada conta duas vezes.
- RLS: dono e administrador tudo; o barbeiro lê só as próprias regras, comissões e pagamentos.

### Caixa do dia (`/b/caixa`; antes /fechamento)
- `domain/cash-day.ts`: entrou, "Clientes que pagaram" (pagamento > 0, sem clube), **Ticket de quem pagou =
  entrou ÷ clientes que pagaram**, por forma (pagamentos de cada comanda) e por barbeiro.
- Gaveta: "Deveria ter" = fundo + pagamentos em dinheiro − **despesas em dinheiro** do dia. O fechamento
  guarda `cashExpensesCents`; se o valor mudar depois, aparece desatualizado.
- **A gaveta não é esvaziada**: o fundo sugerido do dia (`domain/cash.carriedOpeningCents`) é o que foi **contado**
  no último fechamento anterior + o dinheiro que entrou − as despesas em dinheiro dos dias sem fechamento entre ele e
  hoje (antes era o fundo do fechamento anterior, que não levava o saldo). O campo continua editável (sangria).

### Fechamento do dia (histórico)
- `server/closing.ts` busca as visitas do dia de calendário em Brasília (`dayBoundsBR`).
- `domain/closing.ts` calcula bruto por grupo (com "A classificar"), taxas, líquido, ticket (bruto /
  visitas pagas: visita de clube fora), totais por forma de pagamento (sem clube) e por barbeiro
  (valor, clientes e ticket). `domain/pole.ts` transforma as formas de pagamento na barra do poste.
- Conferência de caixa: esperado = fundo de troco + dinheiro do dia, recalculado no servidor; se o
  dinheiro do dia mudar depois, a tela avisa "fechamento desatualizado".
- Comandas a confirmar do dia aparecem num aviso latão à parte ("Paulo tem X comandas do App Barber para
  confirmar (R$ Y)"), fora de todas as somas, com "Confirmar agora" (`/b/lancar?dia=…`).

### Números, Metas e Mês a mês (`/b/numeros`, `/b/metas`, `/b/mes-a-mes`)
- `/b/numeros?periodo=dia|semana|mes|ano&data=&recorte=unidade|<barberId>`: `server/numbers.loadPeriodDataset`
  lê o intervalo uma vez (comandas CLOSED pelo dia de `performedAt` em Brasília, mensalidades por
  `paidAt`, despesas, Horários e bloqueios); `domain/period-indicators.indicatorsInRange` recorta
  período, comparação, barbeiro e mês e chama `indicators.computeIndicators`.
- Comparação: com o período em andamento, usa os mesmos dias do anterior ("20% a mais que novembro até o
  dia 12"); o Dia compara com o mesmo dia da semana anterior (segunda é fechada).
- Ocupação = atendido dentro de (faixas − folgas/bloqueios), só até hoje; meses passados usam os
  Horários de hoje (não há histórico de horários).
- Metas (`server/goals`): Goal com upsert por barbeiro + mês; dias de trabalho pelos Horários menos as
  folgas que cobrem o dia. A meta principal é a **geral** (faturamento total) de cada barbeiro e da Unidade
  (`UnitGoal`; sem ela, a soma das gerais dos barbeiros); percentual, esperado até hoje e "por dia" usam a geral
  (`goalProgress` com `targetTotalCents`). Metas por tipo são opcionais: em Definir metas ficam em "Dividir por
  tipo" (fechado por padrão) e a tela Metas só mostra as tabelas por tipo quando há alguma; sem elas, mostra o feito
  por tipo. O Serviço da Unidade inclui a Recorrência. Sem meta no mês: estado vazio com "Definir metas". Editar e
  copiar do mês anterior: só o dono.
- Mês fechado: `goals.freezeClosedGoalMonths` congela os dias de trabalho na meta (barbeiro e Unidade) na
  primeira leitura depois do fim do mês e, antes disso, sempre que Horários ou folgas mudam
  (`server/schedule`). Daí em diante o mês nunca recalcula pelos Horários atuais.
- Mês a mês: `monthly.monthlyTable` (média só dos meses fechados), sem os meses vazios do começo.
- Exportação: GET `/b/numeros/exportar` (route handler, só OWNER e ADMIN; 401/403), exceljs com 3 abas
  (Indicadores, Mês a mês, Comandas), sem dados de cliente, moeda `"R$" #,##0.00`.

### Telas de entrada (`/b/despesas`, `/b/catalogo`, `/b/horarios`, `/b/taxas`, `/b/clube`, `/b/clientes`, `/b/mais`)
- Só o dono: Despesas (+ nova, detalhe, comprovante), Catálogo (serviços, combos, produtos), Horários
  (faixas por dia e por barbeiro, folgas, intervalo dos horários; domingo e segunda configuráveis), Taxas
  (por forma e por parcela de 2x a 12x; parcela vazia = não oferecida; dinheiro sem taxa) e Clube
  (assinantes, mensalidade, novo assinante). Equipe: Clientes (busca, assinantes, sumidos ≥ 60 dias, novos;
  números das comandas fechadas) e Mais. O barbeiro que abre uma tela do dono vai para
  `/b/mais?sem-permissao=1`.
- Despesa fixa: `server/expenses.ensureRecurringExpenses` gera o mês inteiro uma vez por mês (índice único
  recurringExpenseId + date, recupera até 24 meses); roda ao abrir Despesas, Caixa, Números, Mês a mês e
  na exportação. Excluir uma gerada não a traz de volta.
- Comissão exige barbeiro (servidor e trigger). Comprovante: aceito pelos bytes (jpg, png, webp, heic,
  pdf), até 4 MB; `Expense.receiptPath`. A foto é reduzida no navegador antes do envio (`lib/receipt-image`:
  lado maior até 1600 px, JPEG 0,8), bem abaixo do limite de 4,5 MB do corpo na Vercel; PDF acima de 4 MB
  recebe erro claro antes de enviar.
- Combo: 2 ou mais componentes diferentes; preço = soma dos componentes com o selo "a confirmar".
- Clube: "Pago em" = hoje ou um dia passado (`paymentDayLimits`: desde o início do ciclo; assinatura nova, até 1
  mês atrás); o vencimento é sempre calculado. Novo assinante paga a 1ª mensalidade e o ciclo começa no dia do pagamento; mensalidade atrasada reinicia
  o ciclo a partir de hoje (`domain/subscription.nextCycle`).

## 7. Interface e tokens ("Barbearia PH", preto e branco)

Desde a fase 2 do ecossistema o app é escuro (preto e branco), como no canvas aprovado.

- **Cores só em `src/app/globals.css`**, como tokens do Tailwind 4 (`@theme`), com a paleta padrão
  desligada (`--color-*: initial`). `src/app/design-tokens.test.ts` falha se aparecer hex, cor padrão
  do Tailwind (`bg-amber-500`, `text-white`...) ou `dark:` fora dele.

| Token | Valor | Uso |
|---|---|---|
| fundo | #0F0F0F | fundo do app |
| topo | #000000 | topo das telas (ScreenTop) e destaques |
| cartao / cartao-alto | #1A1A1A / #1F1F1F | cartões, campos, barra de baixo / avisos |
| linha / contorno | #2A2A2A / #3A3A3A | divisórias e "selecionado" / borda de aviso e do logo |
| campo | #6B6B6B | só bordas de campo e botão contorno |
| tinta / tinta-2 / tinta-topo | #F2F2F2 / #A3A3A3 / #C9CED3 | texto / secundário / secundário no topo |
| acao / acao-tinta | #F2F2F2 / #0F0F0F | botão principal em pílula clara e o texto dele |
| branco | #FFFFFF | texto sobre as cores de pagamento |
| ok | #7BC58E | check de confirmado (só ícone) |
| alerta / alerta-fundo | #C1272D / #3A1416 | selo "Atrasado", erro |
| poste-vermelho / poste-azul | #C1272D / #2B4C9B | listra do poste (`listra-poste`), com tinta |
| pix, dinheiro, debito, credito (+ `-listra`), clube | fixas | formas de pagamento, sempre com o nome escrito |
| lotacao-quase / -lotado | #47380F / #3A1416 | fundo do dia quase cheio (âmbar) e lotado (vermelho) no calendário da Agenda, sempre com o medidor de 3 partes e a legenda; "com vaga" fica no cartão neutro (verde já é Pix) e dia passado não tem lotação (esmaecido) |

- O tema do shadcn é remapeado para os tokens (background = fundo, primary = acao, border = linha,
  input = campo, ring = tinta, raio 6 px, `color-scheme: dark`). Não há modo claro.
- **Tipografia**: `h1` e `h2` em Barlow Condensed 700, **caixa alta** (regra global no globals.css);
  números grandes em Barlow Condensed; o resto em Barlow 400/500/600, `tabular-nums` no app inteiro.
  No código os títulos continuam escritos com só a primeira letra maiúscula (o CSS deixa em caixa alta).
- **Formas**: pílula nos botões (principal 56 px, `pillClass` 44 px), 14 px nos botões de serviço,
  6 px nos cartões, 12 px nos avisos, listas com divisória. Foco: anel de 3 px no azul do débito.
- **Hachurado** (`hachurado`, linhas `linha` a 135° sobre `fundo`): horário indisponível na grade da Agenda
  e dia fechado no calendário.
- **Listra do poste** (vermelho, branco, azul, branco a 135°): `PoleStripe` embaixo do topo das telas
  de entrada e do cliente. A barra do poste das formas de pagamento (`PoleBar`) continua.
- **Logo**: `BrandMark` (monograma "PH") até o arquivo chegar em `public/logo-ph.png`.
- **Peças** em `components/ui-barber/` (sem regra de negócio): MoneyValue, PoleBar/PoleLegend,
  PaymentBadge/PaymentButton (`payment-style.ts`), BigActionButton/BigActionLink, PillLink/pillClass,
  ServiceButton/ServiceLink, Notice (aviso, erro, neutro) e StatusBadge, ScreenTop/PoleStripe/
  SectionTitle/Card/BigStat/TotalRow, Segmented e TabsNav, MenuSection, BrandMark, DayStepper,
  Toast (com duração e ação extra opcionais), MoneyField, Sheet (painel com `<dialog>` nativo) e Avatar
  (inicial hoje; a foto entra no mesmo círculo). Section, Row, RowList e Stat (`parts.tsx`) usam o mesmo visual.
- **Calendário** (`components/calendar/date-picker.tsx`): toda data do app passa por ele (nunca
  `<input type="date">`). `DayPickerLink` (?dia=) e `MonthPickerLink` (?mes= ou ?data=) navegam; `DateField` é o
  campo de formulário. É um `<dialog>` nativo: painel embaixo no celular, popover ao lado do botão a partir
  de 1024 px; Esc ou toque fora fecha e o foco volta. Dia que não dá para escolher fica riscado ou hachurado e
  com o motivo escrito para o leitor de tela, nunca só na cor. Nas telas do barbeiro os dias mostram a
  lotação da Agenda, lida a cada mês aberto em `GET /b/calendario` (só a equipe; mesma `getDaysLoad`); se a
  leitura falhar, o calendário funciona sem ela. Dia fechado só é desabilitado onde não há o que fazer nele
  (Agendar, Bloquear): na Agenda e nas Comandas dá para abrir, porque pode haver encaixe.
- **Navegação** (`components/nav/`), em **todas as telas** (inclusive nos fluxos de agendar e de comanda):
  barra fixa embaixo no celular, com o conteúdo numa coluna de até 672 px. O cliente tem a barra em
  todas as larguras. O **barbeiro no desktop (≥ 1024 px)** tem o **menu lateral** (`side-nav.tsx`: logo
  PH, itens com ícone e nome, contador à direita, item ativo com fundo e filete à esquerda, quem está
  logado e Sair) e a barra de baixo some. `BarberNav` (`nav-with-badges.tsx`) busca os contadores e a
  sessão uma vez e desenha os dois.
  - **Moldura** (`area-shell.tsx`, `data-area="cliente|barbeiro"`) e variáveis do `globals.css`:
    `--bottom-nav-h`, `--side-nav-w`, `--gutter` (margem lateral; o topo preto, o Segmented e os rodapés
    presos sangram por ela) e `--agenda-scale`. No desktop do barbeiro: sem barra embaixo, menu de 15rem,
    conteúdo até 1440 px com margem de 32/48 px e a fonte da raiz em 18 px (tudo em rem fica 12,5% maior;
    por isso os tamanhos de letra são em rem, nunca em px). O celular continua igual.
  - **Telas em grade no desktop** (só `lg:`; o celular continua numa coluna): `SectionColumns`
    (`ui-barber/section-columns.tsx`) põe as seções de uma tela em mosaico de 2 colunas (3 a partir de
    1280 px), cada seção inteira numa coluna (Números, Metas, Mais, Despesas, Clube, Horários, Importar,
    Catálogo). O Caixa tem 2 colunas (de onde veio, barbeiros e clube | gaveta, taxas e a confirmar) e as
    visitas do dia na largura toda; Lançar, Classificar e Clientes usam grade de 2 colunas. Formulário e
    detalhe nunca esticam: `FORM_COLUMN` limita os filhos da tela (menos o topo preto) a 48rem.
  As barras:
  - cliente (layout `app/(cliente)`): Barbearia · Agendar · Meus horários · Conta (rótulos em `text-nav`, 12 px,
    como os do barbeiro: "Meus horários" cabe em 360 px);
  - barbeiro (layout `app/b`): Agenda · Comandas · Caixa · Números · Clientes · Mais (6 itens, cabem em
    360 px; o contador de comandas abertas fica em Comandas e o de visitas a classificar, no Mais).
  Item ativo com filete claro de 3 px em cima e `aria-current="page"`; `also` liga sub-telas ao item
  (Despesas acende o Mais). `pnpm screenshots` (390, 1280 e 1440 px; `SHOTS_WIDTHS` escolhe) falha se
  uma tela não tiver exatamente uma navegação visível, se um item dela sair cortado, ou se a do barbeiro no desktop não for o menu lateral.
- **Rotas**: a visão do cliente fica na raiz (`/` = Barbearia); a do barbeiro em `/b/*`. Os endereços
  antigos (/fechamento, /lancar, /importar...) redirecionam para `/b/...` (next.config.ts).
- Toques ≥ 44 px; sem rolagem lateral em 360 px (conferido no `pnpm screenshots`).

## 8. Decisões técnicas e porquês

| Decisão | Por quê |
|---|---|
| Leitor .xlsx próprio (fflate + fast-xml-parser) | O `styles.xml` da exportação do App Barber tem um `<fill/>` vazio que bibliotecas como o openpyxl rejeitam; read-excel-file e exceljs leem esse arquivo. O leitor próprio nunca o abre e tem limites contra arquivo zip malicioso. |
| Centavos e basis points inteiros | Sem erro de arredondamento de ponto flutuante; arredondamento explícito só na taxa e no ticket. |
| Preço, custo e taxa congelados na visita | Mudar o catálogo não pode reescrever o histórico. |
| Visita PENDING sem itens + grupo "A classificar" | O App Barber exporta só o total; o bruto nunca fica menor que o dinheiro que entrou. |
| Cache Components (`cacheComponents: true`) | Padrão do Next 16. Consequências: leituras do banco dentro de `<Suspense>`, `await connection()` antes de `new Date()`, e a navegação (que usa `usePathname`) também fica em `<Suspense>`. |
| Fuso de Brasília em tudo que é "dia" | O servidor roda em UTC (Vercel); uma visita às 23:30 tem que cair no dia certo. Funções em `lib/dates.ts`. |
| `/` redirecionado no `next.config.ts` | Uma página que só chama `redirect()` gera aviso de validação no Next 16. |
| `getDb()` criado no primeiro uso | O `next build` funciona sem `DATABASE_URL`. |
| RLS em todas as tabelas, com policies por papel (5.1) | O Supabase expõe o schema `public` pela Data API para a chave publishable; o Prisma conecta como dono e não é afetado. A autorização do app fica no servidor; as policies são a segunda barreira. |
| Sobreposição de agendamento impedida no banco (EXCLUDE com btree_gist) | Dois clientes agendando o mesmo horário ao mesmo tempo: o segundo é recusado pelo Postgres, sem depender de lock no código. |
| Arrastar com @dnd-kit/core (MIT, ~12 kB) e a grade feita aqui | Toque longo sem brigar com a rolagem, arrastar entre colunas, teclado e anúncios prontos; o visual fica nos tokens. FullCalendar cobra a visão por barbeiro (resource) e o react-big-calendar arrasta com a API de arrastar do HTML, que não funciona com toque. |
| Pagamentos da comanda numa tabela própria, com backfill | Uma comanda pode ser paga em 2 formas. As visitas antigas ganharam 1 pagamento cada; os relatórios leem dos pagamentos. As colunas antigas continuam até a fase 4 (transição sem quebrar os fluxos atuais). |
| Cortes usados do clube contados, não guardados | Um contador gravado divergiria ao desfazer comanda; a contagem das comandas de clube no ciclo nunca diverge. |
| Agendamento sem conta por chave no aparelho | O banco guarda só o hash; o cookie httpOnly guarda as chaves. Quem não tem conta vê e muda só os horários daquele aparelho, sem senha e sem cadastro. |
| DevAuth travado pelo banco local | Prints e testes de ponta a ponta precisam de sessão sem o Supabase; a trava (variável + banco local + fora da Vercel) impede que um deploy aceite o cookie. |
| Exportação por route handler | Download direto com Content-Disposition; uma Server Action não devolve arquivo. |
| Seed só em banco local | O seed apaga tudo e grava dados fictícios: recusa qualquer host que não seja local (Supabase, produção). |
| Formulários por Server Action, retorno pela URL ou `useActionState` | Funcionam sem JavaScript e permitem testar as telas por HTTP, sem navegador. |
| `allowedOrigins` só dentro do Codespace | O proxy do Codespace reescreve o Origin para `localhost:3000`; fora do Codespace a proteção CSRF padrão continua. |

## 9. Testes

| Comando | O que roda | Banco |
|---|---|---|
| `pnpm test` | `src/**/*.test.ts` com o test runner do Node (via tsx): domain, schemas, lib, importers (fixture .xlsx sintética e, se existir, contagens da exportação real), helpers de server e navegação | nenhum; os `*.db.test.ts` são pulados |
| `pnpm test:db` | `scripts/test-db.sh`: sobe Postgres 17 em Docker (ou usa o de `TEST_DB_URL`, no CI), cria uma imitação mínima dos schemas `auth` e `storage` do Supabase (para a migration passar pelo mesmo caminho), aplica as migrations, roda `src/**/*.db.test.ts` **um arquivo por vez** e descarta o container. `ecosystem.db.test.ts` testa as policies por papel (`SET LOCAL ROLE` + `request.jwt.claims`), a EXCLUDE da agenda, as CHECKs, a trigger de comissão e os pagamentos | temporário, local |
| `pnpm screenshots` | `scripts/screenshots.sh`: Postgres em Docker + seed fictício, `pnpm build`, `next start` e Playwright: todas as telas da lista `ALL_SCREENS` (cliente e barbeiro, cada uma com o usuário fictício do DevAuth; o fluxo do Agendar é feito por cliques até o Pronto; a Agenda nas 4 visões, com "Todos", em hoje ou na terça quando hoje é segunda) em 390 e 1280 px em `/screenshots/` (gitignored); falha se alguma tela tiver rolagem horizontal em 360 px ou estiver sem a barra de baixo. `SHOTS_ONLY=a,b` limita a lista. Primeira vez: `pnpm exec playwright install --with-deps chromium` | temporário, local |
| `pnpm e2e` | O mesmo ambiente dos prints (`E2E=1`), com o **relógio fixo** (abaixo), abrindo hoje e amanhã até 23:59 só nesse banco, e `scripts/e2e.mjs` no Chromium: o dono liga os avisos no celular no Mais (inscrição falsa; continua ligado ao voltar) e todo agendamento seguinte tenta o push sem quebrar nada; **lista de espera**: no dia lotado o cliente liga os avisos e entra na lista (1º da fila), outro cliente desmarca pelo app, o 1º vê "Sua vez! Você tem 30 min para aceitar", aceita e o horário aparece na Agenda; cliente sem cadastro agenda → barbeiro abre a comanda na Agenda → + produto → Pix + Dinheiro → Caixa (entrou, Pix, Dinheiro, dinheiro da gaveta), Números (dia) e Metas (Unidade) sobem o mesmo total; assinante agenda → comanda no Clube ("Corte 1 de 2") → Caixa não muda, Números +1 visita de assinante, cliente vê +1 corte usado; a exportação .xlsx baixa um arquivo válido; /privacidade, /termos e os links no Entrar; **login**: o Entrar sem "Sou da barbearia" e com "É da barbearia? Entre com seu Google acima.", Sair apaga o DevAuth e os cookies sb-* e volta para /entrar (e /b pede login de novo); **comissão**: Luiz abre "Minha comissão do mês" e não edita a regra, o dono vê "Comissões" (ele mesmo "Dono: sem comissão"; Luiz com "Registrar pagamento"); **Metas** num mês sem meta mostra "Definir metas"; **Agenda em grade** (amanhã, também aberto o dia todo nesse banco): tocar num horário vazio → Novo agendamento → bloco aparece; arrastar com o mouse no mesmo barbeiro move direto, com "Avisar no WhatsApp" (wa.me e mensagem) e Desfazer; soltar em cima de outro cliente mostra o motivo e não move; outro barbeiro pede confirmação; toque longo + arrastar no celular (eventos de toque pelo CDP) move; deslizar sem segurar rola a grade. `E2E_DEBUG_DIR=/pasta` salva um print de cada página quando algo falha | temporário, local |

- **CI** (`.github/workflows/ci.yml`, todo PR e push na main): job "Typecheck, lint, testes e build" com
  Postgres 17 de serviço: `pnpm install --frozen-lockfile`, typecheck, lint, `pnpm test`, `pnpm test:db`
  (`TEST_DB_URL` aponta para o serviço; a imitação do Supabase vem de `scripts/supabase-mimic.sql`) e build
  sem nenhuma variável do Supabase. É o check obrigatório da main (docs/PRODUCAO.md).
- `src/server/setup/reset-piloto.db.test.ts`: o reset apaga o movimento, mantém cadastros e contas (OWNER, BARBER,
  ADMIN, CLIENT), conta antes e depois, para com tabela desconhecida e roda 2x sem quebrar.
- `src/server/commissions.db.test.ts`: comissão congelada na comanda finalizada (base líquida com taxa rateada
  e custo do produto), só para quem tem regra (o dono nunca, nem com regra gravada direto), regra nova vale
  do mês dela sem mudar a já congelada, desfazer a finalização, clube pelo responsável, "Registrar pagamento"
  (despesa Comissão, PAGA, toque duplo, desfazer recusado) e o lucro dos Números sem contar duas vezes.
- `src/domain/commission.test.ts`: as contas da comissão (rateio da taxa e do desconto, combo, produto com
  e sem custo, vigência no meio do mês, clube por assinante, OWNER/ADMIN nunca).
- `src/server/waitlist.db.test.ts` (entregador de push falso): entrar exige avisos ligados e dia sem horário; ordem
  da fila; quem cabe recebe o aviso e o 1º fica com a vez por 30 min; recusar e expirar passam a vez; aceitar cria o
  agendamento (e avisa a equipe); dois aceitando o mesmo horário: só um ganha; menos de 60 min: sem fila; "não veio"
  não libera; dia que passou expira; falha no push não atrapalha; RLS e CHECKs de `waitlist_entries`.
- e2e e prints da lista: o `screenshots.sh` lota a quinta do relógio fixo (`scripts/full-day.sql`, sobra um Corte
  com o Luiz) e, só nos prints, cria uma fila de exemplo (`scripts/waitlist-shots.sql`).
- `src/server/push/push.db.test.ts` (entregador falso, nada sai para a internet): push só para o barbeiro do
  horário, o dono e o administrador; ação da equipe não avisa; 404/410 apaga a inscrição e outro erro fica em
  `last_error`; falha no push não quebra o agendamento; RLS e CHECKs de `push_subscriptions`. `pnpm screenshots`
  e `pnpm e2e` geram chaves VAPID descartáveis por rodada.
- `src/server/setup/setup.db.test.ts`: o setup de produção cria só o que falta e não muda o que existe; rodar
  de novo não cria nada; o set-role só vale para quem já entrou e não liga dois perfis ao mesmo barbeiro.
- **Relógio fixo do e2e e dos prints** (`scripts/fake-clock.cjs` + `scripts/test-browser.mjs`): "agora" é a próxima
  terça às 14:00 de Brasília (`BARBERBOARD_FAKE_NOW`, calculado no `screenshots.sh`) e segue andando. Vale no seed,
  no `next start`, no runner e no Chromium (`context.clock.install`). O deslocamento é um Proxy sobre o `Date`
  (as datas continuam `Date` de verdade: fuso e TZDate iguais) e só liga com DevAuth + banco local, fora da
  Vercel. Assim nada depende da hora nem do dia em que o teste roda (segunda fechada, noite sem horário livre).
- Testes de banco só rodam se `TEST_DATABASE_URL` for `localhost`/`127.0.0.1` (proteção contra apontar
  para o Supabase).
- A Obs nunca é impressa nem comparada com dados reais nos testes.
### Testes de tela (ponta a ponta, sem navegador)
- `pnpm build` + `pnpm start` com `DATABASE_URL` apontando para um Postgres em Docker com o seed.
- Formulários enviados por HTTP: o React gera os campos ocultos da Server Action, então o envio
  funciona sem JavaScript.
- Extraia os campos ocultos do HTML **cru** (não troque `&quot;` por aspas antes: os valores são JSON).
- Com Partial Prerender, partes da página chegam depois: `<template id="P:x">` no lugar e o conteúdo
  num `<div hidden id="S:x">` mais adiante no HTML (x em base 36: "7", "c", "1a"...).
- Confira os números da tela contra um cálculo direto em SQL.

## 10. Ambientes

| Ambiente | Banco | Observações |
|---|---|---|
| Testes | Postgres em Docker | criado e descartado a cada execução |
| Dev | Supabase (projeto atual) | `pnpm dev` no Codespace; `DATABASE_URL` (pooler 6543) na app, `DIRECT_URL` (5432) no CLI |
| Teste local (`pnpm demo`) | Postgres 17 em Docker (container `barberboard-demo-db`, mantido entre rodadas; `DEMO_RESET=1` refaz o seed fictício) | `scripts/demo.sh`: migrations, seed, build e `next start` na porta 3000 com o DevAuth ligado e as variáveis do Supabase vazias (nunca toca o Supabase). No Codespace, tenta deixar a porta 3000 pública e mostra o endereço. Com a porta pública, qualquer um com o link entra com os logins de teste: só dados fictícios |
| Preview | Supabase dev + Vercel (um deploy por PR) | nunca aponta para o banco de produção |
| Produção | Supabase separado (São Paulo) + Vercel (gru1) | passo a passo, variáveis por escopo, migrations, rollback e falhas em [PRODUCAO.md](PRODUCAO.md) |

Nunca rodar em produção:

- `prisma/seed.ts` (apaga todos os dados; exige `SEED_ALLOW_RESET=true` **e** banco local: recusa
  Supabase e qualquer outro host). Produção usa o `pnpm setup:producao` (`server/setup/production-setup.ts`):
  planeja o que falta (barbeiros, catálogo, combos "a confirmar", regras de valor do histórico, plano do
  clube, taxas zeradas, categorias de despesa, dados da barbearia, horários de exemplo), mostra e só grava
  com a confirmação, numa transação que replaneja; nunca apaga nem altera o que existe. Os papéis vêm do
  `pnpm set-role <email> <papel> [barbeiro]` (`server/setup/set-role.ts`), só para quem já entrou. OWNER e
  BARBER levam barbeiro; ADMIN e CLIENT não, e passar para um deles desfaz o vínculo com o barbeiro (com
  aviso), o que libera o barbeiro para a conta de verdade.
- `pnpm reset:piloto` (`server/setup/reset-piloto.ts`) só quando o dono pedir, com backup antes: apaga o
  movimento (clientes, agenda, comandas, caixa, despesas, clube, metas, avisos, histórico do App Barber) numa
  transação só e mantém cadastros, configuração e todas as contas. Cada tabela do schema `public` está numa
  lista (apaga, parcial ou mantém); tabela nova fora das listas faz o reset parar antes de apagar. Os arquivos
  do bucket `receipts` saem pela API do Storage depois do commit.
- `prisma migrate dev` (pode propor resetar o banco). Em produção, só o workflow "Migrations de produção"
  (`migrate status`, aprovação, `migrate deploy`).
- `pnpm test:db` ou qualquer `TEST_DATABASE_URL` apontando para o Supabase.
