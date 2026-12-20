import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { openStore } from '../server/orders.mjs';
import { createWorker } from '../worker/handler.mjs';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url));
const invoice = read('data/invoice-demo.pdf');
const demo = JSON.parse(read('data/order.json'));
const worker = createWorker(demo, invoice.toString('base64'), {
  '/index.html': { type: 'text/html', data: Buffer.from('Кабинет').toString('base64') },
});
const path = '/api/orders/853933';
const load = (url, init, DB) => worker.fetch(new Request('https://example.test' + url, init), { DB });

test('Worker и локальная база возвращают одинаковые представления заявки', async (t) => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  for (const stage of ['received', 'selection', 'ready', 'shipping', 'shipped']) {
    const response = await load(path + '?stage=' + stage);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), store.getOrder('853933', stage));
  }
  assert.equal((await load(path + '?stage=missing')).status, 400);
  assert.equal((await load('/api/orders/0')).status, 404);
  assert.equal((await load(path + '/approval')).status, 405);
});

test('Worker выдаёт исходный PDF и только собранные ресурсы', async () => {
  const response = await load(path + '/invoice');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="invoice-demo.pdf"');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), invoice);
  assert.equal((await load(path + '/invoice?stage=received')).status, 404);
  const page = await load('/');
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  assert.equal(await page.text(), 'Кабинет');
  assert.equal((await load('/index.html', { method: 'HEAD' })).body, null);
  assert.equal((await load('/data/order.json')).status, 404);
  assert.equal((await load('/.env')).status, 404);
});

test('Worker записывает подтверждение через интерфейс D1 и не дублирует при повторе', async (t) => {
  // Запускаем запросы адаптера на SQLite с той же миграцией, что и на хостинге.
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(read('drizzle/0000_approvals.sql').toString());
  const d1 = {
    prepare: (sql) => ({
      bind:
        (...args) =>
        () => ({ results: db.prepare(sql).all(...args) }),
    }),
    batch: async (statements) => statements.map((run) => run()),
  };
  const data = {
    requestId: crypto.randomUUID(),
    stage: 'ready',
    itemIds: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    totalKopecks: 13_178_600,
  };
  const post = (body, headers) =>
    load(
      path + '/approval',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body),
      },
      d1,
    );
  assert.equal((await post({ ...data, totalKopecks: 1 })).status, 409);
  assert.equal((await post({ ...data, stage: 'selection' })).status, 409);
  assert.equal((await post(null)).status, 400);
  assert.equal((await post('a'.repeat(5000))).status, 413);
  assert.equal((await post(data, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  const response = await post(data);
  assert.equal(response.status, 200);
  const saved = await response.json();
  assert.equal(saved.approved, true);
  assert.deepEqual(saved.itemIds, data.itemIds);
  assert.deepEqual(await (await post(data)).json(), saved);
  assert.equal(db.prepare('SELECT count(*) AS n FROM approvals').get().n, 1);
});
