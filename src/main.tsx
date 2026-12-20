import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Building2,
  ClipboardList,
  Files,
  ChevronDown,
  Copy,
  Check,
  Download,
  X,
  Clock3,
  CircleCheck,
  CircleDashed,
  FileText,
  SlidersHorizontal,
  FileSpreadsheet,
  TriangleAlert,
  LoaderCircle,
  FileClock,
  ChevronRight,
} from 'lucide-react';
import '@fontsource-variable/manrope';
import './style.css';
import {
  confirmOrder,
  eta,
  exportList,
  fetchOrder,
  productImage,
  qty,
  rub,
  sequence,
  stages,
  stepNames,
  type Item,
  type Order,
  type Stage,
} from './model';
import { Items, Missing, type Filter } from './Items';

type Panel = 'company' | 'docs' | 'demo' | 'approve' | Item | null;
function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-heading"
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialogBody">
        <div className="dialogTitle">
          <h2 id="modal-heading">{title}</h2>
          <button className="iconBtn" onClick={close} aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function Details({ item: i }: { item: Item }) {
  return (
    <>
      <div className="itemHead">
        <img width="80" height="80" src={productImage(i)} alt="" />
        <div>
          <small>В вашей заявке · {qty(i)}</small>
          <h3>{i.clientName}</h3>
        </div>
      </div>
      {i.status === 'matched' ? (
        <>
          <small>Предложение поставщика · {i.supplierSku}</small>
          <h3>{i.supplierName}</h3>
          <dl>
            <dt>Цена за единицу</dt>
            <dd>{rub(i.unitPriceKopecks)}</dd>
            <dt>Сумма за {qty(i)}</dt>
            <dd>{rub(i.lineTotalKopecks)}</dd>
            <dt>Отгрузка</dt>
            <dd>{eta(i)}</dd>
          </dl>
        </>
      ) : (
        <>
          <Missing item={i} />
          <p>
            {i.status === 'pending'
              ? 'Уточняем у поставщиков наличие и цену. До завершения подбора позиция не входит в сумму заявки.'
              : 'Поставщики не подтвердили наличие. Позиция исключена из счёта.'}
          </p>
        </>
      )}
    </>
  );
}

function Invoice({ order: o }: { order: Order }) {
  const paid = o.paymentStatus === 'paid';
  return (
    <aside className="card invoice">
      <div className="invoiceLabel">
        <span>Сумма заявки</span>
        <span className={'pay ' + (paid ? 'green' : '')}>
          {paid ? <CircleCheck /> : <Clock3 />}
          {!o.invoice ? 'Нет счёта' : paid ? 'Оплачено' : 'Не оплачено'}
        </span>
      </div>
      <div className="price">{o.invoice ? rub(o.totalKopecks) : 'Уточняется'}</div>
      <p>
        {!o.invoice
          ? 'Стоимость появится после подбора'
          : o.stage === 'selection'
            ? `За ${o.processedCount} позиций · Сумма может измениться`
            : `Итог за ${o.processedCount} подобранных позиций`}
      </p>
      {o.invoice ? (
        <a className="primary" href={o.invoice.url} download={o.invoice.filename}>
          <Download size={19} />
          Скачать счёт <span>PDF</span>
        </a>
      ) : (
        <button className="primary" disabled>
          <FileClock size={18} />
          Счёт готовится
        </button>
      )}
    </aside>
  );
}

