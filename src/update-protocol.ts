// Messages between the desktop shell (shell/updates.ts) and the page
// (src/editor/updates.ts) about app updates. The page sends an
// `UpdateRequest` through `__electrobunSendToHost`; the shell answers by
// dispatching a `mce:update` CustomEvent on the page's window.

export const UPDATE_MESSAGE = 'mce:update';

export interface UpdateRequest {
  type: typeof UPDATE_MESSAGE;
  /** `status` asks for the current state, which every freshly loaded page needs. */
  action: 'status' | 'check' | 'download' | 'apply';
}

export interface UpdateState {
  /** `off`: this build has nowhere to update from (dev and local builds). */
  phase: 'off' | 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'applying' | 'error';
  /** The version that is running. */
  version: string;
  /** The version on offer, from `available` on. */
  next?: string;
  /** Download progress, 0 to 100, when the server says how large the file is. */
  progress?: number;
  error?: string;
}
