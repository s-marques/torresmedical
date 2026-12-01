# Mapeamento dos perfis do legado (issue #300)

> Origem: banco do DrIntelli (backup de 30/11/2026, tabelas `perfis` e `usuarios`). O legado guarda por
> perfil só as **rotas** liberadas (`paginas_permitidas`), sem ação; o novo trabalha com permissões
> `<modulo>.<recurso>.<acao>` (matriz em [`matriz-perfis-telas.md`](matriz-perfis-telas.md)).
> Fonte no código: `packages/shared/src/auth/perfis-legado.ts`. A migração dos usuários é a #178.

## Regras

- O `role` do legado (admin, medico, comercial) **não** é usado: o perfil define tudo.
- Os 25 usuários migram com `trocarSenhaNoAcesso=true` e sem senha (as 25 senhas do legado estão vazias): só entram depois de definir uma senha nova.
- Inativos (4, todos médicos) migram com `ativo=false`.
- Admin com `profissional_id` mantém o vínculo (`usuarios_profissionais`) e o escopo `TODOS` do Administrador.
- As 60 rotas distintas do legado (61 no banco: `"/ "` e `"/"`) têm tela no novo; nenhuma ficou de fora.
- Níveis de ação (legado não tem): conservador. Sem exclusão e sem permissões extras nos perfis novos.

## Perfil do legado → perfil do novo

| Perfil no legado | Usuários | Perfil no novo | Observação |
|---|---|---|---|
| Administrador | 6 | Administrador | Acesso total nos dois sistemas. |
| Médico / Profissional | 16 | Médico | Agenda e área assistencial; o novo restringe aos profissionais vinculados. |
| Polinny (Assistente ADM) | 1 | Assistente Administrativo (novo, personalizado) | Perfil personalizado criado a partir das 31 rotas do legado. |
| CEO Locatário | 1 | CEO Locatário (novo, personalizado) | Perfil personalizado criado a partir das 15 rotas do legado. |
| Marketing | 1 | Marketing (novo, personalizado) | Perfil personalizado criado a partir das 7 rotas do legado. |
| Comercial / Recepção | 0 | Comercial (aproximado) | Sem usuários. Usa /crm, /negocios e /campanhas, que a Recepção não tem. |
| Compras / Estoque | 0 | Financeiro (aproximado) | Sem usuários e sem perfil criado. O Financeiro é o que mais cobre compras e estoque. |
| Regulatório / RT | 0 | Gerência (aproximado) | Sem usuários e sem perfil criado. A Gerência cobre o módulo Regulatório / Qualidade. |
| Atendente | 0 | Recepção (aproximado) | Sem usuários e sem perfil criado. Agenda, pacientes e confirmações são da Recepção. |

Perfis sem usuários (Comercial / Recepção, Compras / Estoque, Regulatório / RT, Atendente) **não** viram perfil: o administrador duplica um perfil na tela Perfis de Acesso se precisar.

## Perfis personalizados criados

São perfis comuns (não padrão): a gerência pode ajustá-los ou excluí-los. Escopo de dados `TODOS`. Migration `20261201000000_perfis_legado`.

