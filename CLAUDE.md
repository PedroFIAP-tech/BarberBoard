# Projeto: BarberBoard

Este arquivo tem o contexto, as regras de negócio e a forma de trabalhar.
A arquitetura (stack, pastas, camadas, modelo de dados, fluxos, testes, ambientes) está em
[docs/ARQUITETURA.md](docs/ARQUITETURA.md); o plano das etapas, em [docs/PLANO-MVP.md](docs/PLANO-MVP.md).
Leia os dois antes de começar qualquer etapa.

## Contexto
O BarberBoard é um web app de fechamento de caixa e dashboard para uma barbearia. Os clientes são
agendados pelo App Barber (app de terceiros, que continua sendo usado), e o controle financeiro era
feito numa planilha, que o BarberBoard substitui.

As visitas têm duas fontes:
- **Luiz (código "L.F")** fecha todas as comandas dele no App Barber. Elas entram pela importação do
  Histórico de Comandas (/importar).
- **Paulo (código "PH")** nunca fecha comanda no App Barber e não vai passar a fechar. Nas palavras
  dele: "eu não fecho a comanda no App Barber, quem fecha é meu irmão. Eu somo meu dia depois e mando
  no WhatsApp pra não me perder no fechamento do caixa." As comandas dele existem no App Barber
  (Abertas, com horário, valor e profissional) e entram como "a confirmar"; ele confirma cada uma
  (forma de pagamento, clube ou "não veio") e lança à mão quem veio sem agendamento.

**Nova fase (ecossistema, branch `ecossistema`)**: o App Barber SAI. O BarberBoard vira o app da
barbearia, com a visão do CLIENTE (barbearia, agendar com ou sem cadastro, meus horários, clube) e a do
BARBEIRO (agenda, comanda, caixa, números, metas e cadastros). Toda venda nasce como comanda no app; a
importação do App Barber e as comandas "a confirmar" ficam só para trazer o histórico (Mais → Importar
histórico). Plano e decisões em docs/PLANO-ECOSSISTEMA.md; telas no canvas aprovado. As regras abaixo
sobre importação, "a confirmar" e Lançar valem para o histórico e até a fase 4 trocar o dia a dia.

Interface em português (pt-BR), valores em R$, mobile-first (o barbeiro usa no celular).
Visual preto e branco do canvas (desde a fase 2 do ecossistema): cores só pelos tokens de
src/app/globals.css (nunca hex nem cor padrão do Tailwind em outro arquivo; há teste), peças em
src/components/ui-barber/, toques de 44 px ou mais, títulos (h1/h2) em Barlow Condensed caixa alta pelo
CSS (no código, só a primeira letra maiúscula), listra do poste, sem emoji. Navegação em TODAS as telas:
barra embaixo no celular; no desktop (>= 1024 px) o barbeiro tem menu lateral e o conteúdo ocupa a tela
(até 1440 px, letra e espaçamento maiores); o cliente tem sempre a barra embaixo (cliente: Barbearia ·
Agendar · Meus horários · Conta; barbeiro, em /b: Agenda · Comandas · Caixa · Números · Clientes · Mais). O celular
não muda com o desktop. Detalhes em docs/ARQUITETURA.md ("Interface e tokens").

As planilhas de referência ficam em docs/referencia/ e não são versionadas:
- RELATORIO-DIARIO.xlsx e PLANILHA-INDICADORES.xlsx: modelos de outras barbearias, com nomes e valores
  fictícios. Vale só a lógica delas; não usar nomes nem valores no código ou no seed.
- AppBarber-Historico-30dias.xlsx: exportação real do App Barber, com dados de clientes.
  Nunca copiar o conteúdo dela para o código, o seed ou os commits.

## Regras de negócio

### Barbeiros e agenda
- 2 barbeiros: Paulo e Luiz. O Luiz atende a maior parte das visitas (~75%).
- Dias: fecha na segunda. Domingo: ainda a confirmar (a exportação de 30 dias não tem nenhuma
  comanda no domingo).
- Comissão: só barbeiro com regra cadastrada (hoje, o Luiz: 60% sobre serviços, 10% sobre produtos). O Paulo
  é DONO e nunca tem comissão (OWNER e ADMIN nunca recebem). Regra com vigência (a partir do mês X), editada
  pelo dono em Mais → Comissões. Base líquida: cobrado (com desconto rateado) − taxa rateada; produto também
  − custo (opção, padrão sim, [a confirmar]). Congelada na comanda finalizada, PENDENTE → PAGA no "Registrar
  pagamento" (que cria a despesa Comissão sem contar duas vezes no lucro). Clube: por assinante; o barbeiro
  responsável recebe a % de serviços sobre a mensalidade líquida; visita de assinante não gera comissão.

