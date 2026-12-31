// App updates: asks the release host (GitHub, see docs/releases.md) for a newer
// build, and downloads and installs it when the user says so. Electrobun's
// Updater does the work; this module turns it into the states the page shows.
// It takes the Updater as an argument so that tests can run without Electrobun.
import type {UpdateRequest, UpdateState} from '../src/update-protocol';

/** The part of Electrobun's `Updater` used here. */
export interface UpdaterLike {
  getLocalInfo(): Promise<{version: string; channel: string; baseUrl: string}>;
  checkForUpdate(): Promise<{version: string; updateAvailable: boolean; error: string}>;
  downloadUpdate(): Promise<void>;
  applyUpdate(): Promise<void>;
  updateInfo(): {updateReady: boolean; error: string};
  onStatusChange(listener: (entry: {status: string; details?: {progress?: number}}) => void): void;
}

const RECHECK_MS = 4 * 60 * 60 * 1000;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function startUpdates(updater: UpdaterLike, send: (state: UpdateState) => void, log: (text: string) => void = () => {}) {
  const local = await updater.getLocalInfo();
  let state: UpdateState = {phase: 'off', version: local.version};
  const set = (next: Omit<UpdateState, 'version'>) => {
    state = {version: local.version, ...next};
    send(state);
  };
  if (local.channel === 'dev' || !local.baseUrl) {
    return {handle: (_action: UpdateRequest['action']) => send(state), stop() {}};
  }
  state = {phase: 'idle', version: local.version};

  updater.onStatusChange(entry => {
    if (entry.status !== 'download-progress' || state.phase !== 'downloading') return;
    const progress = entry.details?.progress;
    if (progress !== undefined && Math.floor(progress) !== state.progress) {
      set({phase: 'downloading', next: state.next, progress: Math.floor(progress)});
    }
  });

  const busy = () => ['checking', 'downloading', 'ready', 'applying'].includes(state.phase);

  /** `quiet`: nobody asked, so being offline is not worth a message. */
  const check = async (quiet: boolean) => {
    if (busy()) return;
    const before = state;
    set({phase: 'checking'});
    try {
      const info = await updater.checkForUpdate();
      if (info.error) throw new Error(info.error);
      set(info.updateAvailable ? {phase: 'available', next: info.version} : {phase: 'current'});
    } catch (e) {
      log(`update check failed: ${message(e)}`);
      if (quiet) set(before);
      else set({phase: 'error', error: `Could not check for updates: ${message(e)}`});
    }
  };

  const download = async () => {
    if (state.phase !== 'available') return;
    const {next} = state;
    set({phase: 'downloading', next});
    try {
      await updater.downloadUpdate();
      const info = updater.updateInfo();
      if (!info.updateReady) throw new Error(info.error || 'the download did not complete');
      set({phase: 'ready', next});
    } catch (e) {
      log(`update download failed: ${message(e)}`);
      set({phase: 'error', error: `Could not download the update: ${message(e)}`});
    }
  };

  const apply = async () => {
    if (state.phase !== 'ready') return;
    const {next} = state;
    set({phase: 'applying', next});
    try {
      // Quits the app and starts the new version. Coming back means it did not.
      await updater.applyUpdate();
      const {error} = updater.updateInfo();
      if (error) throw new Error(error);
    } catch (e) {
      log(`update install failed: ${message(e)}`);
      set({phase: 'error', error: `Could not install the update: ${message(e)}`});
    }
  };

  const timer = setInterval(() => void check(true), RECHECK_MS);
  void check(true);

  return {
    handle(action: UpdateRequest['action']) {
      if (action === 'check') return check(false);
      if (action === 'download') return download();
      if (action === 'apply') return apply();
      send(state);
    },
    stop: () => clearInterval(timer),
  };
}
