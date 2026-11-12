const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/services/transitState.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const moduleRef = { exports: {} };
vm.runInNewContext(code, { module: moduleRef, exports: moduleRef.exports });
const { createTransitState, reduceTransitState, selectRouteShuttles, LOCATION_EXPIRY_MS } = moduleRef.exports;
const row = (id = 'shift-1', bus = 'Bus #101', route = 'route-a') => ({ id, bus_number: bus, route_id: route, is_active: true });
const event = (state, type, payload, time = 100000) => reduceTransitState(state, { type: 'event', event: { type, payload }, receivedAt: time });
const position = (state, id = 'shift-1', time = 100000, extra = {}) => event(state, 'location', { shiftId: id, routeId: 'route-a', busNumber: 'Bus #101', latitude: 39, longitude: 32, speed: 0, timestamp: time, ...extra }, time);
const snapshot = (state, rows, revision = state.revision) => reduceTransitState(state, { type: 'snapshot', rows, requestedAtRevision: revision });
const live = () => position(snapshot(createTransitState(), [row()]));

test('ending a shift removes its marker and late GPS/start packets cannot resurrect it', () => {
  let state = event(live(), 'shift-ended', { shiftId: 'shift-1', busNumber: 'Bus #101' });
  assert.equal(selectRouteShuttles(state, 'route-a', 100000).length, 0);
  state = position(state, 'shift-1', 100001);
  state = event(state, 'shift-started', { shiftId: 'shift-1', busNumber: 'Bus #101', routeId: 'route-a' });
  assert.equal(selectRouteShuttles(state, 'route-a', 100001).length, 0);
});

test('authoritative snapshots remove a bus when a stop event was missed', () => {
  const state = snapshot(live(), []);
  assert.equal(Object.keys(state.positions).length, 0);
  assert.equal(Object.keys(state.shifts).length, 0);
});

test('a stale snapshot cannot undo a stop received while the request was in flight', () => {
  let state = live();
  const revision = state.revision;
  state = event(state, 'shift-ended', { shiftId: 'shift-1' });
  state = snapshot(state, [row()], revision);
  assert.equal(Object.keys(state.shifts).length, 0);
});

test('a stale snapshot cannot remove a newly started shift', () => {
  let state = createTransitState();
  const revision = state.revision;
  state = event(state, 'shift-started', { shiftId: 'shift-2', busNumber: 'Bus #101', routeId: 'route-a' });
  state = position(state, 'shift-2');
  state = snapshot(state, [], revision);
  assert.equal(selectRouteShuttles(state, 'route-a', 100000).length, 1);
});

test('late stop for an old trip does not remove a new trip using the same bus number', () => {
  let state = event(live(), 'shift-ended', { shiftId: 'shift-1' });
  state = event(state, 'shift-started', { shiftId: 'shift-2', busNumber: 'Bus #101', routeId: 'route-a' });
  state = position(state, 'shift-2');
  state = event(state, 'shift-ended', { shiftId: 'shift-1', busNumber: 'Bus #101' });
  assert.equal(selectRouteShuttles(state, 'route-a', 100000)[0].id, 'shift-2');
});

test('out-of-order location updates do not move a bus backwards', () => {
  const state = position(live(), 'shift-1', 99900, { latitude: 38 });
  assert.equal(state.positions['shift-1'].latitude, 39);
  assert.equal(state.positions['shift-1'].lastUpdated, 100000);
});

test('zero coordinates and zero speed are valid; non-numeric coordinates are rejected', () => {
  let state = position(live(), 'shift-1', 100001, { latitude: 0, longitude: 0, speed: 0 });
  assert.equal(state.positions['shift-1'].latitude, 0);
  assert.equal(state.positions['shift-1'].speed, 0);
  state = position(state, 'shift-1', 100002, { latitude: '39' });
  assert.equal(state.positions['shift-1'].latitude, 0);
});

test('expired positions disappear and fresh updates recover without a reload', () => {
  let state = live();
  const now = 100000 + LOCATION_EXPIRY_MS + 1;
  assert.equal(selectRouteShuttles(state, 'route-a', now).length, 0);
  state = position(state, 'shift-1', now);
  assert.equal(selectRouteShuttles(state, 'route-a', now).length, 1);
});

test('replaying cached coordinates does not make an old GPS fix fresh', () => {
  const state = event(live(), 'location', { shiftId: 'shift-1', routeId: 'route-a', latitude: 39, longitude: 32, timestamp: 100000 }, 200000);
  assert.equal(state.positions['shift-1'].lastUpdated, 100000);
  assert.equal(selectRouteShuttles(state, 'route-a', 200000).length, 0);
});

test('GPS packets arriving during a snapshot cannot keep a completed DB shift alive', () => {
  let state = live();
  const revision = state.revision;
  state = position(state, 'shift-1', 100001);
  state = snapshot(state, [], revision);
  assert.equal(Object.keys(state.positions).length, 0);
});

test('DELETE events containing only an old primary key remove the marker', () => {
  const state = reduceTransitState(live(), { type: 'event', event: { type: 'shift-change', eventType: 'DELETE', row: { id: 'shift-1' } }, receivedAt: 100001 });
  assert.equal(Object.keys(state.positions).length, 0);
});

test('changing a route invalidates a position from the previous route', () => {
  const state = snapshot(live(), [row('shift-1', 'Bus #101', 'route-b')]);
  assert.equal(selectRouteShuttles(state, 'route-a', 100000).length, 0);
});