### Visitas, catálogo e grupos
- Visita = um cliente atendido. Cada serviço ou produto da visita é um item. Visita só com produto
  também conta como cliente.
- Catálogo real (App Barber → Cadastros → Serviços), preços ainda a padronizar com o barbeiro:
  - Principais: Corte R$ 50 · Barba R$ 40 · Relaxamento R$ 30 (Corte passou de R$ 40 para R$ 50 no ecossistema;
    as regras de valor da importação continuam com R$ 40, o preço do histórico)
  - Extras: Sobrancelha R$ 10 · Selagem R$ 60
  O App Barber não tem produtos cadastrados; os produtos do seed são fictícios (só para testar margem).
- O faturamento é sempre quebrado em 3 grupos: Serviço (serviços principais), Extra (serviços
  extras) e Produto. Visita importada sem itens fica "a classificar" e entra no bruto à parte.
- Bruto = Serviço + Extra + Produto + A classificar. Sempre calculado, nunca digitado.
- Ticket médio = bruto / nº de visitas pagas (0 sem visitas; visita de clube não entra). No mês ou no ano é o bruto do período dividido
  pelas visitas do período, não a média dos tickets diários. Ticket por grupo usa o mesmo nº de visitas.
- Os itens de uma visita sempre somam o total dela. Corrigir itens nunca muda o total de uma visita
  importada.
- Preço, custo e taxa ficam congelados na visita: mudar o catálogo não altera o histórico.
- Desativar é o único jeito de "excluir" serviço, produto, barbeiro ou categoria: some do lançamento,
  continua no histórico. Desativar algo usado por regra ativa é permitido, com aviso.

### Regras de valor (combos)
- No App Barber os combos são UM serviço ("Corte e sobrancelha"); aqui viram itens para manter a
  quebra Serviço/Extra. Comanda de R$ X com uma regra ativa → itens automáticos; sem regra ou com mais
  de uma → "a classificar".
- Regras atuais: R$ 40 Corte · R$ 50 Corte e sobrancelha (40 + 10) · R$ 80 Corte e barba (40 + 40) ·
  R$ 90 Corte barba e sobrancelha (40 + 40 + 10) · R$ 60 Selagem · R$ 30 Relaxamento · R$ 10 Sobrancelha.
- R$ 40 sugere Corte mesmo a Barba custando R$ 40 (barba é rara); o barbeiro corrige quando for barba.
- Editar ou desativar uma regra não muda visitas já classificadas. "Salvar como regra" é recusado se
  o valor já tem regra ativa.
- Catálogo e regras precisam ser fáceis de editar: os preços ainda vão mudar.

### Dinheiro, taxas e resultado
- Valores em centavos; taxas da maquininha em basis points por forma de pagamento (Pix, dinheiro,
  débito, crédito), editadas no catálogo em % ("1,99"). Taxa nova vale para as próximas visitas.
- Produtos têm custo opcional. Margem = venda − custo; produto sem custo fica fora da margem.
- Lucro líquido = receitas − despesas − taxas.
- Despesas: data, categoria ativa, valor > 0, barbeiro opcional (ex.: comissão). Excluir pede confirmação.

### Fechamento do dia
- O "dia" é sempre o dia de calendário em Brasília.
- Conferência de caixa: esperado = fundo de troco + visitas em dinheiro do dia. Se o dinheiro do dia
  mudar depois (nova importação, correção), o fechamento aparece como desatualizado.

### Importação do App Barber
Caminho no app: Comandas → Histórico de Comandas → filtro "Clientes" → botão Excel.
- Uma linha por comanda, 15 colunas: Comanda, Cartão, Status, Data, Valor, Cliente, Obs,
  Tipo Pagamento, Cadastro, Profissional, Finalização, Data Finalização, Inserção, Em caixa, Data Caixa.
  Tudo vem como texto ("100,00", "03/11/2026 16:30"), no fuso de Brasília. Traz só o total da
  comanda, não os itens.
- Só comanda Fechada vira visita; "Comanda" (número único) identifica a visita e impede duplicar.
  "Data" é o horário do atendimento.
