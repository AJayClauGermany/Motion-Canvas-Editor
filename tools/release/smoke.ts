// Starts the packaged desktop app and waits for it to report that the editor
// compiled and rendered a scene (MCE_SHELL_SMOKE in shell/main.ts).
//   bun tools/release/smoke.ts canary-linux-x64      # a folder in build/
import {existsSync, mkdtempSync, readdirSync, readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

const TIMEOUT_MS = 75_000;

const target = process.argv[2];
const root = resolve('build', target ?? '');
if (!target || !existsSync(root)) throw new Error(`smoke: no build at ${root}`);
const temp = mkdtempSync(join(tmpdir(), 'mce-smoke-'));

/**
 * On Windows the installer needs the payload that lies next to it in the zip,
 * so unpack the download and run Setup, which starts the app when it is done.
 * Elsewhere the packaged app starts itself (on Linux it installs itself first).
 */
function findProgram(): string | undefined {
  if (!target.startsWith('canary-win-')) {
    return readdirSync(root)
      .flatMap(name => [join(root, name, 'Contents/MacOS/launcher'), join(root, name, 'bin/launcher')])
      .find(path => existsSync(path));
  }
  const artifacts = resolve('artifacts/desktop');
  const zip = readdirSync(artifacts).find(name => name.startsWith(`${target}-`) && name.endsWith('.zip'));
  if (!zip) return undefined;
  // Windows' own tar reads zip files; the GNU tar that Git Bash puts first on PATH does not.
  const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe');
  const unpacked = Bun.spawnSync([tar, '-xf', join(artifacts, zip), '-C', temp], {stdout: 'inherit', stderr: 'inherit'});
  if (!unpacked.success) throw new Error(`smoke: could not unpack ${zip}`);
  const setup = readdirSync(temp).find(name => name.endsWith('.exe'));
  return setup && join(temp, setup);
}

/** Setup starts the app without its output. Start the installed copy again to see what it says. */
async function showWindowsOutput() {
  console.log(Bun.spawnSync(['tasklist', '/v', '/fo', 'csv']).stdout.toString().split('\n').filter(line => /launcher|bun|webview|setup/i.test(line)).join('\n'));
  const installed = join(process.env.LOCALAPPDATA ?? '', 'dev.motioncanvaseditor.app', 'canary', 'app', 'bin', 'launcher.exe');
  console.log(`smoke: starting ${installed} again with its output`);
  const again = Bun.spawn([installed], {
    env: {...process.env, MCE_SHELL_SMOKE: report, MCE_SHELL_PROBE: '1', ELECTROBUN_CONSOLE: '1'},
    stdout: 'inherit',
    stderr: 'inherit',
  });
  await Promise.race([again.exited, Bun.sleep(60_000)]);
  console.log('smoke: exit code', again.exitCode, 'report', existsSync(report) ? readFileSync(report, 'utf8') : 'none');
  again.kill();
}

const program = findProgram();
if (!program) throw new Error(`smoke: nothing to start for ${target}`);

const report = join(temp, 'report.json');
console.log(`smoke: starting ${program}`);
const app = Bun.spawn([program], {env: {...process.env, MCE_SHELL_SMOKE: report}, stdout: 'inherit', stderr: 'inherit'});

const deadline = Date.now() + TIMEOUT_MS;
while (!existsSync(report) && Date.now() < deadline) await Bun.sleep(250);
// The app quits by itself after reporting; do not leave it behind if it hangs.
await Promise.race([app.exited, Bun.sleep(5000)]);
app.kill();

if (!existsSync(report)) {
  console.error(`smoke: the app did not report within ${TIMEOUT_MS / 1000} s`);
  if (process.platform === 'win32') await showWindowsOutput();
  process.exit(1);
}
const result = JSON.parse(readFileSync(report, 'utf8')) as {ok: boolean};
console.log('smoke:', result);
process.exit(result.ok ? 0 : 1);
