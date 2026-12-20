export const stages = {
  received: 'Заявка принята',
  selection: 'Подбор товаров',
  ready: 'Согласование',
  shipping: 'Подготовка к отгрузке',
  shipped: 'Заказ отгружен',
} as const;
export type Stage = keyof typeof stages;
export const sequence = Object.keys(stages) as Stage[];
export const stepNames = ['Принята', 'Подбор', 'Согласование', 'Подготовка', 'Отгружена'];
export type Item = {
  id: number;
  status: 'pending' | 'matched' | 'unavailable';
  clientName: string;
  supplierName: string | null;
  supplierSku: string | null;
  quantity: number;
  unit: string;
  unitPriceKopecks: number | null;
  lineTotalKopecks: number | null;
  shippingEta: string | null;
};
export type Order = {
  number: string;
  stage: Stage;
  totalKopecks: number;
  processedCount: number;
  totalCount: number;
  items: Item[];
  paymentStatus: 'unpaid' | 'paid';
  invoice: null | { url: string; number: string; filename: string };
  payer: { name: string; inn: string; kpp: string; address: string; email: string };
};
const format = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const rub = (value: number | null) => (value == null ? '—' : format.format(value / 100) + ' ₽');
export const qty = (i: Item) => i.quantity + ' ' + i.unit;
export const statusNames = { matched: 'Подобрано', pending: 'В подборе', unavailable: 'Нет в наличии' };
export const eta = (i: Item) => i.shippingEta?.replace(/(\d)-(\d)/, '$1–$2') ?? 'Срок уточняется';
const images = ['pipe', 'pipe', 'elbow45', 'elbow87', 'tee', 'coupling', 'cap', 'pipe', 'valve', 'tee'];
export const productImage = (i: Item) => '/products/' + images[i.id - 1] + '.svg';
export const endpoint = '/api/orders/853933';
export async function fetchOrder(stage: Stage, signal: AbortSignal): Promise<Order> {
  const res = await fetch(endpoint + '?stage=' + stage, { signal });
  if (!res.ok) throw new Error('Ошибка загрузки');
  const order: Order = await res.json();
  if (order.stage !== stage || !order.items?.length) throw new Error('Ошибка данных');
  return order;
}
export async function confirmOrder(order: Order, requestId: string) {
  const res = await fetch(endpoint + '/approval', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(12000),
    body: JSON.stringify({
      stage: order.stage,
      requestId,
      itemIds: order.items.filter((i) => i.status === 'matched').map((i) => i.id),
      totalKopecks: order.totalKopecks,
    }),
  });
  if (!res.ok || !(await res.json()).approved)
    throw new Error('Не удалось согласовать состав. Повторите попытку.');
}
export function exportList(order: Order) {
  const rows = [
    [
      '№',
      'В заявке',
      'Товар поставщика',
      'Артикул',
      'Статус',
      'Количество',
      'Ед.',
      'Цена, руб.',
      'Сумма, руб.',
      'Отгрузка',
    ],
    ...order.items.map((i) => [
      i.id,
      i.clientName,
      i.supplierName,
      i.supplierSku,
      statusNames[i.status],
      i.quantity,
      i.unit,
      i.unitPriceKopecks == null ? '' : i.unitPriceKopecks / 100,
      i.lineTotalKopecks == null ? '' : i.lineTotalKopecks / 100,
      i.shippingEta,
    ]),
  ];
  const csv = rows
    .map((r) => r.map((c) => '"' + String(c ?? '').replaceAll('"', '""') + '"').join(';'))
    .join('\r\n');
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Заявка-' + order.number + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
