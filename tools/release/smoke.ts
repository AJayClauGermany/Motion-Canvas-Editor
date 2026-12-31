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
const temp = mkdtempSync(join(tmpdir(), 'mce-smoke-'));

/**
 * On Windows the installer needs the payload that lies next to it in the zip,
 * so unpack the download and run Setup, which starts the app at the end.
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

/**
 * Setup ends on an "Installation complete" window and starts the app once that
 * is closed. Close it the way a click does (`taskkill` without /f asks politely).
 * If it will not close, start the installed app directly.
 */
async function finishSetup(setup: Bun.Subprocess<'ignore', 'inherit', 'pipe'>) {
  let output = '';
  for await (const chunk of setup.stderr.pipeThrough(new TextDecoderStream())) {
    process.stderr.write(chunk);
    output += chunk;
    if (output.includes('Installation completed successfully') || output.includes('Installation failed')) break;
  }
  for (let i = 0; i < 10 && setup.exitCode === null; i++) {
    Bun.spawnSync(['taskkill', '/pid', String(setup.pid)], {stdout: 'inherit', stderr: 'inherit'});
    await Promise.race([setup.exited, Bun.sleep(1000)]);
  }
  if (setup.exitCode !== null) return;
  console.log('smoke: the Setup window did not close; starting the installed app directly');
  setup.kill();
  Bun.spawn([join(process.env.LOCALAPPDATA!, 'dev.motioncanvaseditor.app/canary/app/bin/launcher.exe')], {env, stdout: 'inherit', stderr: 'inherit'});
}

const program = findProgram();
if (!program) throw new Error(`smoke: nothing to start for ${target}`);

const report = join(temp, 'report.json');
console.log(`smoke: starting ${program}`);
const env = {...process.env, MCE_SHELL_SMOKE: report};
const windows = process.platform === 'win32';
const app = Bun.spawn([program], {env, stdin: 'ignore', stdout: 'inherit', stderr: windows ? 'pipe' : 'inherit'});
if (windows) await finishSetup(app as Bun.Subprocess<'ignore', 'inherit', 'pipe'>);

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
