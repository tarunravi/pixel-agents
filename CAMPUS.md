# Bot Campus (fork notes)

This fork (`tarunravi/pixel-agents`, branch `campus`) adds a read-only web build of the
pixel-agents office that shows Tarun's Grok bots and T3 Code threads instead of live
Claude Code sessions. It is served at bots.tarunravi.com by the `tarun-bot-campus`
Cloudflare Worker from the `tarunravi/bot-campus` repo, which also owns the data
pipeline (`/data.json`, `PUT /api/snapshot`).

- Entry: `webview-ui/campus.html` → `webview-ui/src/campus/`
- Build: `cd webview-ui && npm run build:campus` → `dist/campus/` (static; `index.html` at `/`)
- No server: `vite.campus.config.ts` aliases `transport/index.js` to a no-op transport, so
  nothing opens a WebSocket. Data comes from `GET /data.json` (falls back to `/sample-data.json`).
- Layout: generated per screen from the snapshot (`src/campus/layout.ts`): one walled room
  per Grok bot room (warm floor) and per T3 machine (teal floor), one desk + PC + bench per
  character (6 drawn per room). Tall screens stack GROK BOTS over T3 CODE; wide ones put them
  side by side.
- States: Grok `active` / T3 `running` type at the desk (PC on); `idle` wanders its own room
  (`OfficeState.wanderAreas`, the one engine change); `away` / `settled` rest in the chair;
  T3 `error` shows the permission bubble.
- Zoom: only the office grid zooms (pinch, ctrl/⌘+wheel, ctrl/⌘ +/−/0, buttons). Page zoom is
  off (viewport meta, `touch-action`, gesture/wheel/key handlers in `src/campus/pageZoom.ts`).
- Routines: a room label shows a clock + routine count (grey when all are paused). The list row,
  bot details, room details and the Now tab (Scheduled next) show each routine's name, schedule,
  Active/Paused and next run, only from allowlisted snapshot fields.
- Helpers: `bot.activeSubagents` (0–12) draws that many extra typing characters, named
  "<bot> helper [n]", in the bot's room (9 characters drawn per room at most).

## Credits

- pixel-agents by Pablo De Lucca, MIT License (see `LICENSE`, shipped as `/LICENSE.txt`).
- Character art based on JIK-A-4's Metro City pack, as credited in the upstream README.
- FS Pixel Sans font bundled with pixel-agents (subset to Latin for the campus build).
