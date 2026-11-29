import { createHmac } from 'node:crypto';
import {
  assinaturaValida,
  formaDoPayload,
  lerWebhookCloudApi,
  mascarar,
  type NumeroConfig,
} from './helpers';

const NUMEROS: NumeroConfig[] = [
  { rotulo: 'clinica', tipo: 'clinica', provedor: 'cloud-api', phoneNumberId: '111' },
  { rotulo: 'dr', tipo: 'profissional', provedor: 'cloud-api', phoneNumberId: '222' },
];

describe('poc whatsapp multinumero: helpers', () => {
  it('mascara o telefone deixando só os 4 últimos dígitos', () => {
    expect(mascarar('+55 (65) 99999-1234')).toBe('****1234');
    expect(mascarar('12')).toBe('****');
  });

  it('valida a assinatura HMAC do webhook', () => {
    const corpo = Buffer.from('{"a":1}');
    const hmac = createHmac('sha256', 'segredo').update(corpo).digest('hex');
    expect(assinaturaValida(corpo, `sha256=${hmac}`, 'segredo')).toBe(true);
    expect(assinaturaValida(corpo, `sha256=${hmac}`, 'outro')).toBe(false);
    expect(assinaturaValida(corpo, 'sha256=zz', 'segredo')).toBe(false);
    expect(assinaturaValida(corpo, undefined, 'segredo')).toBe(false);
  });

  it('atribui cada evento ao número que o recebeu', () => {
    const payload = {
      entry: [
        {
          changes: [
            { value: { metadata: { phone_number_id: '111' }, messages: [{}, {}] } },
            { value: { metadata: { phone_number_id: '222' }, statuses: [{}] } },
            { value: { metadata: { phone_number_id: '999' }, messages: [{}] } },
          ],
        },
      ],
    };
    expect(lerWebhookCloudApi(payload, NUMEROS)).toEqual([
      { rotulo: 'clinica', mensagens: 2, statusEntregas: 0 },
      { rotulo: 'dr', mensagens: 0, statusEntregas: 1 },
      { rotulo: 'DESCONHECIDO', mensagens: 1, statusEntregas: 0 },
    ]);
    expect(lerWebhookCloudApi(null, NUMEROS)).toEqual([]);
  });

  it('descreve só a forma do payload', () => {
    expect(formaDoPayload({ type: 'Message', event: {} })).toEqual(['event', 'type']);
    expect(formaDoPayload('texto')).toEqual([]);
  });
});
