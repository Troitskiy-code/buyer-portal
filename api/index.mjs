import { handleApi } from '../server/api.mjs';
import { openStore } from '../server/orders.mjs';

const store = openStore();
export default function handler(req, res) {
  return handleApi(req, res, store);
}
