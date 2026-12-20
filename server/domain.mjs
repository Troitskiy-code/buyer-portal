// Сценарии — независимые представления одной заявки. Платёж не меняет подбор.
export const stages = ['received', 'selection', 'ready', 'shipping', 'shipped'];

function itemForStage(row, stage) {
  if (stage === 'received') {
    return {
      ...row,
      status: 'pending',
      supplierName: null,
      supplierSku: null,
      shippingEta: null,
      unitPriceKopecks: null,
      lineTotalKopecks: null,
    };
  }
  if (row.unitPriceKopecks !== null) return { ...row, status: 'matched' };
  return { ...row, status: stage === 'selection' ? 'pending' : 'unavailable' };
}

export function buildOrder(source, stage) {
  const { number, currency, payer, invoice } = source;
  const items = source.items.map((row) => itemForStage(row, stage));
  const matched = items.filter((row) => row.status === 'matched');
  const paid = stage === 'shipping' || stage === 'shipped';
  return {
    number,
    stage,
    currency,
    payer,
    paymentStatus: paid ? 'paid' : 'unpaid',
    invoice:
      stage === 'received'
        ? null
        : {
            ...invoice,
            url: '/api/orders/' + number + '/invoice',
          },
    items,
    totalCount: items.length,
    processedCount: matched.length,
    totalKopecks: matched.reduce((sum, row) => sum + row.lineTotalKopecks, 0),
    processingNote: stage === 'selection' ? source.processingNote : null,
  };
}

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isApproval(value) {
  return (
    typeof value?.requestId === 'string' &&
    uuidV4.test(value.requestId) &&
    typeof value.stage === 'string' &&
    Number.isSafeInteger(value.totalKopecks) &&
    Array.isArray(value.itemIds) &&
    value.itemIds.every(Number.isSafeInteger)
  );
}

export function approvalIds(order, { stage, totalKopecks, itemIds }) {
  const ids = order.items.filter((row) => row.status === 'matched').map((row) => row.id);
  const requested = new Set(itemIds);
  if (
    stage !== 'ready' ||
    order.stage !== stage ||
    order.totalKopecks !== totalKopecks ||
    ids.length !== itemIds.length ||
    ids.some((id) => !requested.has(id))
  ) {
    return null;
  }
  return ids;
}
