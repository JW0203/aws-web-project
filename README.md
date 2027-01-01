# PO Tracker

A web application for tracking aerospace procurement purchase orders, built with React, AWS Lambda, DynamoDB, and API Gateway.

---

## Quick Start (Local)

On macOS, use Python 3.9+, Node.js 22+, and DynamoDB Local with a POTracker
table on 127.0.0.1:8000. No cloud profile is required. For a fresh checkout,
run `npm ci --prefix backend` and `npm ci --prefix frontend` once.
With Docker Desktop open, the launcher starts an existing stopped
`dynamodb-local` container when port 8000 is free.
For a new database only, run these commands with Docker Desktop and AWS CLI installed:

```bash
docker run -d -p 127.0.0.1:8000:8000 --name dynamodb-local amazon/dynamodb-local
# Once DynamoDB Local is ready:
AWS_ACCESS_KEY_ID=local AWS_SECRET_ACCESS_KEY=local DYNAMODB_ENDPOINT=http://127.0.0.1:8000 bash scripts/create-local-table.sh
```

Start both application servers from the project root:

```bash
bash scripts/start-local.sh
```

Open http://127.0.0.1:5173/ after the API and table check succeeds.
The supervisor builds the backend, starts Node on 3001 and Vite on 5173,
and writes logs to .runtime/. Occupied ports are never taken over. Stop any
previous supervisor through its original launcher before switching.
DynamoDB remains running when the managed servers stop.

```bash
python3 scripts/po-local.py status
python3 scripts/po-local.py restart
bash scripts/stop-local.sh
```

For alternate ports append `--test` to each command (13001 and 15173).
These ports share the local table. Use synthetic data only.

## Continuous integration

PO Tracker CI runs on pull requests targeting main and on pushes to main.
Each update to an open PR replaces any unfinished run for that PR.
The job uses Ubuntu, Node.js 22 and Python 3. It requires no AWS credentials,
running servers or database. It does not deploy resources.

To reproduce the checks from the repository root in a clean checkout:

```sh
npm ci --prefix backend --no-audit --no-fund
npm test --prefix backend
npm ci --prefix frontend --no-audit --no-fund
node --experimental-strip-types --test frontend/test/*.test.mjs
npm run build --prefix frontend
python3 -B scripts/test_supervisor.py
```

---

## Environment Variables

### Frontend (`.env.local` — not committed)

| Variable | Description | Default |
|---|---|---|
| `VITE_API_BASE_URL` | Backend API base URL | `http://localhost:3001` |


### Backend (Lambda environment variables)

| Variable | Description |
|---|---|
| `TABLE_NAME` | DynamoDB table name (default: `POTracker`) |
| `API_KEY` | Server-only secret for trusted callers. Never put this in Vite. |
| `DYNAMODB_ENDPOINT` | Override DynamoDB endpoint (local dev only) |
| `AWS_REGION` | AWS region (default: `us-east-2`) |

---

## AWS Deployment

```bash
bash infra/deploy.sh
```

This script provisions:
- DynamoDB table with one status GSI
- Lambda function (Node.js 22.x)
- API Gateway HTTP API
- IAM role with least-privilege DynamoDB permissions

The deployment script provisions the backend only. Code updates preserve
existing Lambda variables. Rotate any previously exposed key before using
a cloud deployment. Missing keys disable PO access. Browser authentication
is not configured yet. Do not publish the local UI as a cloud client.

---

## Project Structure

```
frontend/        React + TypeScript + Vite SPA
backend/         AWS Lambda (Node.js, TypeScript)
  src/
    handlers/    Route handlers (po.ts, lines.ts)
    lib/         Shared utilities (dynamo, response)
    index.ts     Lambda entry point + route dispatcher
    types.ts     DynamoDB record types
infra/
  deploy.sh      AWS provisioning script
scripts/
  po-local.py    Local application supervisor
  seed.ts        Synthetic test data (10 POs)
  create-local-table.sh  DynamoDB Local table setup
.kiro/specs/po-tracking-system/
  requirements.md   Full product requirements
  design.md         Architecture and design decisions
  tasks.md          Implementation task list
```

---

## Numbered lines

Set Number of Lines to 1–99 when creating a PO, or leave it blank and add
lines later. Each line has its own editable notes, dates and manual status.
Clear the notes and save to remove them. Avoid confidential details in notes.
Legacy shipment and receipt history is read-only. Existing database records
are preserved. Item names, part numbers, units and quantities are omitted from
API responses. Restart the local backend after building to activate this change.

Mark urgent lines as AOG. Check Received to record the receipt time.
Uncheck it to restore the previous status (Open if unknown). The dashboard
uses the line ETA first, then the PO ETA. It flags missing ETAs, arrivals
due today and overdue lines using the browser's local calendar.

## API Reference

The local adapter accepts the project UI on loopback and injects a temporary
server-side key. Local processes can still access the API. Use synthetic data only.
The Lambda handler requires a configured key except for health checks and preflight.

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Health check |
| GET | `/pos` | List POs (`?status=`, `?search=`) |
| POST | `/pos` | Create PO |
| GET | `/pos/:id` | Get full PO with lines and events |
| PATCH | `/pos/:id` | Update PO header |
| DELETE | `/pos/:id` | Cancel PO |
| POST | `/pos/:id/lines` | Add line item |
| PATCH | `/pos/:id/lines/:lineId` | Update line item |
| DELETE | `/pos/:id/lines/:lineId` | Cancel line item |
