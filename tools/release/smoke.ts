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

/** Temporary: find out which way of starting the Windows app works. */
async function compareWindowsStarts(setup: string) {
  const installed = join(process.env.LOCALAPPDATA ?? '', 'dev.motioncanvaseditor.app', 'canary', 'app', 'bin', 'launcher.exe');
  const quote = (path: string) => `'${path.replaceAll("'", "''")}'`;
  const ways: [string, string[]][] = [
    ['setup from bun', [setup]],
    ['installed app from bun, no output', [installed]],
    ['setup from powershell', ['powershell', '-NoProfile', '-Command', `Start-Process -FilePath ${quote(setup)}`]],
    ['installed app from powershell', ['powershell', '-NoProfile', '-Command', `Start-Process -FilePath ${quote(installed)}`]],
  ];
  for (const [name, command] of ways) {
    const out = join(temp, `${name.replace(/\W+/g, '-')}.json`);
    const started = Date.now();
    const seen = new Set<string>();
    const child = Bun.spawn(command, {env: {...process.env, MCE_SHELL_SMOKE: out}, stdout: 'ignore', stderr: 'ignore'});
    while (!existsSync(out) && Date.now() - started < 35_000) {
      const list = Bun.spawnSync(['tasklist', '/fo', 'csv', '/nh']).stdout.toString();
      for (const line of list.split('\n')) {
        const [image, pid] = line.split('","').map(part => part.replaceAll('"', ''));
        if (!/^(launcher|bun|msedgewebview2|Motion Canvas)/i.test(image ?? '') || seen.has(pid!)) continue;
        seen.add(pid!);
        console.log(`  +${Date.now() - started} ms ${image} ${pid}`);
      }
      await Bun.sleep(150);
    }
    console.log(`WAY ${name}: ${existsSync(out) ? `reported after ${Date.now() - started} ms` : 'no report'}, exit ${child.exitCode}`);
    await Bun.sleep(3000);
  }
}

const program = findProgram();
if (!program) throw new Error(`smoke: nothing to start for ${target}`);

if (process.platform === 'win32') {
  await compareWindowsStarts(program);
  process.exit(1);
}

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
  process.exit(1);
}
const result = JSON.parse(readFileSync(report, 'utf8')) as {ok: boolean};
console.log('smoke:', result);
process.exit(result.ok ? 0 : 1);
