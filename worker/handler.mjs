import { approvalIds, buildOrder, isApproval, stages } from '../server/domain.mjs';

const commonHeaders = {
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

function json(request, value, status = 200, headers = {}) {
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(value), {
    status,
    headers: {
      ...commonHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    },
  });
}

function binary(request, base64, headers) {
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return new Response(request.method === 'HEAD' ? null : bytes, {
    headers: { ...commonHeaders, 'Content-Length': String(bytes.length), ...headers },
  });
}

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readApproval(request) {
  const headers = request.headers;
  if (headers.get('Sec-Fetch-Site') === 'cross-site') {
    throw new RequestError(403, 'Подтверждение доступно только из кабинета');
  }
  if (headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Ожидается application/json');
  }
  const tooLarge = new RequestError(413, 'Превышен размер запроса');
  const bytes = new Uint8Array(4096);
  if (Number(headers.get('Content-Length')) > bytes.length) throw tooLarge;
  let length = 0;
  if (request.body) {
    for await (const chunk of request.body) {
      if (length + chunk.length > bytes.length) throw tooLarge;
      bytes.set(chunk, length);
      length += chunk.length;
    }
  }
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
  } catch {
    throw new RequestError(400, 'Не удалось прочитать JSON');
  }
  if (!isApproval(body)) {
    throw new RequestError(400, 'Проверьте номер подтверждения, этап, сумму и позиции');
  }
  return body;
}

async function approve(db, order, body) {
  const ids = approvalIds(order, body);
  if (!ids) return null;
  const snapshot = JSON.stringify(ids);
  const { number, totalKopecks } = order;
  // Запись и чтение идут одной транзакцией D1. Повторный запрос вернёт исходное время.
  const [, result] = await db.batch([
    db
      .prepare(
        'INSERT INTO approvals (orderNumber, requestId, itemIds, totalKopecks, approvedAt) ' +
          'VALUES (?, ?, ?, ?, ?) ON CONFLICT(orderNumber, requestId) DO NOTHING',
      )
      .bind(number, body.requestId, snapshot, totalKopecks, new Date().toISOString()),
    db
      .prepare('SELECT * FROM approvals WHERE orderNumber = ? AND requestId = ?')
      .bind(number, body.requestId),
  ]);
  const saved = result.results[0];
  if (saved.itemIds !== snapshot || saved.totalKopecks !== totalKopecks) return null;
  return { ...saved, itemIds: ids, approved: true };
}

async function serveApi(request, url, env, demo, invoice) {
  const route = /^\/api\/orders\/(\d+)(?:\/(invoice|approval))?$/.exec(url.pathname);
  if (!route) throw new RequestError(404, 'Адрес не найден');
  const [, number, action] = route;
  const methods = action === 'approval' ? ['POST'] : ['GET', 'HEAD'];
  if (!methods.includes(request.method)) {
    return json(request, { error: 'Метод не поддерживается' }, 405, { Allow: methods.join(', ') });
  }
  const body = action === 'approval' ? await readApproval(request) : null;
  const stage = body?.stage ?? url.searchParams.get('stage') ?? 'selection';
  if (!stages.includes(stage)) throw new RequestError(400, 'Неизвестный этап заявки');
  if (number !== demo.number) throw new RequestError(404, 'Заявка не найдена');
  const order = buildOrder(demo, stage);
  if (action === 'invoice') {
    if (!order.invoice) throw new RequestError(404, 'Счёт пока не готов');
    return binary(request, invoice, {
      'Content-Type': 'application/pdf',
      'Cache-Control': 'no-store',
      'Content-Disposition': 'attachment; filename="invoice-demo.pdf"',
    });
  }
  if (action === 'approval') {
    const saved = await approve(env.DB, order, body);
    if (!saved) throw new RequestError(409, 'Проверьте состав предложения, этап и сумму');
    return json(request, saved);
  }
  return json(request, order);
}

export function createWorker(demo, invoice, assets) {
  return {
    async fetch(request, env) {
      try {
        const url = new URL(request.url);
        const path = url.pathname;
        if (path === '/api' || path.startsWith('/api/')) {
          return await serveApi(request, url, env, demo, invoice);
        }
        if (!['GET', 'HEAD'].includes(request.method)) {
          return new Response(null, { status: 405, headers: { ...commonHeaders, Allow: 'GET, HEAD' } });
        }
        const asset = assets[path === '/' ? '/index.html' : decodeURIComponent(path)];
        if (!asset) return new Response(null, { status: 404, headers: commonHeaders });
        return binary(request, asset.data, {
          'Content-Type': asset.type,
          'Cache-Control': path.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache',
        });
      } catch (error) {
        if (error instanceof RequestError) return json(request, { error: error.message }, error.status);
        if (error instanceof URIError)
          return new Response(null, { status: 400, headers: commonHeaders });
        return json(request, { error: 'Не удалось обработать заявку' }, 500);
      }
    },
  };
}
