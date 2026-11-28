/**
 * Load the pixel-agents art the same way the standalone browser build does
 * (browserMock: asset index + PNG decode in the browser), then hand it to the
 * office's sprite stores directly instead of through the extension message hook.
 */
import { dispatchMockMessages, initBrowserMock } from '../browserMock.js';
import { handleCastMessage } from '../characters/castMessages.js';
import { castStore } from '../characters/castStore.js';
import { startOfficeSync } from '../characters/officeSprites.js';
import { setFloorSprites } from '../office/floorTiles.js';
import { buildDynamicCatalog } from '../office/layout/furnitureCatalog.js';
import { setCarpetSprites } from '../office/sprites/carpetTiles.js';
import type { SpriteData } from '../office/types.js';
import { setWallSprites } from '../office/wallTiles.js';

let loading: Promise<void> | null = null;

export function loadCampusAssets(): Promise<void> {
  loading ??= (async () => {
    await initBrowserMock();
    const onMessage = (e: MessageEvent) => {
      const msg = e.data as { type?: string; [k: string]: unknown };
      if (!msg || typeof msg.type !== 'string') return;
      if (handleCastMessage(msg, { setAgentLook: () => {} })) return;
      if (msg.type === 'floorTilesLoaded') setFloorSprites(msg.sprites as SpriteData[]);
      else if (msg.type === 'wallTilesLoaded') setWallSprites(msg.sets as SpriteData[][]);
      else if (msg.type === 'carpetTilesLoaded') setCarpetSprites(msg.sets as SpriteData[][]);
      else if (msg.type === 'furnitureAssetsLoaded') {
        buildDynamicCatalog({
          catalog: msg.catalog as Parameters<typeof buildDynamicCatalog>[0]['catalog'],
          sprites: msg.sprites as Record<string, SpriteData>,
        });
      }
    };
    window.addEventListener('message', onMessage);
    startOfficeSync(castStore);
    dispatchMockMessages();
    // window.postMessage-style events dispatch synchronously; give the loop a tick.
    await new Promise((r) => setTimeout(r, 0));
    window.removeEventListener('message', onMessage);
  })();
  return loading;
}
