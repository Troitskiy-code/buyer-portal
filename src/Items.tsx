import { useState } from 'react';
import { ChevronRight, FileSpreadsheet, Search, SearchX, X, Clock3, PackageX } from 'lucide-react';
import { eta, exportList, productImage, qty, rub, type Item, type Order, statusNames } from './model';

export function Missing({ item }: { item: Item }) {
  const pending = item.status === 'pending';
  const Icon = pending ? Clock3 : PackageX;
  return (
    <span className={'missing ' + item.status}>
      <Icon size={16} />
      {statusNames[item.status]}
    </span>
  );
}
function ProductRow({ item: i, show }: { item: Item; show: () => void }) {
  return (
    <tr onClick={show} className={i.status}>
      <td className="orig">
        <div className="product">
          <img src={productImage(i)} alt="" width="56" height="56" />
          <button className="detail">{i.clientName}</button>
          <ChevronRight className="mobileOnly" size={18} />
        </div>
      </td>
      <td className="supplier">
        {i.status === 'matched' ? (
          <>
            <span className="mobileOnly meta">Товар поставщика</span>
            {i.supplierName?.replace(/(\d+) (мм|м)$/, '$1\u00a0$2')}
            <span className="meta sku">Арт. {i.supplierSku}</span>
          </>
        ) : (
          <>
            <Missing item={i} />
            <span className="meta">
              {i.status === 'pending' ? 'Цена уточняется' : 'В счёт не входит'}
            </span>
          </>
        )}
      </td>
      <td className="cell">
        <span className="mobileOnly meta">Кол-во</span>
        {qty(i)}
      </td>
      <td className="cell">
        <span className="mobileOnly meta">Цена</span>
        {rub(i.unitPriceKopecks)}
      </td>
      <td className="cell sum">
        <span className="mobileOnly meta">Сумма</span>
        {rub(i.lineTotalKopecks)}
      </td>
      <td className="ship">
        <span className="mobileOnly meta">Отгрузка</span>
        {i.shippingEta ? (
          <span>
            {eta(i).replace(' после оплаты', '')} <span className="meta">после оплаты</span>
          </span>
        ) : (
          '—'
        )}
      </td>
      <td className="chev">
        <ChevronRight size={17} />
      </td>
    </tr>
  );
}

export type Filter = 'all' | Item['status'];
type Props = { order: Order; filter: Filter; onFilter: (f: Filter) => void; show: (item: Item) => void };
export function Items({ order, filter, onFilter, show }: Props) {
  const [query, setQuery] = useState('');
  const tabs: [Filter, string][] = [
    ['all', 'Все'],
    ['matched', 'Подобраны'],
    ['pending', 'В подборе'],
    ['unavailable', 'Нет в наличии'],
  ];
  const matches = (i: Item) =>
    [i.clientName, i.supplierName, i.supplierSku]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  const filtered = order.items.filter((i) => (filter === 'all' || i.status === filter) && matches(i));
  const groupSum = filtered.reduce((v, i) => v + (i.lineTotalKopecks ?? 0), 0);
  return (
    <section className="card items" id="items" aria-labelledby="items-title">
      <div className="itemsBar">
        <h2 id="items-title">Состав заявки</h2>
        <div role="group" aria-label="Статус подбора" className="filters">
          {tabs.map(([value, label]) => {
            const count = order.items.filter((i) => value === 'all' || i.status === value).length;
            if (!count || (count === order.totalCount && value !== 'all')) return null;
            return (
              <button key={value} aria-pressed={filter === value} onClick={() => onFilter(value)}>
                {label} <span>{count}</span>
              </button>
            );
          })}
        </div>
        <div className="searchbox">
          <Search size={18} />
          <input
            aria-label="Поиск по названию или артикулу"
            placeholder="Поиск по товарам"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button aria-label="Очистить поиск" onClick={() => setQuery('')}>
              <X size={17} />
            </button>
          )}
        </div>
        <button
          className="iconBtn csv"
          aria-label="Скачать все позиции в CSV"
          title="Скачать все позиции в CSV"
          onClick={() => exportList(order)}
        >
          <FileSpreadsheet size={19} />
        </button>
      </div>
      <table aria-label="Позиции заявки">
        <thead>
          <tr>
            <th>В вашей заявке</th>
            <th>Товар поставщика</th>
            <th>Кол-во</th>
            <th>Цена за ед.</th>
            <th>Сумма</th>
            <th>Отгрузка</th>
            <th aria-label="Подробнее"></th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((i) => (
            <ProductRow key={i.id} item={i} show={() => show(i)} />
          ))}
        </tbody>
      </table>
      {filtered.length > 0 ? (
        <div className="tableFoot" aria-live="polite">
          <span>
            Показано {filtered.length} из {order.totalCount}
          </span>
          {groupSum > 0 && (
            <span>
              {filtered.length === order.totalCount
                ? 'Итого по подобранным'
                : 'Сумма показанных позиций'}{' '}
              <strong>{rub(groupSum)}</strong>
            </span>
          )}
        </div>
      ) : (
        <div className="empty" role="status">
          <SearchX size={32} />
          <h3>Товары не найдены</h3>
          <button
            className="link"
            onClick={() => {
              setQuery('');
              onFilter('all');
            }}
          >
            Сбросить поиск и фильтры
          </button>
        </div>
      )}
    </section>
  );
}
