import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../server/http.mjs';
import { openStore } from '../server/orders.mjs';

const source = JSON.parse(readFileSync(new URL('../data/order.json', import.meta.url), 'utf8'));
const path = '/api/orders/853933';
const dir = mkdtempSync(join(tmpdir(), 'buyer-portal-test-'));
const root = join(dir, 'dist');
const store = openStore(':memory:');
const server = createApp(store, root);
let base;

before(async () => {
  mkdirSync(root);
  writeFileSync(join(root, 'index.html'), 'Кабинет');
  writeFileSync(join(dir, 'outside.js'), 'За пределами dist');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  server.close();
  await once(server, 'close');
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

async function load(url, status = 200, options) {
  const res = await fetch(base + url, options);
  assert.equal(res.status, status);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const json = await res.json();
  if (status >= 400) assert.equal(typeof json.error, 'string');
  return json;
}

test('Данные заявки, реквизиты, строки и итог точно совпадают с выданным JSON', async () => {
  const order = await load(path);
  assert.deepEqual(order, {
    ...source,
    stage: 'selection',
    invoice: { ...source.invoice, url: path + '/invoice' },
  });
  assert.equal(order.totalKopecks, 13_178_600);
  assert.equal(order.items[9].lineTotalKopecks, null);
  assert.equal(order.items[9].unitPriceKopecks, null);
  assert.deepEqual(await load(path + '?stage=selection'), order);
});

test('Сразу после получения известны только исходные позиции', async () => {
  const fresh = await load(path + '?stage=received');
  assert.equal(fresh.invoice, null);
  assert.equal(fresh.processedCount, 0);
  assert.equal(fresh.totalKopecks, 0);
  assert.equal(fresh.items.length, 10);
  for (const item of fresh.items) {
    assert.equal(item.status, 'pending');
    for (const key of [
      'supplierName',
      'supplierSku',
      'unitPriceKopecks',
      'lineTotalKopecks',
      'shippingEta',
    ]) {
      assert.equal(item[key], null);
    }
  }
  await load(path + '/invoice?stage=received', 404);
});

test('Сценарии предложения, подготовки и отгрузки отделяют оплату от подбора', async () => {
  for (const stage of ['ready', 'shipping', 'shipped']) {
    const order = await load(path + '?stage=' + stage);
    assert.equal(order.stage, stage);
    assert.equal(order.paymentStatus, stage === 'ready' ? 'unpaid' : 'paid');
    assert.equal(order.processedCount, 9);
    assert.equal(order.totalCount, 10);
    assert.equal(order.totalKopecks, 13_178_600);
    assert.equal(order.items[9].status, 'unavailable');
    assert.equal(order.items[9].lineTotalKopecks, null);
    assert.equal(order.invoice.url, path + '/invoice');
  }
});

test('Счёт доступен как вложение и побайтно совпадает с исходным PDF', async () => {
  const pdf = readFileSync(new URL('../data/invoice-demo.pdf', import.meta.url));
  const res = await fetch(base + path + '/invoice');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="invoice-demo.pdf"');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), pdf);
});

const approval = {
  requestId: crypto.randomUUID(),
  stage: 'ready',
  itemIds: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  totalKopecks: 13_178_600,
};
const post = (body, status = 200, headers = {}) =>
  load(path + '/approval', status, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('Параллельные повторы идемпотентны, действия разных посетителей независимы', async () => {
  const [first, retry] = await Promise.all([
    post(approval),
    post({ ...approval, itemIds: approval.itemIds.toReversed() }),
  ]);
  assert.deepEqual(first, retry);
  assert.equal(first.approved, true);
  assert.equal(first.orderNumber, '853933');
  assert.equal(first.requestId, approval.requestId);
  assert.deepEqual(first.itemIds, approval.itemIds);
  assert.equal(first.totalKopecks, approval.totalKopecks);
  assert.ok(Number.isFinite(Date.parse(first.approvedAt)));
  const other = await post({ ...approval, requestId: crypto.randomUUID() });
  assert.notEqual(other.requestId, first.requestId);
  const next = await load(path + '?stage=ready');
  assert.equal(next.paymentStatus, 'unpaid');
  assert.equal(next.approved, undefined);
  assert.equal(next.requestId, undefined);
});

test('Подтверждение сохраняется в файле SQLite после повторного запуска', () => {
  const file = join(dir, 'test.sqlite');
  const save = () => {
    const db = openStore(file);
    try {
      return db.approve(db.getOrder('853933', 'ready'), approval);
    } finally {
      db.close();
    }
  };
  assert.deepEqual(save(), save());
});

test('Сервер проверяет этап, итог и точный набор выбранных строк', async () => {
  for (const changes of [
    { stage: 'selection' },
    { stage: 'shipping' },
    { totalKopecks: 0 },
    { itemIds: [1, 2, 3, 4, 5, 6, 7, 8, 8] },
    { itemIds: [...approval.itemIds, 10] },
    { itemIds: approval.itemIds.slice(1) },
  ])
    await post({ ...approval, ...changes }, 409);
});

test('Невалидные запросы и недоступные маршруты дают понятные ошибки', async () => {
  await load('/api/orders/000000', 404);
  await load(path + '?stage=not-a-stage', 400);
  await load(path + '/approval', 405);
  await load(path + '/unknown', 404);
  await post('null', 400);
  await post('{', 400);
  await post({ ...approval, requestId: 'x' }, 400);
  await post({ ...approval, itemIds: '1' }, 400);
  await post('x'.repeat(5000), 413);
  await post(approval, 415, { 'Content-Type': 'text/plain' });
  await post(approval, 403, { 'Sec-Fetch-Site': 'cross-site' });
});

test('Путь после rewrite хостинга даёт тот же ответ', async () => {
  const order = await load('/api/index?path=orders%2F853933&stage=ready');
  assert.deepEqual(order, await load(path + '?stage=ready'));
});

test('Статика ограничена каталогом dist', async () => {
  assert.equal(await (await fetch(base + '/')).text(), 'Кабинет');
  for (const file of ['/%2E%2E%2Foutside.js', '/data/order.json', '/.env', '/missing.js']) {
    assert.equal((await fetch(base + file)).status, 404);
  }
});
