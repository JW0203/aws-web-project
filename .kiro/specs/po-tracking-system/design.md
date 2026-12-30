# Design Document — PO Tracking System

## Status: Approved (MVP-First Revision)

---

## 1. Goal

Build a working PO tracking web application as quickly as possible using React, AWS Lambda, DynamoDB, and API Gateway. Ship a usable MVP first; improve and extend it based on actual usage.

---

## 2. Architecture

```
Browser (React SPA)
  │  HTTP/S
  ▼
Amazon API Gateway (HTTP API)
  │  invokes
  ▼
AWS Lambda (Node.js — ApiLambda)
  │  reads/writes
  ▼
Amazon DynamoDB (POTracker table)

Export path:
API Gateway → ExportLambda → S3 exports bucket → presigned URL → browser download
```

| Layer | Technology |
|---|---|
| Frontend | React 18 + TypeScript + Vite |
| Backend | AWS Lambda (Node.js current LTS — confirm at deploy time) |
| Database | Amazon DynamoDB on-demand, us-east-2 |
| API | Amazon API Gateway HTTP API |
| Auth | AWS IAM (API key on API Gateway for MVP); Cognito added when multi-user is needed |
| Hosting (frontend) | localhost:5173 for development; Cloudflare Pages, Render, or AWS Amplify when deployment is needed |
| IaC | AWS SAM (`template.yaml`) |
| Monitoring | Amazon CloudWatch Logs |

Authentication is intentionally minimal for MVP. The API Gateway HTTP API uses an API key header (`x-api-key`) validated in ApiLambda. This keeps the initial setup simple and avoids Cognito MFA enrollment friction during development. Cognito is introduced when a second user needs access or when real company data is stored in production.

---

## 3. MVP Features

These are the only features built in the first release.