- Aberta de DIAS ANTERIORES: "pendente, finalize no App Barber" (laranja). Aberta de HOJE com horário
  já passado: "em andamento hoje" (neutro; o Luiz fecha no fim do dia). Aberta futura: só conta.
  Cancelada: ignorada. Aberta que virou Fechada entra na próxima importação.
- Comandas do Paulo (barbeiro que não fecha comanda): Abertas de qualquer data (passada, de hoje ou
  futura) e Fechadas viram "A CONFIRMAR", não visita. Não contam no faturamento, no fechamento nem
  no dashboard até serem confirmadas. A Fechada traz a forma de pagamento como sugestão. Canceladas
  são descartadas.
- Reimportar uma comanda a confirmar: enquanto ela estiver pendente, acompanha o App Barber (horário e
  valor atualizados; se veio Cancelada, sai da lista). Depois de confirmada, de clube, de "não veio" ou
  cancelada, nunca volta nem muda.
- Vários profissionais: o Paulo sai da conta. "L.F + 1" e "L.F + PH" entram para o Luiz, com o aviso
  "comanda com outro profissional (+1): confira se o Paulo também lançou este cliente" (na prévia e no
  resultado), para não contar a mesma visita duas vezes. Se houver mais de um barbeiro que importa, o
  "+1" é ambíguo e a comanda vai para revisão (o usuário escolhe). Código desconhecido → erro.
- Comanda Fechada de R$ 0,00 entra como visita de total 0 (cortesia ou visita de assinante).
- Comanda Fechada do Luiz com "club" na Obs e valor > 0 entra normalmente, com o aviso "comanda de
  clube fechada com valor: confira se o cliente pagou ou é assinante".
- O botão de importar fica ativo sempre que houver algo a gravar: visitas novas, comandas a confirmar
  novas, ou mudanças em comandas a confirmar (ex.: "Importar 4 visitas e 9 a confirmar").
- Taxa do catálogo congelada na importação. Itens pela regra de valor ou "a classificar".
- Privacidade: Cliente, Cadastro e Finalização (nomes de pessoas) nunca são lidos. A Obs pode ter o
  primeiro nome do cliente: é guardada na visita, mas nunca aparece em logs nem em testes.
  O texto automático "Comanda Aberta por Agendamento" vira vazio.
- Tipo Pagamento vem como "PIX", "Dinheiro", "Cartão de Débito" ou "Cartão de Crédito".

### Comandas a confirmar (Paulo)
- Situações: a confirmar, confirmada (vira visita paga, com a comanda como identificação, itens pela
  regra de valor ou "a classificar" e taxa congelada), clube (vira visita de assinante), não veio,
  cancelada. Confirmar e "não veio" podem ser desfeitos.
- O Fechamento do dia mostra "X comandas do Paulo a confirmar (R$ Y)" fora do bruto e do caixa.
- A confirmação acontece na tela Lançar (/lancar): primeiro as comandas a confirmar do dia, com os 4
  botões de pagamento, "Clube" e "Não veio"; em dias passados, confirmação em lote. Cada ação pode ser
  desfeita pelo toast ("Desfazer", ~6 s) ou pela lista "Lançados".

### Clube de assinatura
- O assinante já pagou a mensalidade: a comanda dele vem com valor cheio (ex.: R$ 40/80), mas a visita
  entra com total R$ 0, marcada como visita de clube, com os itens da regra a preço 0 (o ranking de
  serviços continua certo).
- Se a Obs contém "club" (sem diferenciar maiúscula), a opção Clube aparece destacada como sugestão.
- Visita de clube conta em clientes e no ranking de serviços, mas fica FORA do ticket médio
  (ticket = bruto / visitas pagas). Relatórios mostram "X visitas de clube" à parte.
- A mensalidade (recorrência) está modelada desde a fase 1 do ecossistema (Plan, Subscription, SubscriptionPayment): ver "Ecossistema".

### Lançamento manual
- Para visita que não passou pelo App Barber (ex.: cliente do Paulo sem agendamento). Total = soma dos itens.
- No /lancar: um toque no serviço (regra de valor ou serviço sem regra) e um no pagamento (ou Clube).
  Outro valor ou vários itens: /visitas/nova. Toque duplo nunca cria duas visitas.
- Horário: hoje = hora do lançamento. Dia passado = hora opcional; sem hora escolhida, a visita fica
  com horário aproximado: conta em TODOS os totais, mas fica FORA do mapa de dias/horários do dashboard.
