const { spawn } = require('node:child_process');
const path = require('node:path');
const { Transform } = require('node:stream');
const { StringDecoder } = require('node:string_decoder');
const { stripVTControlCharacters } = require('node:util');

// Hide only Expo's routine GPS-task execution notice. Errors and other tasks pass through.
const taskNotice = /^(?:\[[^\]\r\n]+\]\s*)?EXTaskService: Executing task 'busnow_background_location_broadcast' for app '[^'\r\n]+'\.\s*$/;

function createTaskLogFilter() {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  return new Transform({
    transform(chunk, encoding, done) {
      pending += decoder.write(chunk);
      let end;
      while ((end = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, end + 1);
        pending = pending.slice(end + 1);
        if (!taskNotice.test(stripVTControlCharacters(line).trim())) this.push(line);
      }
      done();
    },
    flush(done) {
      pending += decoder.end();
      if (pending && !taskNotice.test(stripVTControlCharacters(pending).trim())) this.push(pending);
      done();
    },
  });
}

if (require.main === module) {
  const cli = path.join(path.dirname(require.resolve('expo/package.json')), 'bin', 'cli');
  const child = spawn(process.execPath, [cli, 'run:ios', ...process.argv.slice(2)], { stdio: ['inherit', 'pipe', 'pipe'] });
  child.stdout.pipe(createTaskLogFilter()).pipe(process.stdout);
  child.stderr.pipe(createTaskLogFilter()).pipe(process.stderr);
  child.on('error', (error) => { console.error(error); process.exitCode = 1; });
  child.on('close', (code) => { process.exitCode = code ?? 1; });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
}

module.exports = { createTaskLogFilter };
