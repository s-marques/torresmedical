import { describe, expect, it } from 'vitest';
import { PROFISSIONAL_CORES, PROFISSIONAL_COR_PADRAO } from './profissional';
import {
  ESPECIALIDADE_LEGADO_OUTRO,
  PROFISSIONAL_LEGADO_CAMPOS_DESCARTADOS,
  interpretarRegistroLegado,
  mapearCorLegado,
  mapearEstadoCivilLegado,
  resolverEspecialidadeLegado,
} from './profissional-legado';

describe('interpretarRegistroLegado', () => {
  it.each([
    ['CRM 12345', 'CRM', 'MEDICO'],
    ['crn-3 1234', 'CRN', 'NUTRICIONISTA'],
    ['CRBM 99', 'CRBM', 'BIOMEDICO'],
    ['CRP 06/12345', 'CRP', 'PSICOLOGO'],
    ['CREFITO 3/1234', 'CREFITO', 'FISIOTERAPEUTA'],
    ['COREN 555', 'COREN', 'OUTRA'],
    ['CRM-MT 1111', 'CRM', 'MEDICO'],
    ['CRM - MT 2222 / RQE 3333', 'CRM', 'MEDICO'],
    ['CRM/MT 4444', 'CRM', 'MEDICO'],
    ['5555 CRN MT', 'CRN', 'NUTRICIONISTA'],
    ['CRBM 3 – MT nº 6666', 'CRBM', 'BIOMEDICO'],
    ['CRBM/MT 7777', 'CRBM', 'BIOMEDICO'],
    ['CRM SP PJ 8888', 'CRM', 'MEDICO'],
    ['MARKETING', 'MARKETING', 'OUTRA'],
  ])('%s → conselho %s, profissão %s', (texto, conselho, profissao) => {
    expect(interpretarRegistroLegado(texto)).toEqual({ registro: texto, conselho, profissao });
  });

  it('sem prefixo reconhecido vira OUTRA e mantém o registro inteiro', () => {
    expect(interpretarRegistroLegado(' 12345 ')).toEqual({
      registro: '12345',
      conselho: null,
      profissao: 'OUTRA',
    });
  });

  it.each([null, undefined, '', '   '])('vazio (%j) vira OUTRA sem registro', (valor) => {
    expect(interpretarRegistroLegado(valor)).toEqual({
      registro: null,
      conselho: null,
      profissao: 'OUTRA',
    });
  });
});

describe('mapearEstadoCivilLegado', () => {
  it.each([
    ['Solteiro(a)', 'SOLTEIRO'],
    ['Casado(a)', 'CASADO'],
    ['Divorciado(a)', 'DIVORCIADO'],
    ['União Estável', 'UNIAO_ESTAVEL'],
    ['Viúvo(a)', 'VIUVO'],
  ])('%s → %s', (texto, esperado) => {
    expect(mapearEstadoCivilLegado(texto)).toBe(esperado);
  });

  it.each([null, undefined, '', 'Outro'])('%j vira null', (valor) => {
    expect(mapearEstadoCivilLegado(valor)).toBeNull();
  });
});

describe('mapearCorLegado', () => {
  it('cada hex da paleta volta para a própria chave', () => {
    for (const [chave, { hex }] of Object.entries(PROFISSIONAL_CORES)) {
      expect(mapearCorLegado(hex)).toBe(chave);
      expect(mapearCorLegado(hex.toUpperCase())).toBe(chave);
    }
  });

  it('hex fora da paleta vira a cor mais próxima', () => {
    expect(mapearCorLegado('#e11d48')).toBe('vermelho');
    expect(mapearCorLegado('#0ea5e9')).toBe('azul');
    expect(mapearCorLegado('#f0f')).toBe('roxo');
  });

  it.each([null, undefined, '', 'azul', '#zzz', '#12345'])('%j vira a cor padrão', (valor) => {
    expect(mapearCorLegado(valor)).toBe(PROFISSIONAL_COR_PADRAO);
  });
});

describe('resolverEspecialidadeLegado', () => {
  it('especialidade comum é mantida', () => {
    expect(resolverEspecialidadeLegado(' Geriatra ', 'Clínica')).toEqual({
      nomeEspecialidade: 'Geriatra',
      outrasEspecialidades: 'Clínica',
    });
  });

  it('__outro__ fica sem especialidade e preserva a lista de outras_especialidades', () => {
    expect(
      resolverEspecialidadeLegado(ESPECIALIDADE_LEGADO_OUTRO, 'Gravação de vídeos, Edição'),
    ).toEqual({
      nomeEspecialidade: null,
      outrasEspecialidades: 'Gravação de vídeos, Edição',
    });
  });

  it('__outro__ sem outras_especialidades fica sem especialidade', () => {
    expect(resolverEspecialidadeLegado(ESPECIALIDADE_LEGADO_OUTRO, null)).toEqual({
      nomeEspecialidade: null,
      outrasEspecialidades: null,
    });
  });

  it('sem especialidade fica nulo e mantém outras_especialidades', () => {
    expect(resolverEspecialidadeLegado(null, 'Nutrologia')).toEqual({
      nomeEspecialidade: null,
      outrasEspecialidades: 'Nutrologia',
    });
  });
});

describe('PROFISSIONAL_LEGADO_CAMPOS_DESCARTADOS', () => {
  it('lista os campos sem correspondente', () => {
    expect(PROFISSIONAL_LEGADO_CAMPOS_DESCARTADOS).toContain('classe_estrategica');
    expect(PROFISSIONAL_LEGADO_CAMPOS_DESCARTADOS).toContain('tipo_escala');
  });
});