- Só visita lançada manualmente pode ser editada por inteiro ou excluída; a importada só tem os itens
  corrigidos (excluí-la não adiantaria, ela voltaria na próxima importação).

### Ecossistema (decisões aprovadas)
- Papéis: CLIENT, BARBER, OWNER (Paulo é dono e barbeiro; Luiz é barbeiro) e ADMIN (administrador do
  sistema, sem barbeiro: os acessos do dono, mas nunca aparece como barbeiro; `pnpm set-role <email> ADMIN`).
  Autorização no servidor; RLS por papel como segunda barreira.
- Agendamento sem cadastro (nome + WhatsApp). O cliente sem conta vê, remarca e cancela os horários só
  no aparelho em que agendou (cookie); com conta, vê tudo. "Me lembrar 1 hora antes" só guarda a
  preferência. Dois agendamentos ativos do mesmo barbeiro nunca se sobrepõem (garantido no banco).
- Horários livres = faixas do barbeiro − folgas − bloqueios − agendamentos, de 15 em 15 min, respeitando
  a duração do serviço. Segunda fechada; domingo configurável.
- Comanda: abre do agendamento ou por encaixe; finaliza com 1 ou mais pagamentos que cobrem o total;
  desconto rateado nos itens (os itens sempre somam o total). Clube só para assinante com corte no ciclo:
  consome 1 corte, total 0, itens a preço 0; comanda com produto não vai no clube. Desfazer a finalização
  só no mesmo dia.
- Aba Comandas: as comandas do dia (Abertas por padrão · Finalizadas · Não veio · Todas), por barbeiro (o
  barbeiro vê as dele; dono e administrador, todas), com a origem: "Agendada pelo cliente no app" (CLIENT_APP),
  "Agendada pelo barbeiro" (BARBER) ou "Encaixe" (WALK_IN, gravado pelo "Encaixe agora"; comanda sem
  agendamento também é encaixe). O ícone mostra quantas comandas estão abertas.
- Notificações: quando o cliente agenda, remarca ou cancela pelo app, o barbeiro do horário, o dono e o
  administrador recebem um aviso no sininho (na troca de barbeiro, o de antes também). Ação da equipe não gera
  aviso. Cada um só vê as suas. O mesmo aviso vai para o celular (Web Push com VAPID, grátis) de quem ligou
  "Receber avisos no celular" naquele aparelho (no iPhone, só no app da Tela de Início); enviado depois do
  commit, e falha no push nunca quebra o agendamento.
