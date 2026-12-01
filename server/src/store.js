// Tiny JSON-file store. Node runs request handlers on one thread and every
// mutation below is synchronous, so reads/writes never interleave. Each save is
// written to a temp file and renamed over the old one, so a crash mid-write
// cannot leave a half-written database.
import fs from 'node:fs';
import path from 'node:path';

const EMPTY = () => ({ version: 1, settings: {}, users: {}, payments: {} });

export function createStore(file, { defaultPriceToman }) {
  const abs = path.resolve(file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });

  let data = EMPTY();
  if (fs.existsSync(abs)) {
    const raw = fs.readFileSync(abs, 'utf8');
    try {
      data = { ...EMPTY(), ...JSON.parse(raw) };
    } catch (err) {
      // Never overwrite a file we could not read: refuse to start instead.
      throw new Error(`Cannot parse data file ${abs}: ${err.message}`);
    }
  }
  if (!Number.isInteger(data.settings.priceToman)) data.settings.priceToman = defaultPriceToman;

  function save() {
    const tmp = `${abs}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, abs);
  }
  save();

  return {
    getPrice: () => data.settings.priceToman,
    setPrice(amount) {
      data.settings.priceToman = amount;
      data.settings.priceUpdatedAt = new Date().toISOString();
      save();
    },
    getUser: (mobile) => data.users[mobile] ?? null,
    createUser(user) {
      data.users[user.mobile] = user;
      save();
      return user;
    },
    updateUser(mobile, patch) {
      data.users[mobile] = { ...data.users[mobile], ...patch };
      save();
      return data.users[mobile];
    },
    listUsers: () => Object.values(data.users),
    getPayment: (authority) => data.payments[authority] ?? null,
    savePayment(payment) {
      data.payments[payment.authority] = payment;
      save();
      return payment;
    },
    updatePayment(authority, patch) {
      data.payments[authority] = { ...data.payments[authority], ...patch };
      save();
      return data.payments[authority];
    },
  };
}
