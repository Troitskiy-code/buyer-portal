import { readFileSync } from 'node:fs';
import { isApproval, stages } from './domain.mjs';

const invoice = readFileSync(new URL('../data/invoice-demo.pdf', import.meta.url));
const bodyLimit = 4096;

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readApproval(req) {
  if (req.headers['sec-fetch-site'] === 'cross-site') {
    throw new RequestError(403, 'Подтверждение доступно только из кабинета');
  }
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Ожидается application/json');
  }
  const tooLarge = new RequestError(413, 'Превышен размер запроса');
  if (Number(req.headers['content-length']) > bodyLimit) throw tooLarge;
  // На хостинге тело может быть уже разобрано, локально читаем поток с лимитом.
  let value = req.body;
  if (value === undefined) {
    let length = 0;
    const chunks = [];
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      length += chunk.length;
      if (length > bodyLimit) {
        req.resume();
        throw tooLarge;
      }
      chunks.push(chunk);
    }
    value = Buffer.concat(chunks).toString('utf8');
  }
  if (typeof value === 'string' || Buffer.isBuffer(value)) {
    try {
      value = JSON.parse(String(value));
    } catch {
      throw new RequestError(400, 'Не удалось прочитать JSON');
    }
  }
  if (Buffer.byteLength(JSON.stringify(value)) > bodyLimit) throw tooLarge;
  if (!isApproval(value)) {
    throw new RequestError(400, 'Проверьте номер подтверждения, этап, сумму и позиции');
  }
  return value;
}

export async function handleApi(req, res, store) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = ['/api', '/api/index', '/api/index.mjs'].includes(url.pathname)
      ? '/api/' + url.searchParams.get('path')
      : url.pathname;
    const route = /^\/api\/orders\/(\d+)(?:\/(invoice|approval))?$/.exec(path);
    if (!route) throw new RequestError(404, 'Адрес не найден');
    const [, number, action] = route;
    const allowed = action === 'approval' ? ['POST'] : ['GET', 'HEAD'];
    if (!allowed.includes(req.method)) {
      res.setHeader('Allow', allowed.join(', '));
      throw new RequestError(405, 'Метод не поддерживается');
    }
    const body = action === 'approval' ? await readApproval(req) : null;
    const stage = body?.stage ?? url.searchParams.get('stage') ?? 'selection';
    if (!stages.includes(stage)) throw new RequestError(400, 'Неизвестный этап заявки');
    const order = store.getOrder(number, stage);
    if (!order) throw new RequestError(404, 'Заявка не найдена');

    if (action === 'invoice') {
      if (!order.invoice) throw new RequestError(404, 'Счёт пока не готов');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Length': invoice.length,
        'Content-Disposition': 'attachment; filename="invoice-demo.pdf"',
      });
      return res.end(invoice);
    }
    if (action === 'approval') {
      const approval = store.approve(order, body);
      if (!approval) throw new RequestError(409, 'Проверьте состав предложения, этап и сумму');
      return json(res, 200, approval);
    }
    return json(res, 200, order);
  } catch (error) {
    if (error instanceof RequestError) return json(res, error.status, { error: error.message });
    console.error('Ошибка API', error);
    return json(res, 500, { error: 'Не удалось обработать заявку' });
  }
}
