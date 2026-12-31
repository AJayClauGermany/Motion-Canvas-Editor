// Starts the packaged desktop app and waits for it to report that the editor
// compiled and rendered a scene (MCE_SHELL_SMOKE in shell/main.ts).
//   bun tools/release/smoke.ts canary-linux-x64      # a folder in build/
import {existsSync, mkdtempSync, readdirSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const TIMEOUT_MS = 90_000;

const target = process.argv[2];
const root = resolve('build', target ?? '');
if (!target || !existsSync(root)) throw new Error(`smoke: no build at ${root}`);
const launcher = readdirSync(root)
  .flatMap(name => [join(root, name, 'Contents/MacOS/launcher'), join(root, name, 'bin/launcher.exe'), join(root, name, 'bin/launcher')])
  .find(path => existsSync(path));
if (!launcher) throw new Error(`smoke: no launcher under ${root}`);

const report = join(mkdtempSync(join(tmpdir(), 'mce-smoke-')), 'report.json');
console.log(`smoke: starting ${launcher}`);
const app = Bun.spawn([launcher], {env: {...process.env, MCE_SHELL_SMOKE: report}, stdout: 'inherit', stderr: 'inherit'});

const deadline = Date.now() + TIMEOUT_MS;
while (!existsSync(report) && Date.now() < deadline) await Bun.sleep(250);
// The app quits by itself after reporting; do not leave it behind if it hangs.
await Promise.race([app.exited, Bun.sleep(5000)]);
app.kill();

if (!existsSync(report)) {
  console.error(`smoke: the app did not report within ${TIMEOUT_MS / 1000} s`);
  process.exit(1);
}
const result = JSON.parse(readFileSync(report, 'utf8')) as {ok: boolean};
console.log('smoke:', result);
process.exit(result.ok ? 0 : 1);