const milestoneHeadings = {
  received: 'Получили вашу заявку',
  ready: 'Проверьте состав заказа',
  shipping: 'Готовим товары к отгрузке',
  shipped: 'Заказ передан в доставку',
};
function Summary({
  order: o,
  approved,
  open,
  focusPending,
}: {
  order: Order;
  approved: boolean;
  open: (x: Panel) => void;
  focusPending: () => void;
}) {
  const stage = o.stage;
  const idx = sequence.indexOf(stage);
  return (
    <div className="summary">
      <section className="card status">
        <img className="hero" src="/warehouse.svg" alt="" />
        <div className="message">
          <h2>
            {stage === 'selection'
              ? `Подобрано ${o.processedCount} из ${o.totalCount} позиций`
              : approved
                ? 'Состав заказа согласован'
                : milestoneHeadings[stage]}
          </h2>
          {stage === 'received' && (
            <p>
              Проверяем {o.totalCount} позиций. Дальше подберём товары у поставщиков. От вас пока ничего
              не требуется.
            </p>
          )}
          {stage === 'selection' && (
            <p>
              Уточняем наличие и цену{' '}
              <button onClick={focusPending} className="link">
                ещё одной позиции
              </button>
              .<br />
              Пока от вас ничего не требуется.
            </p>
          )}
          {stage === 'ready' &&
            (approved ? (
              <p>После оплаты начнём подготовку к отгрузке. В демо оплачивать счёт не нужно.</p>
            ) : (
              <>
                <p>
                  Тройника DN160/110 нет в наличии. Подтвердите остальные {o.processedCount} позиций.
                </p>
                <button className="link approve" onClick={() => open('approve')}>
                  Согласовать состав
                </button>
              </>
            ))}
          {stage === 'shipping' && (
            <p>
              Оплата получена. Отгрузим товары двумя партиями через 2–3 и 5–7 рабочих дней после оплаты.
            </p>
          )}
          {stage === 'shipped' && (
            <p>
              Все {o.processedCount} согласованных позиций отгружены. При получении сверьте товары с
              заявкой.
            </p>
          )}
        </div>
        <ol className="steps" aria-label="Обработка заявки">
          {stepNames.map((name, i) => {
            const done = i < idx || (i === idx && (approved || stage === 'shipped'));
            return (
              <li
                key={name}
                className={done ? 'done' : i === idx ? 'current' : ''}
                aria-current={i === idx ? 'step' : undefined}
              >
                <span>{done ? <Check size={14} strokeWidth={3} /> : null}</span>
                <b>{name}</b>
              </li>
            );
          })}
        </ol>
        <button className="mobileSteps" onClick={() => open('demo')}>
          Этап {idx + 1} из 5 ·{' '}
          {idx === 4
            ? 'Заказ отгружен'
            : approved
              ? 'Ждём оплаты'
              : 'Далее — ' + stepNames[idx + 1].toLowerCase()}{' '}
          <ChevronRight size={14} />
        </button>
      </section>
      <Invoice order={o} />
    </div>
  );
}

