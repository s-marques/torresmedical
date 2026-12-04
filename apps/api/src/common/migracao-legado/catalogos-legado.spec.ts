import {
  datasOriginais,
  decimalLegado,
  montarCategoriaLegado,
  montarFormaPagamentoLegado,
  montarFornecedorLegado,
  montarProdutoLegado,
  type FornecedorLegadoLinha,
  type ProdutoLegadoLinha,
} from './catalogos-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
const FORNECEDOR: FornecedorLegadoLinha = {
  id: 1,
  nome: '  Fornecedor   Teste ',
  nome_fantasia: null,
  documento: '11.222.333/0001-81',
  email: ' Compras@Example.com ',
  telefone: '(65) 3333-0000',
  celular: null,
  contato: null,
  endereco: 'Rua Fictícia, 10',
  logradouro: '',
  numero: null,
  complemento: null,
  bairro: null,
  cidade: 'Cuiabá',
  uf: 'mt',
  cep: '78000-000',
  observacoes: null,
  ativo: true,
  created_at: '2026-06-01 10:00:00',
  updated_at: null,
};

const PRODUTO: ProdutoLegadoLinha = {
  id: 5,
  categoria_id: null,
  nome: 'Produto Teste',
  descricao: null,
  codigo_barras: null,
  sku: 'SKU1',
  tipo: 'uso_consumo',
  preco_custo: '10.50',
  preco_venda: null,
  estoque_minimo: '2.000',
  estoque_atual: '-1.000',
  controla_estoque: true,
  ncm: null,
  tem_foto: false,
  ativo: false,
  codigo_fornecedor: 'F-1',
  marca: null,
  created_at: null,
  updated_at: null,
};

describe('catalogos-legado (#178)', () => {
  it('converte decimais lidos como texto e datas de São Paulo', () => {
    expect(decimalLegado('3.50')).toBe(3.5);
    expect(decimalLegado(null)).toBeNull();
    expect(decimalLegado('x')).toBeNull();
    expect(datasOriginais('2026-06-01 10:00:00', null)).toEqual({
      createdAt: new Date('2026-06-01T13:00:00.000Z'),
    });
  });

  it('forma de pagamento segue a #309 e vira o enum do Prisma', () => {
    const base = {
      id: 1,
      prazo_recebimento: 30,
      ativo: true,
      max_parcelas: 12,
      movimenta_banco: true,
      sistema: false,
    };
    expect(
      montarFormaPagamentoLegado({
        ...base,
        nome: 'Cartão de Crédito',
        tipo: 'credito',
        taxa_percentual: '3.50',
      }),
    ).toEqual({
      nome: 'Cartão de Crédito',
      finalidade: 'RECEBER',
      tipo: 'CARTAO_CREDITO',
      dados: expect.objectContaining({
        finalidade: 'RECEBER',
        tipo: 'CARTAO_CREDITO',
        taxaPercentual: 3.5,
        maxParcelas: 12,
        sistema: false,
        ativo: true,
      }),
    });
    expect(
      montarFormaPagamentoLegado({ ...base, nome: 'Fatura', tipo: 'pagar', taxa_percentual: null }),
    ).toMatchObject({ finalidade: 'PAGAR', dados: { tipo: 'PAGAMENTO' } });
    // Inativa e fora do sistema migra inativa (dev, 04/12/2026).
    expect(
      montarFormaPagamentoLegado({
        ...base,
        nome: 'teste',
        tipo: 'dinheiro',
        ativo: false,
        taxa_percentual: '0',
      }),
    ).toMatchObject({ tipo: 'DINHEIRO', dados: { ativo: false, sistema: false } });
  });

  it('categoria: tipo do legado ou PRODUTO; sem nome não migra', () => {
    expect(
      montarCategoriaLegado({
        id: 1,
        nome: ' Serviços ',
        descricao: '',
        cor: null,
        tipo: 'servico',
      }),
    ).toEqual({
      nome: 'Serviços',
      tipo: 'SERVICO',
      dados: { nome: 'Serviços', tipo: 'SERVICO', cor: null, descricao: null },
    });
    expect(
      montarCategoriaLegado({ id: 2, nome: 'X', descricao: null, cor: null, tipo: null })?.tipo,
    ).toBe('PRODUTO');
    expect(
      montarCategoriaLegado({ id: 3, nome: ' ', descricao: null, cor: null, tipo: null }),
    ).toBe(null);
  });

  it('fornecedor: só dígitos, UF em maiúsculas e endereço livre no logradouro', () => {
    const fornecedor = montarFornecedorLegado(FORNECEDOR);
    expect(fornecedor?.dados).toMatchObject({
      nome: 'Fornecedor Teste',
      documento: '11222333000181',
      email: 'compras@example.com',
      telefone: '6533330000',
      cep: '78000000',
      logradouro: 'Rua Fictícia, 10',
      uf: 'MT',
      ativo: true,
      createdAt: new Date('2026-06-01T13:00:00.000Z'),
    });
    expect(fornecedor?.avisos).toEqual([]);
  });

  it('fornecedor: avisa documento fora do padrão e UF inválida; sem nome não migra', () => {
    expect(
      montarFornecedorLegado({ ...FORNECEDOR, documento: '123456789012345', uf: 'Mato' })?.avisos,
    ).toEqual(['DOCUMENTO_FORA_DO_PADRAO', 'UF_INVALIDA']);
    expect(montarFornecedorLegado({ ...FORNECEDOR, nome: null })).toBeNull();
  });

  it('produto: tipo, preços, saldo do legado e sem margem de lucro', () => {
    const produto = montarProdutoLegado(PRODUTO);
    expect(produto?.dados).toMatchObject({
      nome: 'Produto Teste',
      tipo: 'USO_CONSUMO',
      precoCusto: 10.5,
      precoVenda: 0,
      estoqueMinimo: 2,
      estoqueAtual: -1,
      codigoFornecedor: 'F-1',
      ativo: false,
    });
    expect(produto?.dados).not.toHaveProperty('margemLucro');
    expect(montarProdutoLegado({ ...PRODUTO, tem_foto: true })?.avisos).toEqual([
      'FOTO_NAO_MIGRADA',
    ]);
    expect(montarProdutoLegado({ ...PRODUTO, nome: '' })).toBeNull();
    expect(() => montarProdutoLegado({ ...PRODUTO, tipo: 'kit' })).toThrow('sem de-para');
  });
});
