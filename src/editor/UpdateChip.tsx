import {createMemo, onSettled, Show} from 'solid-js';
import type {UpdateRequest, UpdateState} from '../update-protocol';
import {createUpdates} from './updates';

interface View {
  label: string;
  title: string;
  /** What a click asks the shell to do; without one the chip only informs. */
  action?: Exclude<UpdateRequest['action'], 'status'>;
}

function describe(s: UpdateState): View {
  switch (s.phase) {
    case 'checking':
      return {label: 'Checking…', title: 'Looking for a newer version'};
    case 'current':
      return {label: 'Up to date', title: `Version ${s.version} is the latest. Click to check again.`, action: 'check'};
    case 'available':
      return {label: 'Update available', title: `Version ${s.next} is out (you have ${s.version}). Click to download it; you choose when to restart.`, action: 'download'};
    case 'downloading':
      return {label: s.progress === undefined ? 'Downloading…' : `Downloading ${s.progress}%`, title: `Downloading version ${s.next}. You can keep working.`};
    case 'ready':
      return {label: 'Restart to update', title: `Version ${s.next} is ready. Click to restart into it; your scenes are kept.`, action: 'apply'};
    case 'applying':
      return {label: 'Restarting…', title: `Installing version ${s.next}`};
    case 'error':
      return {label: 'Update failed', title: `${s.error} Click to try again.`, action: 'check'};
    default:
      return {label: `v${s.version}`, title: 'Check for updates', action: 'check'};
  }
}

/** Desktop app only: the running version, and the way to a newer one. */
export function UpdateChip() {
  const updates = createUpdates();
  const view = createMemo(() => describe(updates.state()));
  onSettled(() => updates.connect());
  const click = () => {
    const action = view().action;
    if (action) updates.post(action);
  };
  return (
    <Show when={updates.state().phase !== 'off'}>
      <button class={['update-chip', updates.state().phase]} onClick={click} disabled={!view().action} title={view().title}>
        {view().label}
      </button>
    </Show>
  );
}
