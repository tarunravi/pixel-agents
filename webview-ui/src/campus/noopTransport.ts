/**
 * The campus is a read-only view fed by /data.json, so there is no pixel-agents server
 * to talk to. vite.campus.config.ts aliases every `transport/index.js` import here.
 */
import type { MessageTransport, TransportState } from '../transport/types.js';

const noop = (): void => {};

export const transport: MessageTransport = {
  send: noop,
  onMessage: () => noop,
  ready: Promise.resolve(),
  get state(): TransportState {
    return 'disconnected' as TransportState;
  },
  onStateChange: () => noop,
  dispose: noop,
};
export type { MessageTransport } from '../transport/types.js';
