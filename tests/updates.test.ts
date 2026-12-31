import {expect, test} from 'bun:test';
import {startUpdates, type UpdaterLike} from '../shell/updates';
import type {UpdateState} from '../src/update-protocol';

type Options = Partial<{channel: string; baseUrl: string; offer: string; checkError: string; ready: boolean}>;

function setup(options: Options = {}) {
  let status: Parameters<UpdaterLike['onStatusChange']>[0] = () => {};
  const calls: string[] = [];
  const updater: UpdaterLike = {
    getLocalInfo: async () => ({version: '1', channel: options.channel ?? 'canary', baseUrl: options.baseUrl ?? 'https://example.test'}),
    checkForUpdate: async () => {
      calls.push('check');
      return {version: options.offer ?? '1', updateAvailable: !!options.offer, error: options.checkError ?? ''};
    },
    downloadUpdate: async () => {
      calls.push('download');
      for (const progress of [10.2, 10.9, 55]) status({status: 'download-progress', details: {progress}});
    },
    applyUpdate: async () => void calls.push('apply'),
    updateInfo: () => ({updateReady: options.ready ?? true, error: ''}),
    onStatusChange: listener => void (status = listener),
  };
  const sent: UpdateState[] = [];
  return {options, calls, sent, phases: () => sent.map(s => s.phase), start: () => startUpdates(updater, s => sent.push(s))};
}
const settle = () => new Promise(r => setTimeout(r, 0));

test('nothing is downloaded or installed until the user asks', async () => {
  const t = setup({offer: '2'});
  const updates = await t.start();
  await settle();
  expect(t.calls).toEqual(['check']);
  expect(t.sent.at(-1)).toEqual({phase: 'available', version: '1', next: '2'});
  await updates.handle('apply'); // not downloaded yet
  expect(t.calls).toEqual(['check']);
  await updates.handle('download');
  expect(t.sent.filter(s => s.progress !== undefined).map(s => s.progress)).toEqual([10, 55]);
  expect(t.sent.at(-1)).toEqual({phase: 'ready', version: '1', next: '2'});
  await updates.handle('check'); // must not throw the finished download away
  expect(t.sent.at(-1)!.phase).toBe('ready');
  await updates.handle('apply');
  expect(t.calls).toEqual(['check', 'download', 'apply']);
  updates.stop();
});

test('a failed check is silent at launch and reported when asked for', async () => {
  const t = setup({checkError: 'offline'});
  const updates = await t.start();
  await settle();
  expect(t.phases()).toEqual(['checking', 'idle']);
  await updates.handle('check');
  expect(t.sent.at(-1)).toMatchObject({phase: 'error', error: 'Could not check for updates: offline'});
  t.options.checkError = '';
  await updates.handle('check');
  expect(t.sent.at(-1)!.phase).toBe('current');
  updates.stop();
});

test('a download that does not complete is an error, not a restart button', async () => {
  const t = setup({offer: '2', ready: false});
  const updates = await t.start();
  await settle();
  await updates.handle('download');
  expect(t.sent.at(-1)!.phase).toBe('error');
  updates.stop();
});

test('dev builds and builds without a release host never look for updates', async () => {
  for (const options of [{channel: 'dev'}, {baseUrl: ''}]) {
    const t = setup({...options, offer: '2'});
    const updates = await t.start();
    await updates.handle('status');
    await updates.handle('check');
    expect(t.calls).toEqual([]);
    expect(t.phases()).toEqual(['off', 'off']);
  }
});