function Approve({ order, finish }: { order: Order; finish: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function send() {
    setBusy(true);
    setError(false);
    try {
      const key = 'approval:' + order.number;
      const requestId = sessionStorage.getItem(key) || crypto.randomUUID();
      sessionStorage.setItem(key, requestId);
      await confirmOrder(order, requestId);
      finish();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h3>
        {order.processedCount} позиций на {rub(order.totalKopecks)}
      </h3>
      <p>
        Тройник DN160/110 45° (4 шт.) не вошёл в предложение. После согласования перейдём к ожиданию
        оплаты.
      </p>
      <p>Это учебная заявка. Подтверждение сохраняется в демо и не создаёт обязательств.</p>
      {error && <p role="alert">Не удалось сохранить подтверждение. Попробуйте ещё раз.</p>}
      <button className="primary" disabled={busy} onClick={send}>
        {busy ? 'Сохраняем…' : `Подтвердить ${order.processedCount} позиций`}
      </button>
    </>
  );
}

function Body({ order: o, changeStage }: { order: Order; changeStage: (s: Stage) => void }) {
  const [panel, setPanel] = useState<Panel>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [approved, setApproved] = useState(
    () => o.stage === 'ready' && sessionStorage.getItem('approved:' + o.number) === 'yes',
  );
  const [reset, setReset] = useState(0);
  const pay = o.payer;
  const close = () => setPanel(null);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(o.number);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError(true);
      setTimeout(() => setCopyError(false), 4000);
    }
  };
  function focusPending() {
    setReset((k) => k + 1);
    setFilter('pending');
    document.getElementById('items')?.scrollIntoView({ block: 'start' });
  }
  const green = approved || o.stage === 'shipped';
  const titles = {
    demo: 'Демо-сценарии',
    company: 'Реквизиты покупателя',
    docs: 'Документы заявки',
    approve: 'Согласовать состав',
  };
  return (
    <>
      <header>
        <div className="wrap headerIn">
          <div className="logo">
            <img src="/mark.svg" width="38" height="38" alt="" />
            Поток
          </div>
          <nav aria-label="Кабинет покупателя">
            <a href="#main" aria-current="page">
              <ClipboardList />
              Заявка
            </a>
            <button onClick={() => setPanel('docs')}>
              <Files />
              Документы
            </button>
          </nav>
          <button
            className="company"
            onClick={() => setPanel('company')}
            title="Реквизиты покупателя"
            aria-label={'Реквизиты покупателя ' + pay.name}
          >
            <span>
              <Building2 size={19} />
            </span>
            <b>{pay.name}</b>
            <ChevronDown size={16} />
          </button>
        </div>
      </header>
      <main id="main" className="wrap">
        <div className="heading">
          <div className="title">
            <h1>Заявка № {o.number}</h1>
            <button
              className="copy"
              aria-label="Скопировать номер заявки"
              title="Скопировать номер заявки"
              onClick={copy}
            >
              {copied ? <Check size={18} /> : <Copy size={18} />}
            </button>
          </div>
          <span className={'stage ' + (green ? 'green' : '')} aria-live="polite">
            {green ? <CircleCheck size={15} /> : <CircleDashed size={15} />}
            {approved ? 'Согласовано' : stages[o.stage]}
          </span>
          <button className="switch" onClick={() => setPanel('demo')}>
            <SlidersHorizontal size={17} />
            <span>
              Демо<span className="wide">-сценарии</span>
            </span>
            <ChevronDown size={15} />
          </button>
        </div>
        <Summary order={o} approved={approved} open={setPanel} focusPending={focusPending} />
        <Items key={reset} order={o} filter={filter} onFilter={setFilter} show={setPanel} />
        <section className="card payer">
          <div>
            <small>Покупатель и плательщик</small>
            <h3>{pay.name}</h3>
          </div>
          <div>
            <small>ИНН / КПП</small>
            <b>
              {pay.inn} / {pay.kpp}
            </b>
          </div>
          <button className="link" onClick={() => setPanel('company')}>
            Все реквизиты
          </button>
        </section>
        <footer>Демонстрационная заявка. Все данные вымышлены, счёт не предназначен для оплаты.</footer>
      </main>
      {(copied || copyError) && (
        <div className="toast" role="status">
          {copied ? 'Номер заявки скопирован' : 'Номер для копирования: ' + o.number}
        </div>
      )}
      {panel && (
        <Modal title={typeof panel === 'string' ? titles[panel] : 'Позиция № ' + panel.id} close={close}>
          {panel === 'company' && (
            <>
              <small>Покупатель и плательщик</small>
              <h3>{pay.name}</h3>
              <dl>
                <dt>ИНН</dt>
                <dd>{pay.inn}</dd>
                <dt>КПП</dt>
                <dd>{pay.kpp}</dd>
                <dt>Адрес</dt>
                <dd>{pay.address}</dd>
                <dt>Эл. почта</dt>
                <dd>{pay.email}</dd>
              </dl>
              <p>Учебные реквизиты. Не для реальных платежей.</p>
            </>
          )}
          {panel === 'docs' && (
            <>
              {o.invoice ? (
                <a className="resource" href={o.invoice.url} download={o.invoice.filename}>
                  <FileText />
                  <span>
                    Счёт № {o.invoice.number}
                    <small>PDF · {rub(o.totalKopecks)}</small>
                  </span>
                  <Download />
                </a>
              ) : (
                <p>Счёт появится после подбора товаров.</p>
              )}
              <button className="resource" onClick={() => exportList(o)}>
                <FileSpreadsheet />
                <span>
                  Состав заявки<small>CSV · Все {o.totalCount} позиций</small>
                </span>
                <Download />
              </button>
              <p>Документы учебные. Оплачивать счёт не нужно.</p>
            </>
          )}
          {panel === 'demo' && (
            <>
              <p>
                Выберите этап, чтобы увидеть заявку глазами покупателя. Смена этапа не проводит оплату.
              </p>
              {sequence.map((s, i) => (
                <button
                  key={s}
                  className="scenario"
                  aria-pressed={o.stage === s}
                  onClick={() => {
                    close();
                    if (o.stage !== s) changeStage(s);
                  }}
                >
                  <span>{i + 1}</span>
                  <div>
                    {stages[s]}
                    <small>
                      {
                        [
                          'Получены 10 позиций',
                          'Подобрано 9 из 10 · исходная заявка',
                          'Решение покупателя по 9 позициям',
                          'Оплачено · идёт комплектация',
                          'Отгружены все 9 позиций',
                        ][i]
                      }
                    </small>
                  </div>
                  {o.stage === s ? <Check /> : <ChevronRight />}
                </button>
              ))}
            </>
          )}
          {panel === 'approve' && (
            <Approve
              order={o}
              finish={() => {
                sessionStorage.setItem('approved:' + o.number, 'yes');
                setApproved(true);
                close();
              }}
            />
          )}
          {typeof panel === 'object' && <Details item={panel} />}
        </Modal>
      )}
    </>
  );
}

function App() {
  const [stage, setStage] = useState<Stage>('selection');
  const [order, setOrder] = useState<Order>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setFailed(false);
    fetchOrder(stage, AbortSignal.any([ctrl.signal, AbortSignal.timeout(12000)]))
      .then((result) => {
        if (!ctrl.signal.aborted) setOrder(result);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [stage, attempt]);
  if (failed)
    return (
      <main className="loading" role="alert">
        <TriangleAlert />
        Не удалось загрузить заявку.
        <button className="link" onClick={() => setAttempt((a) => a + 1)}>
          Попробовать снова
        </button>
      </main>
    );
  if (!order || order.stage !== stage)
    return (
      <main className="loading" role="status">
        <LoaderCircle className="spin" />
        Загружаем заявку…
      </main>
    );
  return <Body order={order} changeStage={setStage} />;
}
createRoot(document.getElementById('root')!).render(<App />);
