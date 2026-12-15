import type { IncomingMessage } from 'node:http';
import type { NestApplicationOptions } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { mapBodyParserErrors } from './common/errors/body-parser-errors';
import { setupSwagger } from './common/swagger/setup-swagger';

export const API_PREFIX = 'api';

/** Proxies confiáveis: loopback e redes privadas (Docker). */
export const TRUST_PROXY = 'loopback, linklocal, uniquelocal';

/** Webhook do WhatsApp (#376): a mídia recebida chega em base64 no corpo JSON. */
const WEBHOOK_WHATSAPP = /^\/api\/configuracoes-gestao\/canais-whatsapp\/[^/]+\/webhook\//;
export const LIMITE_WEBHOOK_WHATSAPP = '30mb';

function ehJson(req: IncomingMessage): boolean {
  const tipo = (req.headers['content-type'] ?? '').split(';')[0] ?? '';
  return tipo.trim().toLowerCase() === 'application/json';
}

function ehWebhookWhatsapp(req: IncomingMessage): boolean {
  return WEBHOOK_WHATSAPP.test(req.url ?? '');
}

/** Opções de criação da aplicação (real e e2e): o body-parser é registrado em `setupApp`. */
export const APP_OPTIONS: NestApplicationOptions = { bodyParser: false };

/** Configuração comum à aplicação real e aos testes e2e. */
export function setupApp(app: NestExpressApplication): void {
  // O web chega pelo proxy (Vite no Docker): confia no X-Forwarded-For só da rede local/privada,
  // para o IP real valer no rate limit e na auditoria.
  app.set('trust proxy', TRUST_PROXY);
  app.use(cookieParser());
  // Limite padrão (100 KB) para todas as rotas, menos o webhook do WhatsApp, que aceita mídia.
  app.useBodyParser('json', { type: (req) => ehJson(req) && !ehWebhookWhatsapp(req) });
  app.useBodyParser('json', {
    limit: LIMITE_WEBHOOK_WHATSAPP,
    type: (req) => ehJson(req) && ehWebhookWhatsapp(req),
  });
  app.useBodyParser('urlencoded', { extended: true });
  app.use(mapBodyParserErrors);
  app.setGlobalPrefix(API_PREFIX);
  app.enableShutdownHooks();
  setupSwagger(app);
}
