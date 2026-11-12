const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const compile = (name) => ts.transpileModule(fs.readFileSync(path.join(__dirname, name), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const stateModule = { exports: {} };
vm.runInNewContext(compile('../src/services/transitState.ts'), { module: stateModule, exports: stateModule.exports });
const code = compile('../src/hooks/useLiveTransit.ts');
const row = { id: 'shift-1', route_id: 'route-a', bus_number: 'Bus #101', is_active: true };
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

function setup() {
  const slots = [], effects = [], cleanups = [], intervals = new Map(), timeouts = new Map();
  let cursor = 0, timerId = 0;
  const state = { now: 100000, queries: [], requests: 0, resumes: 0, unsubscribes: 0, callbacks: null, appState: null };
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], (next) => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
    },
    useRef(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index]; },
    useEffect(effect) { const index = cursor++; if (!(index in slots)) { slots[index] = true; effects.push(effect); } },
  };
  const transit = {
    subscribeTransitEvents(onEvent, onStatus) { state.callbacks = { onEvent, onStatus }; return () => state.unsubscribes++; },
    requestTransitLocations: async () => { state.requests++; },
    resumeTransitConnection: () => { state.resumes++; },
  };
  const database = { from: () => ({ select: () => ({ eq: () => ({ abortSignal: (signal) => new Promise((resolve) => state.queries.push({ resolve, signal })) }) }) }) };
  const moduleRef = { exports: {} };
  vm.runInNewContext(code, {
    module: moduleRef, exports: moduleRef.exports, AbortController,
    Date: { now: () => state.now },
    setInterval: (callback, delay) => { const id = ++timerId; intervals.set(id, { callback, delay }); return id; },
    clearInterval: (id) => intervals.delete(id),
    setTimeout: (callback) => { const id = ++timerId; timeouts.set(id, callback); return id; },
    clearTimeout: (id) => timeouts.delete(id),
    require: (name) => {
      if (name === 'react') return hooks;
      if (name === 'react-native') return { AppState: { currentState: 'active', addEventListener: (_, callback) => { state.appState = callback; return { remove() {} }; } } };
      if (name.endsWith('/lib/supabase')) return { supabase: database };
      if (name.endsWith('/services/transitState')) return stateModule.exports;
      if (name.endsWith('/services/transitRealtime')) return transit;
      throw Error(name);
    },
  });
  const render = () => { cursor = 0; return moduleRef.exports.useLiveTransit(); };
  render();
  effects.forEach((effect) => cleanups.push(effect()));
  return {
    state, render,
    cleanup: () => cleanups.forEach((cleanup) => cleanup()),
    tick: (delay) => { state.now += delay; for (const timer of intervals.values()) if (timer.delay === delay) timer.callback(); },
    timerCount: () => intervals.size,
  };
}

async function initialize(fixture) {
  fixture.state.queries[0].resolve({ data: [row], error: null });
  await settle();
  fixture.state.callbacks.onEvent({ type: 'location', payload: { shiftId: row.id, routeId: row.route_id, busNumber: row.bus_number, latitude: 39, longitude: 32, timestamp: fixture.state.now } });
}

test('a missed end event is reconciled by the next periodic snapshot without remounting', async () => {
  const fixture = setup();
  await initialize(fixture);
  assert.equal(Object.keys(fixture.render().state.positions).length, 1);
  fixture.tick(15000);
  assert.equal(fixture.state.queries.length, 2);
  fixture.state.queries[1].resolve({ data: [], error: null });
  await settle();
  assert.equal(Object.keys(fixture.render().state.positions).length, 0);
  fixture.cleanup();
  assert.equal(fixture.timerCount(), 0);
  assert.equal(fixture.state.unsubscribes, 1);
});

test('rejoining realtime requests positions and reconciles shifts', async () => {
  const fixture = setup();
  await initialize(fixture);
  fixture.state.callbacks.onStatus('error');
  assert.equal(fixture.render().connection, 'error');
  const requests = fixture.state.requests;
  fixture.state.callbacks.onStatus('connected');
  assert.equal(fixture.state.queries.length, 2);
  assert.ok(fixture.state.requests > requests);
  fixture.state.queries[1].resolve({ data: [], error: null });
  await settle();
  assert.equal(fixture.render().connection, 'connected');
  assert.equal(Object.keys(fixture.render().state.positions).length, 0);
  fixture.cleanup();
});

test('returning from background refreshes state and unmount aborts a pending fetch', async () => {
  const fixture = setup();
  await initialize(fixture);
  fixture.state.appState('background');
  fixture.tick(15000);
  assert.equal(fixture.state.queries.length, 1);
  fixture.state.appState('active');
  assert.equal(fixture.state.resumes, 1);
  assert.equal(fixture.state.queries.length, 2);
  fixture.cleanup();
  assert.equal(fixture.state.queries[1].signal.aborted, true);
  fixture.state.queries[1].resolve({ data: [], error: null });
  await settle();
  assert.equal(Object.keys(fixture.render().state.positions).length, 1);
});
