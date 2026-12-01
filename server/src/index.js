import { config, assertConfig } from './config.js';
import { createStore } from './store.js';
import { createApp } from './app.js';

assertConfig();
const store = createStore(config.dataFile, { defaultPriceToman: config.defaultPriceToman });
const app = createApp(store);

app.listen(config.port, () => {
  console.log(`[server] Zaban-Yar paid-login API on :${config.port}`);
  console.log(`[server] callback URL: ${config.publicApiUrl}/api/pay/callback -> frontend ${config.frontendUrl}`);
  console.log(`[server] CORS origins: ${config.corsOrigins.join(', ') || '(none)'}`);
});
