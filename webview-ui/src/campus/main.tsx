import './campus.css';

import { createRoot } from 'react-dom/client';

import { loadCampusAssets } from './assets.js';
import { CampusApp } from './CampusApp.js';

const root = createRoot(document.getElementById('root')!);
root.render(<div className="boot">Loading the campus…</div>);
loadCampusAssets()
  .catch((e) => console.error('[campus] asset load failed', e))
  .finally(() => root.render(<CampusApp />));
