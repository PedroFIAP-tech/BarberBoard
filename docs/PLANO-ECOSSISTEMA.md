# Plano: BarberBoard vira o app da barbearia (substitui o App Barber)

Status: aprovado. Fases 1 (modelo, papéis, RLS e domain), 2 (visual), 3 (cliente e login), 4 (Agenda, Comanda e Caixa), 5 (Números, Metas, Mês a mês) e 6 (telas de entrada e Mais) entregues. Respostas da seção 6 registradas
no CLAUDE.md ("Ecossistema (decisões aprovadas)"): o ticket do Caixa do dia é "Ticket de quem pagou"
(entrou ÷ clientes que pagaram); o bucket de comprovantes é criado pela migration.
Base: canvas aprovado (22 telas, lidas arquivo a arquivo) + prompt da fase.

## 0. Ponto de partida

- O PR #1 (visual-lancar) ainda não foi mesclado. Ele traz coisas que esta fase reaproveita:
  - o teste que proíbe cor fora do globals.css;
  - os componentes em ui-barber/;
  - a barra de baixo com a lateral no desktop;
  - o DayStepper, o Toast com Desfazer e o `pnpm screenshots`;
  - o ticket sem clube;
  - o `requestId` contra toque duplo.
- **Proposta:** mesclar o PR #1 na main e criar a branch `ecossistema` a partir da main.
  - O tema muda para preto e branco: os tokens trocam, os componentes continuam.
  - A tela /lancar sai na fase 4: a comanda passa a fazer o papel dela.
- Se preferir não mesclar, a `ecossistema` sai de `visual-lancar`.

## 1. Modelo de dados

Tudo em migrations novas, com RLS nas tabelas novas. Nenhuma migration existente é editada. Os nomes seguem o padrão atual: models em inglês, tabelas em snake_case e dinheiro em centavos.

### Contas e papéis
| Model | Campos principais | Observação |
|---|---|---|
| `Profile` (`profiles`) | `id` uuid = `auth.users.id`, `role` (CLIENT, BARBER, OWNER), `barberId?` único, `customerId?` único | Paulo = OWNER + barberId. Luiz = BARBER + barberId. |
| `Customer` (`customers`) | `name`, `whatsapp?` (E.164, único quando existe), `email?`, `createdVia` (BOOKING, ACCOUNT, IMPORT), `lastVisitAt?` | Criado no agendamento sem cadastro. Se o WhatsApp já existe, reaproveita o cliente. |
| `ShopSettings` (linha única) | `name`, `address`, `slotIntervalMin` (15), `bookingHorizonDays` (30), `acceptsInstallments` | Domingo e segunda saem dos Horários, não daqui. |

### Agenda
| Model | Campos | Observação |
|---|---|---|
| `WorkingHours` | `barberId`, `weekday` (0–6), `startMin`, `endMin` | Uma linha por faixa (ex.: 09:00–12:00 e 13:00–19:00). Segunda sem faixa = fechado. |
| `ScheduleBlock` | `barberId?` (vazio = barbearia toda), `kind` (TIME_OFF, BLOCK), `startsAt`, `endsAt`, `reason?` | Folgas, férias e o "Bloquear" da agenda. |
| `Booking` (`bookings`) | `customerId`, `barberId`, `serviceId`, `startsAt`, `endsAt`, `priceCents` e `durationMin` congelados, `status` (SCHEDULED, IN_PROGRESS, DONE, NO_SHOW, CANCELLED), `origin` (CLIENT_APP, BARBER), `remindMe`, `accessToken`, `cancelledAt?` | Detalhes abaixo. |

Regras do Booking:
- Sobreposição é impedida no banco com `btree_gist`:
  `EXCLUDE USING gist (barber_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE status IN ('SCHEDULED','IN_PROGRESS','DONE')`.
- O `accessToken` deixa o cliente sem conta ver os próprios horários naquele aparelho, por cookie.

### Catálogo
- `Service` ganha a categoria `COMBO` e a tabela `ServiceComponent` (`comboId`, `serviceId`, `priceCents`). Assim, "Corte e barba R$ 80" se decompõe em Corte (principal) + Barba.
  - O combo é o que o cliente agenda. A comanda grava os componentes como itens.
  - A quebra Serviço/Extra continua igual.
- `durationMin` já existe no Service e passa a ser obrigatório para os serviços que o cliente pode agendar.
- `PriceRule` fica só para a importação do histórico.

### Comanda (`Appointment` estendido)
- Campos novos: `status` (OPEN, CLOSED), `customerId?`, `bookingId?` (único), `discountCents`, `openedAt`, `closedAt?`, `subscriptionId?`.
- Nova tabela `AppointmentPayment`: `appointmentId`, `method`, `installments` (1–12), `amountCents`, `feeBps`, `feeCents`.
  - A migration cria um pagamento para cada visita existente, a partir de `paymentMethod`, `feeBps` e `feeCents`.
  - As colunas antigas viram opcionais e deixam de ser escritas. Não apago nada nesta fase.
