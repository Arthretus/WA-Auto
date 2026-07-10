# WA-Auto — WhatsApp Placement Drive Tracker

Automatically reads your college **placement WhatsApp group**, detects messages
about company placement drives, and surfaces every drive in a clean web
dashboard — company, role, CTC/stipend, work location, eligibility, CGPA cutoff,
batch, and **application deadline** (with "X days left" countdowns).

No more scrolling through hundreds of group messages to find which companies are
coming.

---

## How it works

```
WhatsApp group ──► whatsapp-web.js ──► rule-based parser ──► SQLite ──► React dashboard
   (your phone)      (QR-linked)        (extracts fields)     (local)     (browser)
```

1. **Ingest** — you link the app to WhatsApp once by scanning a QR code (WhatsApp
   Web protocol). The backend reads new messages from your chosen group in real
   time and back-fills recent history.
2. **Parse** — each message is run through a rule-based extractor
   (`server/src/parser.js`) that pulls out company, role, stipend/CTC, location,
   work mode, deadline, CGPA, batch, eligibility, and any apply link.
3. **View** — a React dashboard shows every detected drive as a card, with
   search, filtering by work mode, sorting by deadline, and inline correction of
   any mis-parsed field.

Everything runs **locally on your machine**. Your WhatsApp session and messages
never leave your computer.

---

## Prerequisites

- **Node.js 22.5+** (uses the built-in `node:sqlite` — no native DB compilation).
  Developed on Node 24.
- A phone with WhatsApp and access to the placement group.
- On first run, `whatsapp-web.js` downloads a headless Chromium (~150 MB).

## Setup

```bash
# from the repo root
npm run install:all      # installs root, server, and client dependencies

# optional: configure the backend
cp .env.example server/.env
# edit server/.env if you want to hard-pin a group name or the backfill size
```

## Run (development)

```bash
npm run dev
```

This starts:
- **API + WhatsApp client** on http://localhost:3001
- **React dashboard** on http://localhost:5173  ← open this

Open the dashboard, and in the connection panel:
1. **Scan the QR code** with WhatsApp → *Linked devices → Link a device*.
2. Once connected, **pick your placement group** from the dropdown.
3. Drives start appearing as cards. New messages are picked up automatically.

## Run (production-style, single server)

```bash
npm run build     # builds the React app into client/dist
npm start         # server serves the API + the built dashboard on :3001
```

Then open http://localhost:3001.

---

## Configuration (`server/.env`)

| Variable         | Default | Description                                                        |
| ---------------- | ------- | ------------------------------------------------------------------ |
| `PORT`           | `3001`  | Backend / production web-app port.                                 |
| `GROUP_NAME`     | *(empty)* | Optional: hard-pin ingestion to a group by exact name. Usually leave blank and pick the group in the UI. |
| `BACKFILL_LIMIT` | `200`   | How many past messages to scan when a group is first connected.    |

---

## Tuning the parser

Placement messages are free-form, so the rule-based parser
(`server/src/parser.js`) is heuristic. If some drives are mis-parsed:

- **Fix individual drives** in the UI — open a card → **Correct details** →
  edit → **Save**. Edited drives are protected from being overwritten.
- **Improve the rules** in `parser.js`, then hit **↻ Re-scan** in the UI (or
  `POST /api/reprocess`) to re-run extraction over all stored messages.

The parser only flags a message as a drive when it matches multiple placement
keywords (`hiring`, `stipend`, `CTC`, `eligibility`, `deadline`, …), which keeps
casual group chatter out of the dashboard.

---

## API reference

| Method | Endpoint                  | Purpose                                  |
| ------ | ------------------------- | ---------------------------------------- |
| GET    | `/api/status`            | Connection state + drive/message counts. |
| GET    | `/api/qr`                | Current login QR (as a data URL).        |
| GET    | `/api/groups`            | List your WhatsApp groups.               |
| POST   | `/api/group`             | Set the target group `{ id, name }`.     |
| POST   | `/api/logout`            | Unlink WhatsApp.                         |
| POST   | `/api/reprocess`         | Re-run the parser over stored messages.  |
| GET    | `/api/drives`            | List drives (`search`, `mode`, `sort`).  |
| GET    | `/api/drives/:id`        | One drive.                               |
| PATCH  | `/api/drives/:id`        | Correct fields on a drive.               |
| POST   | `/api/drives/:id/dismiss`| Hide a drive.                            |

---

## Project structure

```
WA-Auto/
├── server/                 # Node + Express backend
│   └── src/
│       ├── index.js        # Express app + static hosting
│       ├── whatsapp.js     # whatsapp-web.js client & ingestion
│       ├── parser.js       # rule-based drive extraction
│       ├── db.js           # node:sqlite storage layer
│       ├── routes.js       # REST API
│       └── config.js       # env config
├── client/                 # React (Vite) dashboard
│   └── src/
│       ├── App.jsx
│       ├── api.js
│       └── components/     # ConnectionPanel, Filters, DriveCard, DriveDetail
└── package.json            # root scripts (dev/build/start)
```

---

## Notes & caveats

- **Unofficial WhatsApp automation.** `whatsapp-web.js` drives WhatsApp Web and
  is not an official WhatsApp API. Use it on your own account, for your own
  group. Heavy or abusive use can risk your number — this tool only reads.
- **Parsing is best-effort.** Expect to correct a few fields for unusually
  formatted posts; the UI makes that quick.
- **Local & private.** No cloud, no external services — the SQLite DB and
  WhatsApp session live under `server/data/` (gitignored).

## License

MIT
