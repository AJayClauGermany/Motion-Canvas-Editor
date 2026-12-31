import {createSignal} from 'solid-js';
import {UPDATE_MESSAGE, type UpdateRequest, type UpdateState} from '../update-protocol';

/** The page's side of app updates. Stays `off` outside the desktop app. */
export function createUpdates() {
  const [state, setState] = createSignal<UpdateState>({phase: 'off', version: ''});
  const post = (action: UpdateRequest['action']) => {
    try {
      (window as any).__electrobunSendToHost?.({type: UPDATE_MESSAGE, action} satisfies UpdateRequest);
    } catch {
      // Not in the desktop shell after all.
    }
  };
  return {
    state,
    /** Listens for the shell and asks where things stand; returns the cleanup. */
    connect() {
      const onUpdate = (e: Event) => setState((e as CustomEvent<UpdateState>).detail);
      window.addEventListener(UPDATE_MESSAGE, onUpdate);
      post('status');
      return () => window.removeEventListener(UPDATE_MESSAGE, onUpdate);
    },
    post,
  };
}
