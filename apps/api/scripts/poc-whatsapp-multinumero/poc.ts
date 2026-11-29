/**
 * PoC da #173: receber e enviar mensagem por 2 números (clínica e profissional) e validar cada
 * número. Script de investigação: não é carregado pela API e não grava no banco.
 *
 * Uso (na pasta apps/api; veja README.md desta pasta):
 *   pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts status
 *   pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts listen
 *   pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts send <rotulo> <destino> "<texto>"
 *
 * Config em `config.local.json` (fora do git) ou no caminho de POC_WHATSAPP_CONFIG.
 * Evidências em `evidencias.local.jsonl`: só rótulo, tipo de evento e telefone mascarado.
 * Nunca são gravados o texto das mensagens, telefones inteiros nem tokens.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import {
  assinaturaValida,
  formaDoPayload,
  lerWebhookCloudApi,
  mascarar,
  type NumeroConfig,
  type PocConfig,
} from './helpers';

const PASTA = __dirname;
const ARQUIVO_EVIDENCIAS = join(PASTA, 'evidencias.local.jsonl');

function carregarConfig(): PocConfig {
  const caminho = process.env.POC_WHATSAPP_CONFIG ?? join(PASTA, 'config.local.json');
  return JSON.parse(readFileSync(caminho, 'utf8')) as PocConfig;
}

function registrar(evidencia: Record<string, unknown>) {
  const linha = { em: new Date().toISOString(), ...evidencia };
  appendFileSync(ARQUIVO_EVIDENCIAS, `${JSON.stringify(linha)}\n`);
  console.log(JSON.stringify(linha));
}

function achar(config: PocConfig, rotulo: string): NumeroConfig {
  const numero = config.numeros.find((n) => n.rotulo === rotulo);
  if (!numero) throw new Error(`Número "${rotulo}" não está na config`);
  return numero;
}

const graphUrl = (config: PocConfig, caminho: string) =>
  `https://graph.facebook.com/${config.graphVersion ?? 'v23.0'}/${caminho}`;

async function status(config: PocConfig) {
  let falhas = 0;
  for (const n of config.numeros) {
    try {
      if (n.provedor === 'cloud-api') {
        const campos =
          'display_phone_number,verified_name,quality_rating,code_verification_status,name_status,status';
        const resposta = await fetch(graphUrl(config, `${n.phoneNumberId}?fields=${campos}`), {
          headers: { Authorization: `Bearer ${n.accessToken}` },
        });
        const corpo = (await resposta.json()) as Record<string, string>;
        registrar({
          comando: 'status',
          rotulo: n.rotulo,
          provedor: n.provedor,
          http: resposta.status,
          numero: mascarar(corpo.display_phone_number ?? ''),
          qualidade: corpo.quality_rating,
          nomeAprovado: corpo.name_status,
          verificacao: corpo.code_verification_status,
          statusNumero: corpo.status,
        });
        if (!resposta.ok) falhas++;
      } else {
        const resposta = await fetch(`${n.baseUrl}/session/status`, {
          headers: { token: n.token ?? '' },
        });
        const corpo: unknown = await resposta.json().catch(() => null);
        registrar({
          comando: 'status',
          rotulo: n.rotulo,
          provedor: n.provedor,
          http: resposta.status,
          campos: formaDoPayload(corpo),
        });
        if (!resposta.ok) falhas++;
      }
    } catch (erro) {
      falhas++;
      registrar({ comando: 'status', rotulo: n.rotulo, erro: (erro as Error).message });
    }
  }
  process.exitCode = falhas ? 1 : 0;
}

async function enviar(config: PocConfig, rotulo: string, destino: string, texto: string) {
  const n = achar(config, rotulo);
  let resposta: Response;
  if (n.provedor === 'cloud-api') {
    resposta = await fetch(graphUrl(config, `${n.phoneNumberId}/messages`), {
      method: 'POST',
      headers: { Authorization: `Bearer ${n.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: destino,
        type: 'text',
        text: { body: texto },
      }),
    });
  } else {
    // Rota e corpo supostos (padrão do wuzapi, base do gateway): confirmar no spec.yml do provedor.
    resposta = await fetch(`${n.baseUrl}${n.enviarPath ?? '/chat/send/text'}`, {
      method: 'POST',
      headers: { token: n.token ?? '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ Phone: destino, Body: texto }),
    });
  }
  const corpo: unknown = await resposta.json().catch(() => null);
  registrar({
    comando: 'send',
    rotulo,
    provedor: n.provedor,
    destino: mascarar(destino),
    http: resposta.status,
    campos: formaDoPayload(corpo),
  });
  process.exitCode = resposta.ok ? 0 : 1;
}

function ouvir(config: PocConfig) {
  const servidor = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    // Handshake de verificação da Cloud API (GET).
    if (req.method === 'GET' && url.pathname === '/cloud-api') {
      const ok = url.searchParams.get('hub.verify_token') === config.verifyToken;
      res.statusCode = ok ? 200 : 403;
      res.end(ok ? (url.searchParams.get('hub.challenge') ?? '') : '');
      return;
    }
    const pedacos: Buffer[] = [];
    req.on('data', (p: Buffer) => pedacos.push(p));
    req.on('end', () => {
      const corpo = Buffer.concat(pedacos);
      let payload: unknown = null;
      try {
        payload = JSON.parse(corpo.toString('utf8'));
      } catch {
        // corpo inválido: registrado abaixo com forma vazia
      }
      if (url.pathname === '/cloud-api') {
        const assinatura = config.appSecret
          ? assinaturaValida(
              corpo,
              req.headers['x-hub-signature-256'] as string | undefined,
              config.appSecret,
            )
          : null;
        for (const e of lerWebhookCloudApi(payload, config.numeros)) {
          registrar({ comando: 'listen', provedor: 'cloud-api', assinatura, ...e });
        }
      } else if (url.pathname.startsWith('/dinastiapi/')) {
        // Um webhook por instância: o rótulo na URL diz QUAL número recebeu.
        const rotulo = decodeURIComponent(url.pathname.slice('/dinastiapi/'.length));
        registrar({
          comando: 'listen',
          provedor: 'dinastiapi',
          rotulo,
          campos: formaDoPayload(payload),
        });
      }
      res.statusCode = 200;
      res.end('ok');
    });
  });
  servidor.listen(config.porta, () =>
    console.log(`Webhook em :${config.porta} (/cloud-api, /dinastiapi/<rotulo>)`),
  );
}

async function main() {
  const [comando, rotulo, destino, texto] = process.argv.slice(2);
  const config = carregarConfig();
  if (comando === 'status') await status(config);
  else if (comando === 'listen') ouvir(config);
  else if (comando === 'send' && rotulo && destino && texto)
    await enviar(config, rotulo, destino, texto);
  else {
    console.error('Uso: status | listen | send <rotulo> <destino> "<texto>"');
    process.exitCode = 2;
  }
}

void main();
