import { mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { approvalIds, buildOrder } from './domain.mjs';

const demo = JSON.parse(readFileSync(new URL('../data/order.json', import.meta.url), 'utf8'));
const defaultFile = process.env.VERCEL
  ? join(tmpdir(), 'buyer-portal.sqlite')
  : fileURLToPath(new URL('../.local/orders.sqlite', import.meta.url));

function seed(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 3000;
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS orders (
      number TEXT PRIMARY KEY, currency TEXT NOT NULL,
      payer TEXT NOT NULL, invoice TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS items (
      orderNumber TEXT NOT NULL REFERENCES orders(number),
      id INTEGER NOT NULL, clientName TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0), unit TEXT NOT NULL,
      supplierName TEXT, supplierSku TEXT, shippingEta TEXT,
      unitPriceKopecks INTEGER CHECK(unitPriceKopecks > 0),
      lineTotalKopecks INTEGER GENERATED ALWAYS AS (quantity * unitPriceKopecks),
      CHECK((supplierName IS NULL) = (unitPriceKopecks IS NULL)),
      PRIMARY KEY (orderNumber, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS approvals (
      orderNumber TEXT NOT NULL REFERENCES orders(number),
      requestId TEXT NOT NULL, itemIds TEXT NOT NULL, totalKopecks INTEGER NOT NULL,
      approvedAt TEXT NOT NULL,
      PRIMARY KEY (orderNumber, requestId)
    ) STRICT;
  `);

  // При перезапуске синхронизируем учебный заказ, сохраняя журнал подтверждений.
  const { number, currency, payer, invoice, items } = demo;
  db.prepare(
    `INSERT INTO orders VALUES (?, ?, ?, ?)
    ON CONFLICT(number) DO UPDATE SET currency=excluded.currency,
    payer=excluded.payer, invoice=excluded.invoice`,
  ).run(number, currency, JSON.stringify(payer), JSON.stringify(invoice));
  db.prepare('DELETE FROM items WHERE orderNumber = ?').run(number);
  const insert = db.prepare(`INSERT INTO items
    (orderNumber, id, clientName, quantity, unit, supplierName, supplierSku, shippingEta, unitPriceKopecks)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING lineTotalKopecks`);
  for (const row of items) {
    const { id, clientName, quantity, unit, supplierName, supplierSku, shippingEta, unitPriceKopecks } =
      row;
    const result = insert.get(
      number,
      id,
      clientName,
      quantity,
      unit,
      supplierName,
      supplierSku,
      shippingEta,
      unitPriceKopecks,
    );
    if (row.lineTotalKopecks !== result.lineTotalKopecks) {
      throw new Error('Сумма строки не совпадает с исходными данными, позиция ' + id);
    }
  }
  const totals = db
    .prepare(
      `SELECT count(*) AS totalCount, count(unitPriceKopecks) AS processedCount,
    sum(lineTotalKopecks) AS totalKopecks FROM items WHERE orderNumber = ?`,
    )
    .get(number);
  if (Object.keys(totals).some((key) => totals[key] !== demo[key])) {
    throw new Error('Итог заявки не совпадает с исходными данными');
  }
  db.exec('COMMIT');
}

export function openStore(filename = process.env.DB_PATH || defaultFile) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    seed(db);
  } catch (error) {
    db.close(); // SQLite откатит незавершённую транзакцию.
    throw error;
  }
  const getHeader = db.prepare('SELECT * FROM orders WHERE number = ?');
  const getItems = db.prepare(`SELECT id, clientName, supplierName, supplierSku,
    quantity, unit, unitPriceKopecks, lineTotalKopecks, shippingEta
    FROM items WHERE orderNumber = ? ORDER BY id`);
  const approve = db.prepare(`INSERT INTO approvals VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(orderNumber, requestId) DO NOTHING`);
  const getApproval = db.prepare('SELECT * FROM approvals WHERE orderNumber = ? AND requestId = ?');

  return {
    close: () => db.close(),
    getOrder(number, stage) {
      const header = getHeader.get(number);
      if (!header) return null;
      return buildOrder(
        {
          number,
          currency: header.currency,
          payer: JSON.parse(header.payer),
          invoice: JSON.parse(header.invoice),
          items: getItems.all(number),
          processingNote: demo.processingNote,
        },
        stage,
      );
    },
    approve(order, body) {
      const { requestId } = body;
      const ids = approvalIds(order, body);
      if (!ids) return null;
      const snapshot = JSON.stringify(ids);
      approve.run(order.number, requestId, snapshot, order.totalKopecks, new Date().toISOString());
      const saved = getApproval.get(order.number, requestId);
      if (snapshot !== saved.itemIds || order.totalKopecks !== saved.totalKopecks) return null;
      return { ...saved, itemIds: ids, approved: true };
    },
  };
}
