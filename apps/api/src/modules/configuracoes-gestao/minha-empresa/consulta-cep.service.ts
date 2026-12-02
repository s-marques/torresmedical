import { Injectable } from '@nestjs/common';
import type { EnderecoCep } from '@torres/shared';
import { BusinessException } from '../../../common/errors/api.exception';

const URL_BASE = 'https://viacep.com.br/ws';
const TIMEOUT_MS = 5000;
const CACHE_MAX = 500;

interface RespostaViaCep {
  erro?: boolean | string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

const valor = (texto: string | undefined): string | null => texto?.trim() || null;

/**
 * Busca de endereço pelo CEP na tela Minha Empresa (ViaCEP, confirmado pelo dev na issue #301).
 * Só o CEP, que não é dado pessoal, sai do sistema. Resultados ficam em cache na memória.
 */
@Injectable()
export class ConsultaCepService {
  private readonly cache = new Map<string, EnderecoCep>();

  async buscar(cep: string): Promise<EnderecoCep> {
    const emCache = this.cache.get(cep);
    if (emCache) return emCache;

    let resposta: Response;
    try {
      resposta = await fetch(`${URL_BASE}/${cep}/json/`, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw this.indisponivel();
    }
    if (!resposta.ok) throw this.indisponivel();

    let dados: RespostaViaCep;
    try {
      dados = (await resposta.json()) as RespostaViaCep;
    } catch {
      throw this.indisponivel();
    }
    if (dados.erro) {
      throw new BusinessException('CEP_NAO_ENCONTRADO', 'CEP não encontrado', { status: 404 });
    }

    const endereco: EnderecoCep = {
      cep,
      logradouro: valor(dados.logradouro),
      bairro: valor(dados.bairro),
      cidade: valor(dados.localidade),
      uf: valor(dados.uf),
    };
    if (this.cache.size >= CACHE_MAX) this.cache.clear();
    this.cache.set(cep, endereco);
    return endereco;
  }

  private indisponivel(): BusinessException {
    return new BusinessException('CEP_SERVICO_INDISPONIVEL', 'Consulta de CEP indisponível', {
      status: 503,
    });
  }
}