| # | Feature |
|---|---|
| 1 | Create, view, edit, delete purchase orders (PO Header) |
| 2 | Add and edit multiple line items per PO (Part Number, Description, QTY, UOM) |
| 3 | Track Our PO#, Customer PO#, Vendor |
| 4 | OA status (Pending / Received / Not Required) + receipt date |
| 5 | Vendor ESD and ETA per line or header |
| 6 | Record partial shipments and receipts per line |
| 7 | Auto-calculate Shipped QTY, Received QTY, Remaining to Ship, Remaining to Receive |
| 8 | Order status (Open / Partially Shipped / Shipped / Partially Received / Received / Closed / Cancelled) |
| 9 | Follow-up date and overdue indicator |
| 10 | PO list with search (Our PO#, Vendor, Part Number), sort, and filter by status |
| 11 | Notes field on PO header and line items |
| 12 | Persistent storage in DynamoDB |
| 13 | Spreadsheet-style list UI, clean and practical |

---

## 4. Deferred to Post-MVP

These are real requirements but not needed for the first working release.

- Dashboard KPI cards and charts
- Excel export
- Change history / audit log
- Cognito MFA authentication
- Multi-user role management (Admin / User)
- Backorder flag and backorder ESD
- Customer Due Date at-risk indicators
- Full-text search across all fields
- Shelf Life Calculator (Phase 2)
- OpenSearch fallback for search at scale
- CloudFront OAC hosting for the SPA

---

## 5. Data Model

### DynamoDB Table: `POTracker`

Single-table design. All entities in one table, partitioned by PO number.

| Entity | PK | SK |
|---|---|---|
| POHeader | `PO#<ourPoNumber>` | `HEADER` |
| POLineItem | `PO#<ourPoNumber>` | `LINE#<lineId>` |
| ShipmentEvent | `PO#<ourPoNumber>` | `SHIP#<lineId>#<eventId>` |
| ReceiptEvent | `PO#<ourPoNumber>` | `RECV#<lineId>#<eventId>` |

A `Query` on `PK = "PO#2024-00123"` retrieves the header, all lines, and all shipment/receipt events for that PO in one call.

### Key Fields — POHeader

```
ourPoNumber      String   required; unique; trimmed
vendor           String   required
poIssuedDate     String   required; ISO-8601 date
customerPoNumber String   optional
oaStatus         String   PENDING | RECEIVED | NOT_REQUIRED
oaReceiptDate    String   optional
oaExpectedDate   String   optional
vendorEsd        String   optional; header-level default
vendorEta        String   optional; header-level default
nextFollowUpDate String   optional
buyer            String   optional
notes            String   optional
orderStatus      String   OPEN | PARTIALLY_SHIPPED | SHIPPED |
                          PARTIALLY_RECEIVED | RECEIVED | CLOSED | CANCELLED
headerOnly       Boolean  true when no line items exist
createdAt        String   ISO-8601 timestamp
updatedAt        String   ISO-8601 timestamp
version          Number   optimistic lock counter
```

### Key Fields — POLineItem

```
lineId           String   unique within PO (01, 02, …)
partNumber       String   required; stored as text
orderedQty       Number   required
cancelledQty     Number   default 0; line-level only
uom              String   required (EA, FT, LB, …)
partDescription  String   optional
vendorEsd        String   optional; overrides header default
vendorEta        String   optional; overrides header default
customerDueDate  String   optional
firstConfirmedEsd String  write-once; set on first vendorEsd entry
notes            String   optional
lineStatus       String   OPEN | PARTIALLY_SHIPPED | SHIPPED |
                          PARTIALLY_RECEIVED | RECEIVED | CANCELLED
version          Number
```

### Derived Quantities (computed on read, never stored)

```
shippedQty        = Σ ShipmentEvent.shipQty (not cancelled)
receivedQty       = Σ ReceiptEvent.recvQty  (not cancelled)
effectiveOrderedQty = orderedQty − cancelledQty
remainingToShip   = effectiveOrderedQty − shippedQty
remainingToReceive = effectiveOrderedQty − receivedQty
```

### GSIs (MVP — two indexes)

| GSI | PK | SK | Carried by | Purpose |
|---|---|---|---|---|
| `GSI-Status` | `gsi1pk = orderStatus` | `gsi1sk = poIssuedDate` | POHeader | Filter PO list by status |
| `GSI-Vendor` | `gsi2pk = vendor` | `gsi2sk = poIssuedDate` | POHeader | Filter PO list by vendor |

Follow-up and OA GSIs are added post-MVP when the dashboard is built.

---

## 6. API Routes

All routes require the `x-api-key` header (API Gateway usage plan key).

| Method | Path | Description |
|---|---|---|
| GET | `/pos` | List POs (paginated, optional filters: status, vendor, search) |
| POST | `/pos` | Create PO header |
| GET | `/pos/{id}` | Get full PO (header + lines + events) |
| PATCH | `/pos/{id}` | Update PO header fields |
| DELETE | `/pos/{id}` | Cancel/delete PO |
| GET | `/pos/{id}/lines` | List line items for a PO |
| POST | `/pos/{id}/lines` | Add line item |
| PATCH | `/pos/{id}/lines/{lineId}` | Update line item |
| DELETE | `/pos/{id}/lines/{lineId}` | Cancel line item |
| POST | `/pos/{id}/lines/{lineId}/shipments` | Record shipment event |
| POST | `/pos/{id}/lines/{lineId}/receipts` | Record receipt event |
| GET | `/health` | Health check (no auth) |

---

## 7. Frontend Structure

```
src/
  components/
    POList.tsx          PO list table with search/sort/filter
    PODetail.tsx        Full PO view with lines, shipments, receipts
    POForm.tsx          Create / edit PO header
    LineItemForm.tsx    Add / edit line item
    ShipmentForm.tsx    Record shipment or receipt
    StatusBadge.tsx     Colored status pill
    FollowUpBadge.tsx   Overdue / due-today indicator
  hooks/
    useAPI.ts           Fetch wrapper with API key header
  types/
    po.ts               TypeScript interfaces for all entities
  pages/
    ListPage.tsx        /
    DetailPage.tsx      /po/:id
  App.tsx
  main.tsx
```

The UI is a spreadsheet-style list as the main view. Clicking a row opens the detail view. No complex dashboard in MVP.

---

## 8. Local Development Setup

```
# Terminal 1 — DynamoDB Local
docker run -p 8000:8000 amazon/dynamodb-local

# Terminal 2 — Backend (SAM local)
sam local start-api --env-vars env.local.json --port 3001

# Terminal 3 — Frontend
npm run dev        # Vite at http://localhost:5173
```

Frontend `VITE_API_BASE_URL=http://localhost:3001` in `.env.local` (not committed).

---

## 9. Deployment (when ready)

```
# Backend
sam build
sam deploy --config-env prod   # first run: sam deploy --guided

# Frontend — choose one
# Option A: Cloudflare Pages (free, no AWS needed)
npx wrangler pages deploy dist

# Option B: AWS Amplify Hosting
aws amplify create-app ...

# Option C: local only
npm run build && npm run preview
```

Frontend environment variable for production: `VITE_API_BASE_URL=<API Gateway URL>`.

---

## 10. Security (MVP)

- API Gateway API key: stored in `.env.local` and `.env.production` (never committed; listed in `.gitignore`).
- Lambda IAM role: `dynamodb:GetItem`, `Query`, `PutItem`, `UpdateItem`, `DeleteItem`, `TransactWriteItems` on the `POTracker` table ARN only.
- No wildcard permissions.
- Synthetic data only during development; real company data requires explicit authorization before use.
- Upgrade to Cognito authentication before storing real data in production.

---

## 11. Post-MVP Roadmap

Prioritized by likely usage value:

1. Excel export (`.xlsx` download of filtered PO list)
2. Audit / change history log
3. Dashboard (KPI counts: overdue OA, overdue follow-up, shipment overdue)
4. Cognito authentication + MFA (when second user or real data needed)
5. Customer Due Date at-risk indicators
6. Backorder tracking
7. Shelf Life Calculator (Phase 2)
