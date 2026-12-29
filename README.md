# Hotel Rate Comparator using Temporal Workflows

A full-stack TypeScript demo that searches two mock hotel suppliers concurrently and returns the cheapest available nightly rate. The frontend is React (Vite), the API is Express, and the search runs as a durable Temporal workflow.

## Requirements

- Node.js 22 or newer (Node 22 LTS recommended) and npm
- [Temporal CLI](https://docs.temporal.io/cli) installed and on your PATH
- Internet access for the first dependency installation and the first workflow test (which downloads a local Temporal test binary).

## Quick start

Clone the submitted repository, open its root directory, then install the pinned dependencies:

```bash
npm ci
```

Optional: copy `.env.example` to `.env` to change default configuration (`cp .env.example .env` on Linux/macOS, `Copy-Item .env.example .env` in PowerShell). Default values work without this file.

**Terminal 1 — Temporal server**

```bash
npm run temporal
```

The development server listens at `localhost:7233`; the Temporal UI is at <http://localhost:8233>.

**Terminal 2 — app (API, Worker, and frontend)**

```bash
npm run dev
```

Open <http://localhost:5173>. Enter a city, check-in date, and check-out date. Click **Compare hotel rates**. Expand **Test supplier behavior** to simulate any scenario. Select **Both suppliers slow**, start a search, and click **Cancel search** to demonstrate cancellation.

To run each process in its own terminal instead:

```bash
npm run dev:backend   # Express on :3001
npm run dev:worker    # Temporal activity/workflow worker
npm run dev:frontend  # Vite frontend on :5173
```

If changing PORT, update SUPPLIER_BASE_URL and set API_TARGET in the frontend process environment. The default Vite dev proxy routes /api to :3001.

## Architecture

```mermaid
flowchart TD
    U[React + TypeScript] -->|POST /api/search-hotels| API[Express API / Temporal Client]
    API -->|Start searchHotels| T[Temporal Service]
    T --> W[Temporal Worker]
    W --> A[fetchSupplier A Activity]
    W --> B[fetchSupplier B Activity]
    A -->|HTTP GET| SA[/supplierA/hotels/]
    B -->|HTTP GET| SB[/supplierB/hotels/]
    A --> C[Deterministic cheapest rate]
    B --> C
    C -->|Workflow result| API
    API --> U
    U -. Abort request .-> API
    API -. Cancel workflow .-> T
```

### Reliability decisions

- **Parallelism:** Both activities start concurrently via Promise.all, not sequentially. Failures are handled per supplier.
- **Deadline:** Each activity has an independent five-second Temporal cancellation scope, encompassing queueing and retries. On timeout it requests cancellation and the workflow immediately uses any other successful offers. Hard Temporal timeout bounds are configured as additional safeguards.
- **Retries:** Maximum three attempts, initial backoff 250 ms, coefficient 2, maximum interval 1 s. HTTP server errors, 429 and network errors are retryable; malformed payloads and other client errors are non-retryable. The five-second overall supplier deadline always takes precedence.
- **Cancellation:** The frontend aborts the HTTP request, the Vite proxy closes the upstream request, and Express requests Temporal workflow cancellation on premature response close. The worker heartbeats every 250 ms (throttle capped at 500 ms); cancellation reaches the HTTP fetch through the activity context's AbortSignal. The mock server also aborts pending delays when the connection closes. TRY_CANCEL permits the workflow to return without waiting for activity acknowledgement. Cleanup may finish shortly afterward.
- **Determinism:** Sort by price, then supplier A before B, then hotel ID. No network calls in workflow code; all I/O is in activities.
- **Errors:** Both suppliers returning empty produces NO_HOTELS. When every usable rate is absent and at least one supplier failed or timed out, return SUPPLIERS_UNAVAILABLE (inventory is unknown). A successful nonempty supplier is sufficient for a result.
- **HTTP guard:** The API sends 504 after 15 seconds and asks Temporal to cancel; workflow execution is capped at 20 seconds.

## API

### POST /api/search-hotels

```bash
curl -X POST http://localhost:3001/api/search-hotels \
  -H "Content-Type: application/json" \
  -d '{"city":"Delhi","checkIn":"2027-01-10","checkOut":"2027-01-12","scenario":"b-cheaper"}'
```

Example response (workflow ID varies):

```json
{
  "best": {
    "hotelId": "central",
    "name": "Delhi Central Hotel",
    "price": 3900,
    "supplier": "B"
  },
  "outcomes": [
    {"supplier":"A","status":"ok","hotels":[{"hotelId":"central","name":"Delhi Central Hotel","price":5100},{"hotelId":"garden","name":"Delhi Garden Suites","price":6900}]},
    {"supplier":"B","status":"ok","hotels":[{"hotelId":"central","name":"Delhi Central Hotel","price":3900},{"hotelId":"garden","name":"Delhi Garden Suites","price":5700}]}
  ],
  "workflowId": "hotel-search-<uuid>"
}
```

| HTTP status | Meaning |
|---|---|
| 200 | Best offer and supplier outcomes |
| 400 | Invalid city, dates, scenario, or JSON |
| 404 | No hotels found |
| 409 | Workflow cancelled (if connection is still open) |
| 413 | Request exceeds size limit |
| 503 | No usable rates due to supplier failure or service unavailable |
| 504 | HTTP search deadline exceeded |

A client may cancel an in-flight search by aborting its HTTP request. A client which disconnected does not receive a response.

### Mock endpoints

- GET /supplierA/hotels
- GET /supplierB/hotels

Both accept query parameters city, checkIn, checkOut, scenario (optional), and attempt (set by Temporal activity). They return arrays of hotelId, name, and price. For example:

```bash
curl "http://localhost:3001/supplierA/hotels?city=Delhi&checkIn=2027-01-10&checkOut=2027-01-12&scenario=a-retries&attempt=1"
```

The deterministic mock outcomes make tests reproducible:

| Scenario | Result |
|---|---|
| normal / a-cheaper | A wins |
| b-cheaper | B wins |
| tie | A wins deterministically |
| a-fails | B wins after A fails its retries |
| both-fail | 503 |
| a-empty | B wins |
| both-empty | 404, No hotels found |
| a-slow | A takes 12 s, cancellation requested at 5 s, B wins |
| a-retries | A returns 503 on attempts 1 and 2, succeeds on attempt 3 |
| both-slow | Both take 12 s; cancel mid-search or receive a 503 after the deadlines |

## Tests and build

```bash
npm run typecheck
npm run build
npm run test:unit
npm run test:workflow
npm test
```

Unit tests cover deterministic comparison, validation, mock behavior, Express status mapping, and connection cancellation. Workflow tests use the real Temporal TypeScript SDK, a local Temporal test server, real worker and actual mock supplier HTTP endpoints. They cover all ten requested scenarios, retry attempt history, deadline cancellation history, and end-to-end API success. No manually started server is needed for tests.

The first workflow test downloads the Temporal CLI to a temporary cache. If downloads are unavailable, install the CLI separately and set TEMPORAL_TEST_SERVER_PATH to its absolute executable path.

GitHub Actions runs the build and all tests on pushes and pull requests.

Verified locally: TypeScript type check and frontend production build; 29 passing automated tests (12 unit, 6 API, 11 workflow); and a live development smoke test through the Vite proxy confirming successful search and a cancelled Temporal execution after client disconnect.

## Project structure

```text
backend/src/
  activities.ts        Supplier HTTP calls and cancellation
  app.ts               Express API and disconnect handling
  compare.ts           Pure, deterministic price selection
  config.ts            Environment configuration
  server.ts            Temporal client and HTTP server
  suppliers.ts         Mock API endpoints
  worker.ts            Temporal worker
  workflows.ts         Workflow and reliability policy
frontend/
  src/main.tsx         Search form, loading, cancellation, results
  src/style.css        Responsive styling
  vite.config.ts       Dev server and cancellation-aware proxy
shared/
  types.ts             Shared request and response types
  validation.ts        Runtime input and API payload validation
tests/
  unit.test.ts         Comparison, validation, mock behavior
  api.test.ts          API and disconnect tests
  workflow.test.ts     Real Temporal integration scenarios
```

## Assumptions and known limitations

- All prices are simulated integer INR nightly rates, for the same room/occupancy basis; taxes, currency conversion, fees and total stay cost are not modeled.
- The supplier's sample city is interpolated into mock hotel names; dates are validated but do not change simulated inventory or rate. Past dates are accepted for test reproducibility.
- The app returns the cheapest offer across all returned hotels, not a comparison for a particular preselected property.
- The demo controls are not real booking services; demo behavior selection intentionally exposes mock failure modes.
- This is a local-development assessment, not a production service. No authentication, authorization, rate limiting, persistent application database, or real supplier credentials. A production deployment would need HTTPS, monitoring, input/security hardening and a reverse proxy configured to propagate client aborts.
- The five-second deadline bounds workflow waiting, not a hard real-time guarantee: scheduling and heartbeat latency may affect wall-clock observation, and an external supplier may not honor cancellation.
- A dropped API process cannot always send a cancellation request; the workflow execution timeout still bounds that execution.
- The frontend production build is generated in frontend/dist. For production hosting, serve these assets and forward /api to Express on the same origin. The supplied combined dev script is the supported demo path.

## References

- [Temporal TypeScript cancellation scopes](https://docs.temporal.io/develop/typescript/workflows/cancellation-scopes)
- [Temporal TypeScript workflow cancellation](https://docs.temporal.io/develop/typescript/workflows/cancellation)
- [Temporal TypeScript testing suite](https://docs.temporal.io/develop/typescript/best-practices/testing-suite)
