# Matchday

A sports betting demo with a **Python (FastAPI) backend** and a **React Native (Expo) app** for iOS, Android and the web.
Players browse football, basketball and tennis matches, build singles and accumulators on a bet slip, and follow their
bets, wallet and the leaderboard. Bets settle automatically when results come in.

**Play credits only.** No real money, payments or gambling. This is a portfolio project.

**Live web demo:** https://mmariagevorgyann.github.io/matchday/ (click *Use the demo account*)

[![CI](https://github.com/mmariagevorgyann/matchday/actions/workflows/ci.yml/badge.svg)](https://github.com/mmariagevorgyann/matchday/actions/workflows/ci.yml)

| Matches | Bet slip | My bets | Leaderboard |
|---|---|---|---|
| ![Matches](docs/matches.png) | ![Bet slip](docs/slip.png) | ![My bets](docs/bets.png) | ![Leaderboard](docs/leaderboard.png) |

## What it does

- **Matches**: upcoming, live and finished matches, filtered by sport and grouped by day. Odds for home / draw / away (no draw in basketball or tennis).
- **Bet slip**: tap odds to add picks; one pick per match; up to 10 legs. Shows total odds and potential return as you type a stake.
- **Odds changes are never silent**: if the odds moved since the player saw them, the server refuses the bet (409) and the app shows old vs new odds for the player to accept.
- **Betting closes at kick-off**: live matches show *In play* and can't be bet on.
- **Settlement**: when a result is entered, every open bet on that match is re-checked. An accumulator waits for all its matches, loses on any losing leg, and a cancelled match counts as 1.00 (a bet with every leg cancelled is refunded).
- **Wallet**: 1,000 welcome credits, a full ledger of stakes, winnings and refunds, and a free 100-credit top-up once a day when the balance is under 10.
- **Leaderboard**: profit from settled bets.
- **Admin API**: create matches, change odds, enter results, cancel matches.

## How it's built

```
matchday/
├── api/      FastAPI + SQLAlchemy 2 + SQLite, JWT auth, pytest (40 tests)
├── app/      Expo SDK 58, React Native 0.88, Expo Router, TanStack Query, TypeScript, Vitest (34 tests)
└── shared/   odds-cases.json: the same maths test cases run by both test suites
```

**Money and odds are integers.** Credits are stored as cents and odds as hundredths (`1.85` → `185`), so no float rounding
ever reaches a balance. Accumulator odds are rounded half-up to 2 decimals; returns are rounded down to the cent.
The app has a TypeScript copy of these rules for the live "potential return" on the slip, and both the Python and
TypeScript tests run the same cases from `shared/odds-cases.json`, so the app always shows what the server will pay.

**No double spending.** The stake is taken with a single conditional `UPDATE ... WHERE balance >= stake`, so two quick taps
can't overspend, and every balance change writes a ledger row (the seed test checks each balance equals its ledger sum).

**One error shape.** Every failure returns `{ "error": "...", "code": "...", "details": ... }` with a matching HTTP status
(401, 403, 404, 409 for closed matches and changed odds, 422 for validation, 429 for top-up cooldown). The app turns
field errors into messages under the right input.

**The web demo needs no server.** Without `EXPO_PUBLIC_API_URL`, the app uses an in-browser version of the API
(`app/src/api/demo.ts`) that follows the same rules, stores data in `localStorage`, and finishes matches 2 hours after
kick-off so bets settle on their own. Set the variable and the same screens talk to the FastAPI server.

## API

Interactive docs at `/docs` when the server is running.

| Method | Path | |
|---|---|---|
| POST | `/auth/register`, `/auth/login` | Returns a JWT and the user |
| GET | `/me` | Current user and balance |
| GET | `/sports` | Sports with upcoming match counts |
| GET | `/events?when=upcoming\|live\|results&sport=` | Matches with odds, scores and results |
| POST | `/bets` | Place a single or accumulator `{ stake_cents, selections: [{ event_id, pick, odds }] }` |
| GET | `/bets?status=all\|open\|settled&page=` | The player's bets, paginated |
| GET | `/wallet/transactions` | Ledger, paginated |
| POST | `/wallet/top-up` | Daily top-up when the balance is low |
| GET | `/leaderboard` | Top players by profit |
| POST / PATCH | `/admin/events`, `/admin/events/{id}/odds`, `/settle`, `/cancel` | Admin only |

## Run it

**API** (Python 3.12+)

```bash
cd api
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:create_app --factory --reload     # http://localhost:8000/docs
pytest
```

Or with Docker: `docker build -t matchday-api api && docker run -p 8000:8000 matchday-api`.

Demo logins (seeded on first start): `fan@matchday.dev` / `demo1234` (player) and `admin@matchday.dev` / `demo1234` (admin).
Settings come from environment variables: `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGINS`, `SEED_DEMO`.

**App** (Node 20+)

```bash
cd app
npm install
npm run web                                         # demo mode in the browser
EXPO_PUBLIC_API_URL=http://localhost:8000 npm run web   # against the API
npm run ios / npm run android                       # Expo Go or a simulator
npm run typecheck && npm test
```

## CI

GitHub Actions lints and tests the API (ruff, pytest), type-checks and tests the app (tsc, Vitest), exports the web build
and deploys it to GitHub Pages on every push to `main`.

## License

MIT