- Regras da comanda:
  - Finalizar exige soma dos pagamentos = total − desconto.
  - Clube = total 0, itens a preço 0, consome 1 corte.
  - Desfazer a finalização só no mesmo dia (Brasília).

### Clube
| Model | Campos |
|---|---|
| `Plan` | `name`, `priceCents`, `cutsPerCycle`, `description?`, `active` |
| `Subscription` | `customerId`, `planId`, `status` (ACTIVE, CANCELLED), `cycleStart`, `dueDate` |
| `SubscriptionPayment` | `subscriptionId`, `paidAt`, `method`, `amountCents`, `feeBps`, `feeCents`, `cycleStart`, `cycleEnd` |

- Cortes usados no ciclo = comandas de clube da assinatura entre `cycleStart` e `dueDate`.
- É uma contagem calculada, não um contador salvo, para não divergir.
- O consumo trava a assinatura com `FOR UPDATE`.

### Metas, despesas e taxas
- `Goal`: `barberId`, `month` (dia 1), `serviceCents`, `extraCents`, `productCents`, `workDaysOverride?`.
  - Único por (barbeiro, mês). A meta da Unidade é a soma das metas dos barbeiros.
- `Expense` ganha:
  - `paymentMethod?` e `recurringExpenseId?`;
  - `receiptPath?`;
  - CHECK de barbeiro obrigatório quando a categoria é Comissão. A categoria ganha `kind` (GENERAL, COMMISSION) para o banco saber qual é.
- `RecurringExpense`: `categoryId`, `amountCents`, `dayOfMonth`, `paymentMethod`, `description`, `barberId?`, `active`.
  - As despesas do mês são geradas quando alguém abre o mês, sem duplicar: único (recurringExpenseId, date).
- `PaymentFee` ganha `installments` (1 = à vista). A chave única passa de `method` para `(method, installments)`.

### RLS por papel
O app continua acessando o banco pelo servidor com Prisma, que ignora RLS. A autorização de verdade fica no servidor, em `requireRole()` em todas as actions e páginas. As policies do Postgres são uma segunda barreira, caso alguém use a chave pública do Supabase:
- funções `app.role()` e `app.customer_id()`, lidas de `profiles` por `auth.uid()`;
- CLIENT: SELECT só nas próprias linhas de `customers`, `bookings`, `subscriptions` e `subscription_payments`;
- BARBER: leitura da barbearia toda;
- OWNER: tudo;
- anon: nada.
- Teste de banco com `SET ROLE authenticated` + `request.jwt.claims` para provar cada regra.

## 2. Domain (puro e testado)

Em `src/domain`:
- `availability.ts`: horários livres = faixas − bloqueios − agendamentos, no passo de 15 min, respeitando a duração. "Tanto faz" junta os barbeiros livres.
- `comanda.ts`: total, desconto, cobertura dos pagamentos, taxa por pagamento e regras do clube.
- `subscription.ts`: situação ("Em dia", "Vence em N dias", "Atrasado") e ciclo novo ao registrar pagamento.
- `indicators.ts`, por barbeiro e Unidade, no dia, semana, mês e ano:
  - Recorrência, Avulso, Extra, Produto, Total, Clientes e Ocupação;
  - TM Geral, TM Serviços, TM Extra e TM Produto;
  - mediana, menor e maior comanda paga;
  - extras por tipo, mais pedidos, dias mais fortes;
  - Lucro = Total − taxas − custo dos produtos − despesas.
- `monthly.ts`: mês a mês e a Média só dos meses fechados.
  - No canvas, a Média do TM é a média dos TMs mensais (52,36; 52,74; 52,38 → 52,49), não o total dividido pelos clientes. Sigo o canvas.
- `goals.ts`:
  - meta diária;
  - meta diária atualizada (falta ÷ dias restantes);
  - esperado até hoje, diferença;
  - dias trabalhados e restantes calculados pelos Horários e pelas folgas.
- `cash.ts`: "Deveria ter" = troco + pagamentos em dinheiro − despesas em dinheiro do dia.
- Testes com os números do canvas, que fecham:
  - set/out/nov: Total 7.330 → TM 52,36, Média 7.418;
  - meta R$ 3.500 em 22 dias → R$ 159 por dia, esperado R$ 1.750, faltam R$ 169 por dia.
- As planilhas de docs/referencia não estão neste ambiente (não são versionadas). Os testes reproduzem as fórmulas escritas no prompt e no canvas. Quando você rodar localmente com as planilhas, eu ajusto o que divergir.

## 3. Login

- `@supabase/ssr` com Google e código por telefone, sem senha.
- O código é enviado pelo "Send SMS Hook" do Supabase, que chama a rota `/api/auth/otp-hook`.
  - A rota valida a assinatura e chama a interface `OtpSender`.
  - Implementações: `ConsoleOtpSender`, só em desenvolvimento e nunca com `NODE_ENV=production`; e um `NotConfiguredOtpSender` em produção, até você escolher entre WhatsApp e SMS.
