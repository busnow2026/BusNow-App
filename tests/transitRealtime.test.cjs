const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/services/transitRealtime.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function setup() {
  const state = { creates: 0, subscribes: 0, sends: [], httpSends: [], connected: true, connects: 0, handlers: new Map() };
  const channel = {
    state: 'joined',
    on(type, filter, callback) { state.handlers.set(`${type}:${filter.event}`, callback); return channel; },
    subscribe(callback) { state.subscribes++; if (state.subscribes > 1) throw Error('Channel already subscribed'); state.status = callback; },
    send: async (event) => { state.sends.push(event); return state.sendResult || 'ok'; },
    httpSend: async (event, payload) => { state.httpSends.push({ event, payload }); return state.httpResult || { success: true }; },
  };
  const moduleRef = { exports: {} };
  vm.runInNewContext(code, { module: moduleRef, exports: moduleRef.exports, require: () => ({ supabase: {
    channel: (_, options) => { state.creates++; state.options = options; return channel; },
    realtime: { isConnected: () => state.connected, connect: () => state.connects++ },
  } }) });
  return { api: moduleRef.exports, state, channel };
}

test('driver and passenger share one subscription; leaving passenger does not close the publisher', () => {
  const { api, state, channel } = setup();
  let driverRequests = 0;
  const stopDriver = api.subscribeTransitEvents((event) => { if (event.type === 'request-locations') driverRequests++; });
  const stopPassenger = api.subscribeTransitEvents(() => {});
  assert.equal(api.getTransitChannel(), channel);
  stopPassenger();
  const remountPassenger = api.subscribeTransitEvents(() => {});
  state.handlers.get('broadcast:REQUEST_LOCATIONS')({ payload: {} });
  assert.equal(driverRequests, 1);
  assert.equal(state.creates, 1);
  assert.equal(state.subscribes, 1);
  assert.equal(state.options.config.broadcast.self, true);
  remountPassenger(); stopDriver();
});

test('reconnect status reaches subscribers and current positions can be requested', async () => {
  const { api, state } = setup();
  const statuses = [];
  api.subscribeTransitEvents(() => {}, (status) => statuses.push(status));
  state.status('SUBSCRIBED'); state.status('CHANNEL_ERROR'); state.status('SUBSCRIBED');
  assert.equal(statuses.join(','), 'connecting,connected,error,connected');
  state.connected = false;
  api.resumeTransitConnection();
  state.connected = true;
  assert.equal(state.connects, 1);
  await api.requestTransitLocations();
  assert.equal(state.sends[0].event, 'REQUEST_LOCATIONS');
});

test('DELETE uses the old record rather than an empty new record', () => {
  const { api, state } = setup();
  let received;
  api.subscribeTransitEvents((event) => { received = event; });
  state.handlers.get('postgres_changes:*')({ eventType: 'DELETE', old: { id: 'ended' }, new: {} });
  assert.equal(received.row.id, 'ended');
});

test('joining and disconnected channels use explicit HTTP, then resume WebSocket delivery', async () => {
  const { api, state, channel } = setup();
  channel.state = 'joining';
  await api.sendTransitBroadcast('SHIFT_STARTED', { shiftId: 'a' });
  assert.equal(state.httpSends.length, 1);
  assert.equal(state.sends.length, 0);
  channel.state = 'joined';
  state.connected = false;
  await api.requestTransitLocations();
  assert.equal(state.httpSends[1].event, 'REQUEST_LOCATIONS');
  state.connected = true;
  await api.sendTransitBroadcast('LOCATION_UPDATE', { latitude: 0 });
  assert.equal(state.sends[0].event, 'LOCATION_UPDATE');
});

test('failed deliveries surface instead of silently appearing successful', async () => {
  const { api, state } = setup();
  state.sendResult = 'error';
  await assert.rejects(api.sendTransitBroadcast('LOCATION_UPDATE', {}), /failed/);
  state.connected = false;
  state.httpResult = { success: false, error: 'Offline' };
  await assert.rejects(api.sendTransitBroadcast('SHIFT_ENDED', {}), /Offline/);
});
