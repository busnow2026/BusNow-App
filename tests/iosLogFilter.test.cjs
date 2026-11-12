const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createTaskLogFilter } = require('../scripts/run-ios-quiet.cjs');

async function filter(chunks) {
  const stream = createTaskLogFilter();
  let output = '';
  stream.on('data', (chunk) => { output += chunk.toString(); });
  const finished = new Promise((resolve, reject) => { stream.on('end', resolve); stream.on('error', reject); });
  for (const chunk of chunks) stream.write(chunk);
  stream.end();
  await finished;
  return output;
}

test('routine location task notices are removed even across stdout chunks', async () => {
  const output = await filter(["Build succeeded\n[busnow.debug.dylib] EXTaskService: Executing task 'busnow_background_", "location_broadcast' for app 'mainApplication'.\nReady\n"]);
  assert.equal(output, 'Build succeeded\nReady\n');
});

test('native errors and unrelated task notices are preserved', async () => {
  const messages = "EXTaskService: Executing task 'another_task' for app 'mainApplication'.\n[BackgroundLocationTask] Task error: denied\nError: Could not start background location\n";
  assert.equal(await filter([messages]), messages);
});

test('UTF-8 text and output without a final newline survive filtering', async () => {
  const input = Buffer.from('Подключение iPhone');
  assert.equal(await filter([input.subarray(0, 1), input.subarray(1)]), 'Подключение iPhone');
});


test('colored native notices are filtered while colored warnings remain intact', async () => {
  const notice = "\x1b[90m[busnow.debug.dylib] EXTaskService: Executing task 'busnow_background_location_broadcast' for app 'mainApplication'.\x1b[39m\r\n";
  const warning = "\x1b[33mWARN GPS permission denied\x1b[39m\n";
  assert.equal(await filter([notice.slice(0, 3), notice.slice(3), warning]), warning);
  assert.equal(await filter([notice.trimEnd()]), '');
});