| Tela | Rota do legado | Assistente Administrativo | CEO Locatário | Marketing |
|---|---|---|---|---|
| Painel (painel) | `/` | V | — | V |
| Agenda (comercial-atendimento) | `/agenda` | E | V | V |
| Relatórios (consultorio-assistencial) | `/assistencial/relatorios` | — | L | — |
| WhatsApp (comercial-atendimento) | `/atendimento` | C | — | C |
| Atendimento Médico (consultorio-assistencial) | `/atendimento-medico` | — | V | V |
| Atividades (comercial-atendimento) | `/atividades` | C | — | — |
| Baixa de Insumos (compras-estoque) | `/baixa-insumos` | C | — | — |
| Caixas (financeiro) | `/caixas` | L | L | — |
| Categorias (compras-estoque) | `/categorias` | V | — | — |
| Pacientes (comercial-atendimento) | `/clientes` | E | V | V |
| Entrada de Compras (compras-estoque) | `/compras` | E | — | — |
| Conciliação (financeiro) | `/conciliacao` | E | L | — |
| Confirmações (comercial-atendimento) | `/confirmacoes` | E | — | V |
| Pipeline (comercial-atendimento) | `/crm` | V | — | — |
| Relatórios (comercial-atendimento) | `/crm/relatorios` | L | — | — |
| Relatórios (compras-estoque) | `/estoque/relatorios` | L | — | — |
| Evolução por Voz (consultorio-assistencial) | `/evolucoes` | — | V | — |
| Relatórios (financeiro) | `/financeiro/relatorios` | L | L | — |
| Formas de Pagamento (financeiro) | `/formas-pgto` | V | — | — |
| Fornecedores (compras-estoque) | `/fornecedores` | E | — | — |
| Grupos WhatsApp (comercial-atendimento) | `/grupos-whatsapp` | V | — | — |
| Mensalidades (comercial-atendimento) | `/mensalidades` | V | L | V |
| Negócios (comercial-atendimento) | `/negocios` | C | — | — |
| Pacotes (comercial-atendimento) | `/pacotes` | V | — | — |
| Contas a Pagar (financeiro) | `/pagar` | E | L | — |
| Plano de Contas (financeiro) | `/plano-contas` | V | — | — |
| Prestadores (consultorio-assistencial) | `/prestadores` | V | — | — |
| Produtos/Serviços (compras-estoque) | `/produtos` | V | — | — |
| Prontuários (consultorio-assistencial) | `/prontuarios` | — | V | — |
| Protocolos (gestao-profissionais) | `/protocolos` | — | V | — |
| Contas a Receber (financeiro) | `/receber` | E | L | — |
| Receita Profissionais (gestao-profissionais) | `/receita-profissionais` | L | — | — |
| Relatórios (gestao-profissionais) | `/receita-profissionais/relatorios` | L | — | — |
| Receituários (consultorio-assistencial) | `/receituarios` | — | V | — |
| Salas (gestao-profissionais) | `/salas` | V | — | — |
| Serviços Profissionais (gestao-profissionais) | `/servicos-profissionais` | V | — | — |
| Vendas/PDV (comercial-atendimento) | `/vendas` | E | L | — |

Siglas: **T** = ver, criar, editar, excluir, exportar; **E** = ver, criar, editar, exportar; **C** = ver, criar, editar; **L** = ver, exportar; **V** = ver; — = sem acesso.

## Pontos para revisão do cliente

- **Marketing** tem `/atendimento-medico` no legado (tela assistencial). Mantido como **V** (só ver), fiel ao legado, apesar de R §14 manter o conteúdo clínico longe de perfis comerciais.
- **CEO Locatário** tem telas assistenciais no legado: ficaram só de consulta (**V**), sem editar nem assinar atendimento.
- **Assistente Administrativo** tem `/prestadores` (módulo assistencial) como **V**.
- Perfil **Médico** do novo libera mais telas que as 7 rotas do legado (Pacientes, Prestadores, Encaminhamentos…): mantido o padrão da #154.

## Rota do legado → tela e permissão do novo

A permissão de entrada é `<tela>.ver`; as demais ações vêm do nível do perfil.

