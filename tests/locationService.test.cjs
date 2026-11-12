const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/services/locationService.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText;
const context = { shiftId: 'test-shift', routeId: 'test-route', busNumber: 'Test bus' };
const fix = { coords: { latitude: 0, longitude: 0, speed: 5, heading: 0 }, timestamp: 123 };
const storageKey = '@busnow_active_tracking_context';

function setup(options = {}) {
  const storage = new Map(options.stored ? [[storageKey, JSON.stringify(context)]] : []);
  const state = { nativeRunning: !!options.nativeRunning, backgroundStarts: 0, watcherStarts: 0, watcherRemovals: 0, nativeStops: 0, warnings: [], sent: [], task: null, read: null, transitListeners: new Set(), statusListeners: new Set(), backgroundOptions: null };
  const location = {
    Accuracy: { BestForNavigation: 6, Balanced: 3 }, ActivityType: { AutomotiveNavigation: 1 },
    getForegroundPermissionsAsync: async () => { if (options.foregroundCheckFails) throw Error('Permission check failed'); return { status: options.denied ? 'denied' : 'granted' }; },
    requestForegroundPermissionsAsync: async () => ({ status: options.denied ? 'denied' : 'granted' }),
    getBackgroundPermissionsAsync: async () => { if (options.backgroundCheckFails) throw Error('Background permission check failed'); return { status: options.backgroundDenied ? 'denied' : 'granted' }; },
    requestBackgroundPermissionsAsync: async () => ({ status: options.backgroundDenied ? 'denied' : 'granted' }),
    hasStartedLocationUpdatesAsync: async () => state.nativeRunning,
    startLocationUpdatesAsync: async (_, config) => { state.backgroundOptions = config; state.backgroundStarts++; if (options.backgroundFails) throw Error('Native start failed'); if (options.deferBackgroundStart) await new Promise((resolve) => { state.finishBackgroundStart = resolve; }); state.nativeRunning = true; },
    stopLocationUpdatesAsync: async () => { state.nativeStops++; if (options.stopFails) throw Error('Native stop failed'); state.nativeRunning = false; },
    watchPositionAsync: async (_, callback, onError) => { state.watcherStarts++; if (options.watcherFails) throw Error('Watcher failed'); state.watcher = callback; state.watcherError = onError; return { remove: () => state.watcherRemovals++ }; },
    getLastKnownPositionAsync: async () => fix,
  };
  const mocks = {
    'react-native': { Platform: { OS: options.web ? 'web' : 'ios' } },
    'expo-location': location,
    'expo-task-manager': { isTaskDefined: () => false, defineTask: (_, callback) => { state.task = callback; } },
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => state.read ? state.read(key) : storage.get(key) || null,
      setItem: async (key, value) => storage.set(key, value),
      removeItem: async (key) => storage.delete(key),
    },
    './transitRealtime': {
      getTransitChannel: () => ({}),
      sendTransitBroadcast: async (event, payload) => { state.sent.push({ event, payload }); return 'ok'; },
      subscribeTransitEvents: (onEvent, onStatus) => { state.transitListeners.add(onEvent); state.statusListeners.add(onStatus); return () => { state.transitListeners.delete(onEvent); state.statusListeners.delete(onStatus); }; },
    },
  };
  const module = { exports: {} };
  vm.runInNewContext(source, {
    module, exports: module.exports, require: (name) => {
      if (!(name in mocks)) throw Error(`Unexpected dependency ${name}`);
      return mocks[name];
    },
    console: { log() {}, warn(...args) { state.warnings.push(args); } }, setTimeout, clearTimeout,
  });
  return { service: module.exports, state, storage };
}

test('background tracking uses one stream and one UI notification per location', async () => {
  const { service, state, storage } = setup();
  let notifications = 0;
  const unsubscribe = service.addLocationListener(() => notifications++);
  const started = await service.startGPSBroadcast(context);
  assert.equal(started.success, true);
  assert.equal(started.backgroundEnabled, true);
  assert.equal(state.backgroundStarts, 1);
  assert.equal(state.watcherStarts, 0);
  notifications = 0;
  await state.task({ data: { locations: [fix] } });
  assert.equal(notifications, 1);
  assert.equal(state.sent.filter((event) => event.event === 'LOCATION_UPDATE').length, 2);
  unsubscribe();
  await service.stopGPSBroadcast();
  assert.equal(state.nativeRunning, false);
  assert.equal(storage.has(storageKey), false);
  assert.equal(state.sent.filter((event) => event.event === 'SHIFT_ENDED').length, 1);
});

