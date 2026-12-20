import { createApp } from './http.mjs';
import { openStore } from './orders.mjs';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4173);
const store = openStore();
const server = createApp(store);

server.listen(port, host, () => {
  console.log(`Кабинет покупателя запущен на http://${host}:${server.address().port}`);
});
server.once('close', () => store.close());
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close());
}
