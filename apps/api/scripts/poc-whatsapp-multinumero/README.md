# PoC #173: WhatsApp com 2 números (clínica e profissional)

Script de investigação. Não é carregado pela API, não grava no banco e não faz parte do build.
A decisão e o levantamento estão em [`docs/decisoes/whatsapp-multinumero.md`](../../../../docs/decisoes/whatsapp-multinumero.md).

O que ele prova, por número:

1. **status:** o número está autorizado e ativo no provedor (validação por número).
2. **listen:** uma mensagem recebida chega ao webhook e é atribuída ao número certo.
3. **send:** a mensagem sai pelo número escolhido.

## Antes de começar

- Dois números de **teste**, um da clínica e um de profissional. Nunca use número de paciente.
- Para cada número, o acesso do provedor:
  - **Cloud API (Meta):** `phone_number_id`, token de acesso, segredo do app e um token qualquer para o handshake.
  - **DinastiAPI:** URL da instância e token da instância (uma instância por número).
- Uma URL HTTPS pública apontando para a porta do script (a Cloud API não aceita webhook sem HTTPS).
  Um túnel (`cloudflared`, `ngrok`) ou um proxy reverso servem. Confira se a porta está livre.
- Um celular de teste (qualquer número seu) para mandar e receber mensagens.

## Passo a passo

```bash
cd apps/api   # no container do dev (o host não tem pnpm/node)
cp scripts/poc-whatsapp-multinumero/config.example.json scripts/poc-whatsapp-multinumero/config.local.json
# edite o config.local.json com os 2 números; ele e as evidências ficam fora do git (*.local.*)
```

1. **Validar:** `pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts status`
   - Cloud API: confira `nomeAprovado`, `qualidade` e `statusNumero`. DinastiAPI: `http` 200 e os campos retornados.
2. **Receber:** `pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts listen`
   - Cloud API: no painel do app Meta, configure o webhook `https://<publica>/cloud-api` com o mesmo
     `verifyToken` e assine o campo `messages`.
   - DinastiAPI: no webhook de **cada** instância, use `https://<publica>/dinastiapi/<rotulo>`
     (o rótulo na URL é o que diz qual número recebeu).
   - Do celular de teste, mande uma mensagem para **cada** número. O terminal mostra uma linha por
     mensagem, com o `rotulo` do número que recebeu.
3. **Enviar:** `pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts send <rotulo> <destino> "<texto>"`
   - `destino` só com dígitos e DDI (ex.: `5565999990000`). Na Cloud API, fora da janela de 24h só
     vale template aprovado: responda dentro da janela, ou ajuste o envio para template.
   - Faça um envio por número e confirme no celular de teste qual número apareceu como remetente.

## O que registrar no card #173

Cole o conteúdo de `evidencias.local.jsonl` (ele já guarda só rótulo, tipo de evento e telefone
mascarado, sem texto de mensagem nem token) e responda:

- [ ] Número da clínica: `status` ok, recebeu, enviou.
- [ ] Número do profissional: `status` ok, recebeu, enviou.
- [ ] As duas mensagens recebidas foram atribuídas ao rótulo correto.
- [ ] A assinatura do webhook (Cloud API) veio `true`.
- [ ] Observações: tempo para pareamento/aprovação, bloqueios, mensagens de erro, custo mostrado.

## Limites conhecidos

- O payload do webhook e a rota de envio da **DinastiAPI** não estão na documentação pública
  (o `spec.yml` fica no repositório privado do provedor). O script usa a rota `/chat/send/text`
  (`enviarPath` na config) por suposição e registra só os **nomes dos campos** recebidos. Se a rota
  estiver errada, peça o `spec.yml` ao provedor e ajuste `enviarPath` e o corpo.
- Uma assinatura de webhook inválida é registrada como `assinatura: false`, mas o script responde 200
  mesmo assim (é uma PoC, não um endpoint de produção).