for (const options of [{ backgroundDenied: true }, { backgroundFails: true }]) {
  test(`foreground fallback works when ${options.backgroundDenied ? 'background permission is denied' : 'native background startup fails'}`, async () => {
    const { service, state } = setup(options);
    const started = await service.startGPSBroadcast(context);
    assert.equal(started.success, true);
    assert.equal(started.backgroundEnabled, false);
    assert.equal(state.watcherStarts, 1);
    await service.stopGPSBroadcast();
    assert.equal(state.watcherRemovals, 1);
    const before = state.sent.length;
    state.watcher(fix);
    assert.equal(state.sent.length, before);
  });
}

test('denied foreground permission starts no tracking and persists no shift', async () => {
  const { service, state, storage } = setup({ denied: true });
  assert.equal((await service.startGPSBroadcast(context)).success, false);
  assert.equal(state.backgroundStarts, 0);
  assert.equal(state.watcherStarts, 0);
  assert.equal(storage.size, 0);
});

test('web uses the foreground provider without starting a native task', async () => {
  const { service, state } = setup({ web: true });
  const started = await service.startGPSBroadcast(context);
  assert.equal(started.success, true);
  assert.equal(started.backgroundEnabled, false);
  assert.equal(state.backgroundStarts, 0);
  assert.equal(state.watcherStarts, 1);
  await service.stopGPSBroadcast();
  assert.equal(state.watcherRemovals, 1);
  assert.equal(state.nativeStops, 0);
});

test('background permission failure retains a verified foreground grant', async () => {
  const { service, state } = setup({ backgroundCheckFails: true });
  const started = await service.startGPSBroadcast(context);
  assert.equal(started.success, true);
  assert.equal(started.backgroundEnabled, false);
  assert.equal(state.watcherStarts, 1);
});

test('a failed foreground permission check does not assume access', async () => {
  const { service, state } = setup({ foregroundCheckFails: true });
  assert.equal((await service.startGPSBroadcast(context)).success, false);
  assert.equal(state.watcherStarts + state.backgroundStarts, 0);
});

test('failure of both location providers does not announce an active shift', async () => {
  const { service, state, storage } = setup({ backgroundFails: true, watcherFails: true });
  assert.equal((await service.startGPSBroadcast(context)).success, false);
  assert.equal(state.sent.some((event) => event.event === 'SHIFT_STARTED'), false);
  assert.equal(storage.size, 0);
});

test('an orphaned native task unregisters itself without broadcasting', async () => {
  const { state } = setup({ nativeRunning: true });
  await state.task({ data: { locations: [fix] } });
  assert.equal(state.nativeStops, 1);
  assert.equal(state.nativeRunning, false);
  assert.equal(state.sent.length, 0);
});

test('a persisted active shift resumes without starting a second provider', async () => {
  const { service, state } = setup({ stored: true, nativeRunning: true });
  assert.equal((await service.getActiveTrackingContext()).shiftId, context.shiftId);
  await state.task({ data: { locations: [fix] } });
  assert.equal(state.sent[0].payload.shiftId, context.shiftId);
  assert.equal(state.watcherStarts, 0);
  assert.equal(state.backgroundOptions.distanceInterval, 0);
});

test('an in-flight task cannot resurrect a shift after stop', async () => {
  const { service, state, storage } = setup({ stored: true, nativeRunning: true });
  let releaseRead;
  state.read = () => new Promise((resolve) => { releaseRead = resolve; });
  const executing = state.task({ data: { locations: [fix] } });
  await service.stopGPSBroadcast();
  releaseRead(JSON.stringify(context));
  await executing;
  assert.equal(state.sent.length, 0);
  assert.equal(storage.size, 0);
  state.read = null;
  assert.equal(await service.getActiveTrackingContext(), null);
});

