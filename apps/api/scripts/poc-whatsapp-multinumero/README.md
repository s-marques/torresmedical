# PoC #173: WhatsApp com 2 números (clínica e profissional)

Script de investigação: valida cada número (`status`), recebe pelo webhook (`listen`) e envia por um
número escolhido (`send`). Não é carregado pela API, não grava no banco e não faz parte do build.

**Como testar** (o que providenciar, configuração, passo a passo, resultado esperado e o que
registrar no card): [`docs/decisoes/whatsapp-multinumero-como-testar.md`](../../../../docs/decisoes/whatsapp-multinumero-como-testar.md).

Decisão e levantamento: [`docs/decisoes/whatsapp-multinumero.md`](../../../../docs/decisoes/whatsapp-multinumero.md).

```bash
# em apps/api, com scripts/poc-whatsapp-multinumero/config.local.json preenchido (fora do git)
pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts status
pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts listen
pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts send <rotulo> <destino> "<texto>"
```

Arquivos: `poc.ts` (comandos), `helpers.ts` e `helpers.spec.ts` (máscara de telefone, assinatura do
webhook e atribuição do evento ao número) e `config.example.json` (modelo da config).
