# WhatsApp multinúmero: viabilidade e autorização do provedor (#173)

- **Status:** recomendação (seção 5) **confirmada pelo dev em 02/12/2026**. Os critérios de aceite da
  #173 só se completam com a PoC rodada. **Como testar:**
  [`whatsapp-multinumero-como-testar.md`](whatsapp-multinumero-como-testar.md).
- **Pesquisado em:** 29/11/2026, em documentação pública. O que não pôde ser confirmado por fonte pública
  está marcado como **a confirmar**.
- **Requisito do cliente:** "Integração de múltiplos números depende de viabilidade e autorização da
  plataforma/provedor, com validação por número" (IA p. 2) e "Integração WhatsApp autorizada. Cadastro de
  números por profissional" (IA p. 4, P1). Ver `docs/requisitos-cliente/` e a matriz (#135).

## 1. Situação atual

- `CanalWhatsapp` já guarda nome, número, `tipo` (`DINASTI_API` ou `CLOUD_API`), status e
  `profissionalId` (vazio = linha da clínica). A tela Agentes IA (#26) cadastra os canais e o modal tem
  as abas **DinastiAPI** e **Cloud API (Meta)**.
- Não existe cliente de provedor no código: a conexão (sessão, QR Code, envio, webhook) é o que esta
  investigação precisa decidir.

## 1.1 O que o legado usa hoje

Conferido em 02/12/2026 no backup `torres_legado` (somente leitura; contagens, sem dados pessoais).

- **Nenhum canal cadastrado.** `canais_whatsapp` tem 0 linhas, e `whatsapp_templates`, `usuario_canais` e
  `agente_horarios_canal` também. Nenhuma campanha, mensagem automática ou pesquisa aponta para um canal, e
  as 1.641 conversas têm `canal_id` nulo. O legado não registra quais números usou.
- **O esquema previa os dois modelos:** campos da Cloud API (`phone_number_id`, `waba_id`, `access_token`,
  `verify_token`, templates com `template_id_meta`) e de pareamento por QR (`qr_code`, `qrcode_datahora`).
- **O tráfego real não tem nenhum id da Cloud API.** Nas 62.859 mensagens (21/05 a 30/11/2026), nenhum
  `whatsapp_id` começa com `wamid.`. Os ids têm o formato do WhatsApp Web (`3EB0…`, hex de 32 caracteres e
  20 caracteres começando em `3A`), que é o que bibliotecas não oficiais geram. 1.141 mensagens saíram
  do aparelho (`remetente = celular`). Os 80 registros de origem de anúncio também não têm `wamid`.
- **Um único tenant.**
- **Inferência (não provada pelos dados):** a operação inteira rodou por conexão não oficial, sem templates
  aprovados nem opt-in registrado. Ir para a Cloud API exige criar templates e opt-in do zero, e reforça o
  risco de bloqueio da seção 4.

## 2. Opções

| | A. DinastiAPI | B. Cloud API da Meta, direto | C. Cloud API via BSP (Solution Provider) |
|---|---|---|---|
| O que é | Gateway comercial em Go sobre a biblioteca `whatsmeow`, uma instância por número, pareada por QR Code ou código no celular | API oficial da Meta, contratada direto | A mesma API oficial, intermediada por um parceiro |
| Autorizada pela Meta? | **Não declarado** na página do provedor. Inferência: `whatsmeow` é implementação de terceiros do protocolo do WhatsApp Web, fora da Business Platform | Sim | Sim |
| Limite de números | Sem limite declarado; teste de carga cita 1000 instâncias | 2 por portfólio, ampliável a 20 | Igual ao da Meta, mais regras do BSP (**a confirmar**) |
| Custo | **A confirmar**: licença comercial, preço não público (contato em dinastiapi.com) | Sem mensalidade por número na Meta; paga-se por mensagem (seção 3) | Tarifa da Meta mais a taxa do BSP (**a confirmar**) |
| Opt-in e templates | Sem regra da plataforma (o risco recai sobre o número) | Obrigatórios (seção 3) | Obrigatórios |
| Webhook | Por instância (URL e eventos configuráveis, URL de fallback, RabbitMQ/SQS/Redis/WebSocket). Assinatura e formato do payload **não declarados** | Padrão Meta; o número vem em `metadata.phone_number_id`; assinatura `X-Hub-Signature-256` | Depende do BSP (**a confirmar**) |
| Risco de bloqueio | Alto e imprevisível (ver seção 4) | Menor: perda de capacidade se a qualidade cair, ou suspensão por violação de política | Igual ao B |

## 3. Cloud API: o que a documentação da Meta diz

- **Números:** o portfólio começa com **2** números registrados e o limite pode subir a **20**.
- **Limite de mensagens:** definido por portfólio e compartilhado por todos os números (um número pode
  consumir a capacidade dos outros). É o máximo de **contatos únicos** abordados fora da janela de
  atendimento em 24h: **250** → 2.000 (verificando o negócio, ou enviando 2.000 mensagens de template de
  alta qualidade em 30 dias) → 10.000 → 100.000 → ilimitado, esses últimos por escala automática.
- **Preço:** por mensagem entregue desde 01/07/2025, por categoria (marketing, utilidade, autenticação e
  serviço) e país do destinatário. Cada número tem **1.000 mensagens de serviço grátis por mês**. Desde
  01/10/2026 as mensagens de serviço (acima da franquia) e as de utilidade dentro da janela voltam a ser
  cobradas. Faturamento em **BRL** disponível desde 01/07/2026, com migração obrigatória das contas
  brasileiras até 30/06/2027.
- **Tarifa em reais:** a tabela oficial (CSV/PDF "BRL rates") não foi lida. Um site de terceiros
  (**não confirmado**) lista utilidade em R$ 0,035 e marketing em R$ 0,32 por mensagem; a própria Meta
  cita 0,68 ¢ de dólar para utilidade no Brasil. **Baixar a tabela oficial antes de decidir.**
- **Janela e templates:** só se pode iniciar conversa com **template aprovado**; dentro de 24h da última
  mensagem do usuário vale texto livre. Só se pode escrever a quem deu **opt-in**.
- **Vazão por número (mensagens por segundo):** não consta nas páginas lidas (**a confirmar**).

## 4. Riscos e pontos de atenção

1. **Uso não oficial e bloqueio.** Os Termos do WhatsApp proíbem "auto-messaging", "bulk messaging" e
   criar contas "por meios automatizados", e os Termos da Business Platform proíbem engenharia reversa.
   Os textos **não citam** bibliotecas não oficiais pelo nome, então enquadrar a DinastiAPI é inferência.
   Fontes de mercado descrevem banimento heurístico, imprevisível e possivelmente permanente do número.
   Para o negócio, isso significa perder o número da clínica e o histórico de contato.
2. **Dados de saúde.** A Política de Mensagens (§3) diz para não usar o WhatsApp para telemedicina nem
   para enviar ou pedir informação de saúde quando a regulação proibir. Os Termos (§4.2) avisam que a
   plataforma não é HIPAA e não garante adequação a setores regulados. Recomendação técnica: mensagens
   **sem detalhe clínico** (confirmação de agenda, link para o portal) e dados clínicos só no sistema.
   **Precisa de confirmação (jurídico/LGPD)** do que o cliente pretende trafegar.
3. **IA como primeiro atendimento.** Os Termos (§4.7) proíbem fornecer, pela plataforma, IA como
   produto principal (assistentes de uso geral). Um assistente de uma clínica, restrito a agendamento e
   triagem inicial, é uso de automação pelo próprio negócio, mas a classificação é "a critério exclusivo
   da Meta". A política (§2) exige **caminho claro e direto para um humano**: já existe a transferência
   de conversa na tela WhatsApp. **Precisa de confirmação** de que o escopo da IA ficará restrito.
4. **Número pessoal do profissional na API oficial.** Um número registrado na Cloud API deixa de ser
   usado livremente no aplicativo do WhatsApp (existe um modo de coexistência, **não verificado aqui**).
   Confirmar na PoC o que acontece com o uso do celular do profissional.

## 5. Recomendação (confirmada pelo dev em 02/12/2026)

1. **Modelo-alvo: Cloud API oficial (opção B ou C).** É a única opção com autorização explícita da Meta,
   e o requisito do cliente é "integração autorizada". Escolher entre B e C depois de levantar a taxa de
   um BSP: B é mais barato e dá controle, C pode simplificar o onboarding.
2. **DinastiAPI só como ponte**, nos números que já a usam, sem cadastrar novos números de
   profissionais nela enquanto o risco de bloqueio não for aceito por escrito pelo cliente.
3. **Alternativa mista:** número da clínica na Cloud API (é o ativo que não pode ser perdido) e
   profissionais na DinastiAPI até migrar. Pior em risco que o item 1, melhor em esforço inicial.
4. **Rodar a PoC antes de qualquer desenvolvimento**, nos dois números, seguindo
   [`whatsapp-multinumero-como-testar.md`](whatsapp-multinumero-como-testar.md).

## 6. Validação por número

Um número só passa a operar no sistema depois de validado. Proposta, a detalhar na issue de
implementação:

- **Cloud API:** consultar o número (`status`, `quality_rating`, `name_status`,
  `code_verification_status`) ao cadastrar e periodicamente; bloquear envio se o nome não estiver
  aprovado ou a qualidade for baixa.
- **DinastiAPI:** `GET /session/status` da instância e pareamento por QR Code ou código.
- **Atribuição:** cada evento recebido leva o identificador do número (`phone_number_id`, ou o rótulo
  na URL do webhook por instância), que o sistema mapeia para o `CanalWhatsapp`.

## 7. Impacto no sistema (fora do escopo desta issue)

- Uma interface de provedor com duas implementações (Cloud API e DinastiAPI), no módulo
  `configuracoes-gestao`, atrás da fila (`torres.comercial`): envio e processamento de webhook são
  chamadas externas e pedem mensageria (`CLAUDE.md`, seção 5).
- Campos novos em `CanalWhatsapp` (ex.: identificador do número no provedor e data da última
  validação). **Nenhuma migration nesta issue.**
- Payloads de fila só com ids, nunca telefone nem texto; logs sem dados pessoais.
- Opt-in por paciente (já há consentimentos em Pacientes) e templates aprovados para a régua de
  cobrança, as confirmações e as campanhas.

## 8. Pendências

| Item | Quem confirma |
|---|---|
| Preço e regras de licença da DinastiAPI; `spec.yml` (rota de envio, payload e assinatura do webhook) | Provedor |
| Taxa de um BSP e tarifas oficiais em BRL | Meta (CSV) e BSP |
| Se o cliente aceita o risco de bloqueio da opção A | Dev e cliente |
| Que informação o cliente pretende enviar por WhatsApp (saúde) | Dev, cliente e jurídico |
| Uso do número pessoal do profissional na API oficial (coexistência) | PoC |
| Resultado da PoC com 2 números | Dev (quem rodar) |

## Fontes (consultadas em 29/11/2026)

- Docker Hub: [dinastiapi-private](https://hub.docker.com/r/dinastiapi/dinastiapi-private) e
  [manager-dinastiapi](https://hub.docker.com/r/dinastiapi/manager-dinastiapi).
- Meta: [limites de mensagens](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits),
  [preços](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) e
  [contas e números](https://developers.facebook.com/documentation/business-messaging/whatsapp/whatsapp-business-accounts).
- [Termos da Business Platform](https://www.whatsapp.com/legal/WhatsApp-Terms-for-WhatsApp-Business-Platform),
  [Termos da Meta](https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform) (atualizados
  em 23/09/2026), [Política de Mensagens](https://whatsappbusiness.com/policy/) e
  [Termos do WhatsApp](https://www.whatsapp.com/legal/terms-of-service).
- Terceiros (apoio, não oficiais): [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/brazil/) e
  [GREEN-API](https://green-api.com/en/blog/2025/AI-Changes-to-WhatsApp-terms/).