test('failed native stop is surfaced and keeps context available for retry', async () => {
  const { service, state, storage } = setup({ stored: true, nativeRunning: true, stopFails: true });
  await service.getActiveTrackingContext();
  await assert.rejects(service.stopGPSBroadcast(), /Native stop failed/);
  assert.equal(state.nativeRunning, true);
  assert.equal(storage.has(storageKey), true);
  assert.equal(state.sent.some((event) => event.event === 'SHIFT_ENDED'), false);
});

test('concurrent stop requests share one cleanup operation', async () => {
  const { service, state } = setup({ stored: true, nativeRunning: true });
  await service.getActiveTrackingContext();
  await Promise.all([service.stopGPSBroadcast(), service.stopGPSBroadcast()]);
  assert.equal(state.nativeStops, 1);
  assert.equal(state.sent.filter((event) => event.event === 'SHIFT_ENDED').length, 1);
});

test('position requests and reconnects resend the last fix without claiming a new GPS reading', async () => {
  const { service, state } = setup();
  let readings = 0;
  service.addLocationListener(() => readings++);
  await service.startGPSBroadcast(context);
  assert.equal(state.backgroundOptions.distanceInterval, 0);
  const initialReadings = readings;
  const before = state.sent.filter((event) => event.event === 'LOCATION_UPDATE').length;
  for (const listener of state.transitListeners) listener({ type: 'request-locations' });
  for (const listener of state.statusListeners) listener('connected');
  assert.equal(state.sent.filter((event) => event.event === 'LOCATION_UPDATE').length, before + 2);
  assert.equal(readings, initialReadings);
  assert.equal(state.sent.at(-1).payload.timestamp, fix.timestamp);
  await service.stopGPSBroadcast();
  assert.equal(state.transitListeners.size, 0);
  assert.equal(state.statusListeners.size, 0);
});


test('stopping during restored option updates cannot re-register GPS after the shift ends', async () => {
  const { service, state, storage } = setup({ stored: true, nativeRunning: true, deferBackgroundStart: true });
  const restoring = service.getActiveTrackingContext();
  for (let i = 0; i < 10 && !state.finishBackgroundStart; i++) await Promise.resolve();
  assert.equal(typeof state.finishBackgroundStart, 'function');
  const stopping = service.stopGPSBroadcast();
  state.finishBackgroundStart();
  await Promise.all([restoring, stopping]);
  assert.equal(state.nativeRunning, false);
  assert.equal(storage.has(storageKey), false);
  assert.equal(state.transitListeners.size, 0);
});

test('an unavailable iOS fix keeps tracking alive and recovers when coordinates arrive', async () => {
  const { service, state } = setup();
  await service.startGPSBroadcast(context);
  const before = state.sent.length;
  await state.task({ error: { code: 0, message: 'Error Domain=kCLErrorDomain Code=0 "(null)"' } });
  assert.equal(state.nativeRunning, true);
  assert.equal(state.nativeStops, 0);
  assert.equal(state.sent.length, before);
  assert.equal(state.warnings.length, 0);
  await state.task({ data: { locations: [{ ...fix, timestamp: 456 }] } });
  assert.equal(state.sent.at(-1).payload.timestamp, 456);
  await state.task({ error: { code: 1, message: 'Error Domain=kCLErrorDomain Code=1 "Denied"' } });
  assert.equal(state.warnings.length, 1);
});

test('foreground fallback handles a temporary missing fix and preserves real errors', async () => {
  const { service, state } = setup({ backgroundDenied: true });
  await service.startGPSBroadcast(context);
  state.watcherError('Error Domain=kCLErrorDomain Code=0 "(null)"');
  assert.equal(state.warnings.length, 0);
  state.watcherError({ code: 'E_LOCATION_UNAVAILABLE', message: 'Error Domain=kCLErrorDomain Code=2 "Network"' });
  assert.equal(state.warnings.length, 1);
  state.watcher(fix);
  assert.equal(state.sent.at(-1).event, 'LOCATION_UPDATE');
});