- Desenvolvimento, screenshots e testes usam o `DevAuth`: um cookie de sessão fictícia.
  - Só liga com `BARBERBOARD_DEV_AUTH=1`.
  - Recusa quando `NODE_ENV=production` ou `VERCEL` estão definidos. Há teste disso.
- Na Vercel entram `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (já estão no .env.example), mais o segredo do hook.
- Configurar Google, telefone e o hook no painel do Supabase fica com você. Deixo o passo a passo no ARQUITETURA.md.

## 4. Rotas
| Visão | Rotas |
|---|---|
| Cliente (público) | `/` Barbearia (abas Serviços, Detalhes, Barbeiros, Clube) · `/agendar` · `/agendar/confirmar` · `/meus-horarios` · `/clube` · `/entrar` · `/conta` |
| Barbeiro | `/b/agenda` · `/b/comanda/[id]` · `/b/caixa` · `/b/numeros` · `/b/metas` · `/b/metas/editar` · `/b/mes-a-mes` · `/b/clientes` · `/b/mais` |
| Entrada de dados | `/b/despesas` · `/b/despesas/nova` · `/b/catalogo` · `/b/horarios` · `/b/taxas` · `/b/clube` · `/b/importar` (transição; Classificar fica dentro dele) |

O `proxy.ts` (antigo middleware) manda para `/entrar` quem acessa `/b/*` sem ser BARBER ou OWNER. As telas de configuração exigem OWNER. As rotas antigas (/fechamento, /lancar, /despesas…) redirecionam para as novas.

## 5. Fases (branch `ecossistema`; commit + push e testes passando ao fim de cada uma; um PR acumulado com prints de cada fase)

1. **Modelo, papéis, RLS e domain.**
   - Entregas: migrations, backfill de AppointmentPayment, seed novo (fictício), domain acima com testes, testes de RLS e de exclusion no Postgres do Docker.
   - O que já existe passa a ler os pagamentos novos.
   - Ainda sem tela nova; os prints mostram as telas atuais funcionando.
2. **Visual.**
   - Tokens preto e branco.
   - Barlow Condensed em caixa alta nos títulos.
   - Listra do poste.
   - Logo (`public/logo-ph.png`; até chegar, um texto "Barbearia PH").
   - Barras de baixo do cliente e do barbeiro.
   - Componentes.
   - O teste de cores continua.
3. **Cliente e agendamento.**
   - Barbearia, Agendar, Confirmar sem cadastro, popup de vantagens, Meus horários (remarcar, cancelar, repetir), Clube e Entrar.
   - Login com Supabase + DevAuth.
4. **Agenda, Comanda e Caixa.**
   - Agenda: agenda do dia, Bloquear, Encaixar cliente.
   - Comanda: itens, produto, desconto, 1 ou mais pagamentos, Clube, Não veio, desfazer.
   - Caixa: gaveta com despesas em dinheiro, comandas abertas.
   - /lancar e o fluxo do dia a dia de "a confirmar" saem.
5. **Números, Metas, Mês a mês e exportação .xlsx.**
   - Exportação com `exceljs` (dependência nova).
6. **Entrada de dados e Mais.**
   - Despesas (com recorrência e comprovante no Supabase Storage, atrás da interface `ReceiptStorage`; no local, em disco), Catálogo, Horários, Taxas (com parcelado), Clube e assinantes, Clientes (sumidos 60+ dias, link wa.me), Mais, Importar histórico.

Em todas as fases:
- Playwright em 390 e 1280 px, com Postgres local.
- Sem rolagem lateral em 360 px.
- CLAUDE.md e ARQUITETURA.md atualizados.
- Nada no Supabase além das migrations.
- O seed nunca roda em produção: ele já recusa sem `SEED_ALLOW_RESET`, e vou recusar também quando o host não for local.

## 6. Decisões que preciso que você confirme
1. **Ticket.** Hoje: bruto ÷ visitas pagas, sem clube. Nas planilhas e no canvas: Total (com recorrência) ÷ Clientes (com clube).
   - Proposta: Números e Metas seguem a planilha.
   - Para o Caixa do dia, a proposta é o mesmo critério (entrou ÷ clientes do dia), já que a mensalidade não entra no caixa.
2. **Mesclar o PR #1 antes de começar?** Minha recomendação é sim.
3. **Cliente sem conta.** Ele vê os próprios horários só no aparelho em que agendou, por cookie. Remarcar ou cancelar sem conta também só nesse aparelho. Ok?
4. **"Me lembrar 1 hora antes".** Só guarda a preferência; o disparo de WhatsApp está fora do escopo.
5. **Combos do catálogo.** Viram serviços COMBO com componentes, e as PriceRules ficam só na importação. Os preços dos combos continuam [a confirmar].
6. **Comprovante de despesa.** Bucket privado no Supabase Storage. Criar o bucket é configuração do painel, então fica com você.
