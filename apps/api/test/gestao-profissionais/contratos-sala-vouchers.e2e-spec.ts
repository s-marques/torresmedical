import type { INestApplication } from '@nestjs/common';
import { contratoSalaSchema, resumoVouchersContratoSchema } from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

const BASE = '/api/gestao-profissionais/contratos-sala';
const PERMISSOES = [
  'gestao-profissionais.salas.ver',
  'gestao-profissionais.salas.criar',
  'gestao-profissionais.salas.editar',
] as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

describe('Contratos de salas: vouchers da permuta (e2e, #388)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let salaId: string;
  let profissionalId: string;
  let skuMes: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    salaId = (await prisma.sala.create({ data: { nome: 'Sala 7', numero: '07' } })).id;
    profissionalId = (await prisma.profissional.create({ data: { nome: 'Dra. Ana Teste' } })).id;
    skuMes = (
      await prisma.skuCoworking.create({
        data: {
          codigo: 'LOC-MES',
          nome: 'SKU LOC-MES',
          categoria: 'LOCACAO_MENSAL',
          unidade: 'MES',
        },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => comUsuario(app, usuario);

  const corpo = (extra: Record<string, unknown> = {}) => ({
    modalidade: 'MENSAL',
    salaId,
    skuId: skuMes,
    locatarioTipo: 'PROFISSIONAL',
    locatarioId: profissionalId,
    valorUnitario: 4000,
    permuta: true,
    vouchersMensais: 26,
    valorVoucher: 250,
    dataInicio: '2026-01-01',
    dataFim: '2026-08-31',
    ...extra,
  });

  it('POST grava vouchers por mês e valor na permuta e audita', async () => {
    const res = await http().post(BASE).send(corpo()).expect(201);
    expect(contratoSalaSchema.parse(res.body)).toMatchObject({
      permuta: true,
      vouchersMensais: 26,
      valorVoucher: 250,
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'ContratoSala',
      entityId: res.body.id,
      before: null,
      after: { vouchersMensais: 26 },
      userId: usuario.id,
    });
  });

  it('POST grava os vouchers usados antes do sistema e audita (#398)', async () => {
    const res = await http()
      .post(BASE)
      .send(corpo({ vouchersAnteriores: 12 }))
      .expect(201);
    expect(res.body.vouchersAnteriores).toBe(12);
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'ContratoSala',
      entityId: res.body.id,
      before: null,
      after: { vouchersAnteriores: 12 },
      userId: usuario.id,
    });
    const semInformar = await http().post(BASE).send(corpo()).expect(201);
    expect(semInformar.body.vouchersAnteriores).toBe(0);
  });

  it('POST 400 com vouchers anteriores negativos ou fracionados (#398)', async () => {
    const negativo = await http()
      .post(BASE)
      .send(corpo({ vouchersAnteriores: -1 }))
      .expect(400);
    expect(negativo.body.details).toEqual([
      expect.objectContaining({ field: 'vouchersAnteriores' }),
    ]);
    await http()
      .post(BASE)
      .send(corpo({ vouchersAnteriores: 1.5 }))
      .expect(400);
  });

  it('PATCH altera os anteriores e a permuta desmarcada zera (#398)', async () => {
    const criado = await http().post(BASE).send(corpo()).expect(201);
    const alterado = await http()
      .patch(`${BASE}/${criado.body.id}`)
      .send(corpo({ vouchersAnteriores: 30 }))
      .expect(200);
    expect(alterado.body.vouchersAnteriores).toBe(30);
    await expectAudit(prisma, {
      action: 'UPDATE',
      entity: 'ContratoSala',
      entityId: criado.body.id,
      before: { vouchersAnteriores: 0 },
      after: { vouchersAnteriores: 30 },
      userId: usuario.id,
    });
    const sem = await http()
      .patch(`${BASE}/${criado.body.id}`)
      .send(corpo({ permuta: false, vouchersAnteriores: 30 }))
      .expect(200);
    expect(sem.body.vouchersAnteriores).toBe(0);
  });

  it('POST fora da permuta ignora os campos de voucher', async () => {
    const res = await http()
      .post(BASE)
      .send(corpo({ permuta: false }))
      .expect(201);
    expect(res.body).toMatchObject({ permuta: false, vouchersMensais: null, valorVoucher: null });
  });

  it('POST 400: um dos campos sem o outro, zero e fracionado', async () => {
    const semValor = await http()
      .post(BASE)
      .send(corpo({ valorVoucher: null }))
      .expect(400);
    expect(semValor.body.details).toEqual([expect.objectContaining({ field: 'valorVoucher' })]);
    const semQtd = await http()
      .post(BASE)
      .send(corpo({ vouchersMensais: null }))
      .expect(400);
    expect(semQtd.body.details).toEqual([expect.objectContaining({ field: 'vouchersMensais' })]);
    await http()
      .post(BASE)
      .send(corpo({ vouchersMensais: 0 }))
      .expect(400);
    await http()
      .post(BASE)
      .send(corpo({ vouchersMensais: 2.5 }))
      .expect(400);
  });

  it('PATCH altera os vouchers e a permuta desmarcada limpa os campos', async () => {
    const criado = await http().post(BASE).send(corpo()).expect(201);
    const mais = await http()
      .patch(`${BASE}/${criado.body.id}`)
      .send(corpo({ vouchersMensais: 30 }))
      .expect(200);
    expect(mais.body.vouchersMensais).toBe(30);
    const sem = await http()
      .patch(`${BASE}/${criado.body.id}`)
      .send(corpo({ permuta: false }))
      .expect(200);
    expect(sem.body).toMatchObject({ vouchersMensais: null, valorVoucher: null });
  });

  describe('GET /:id/vouchers', () => {
    it('total (mensais × meses de vigência), usados e saldo; estornados não contam', async () => {
      const criado = await http().post(BASE).send(corpo()).expect(201);
      const paciente = await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } });
      const agendar = (dia: number) =>
        prisma.agendamento.create({
          data: {
            pacienteId: paciente.id,
            profissionalId,
            inicio: new Date(`2026-03-${String(dia).padStart(2, '0')}T13:00:00.000Z`),
          },
        });
      const [a1, a2] = [await agendar(2), await agendar(3)];
      await prisma.contratoSalaVoucherUso.createMany({
        data: [
          { contratoSalaId: criado.body.id, agendamentoId: a1.id, numero: 1, valor: 250 },
          {
            contratoSalaId: criado.body.id,
            agendamentoId: a2.id,
            numero: 2,
            valor: 250,
            estornadoEm: new Date(),
          },
        ],
      });

      const res = await http().get(`${BASE}/${criado.body.id}/vouchers`).expect(200);
      expect(resumoVouchersContratoSchema.parse(res.body).resumo).toMatchObject({
        contratoId: criado.body.id,
        vouchersMensais: 26,
        valorVoucher: 250,
        total: 208,
        usados: 1,
        saldo: 207,
        valorTotal: 52000,
        valorConsumido: 250,
      });
    });

    it('extrato lista ativos e estornados, do mais recente ao mais antigo, sem dados do paciente (#397)', async () => {
      const criado = await http().post(BASE).send(corpo()).expect(201);
      const paciente = await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } });
      const agendar = (dia: number) =>
        prisma.agendamento.create({
          data: {
            pacienteId: paciente.id,
            profissionalId,
            inicio: new Date(`2026-03-${String(dia).padStart(2, '0')}T13:00:00.000Z`),
          },
        });
      const [a1, a2] = [await agendar(2), await agendar(3)];
      await prisma.contratoSalaVoucherUso.createMany({
        data: [
          {
            contratoSalaId: criado.body.id,
            agendamentoId: a1.id,
            numero: 1,
            valor: 250,
            usadoEm: new Date('2026-03-02T13:00:00.000Z'),
          },
          {
            contratoSalaId: criado.body.id,
            agendamentoId: a2.id,
            numero: 2,
            valor: 250,
            usadoEm: new Date('2026-03-03T13:00:00.000Z'),
            estornadoEm: new Date('2026-03-04T13:00:00.000Z'),
          },
        ],
      });

      const res = await http().get(`${BASE}/${criado.body.id}/vouchers`).expect(200);
      const { extrato } = resumoVouchersContratoSchema.parse(res.body);
      expect(extrato).toEqual([
        expect.objectContaining({
          numero: 2,
          valor: 250,
          estornadoEm: '2026-03-04T13:00:00.000Z',
          agendamentoNumero: a2.numero,
        }),
        expect.objectContaining({ numero: 1, estornadoEm: null, agendamentoNumero: a1.numero }),
      ]);
      expect(JSON.stringify(res.body)).not.toContain('Paciente Fictício');
    });

    it('o saldo desconta os anteriores ao sistema, sem mudar o valor consumido (#398)', async () => {
      const criado = await http()
        .post(BASE)
        .send(corpo({ vouchersAnteriores: 8 }))
        .expect(201);
      const res = await http().get(`${BASE}/${criado.body.id}/vouchers`).expect(200);
      expect(resumoVouchersContratoSchema.parse(res.body).resumo).toMatchObject({
        total: 208,
        usados: 0,
        anteriores: 8,
        saldo: 200,
        valorConsumido: 0,
      });
    });

    it('200 nulo fora da permuta, 404 inexistente e 403 sem permissão', async () => {
      const comum = await http()
        .post(BASE)
        .send(corpo({ permuta: false }))
        .expect(201);
      const res = await http().get(`${BASE}/${comum.body.id}/vouchers`).expect(200);
      expect(res.body).toEqual({ resumo: null, extrato: [] });
      await http().get(`${BASE}/${INEXISTENTE}/vouchers`).expect(404);
      await comUsuario(app, await criarUsuarioTeste(app, { permissoes: [] }))
        .get(`${BASE}/${comum.body.id}/vouchers`)
        .expect(403);
    });
  });
});