| Rota do legado | Tela no novo | Permissão de entrada | Perfis do legado que a tinham |
|---|---|---|---|
| `/` | Painel | `painel.painel.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, Compras / Estoque, Regulatório / RT, Marketing |
| `/agenda` | Agenda | `comercial-atendimento.agenda.ver` | Administrador, Médico / Profissional, Polinny (Assistente ADM), Comercial / Recepção, Atendente, CEO Locatário, Marketing |
| `/agentes-ia` | Agentes IA | `configuracoes-gestao.agentes-ia.ver` | Administrador |
| `/agentes-ia/instrucoes` | Instruções Agente | `configuracoes-gestao.instrucoes-agente.ver` | Administrador |
| `/alvaras` | Alvarás e Licenças | `regulatorio-qualidade.alvaras-licencas.ver` | Administrador, Regulatório / RT |
| `/assistencial/relatorios` | Relatórios | `consultorio-assistencial.relatorios.ver` | Administrador, CEO Locatário |
| `/atendimento` | WhatsApp | `comercial-atendimento.whatsapp.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, Atendente, Marketing |
| `/atendimento-medico` | Atendimento Médico | `consultorio-assistencial.atendimento-medico.ver` | Administrador, Médico / Profissional, CEO Locatário, Marketing |
| `/atividades` | Atividades | `comercial-atendimento.atividades.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção |
| `/baixa-insumos` | Baixa de Insumos | `compras-estoque.baixa-insumos.ver` | Administrador, Polinny (Assistente ADM), Compras / Estoque |
| `/base-conhecimento` | Base de Conhecimento | `configuracoes-gestao.base-conhecimento.ver` | Administrador |
| `/caixas` | Caixas | `financeiro.caixas.ver` | Administrador, Polinny (Assistente ADM), CEO Locatário |
| `/campanhas` | Campanhas | `comercial-atendimento.campanhas.ver` | Administrador, Comercial / Recepção |
| `/categorias` | Categorias | `compras-estoque.categorias.ver` | Administrador, Polinny (Assistente ADM), Compras / Estoque |
| `/clientes` | Pacientes | `comercial-atendimento.pacientes.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, Atendente, CEO Locatário, Marketing |
| `/coletas-residuo` | Coleta Resíduos | `regulatorio-qualidade.coleta-residuos.ver` | Administrador, Regulatório / RT |
| `/compras` | Entrada de Compras | `compras-estoque.entrada-compras.ver` | Administrador, Polinny (Assistente ADM), Compras / Estoque, Atendente |
| `/conciliacao` | Conciliação | `financeiro.conciliacao.ver` | Administrador, Polinny (Assistente ADM), CEO Locatário |
| `/confirmacoes` | Confirmações | `comercial-atendimento.confirmacoes.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, Atendente, Marketing |
| `/crm` | Pipeline | `comercial-atendimento.pipeline.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, Atendente |
| `/crm/relatorios` | Relatórios | `comercial-atendimento.relatorios.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção |
| `/estoque/relatorios` | Relatórios | `compras-estoque.relatorios.ver` | Administrador, Polinny (Assistente ADM), Compras / Estoque |
| `/evolucoes` | Evolução por Voz | `consultorio-assistencial.evolucao-voz.ver` | Administrador, Médico / Profissional, CEO Locatário |
| `/financeiro/relatorios` | Relatórios | `financeiro.relatorios.ver` | Administrador, Polinny (Assistente ADM), CEO Locatário |
| `/fiscal` | Fiscal | `regulatorio-qualidade.fiscal.ver` | Administrador, Regulatório / RT |
| `/formas-pgto` | Formas de Pagamento | `financeiro.formas-pagamento.ver` | Administrador, Polinny (Assistente ADM) |
| `/fornecedores` | Fornecedores | `compras-estoque.fornecedores.ver` | Administrador, Polinny (Assistente ADM), Compras / Estoque, Atendente |
| `/funcionarios` | Funcionários | `regulatorio-qualidade.funcionarios.ver` | Administrador, Regulatório / RT |
| `/gestao/relatorios` | Relatórios | `configuracoes-gestao.relatorios.ver` | Administrador |
| `/grupos-whatsapp` | Grupos WhatsApp | `comercial-atendimento.grupos-whatsapp.ver` | Polinny (Assistente ADM) |
| `/imoveis` | Imóveis | `patrimonio-pessoal.imoveis.ver` | Administrador |
| `/lotes` | Lotes / Validade | `compras-estoque.lotes-validade.ver` | Administrador, Compras / Estoque |
| `/mensalidades` | Mensalidades | `comercial-atendimento.mensalidades.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, CEO Locatário, Marketing |
| `/nao-conformidades` | Não Conformidades | `regulatorio-qualidade.nao-conformidades.ver` | Administrador, Regulatório / RT |
| `/negocios` | Negócios | `comercial-atendimento.negocios.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção |
| `/pacotes` | Pacotes | `comercial-atendimento.pacotes.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, Atendente |
| `/pagar` | Contas a Pagar | `financeiro.contas-pagar.ver` | Administrador, Polinny (Assistente ADM), CEO Locatário |
| `/patrimonio` | Patrimônio | `patrimonio-pessoal.patrimonio.ver` | Administrador |
| `/pedidos-compra` | Pedidos em Trânsito | `compras-estoque.pedidos-transito.ver` | Administrador, Compras / Estoque |
| `/perfis` | Perfis de Acesso | `configuracoes-gestao.perfis-acesso.ver` | Administrador |
| `/plano-contas` | Plano de Contas | `financeiro.plano-contas.ver` | Administrador, Polinny (Assistente ADM) |
| `/prestadores` | Prestadores | `consultorio-assistencial.prestadores.ver` | Administrador, Polinny (Assistente ADM) |
| `/produtos` | Produtos/Serviços | `compras-estoque.produtos-servicos.ver` | Administrador, Polinny (Assistente ADM), Compras / Estoque, Atendente |
| `/profissionais` | Profissionais | `gestao-profissionais.profissionais.ver` | Administrador |
| `/prontuarios` | Prontuários | `consultorio-assistencial.prontuarios.ver` | Administrador, Médico / Profissional, CEO Locatário |
| `/protocolos` | Protocolos | `gestao-profissionais.protocolos.ver` | Administrador, Médico / Profissional, CEO Locatário |
| `/receber` | Contas a Receber | `financeiro.contas-receber.ver` | Administrador, Polinny (Assistente ADM), CEO Locatário |
| `/receita-profissionais` | Receita Profissionais | `gestao-profissionais.receita-profissionais.ver` | Administrador, Polinny (Assistente ADM) |
| `/receita-profissionais/relatorios` | Relatórios | `gestao-profissionais.relatorios.ver` | Administrador, Polinny (Assistente ADM) |
| `/receituarios` | Receituários | `consultorio-assistencial.receituarios.ver` | Administrador, Médico / Profissional, CEO Locatário |
| `/regulatorio/relatorios` | Relatórios | `regulatorio-qualidade.relatorios.ver` | Administrador, Regulatório / RT |
| `/salas` | Salas | `gestao-profissionais.salas.ver` | Administrador, Polinny (Assistente ADM), Atendente |
| `/servicos-profissionais` | Serviços Profissionais | `gestao-profissionais.servicos-profissionais.ver` | Administrador, Polinny (Assistente ADM) |
| `/settings` | Configurações | `configuracoes-gestao.configuracoes.ver` | Administrador |
| `/settings/empresa` | Minha Empresa | `configuracoes-gestao.minha-empresa.ver` | Administrador |
| `/soroterapia` | Soroterapia | `consultorio-assistencial.soroterapia.ver` | Administrador, Médico / Profissional |
| `/treinamentos` | Treinamentos | `regulatorio-qualidade.treinamentos.ver` | Administrador, Regulatório / RT |
| `/usuarios` | Usuários | `configuracoes-gestao.usuarios.ver` | Administrador |
| `/veiculos` | Veículos | `patrimonio-pessoal.veiculos.ver` | Administrador |
| `/vendas` | Vendas/PDV | `comercial-atendimento.vendas-pdv.ver` | Administrador, Polinny (Assistente ADM), Comercial / Recepção, CEO Locatário |