- Lista de espera: no Agendar, dia sem horário livre (para o serviço e o barbeiro, ou "Tanto faz") → "Entrar na
  lista de espera deste dia" (exige avisos no celular ligados e nome + WhatsApp). Horário vagou (cliente cancelou ou
  remarcou, barbeiro remarcou ou cancelou; "não veio" não conta): quem cabe recebe push e o 1º da fila tem 30 min
  para aceitar; recusou ou expirou, a vez passa. Aceitar cria o agendamento (se alguém pegou antes, "já foi
  preenchido"). Menos de 60 min para o horário [a confirmar]: sem fila, o primeiro que aceitar leva. Prazos sem cron
  da Vercel (telas + GitHub Actions a cada 5 min). A lista do dia some quando o dia passa.
- Combo (ex.: "Corte e barba") é serviço COMBO com componentes; na comanda vira principal + extra.
  PriceRules ficam só para a importação. Preço dos combos: a confirmar.
- Clube: plano confirmado 2 cortes por mês por R$ 89. A tela Clube mostra "Avulso sairia R$ X: você economiza R$ Y",
  calculado do preço do Corte no catálogo (hoje 2 × R$ 50 − R$ 89 = R$ 11). Situação: Em dia, Vence em N dias (até 3), Atrasado.
  A mensalidade é Recorrência nos números, fora do caixa do dia. Cortes usados são contados.
- Ticket:
  - Números e Metas seguem a planilha: TM Geral = Total (com recorrência) ÷ Clientes (com clube); TM
    Serviços = (Recorrência + Avulso) ÷ Clientes; TM Extra e TM Produto idem.
  - Caixa do dia: "Ticket de quem pagou" = entrou ÷ clientes que pagaram (visita de clube fora).
- Mês a mês: a Média usa só os meses fechados e é a média dos valores mensais (inclusive dos TMs).
- Metas: a principal é UMA meta de faturamento total por barbeiro e da Unidade (sem a da Unidade, vale a soma
  das dos barbeiros); metas por tipo (Serviço/Extra/Produto) são opcionais e escondidas por padrão. Meta
  diária = meta ÷ dias de trabalho; atualizada = falta ÷ dias que restam; esperado até hoje =
  meta × dias trabalhados ÷ dias de trabalho (hoje conta como trabalhado). Dias vêm dos Horários.
- Lucro = entrou (avulso + extra + produto + recorrência) − taxas − custo dos produtos − despesas. Custo de
  produto nunca é despesa.
- Despesa em dinheiro abate o "Deveria ter" da gaveta do dia. Comissão exige barbeiro. Comprovante
  opcional no bucket privado "receipts": a foto é reduzida no navegador (até 1600 px, JPEG ~0,8); PDF até 4 MB
  (o corpo da requisição na Vercel tem limite de 4,5 MB).
- Sem conta, os agendamentos ficam ligados ao aparelho por uma chave (o banco guarda só o hash). Mesmo
  WhatsApp = mesmo cliente (o nome já cadastrado não muda).
- Login: Google ou código por telefone, sem senha; barbeiro e dono usam o mesmo login e o papel nunca é
  rebaixado. DevAuth (login fictício) só no ambiente local.
- Taxa de crédito parcelado (2x a 12x), cada parcela com a sua taxa.
- Recorrência e despesas só existem na Unidade: no recorte por barbeiro, Recorrência = 0 e não há lucro.

## Fora do escopo por enquanto
- Controle de estoque
- Pagamento online no app, disparo automático de WhatsApp, modo claro

## Roadmap
Detalhes de cada etapa em docs/PLANO-MVP.md. Andamento:
- [x] Base, schema, cálculos e importação do App Barber (/importar)
- [x] Etapa 0: arrumação (RLS, navegação)
- [x] Etapa 1: Fechamento do dia (/fechamento, tela inicial)
- [x] Etapa 2: Classificar e corrigir visitas (/classificar, /visitas/[id], /regras)
- [x] Etapa 3: Catálogo e taxas (/catalogo)
- [x] Etapa 4: Despesas (/despesas)
- [x] Etapa 5: Lançamento manual de visita (/visitas/nova)
- [x] Visual "Balcão da barbearia" + Lançar (/lancar): comandas a confirmar do Paulo e cliente sem agendamento
- [ ] Ecossistema (docs/PLANO-ECOSSISTEMA.md), em fases na branch `ecossistema`:
  - [x] Fase 1: modelo de dados, papéis, RLS e domain (indicadores, metas, clube)
  - [x] Fase 2: visual (preto e branco, Barlow Condensed em caixa alta, barra de baixo)
  - [x] Fase 3: visão do cliente e agendamento (Supabase Auth: Google e código por telefone)
  - [x] Fase 4: Agenda, Comanda e Caixa
  - [x] Fase 5: Números, Metas, Mês a mês e exportação .xlsx
  - [x] Fase 6: telas de entrada (despesas, catálogo, horários, taxas, clube, clientes) e Mais
- [x] Etapa 6: Dashboard (/dashboard): substituída pelos Números da fase 5 (/b/numeros)
- [ ] Etapa 7: Login (obrigatório antes de produção)
- [ ] Etapa 8: Produção (Supabase de produção, Vercel, PWA, backup)
  - [x] Preparação (branch `producao`): CI, migrations por workflow com aprovação, `pnpm setup:producao`,
    `pnpm set-role`, /privacidade e /termos, audit, docs/PRODUCAO.md

## Como quero que você trabalhe
- Leia este arquivo e o docs/ARQUITETURA.md antes de começar
- Analise antes de mudar qualquer coisa e explique o plano antes de executar
- Faça mudanças pequenas e direcionadas, uma etapa por vez
- Sempre mostre o código completo dos arquivos alterados, não só trechos
- Use valores monetários em centavos (Int) no banco para evitar erro de arredondamento
- Organize o código de forma limpa: lógica de cálculo separada dos componentes
- Toda etapa que mudar a arquitetura (camadas, pastas, models, fluxos, decisões técnicas, testes,
  ambientes) atualiza o docs/ARQUITETURA.md no mesmo commit
- Nunca editar uma migration existente: sempre criar uma nova (com RLS na tabela nova)
- Não rode nada no Supabase sem eu pedir: valide num Postgres temporário (Docker)
- Não faça commit sem eu pedir
