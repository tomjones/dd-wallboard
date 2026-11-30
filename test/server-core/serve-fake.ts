// Runs the real HTTP server with invented data, for checking routes by hand:
//
//   npx tsx test/server-core/serve-fake.ts [port] [webRoot]
//
// The fake Datadog client accepts the API key "a1b2..." and application key
// "f0e1..." from helpers.ts and refuses any other.
import { createMemoryKeyStore } from '../../src/server/config/keystore';
import { startWith } from '../../src/server/http/server';
import { API_KEY, APP_KEY, fakeClientFactory, fakeSource } from './helpers';

const port = Number(process.argv[2] ?? 4701);
const webRoot = process.argv[3];
const delays = { w1: 400, w2: 50, w3: 900, w4: 10 };
const live = fakeSource({ delays });
const demo = fakeSource({
  delays,
  dashboards: [{ id: 'demo-shop', title: 'Demo shop', layout: 'ordered' }],
});

const server = await startWith(
  { port, webRoot, keyStore: createMemoryKeyStore() },
  {
    createLiveSource: () => live.source,
    createDemoSource: () => demo.source,
    createClient: fakeClientFactory({ apiKey: API_KEY, appKey: APP_KEY }).factory,
    env: {},
  },
);
process.stdout.write(`fake server at ${server.url}\n`);
const stop = () => void server.close().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
