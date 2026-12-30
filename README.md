# PO Tracker

A web application for tracking aerospace procurement purchase orders, built with React, AWS Lambda, DynamoDB, and API Gateway.

---

## Quick Start (Local)

### Prerequisites

- Node.js 22+
- Docker (for DynamoDB Local)
- AWS CLI with `kiro-dev` profile

### 1. Start DynamoDB Local

```bash
docker run -d -p 8000:8000 --name dynamodb-local amazon/dynamodb-local
```

### 2. Create the local table

```bash
bash scripts/create-local-table.sh
```

### 3. Install and start the backend

```bash
cd backend
npm install
npm run build

# Option A: Run directly with Node (simplest for local dev)
TABLE_NAME=POTracker API_KEY=local-dev-key DYNAMODB_ENDPOINT=http://localhost:8000 \
  AWS_REGION=us-east-2 node -e "
    const { handler } = require('./dist/index');
    const http = require('http');
    http.createServer(async (req, res) => {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', async () => {
        const url = new URL(req.url, 'http://localhost');
        const pathParts = url.pathname.split('/').filter(Boolean);
        const event = {
          requestContext: { http: { method: req.method } },
          rawPath: url.pathname,
          queryStringParameters: Object.fromEntries(url.searchParams),
          headers: req.headers,
          pathParameters: extractParams(url.pathname),
          body: body || undefined,
        };
        const result = await handler(event);
        res.writeHead(result.statusCode, result.headers || {});
        res.end(result.body || '');
      });
    }).listen(3001, () => console.log('Backend running on http://localhost:3001'));

    function extractParams(path) {
      const parts = path.split('/').filter(Boolean);
      const p = {};
      if (parts[0] === 'pos' && parts[1]) p.id = parts[1];
      if (parts[2] === 'lines' && parts[3]) p.lineId = parts[3];
      return Object.keys(p).length ? p : undefined;
    }
  " &
```

> **Note:** For local development, a simple HTTP wrapper starts the Lambda handler directly.
> See `backend/local-server.js` for the production-ready local server script.

### 4. Seed synthetic test data

```bash
cd ..
DYNAMODB_ENDPOINT=http://localhost:8000 npx ts-node scripts/seed.ts
```

### 5. Install and start the frontend

```bash
cd frontend
npm install
# Copy the example env file
cp .env.local.example .env.local
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

---

## Environment Variables

### Frontend (`.env.local` — not committed)

| Variable | Description | Default |
|---|---|---|
| `VITE_API_BASE_URL` | Backend API base URL | `http://localhost:3001` |
| `VITE_API_KEY` | API key for `x-api-key` header | `local-dev-key` |

### Backend (Lambda environment variables)

| Variable | Description |
|---|---|
| `TABLE_NAME` | DynamoDB table name (default: `POTracker`) |
| `API_KEY` | Secret key clients must send in `x-api-key` header |
| `DYNAMODB_ENDPOINT` | Override DynamoDB endpoint (local dev only) |
| `AWS_REGION` | AWS region (default: `us-east-2`) |

---

## AWS Deployment

```bash
bash infra/deploy.sh
```

This script provisions:
- DynamoDB table with two GSIs
- Lambda function (Node.js 22.x)
- API Gateway HTTP API
- IAM role with least-privilege DynamoDB permissions

After deployment, `frontend/.env.production` is written automatically with the API URL and key. Then:

```bash
cd frontend
npm run build
npm run preview    # Test against deployed backend
```

To deploy the frontend publicly, use Cloudflare Pages, Render, or AWS Amplify.

---

## Project Structure

```
frontend/        React + TypeScript + Vite SPA
backend/         AWS Lambda (Node.js, TypeScript)
  src/
    handlers/    Route handlers (po.ts, lines.ts, events.ts)
    lib/         Shared utilities (dynamo, quantities, status, response)
    index.ts     Lambda entry point + route dispatcher
    types.ts     DynamoDB record types
infra/
  deploy.sh      AWS provisioning script
scripts/
  seed.ts        Synthetic test data (10 POs)
  create-local-table.sh  DynamoDB Local table setup
.kiro/specs/po-tracking-system/
  requirements.md   Full product requirements
  design.md         Architecture and design decisions
  tasks.md          Implementation task list
```

---

## API Reference

All endpoints require `x-api-key` header (except `/health`).

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Health check |
| GET | `/pos` | List POs (`?status=`, `?vendor=`, `?search=`) |
| POST | `/pos` | Create PO |
| GET | `/pos/:id` | Get full PO with lines and events |
| PATCH | `/pos/:id` | Update PO header |
| DELETE | `/pos/:id` | Cancel PO |
| POST | `/pos/:id/lines` | Add line item |
| PATCH | `/pos/:id/lines/:lineId` | Update line item |
| DELETE | `/pos/:id/lines/:lineId` | Cancel line item |
| POST | `/pos/:id/lines/:lineId/shipments` | Record shipment |
| POST | `/pos/:id/lines/:lineId/receipts` | Record receipt |
