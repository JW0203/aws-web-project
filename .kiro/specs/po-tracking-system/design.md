# Design Document — PO Tracking System

## Status: Awaiting Approval

---

## Table of Contents

1. [Architecture Decision](#1-architecture-decision)
2. [Data Model and Relationships](#2-data-model-and-relationships)
3. [Database Schema](#3-database-schema)
4. [Data Flow](#4-data-flow)
5. [Application Architecture](#5-application-architecture)
6. [Page and Navigation Structure](#6-page-and-navigation-structure)
7. [Business Logic](#7-business-logic)
8. [Authentication and Authorization](#8-authentication-and-authorization)
9. [Excel Export Design](#9-excel-export-design)
10. [AWS Architecture Alternatives](#10-aws-architecture-alternatives)
11. [Estimated AWS Costs](#11-estimated-aws-costs)
12. [GitHub and Deployment Workflow](#12-github-and-deployment-workflow)
13. [Security, Backup, and Recovery](#13-security-backup-and-recovery)
14. [Testing Strategy](#14-testing-strategy)
15. [Approved Design Decisions](#15-approved-design-decisions)

---

## 1. Architecture Decision

### 1.1 Selected Option: Serverless Full-Stack (Option A)

**Decisions applied:** Q1 single user initially · Q2 AWS SAM · Q3 ApiLambda + ExportLambda · Q4 MFA required for production · Q5 DynamoDB single-table.

The stack:

| Layer | Technology |
|---|---|
| Frontend | React (TypeScript) + Vite — SPA served from S3 + CloudFront (OAC) |
| API | AWS API Gateway (HTTP API) + AWS Lambda (ApiLambda) |
| Export | AWS Lambda (ExportLambda) — triggered via API Gateway |
| Database | Amazon DynamoDB on-demand, single-table design |
| Auth | Amazon Cognito User Pool — email/password + TOTP MFA required in production |
| File Export | ExportLambda generates `.xlsx` in memory; writes to private S3; presigned URL returned |
| Region | us-east-2 (Ohio) |
| IaC | AWS SAM (`template.yaml`) |
| Local Dev | Vite dev server + DynamoDB Local + AWS SAM CLI |

This option has no always-on servers, no minimum hourly charge, and fits within the AWS Free Tier for Phase 1 usage volumes. It scales if multi-user access is added in a future phase.

The alternative (Option B — Containerized Server + RDS) is documented in Section 10 for reference.

---

## 2. Data Model and Relationships

### 2.1 Entity Relationship Overview

```
POHeader (1)
  └── POLineItem (many)
        ├── ShipmentEvent (many)
        ├── ReceiptEvent (many)
        └── FollowUpTask (many)   ← line-level

POHeader (1)
  └── OARecord (1..many, header-level and optional line-level)

POHeader (1)
  └── FollowUpTask (many)         ← header-level

Any entity mutation
  └── AuditEntry (many)
```

**Key relationship rules:**

- A `POHeader` exists independently of its line items. A header with no lines is marked `headerOnly: true`.
- A `POLineItem` belongs to exactly one `POHeader`.
- A `ShipmentEvent` or `ReceiptEvent` belongs to exactly one `POLineItem`. A tracking number may appear on multiple shipment events (partial shipments from the same consignment).
- A `FollowUpTask` belongs to either a `POHeader` or a `POLineItem`, not both simultaneously.
- An `OARecord` belongs to either a `POHeader` or a `POLineItem`.
- Every write to any entity appends one or more `AuditEntry` records referencing entity type, entity ID, field changed, previous value, new value, timestamp, and user ID.

### 2.2 Derived / Calculated Fields

Quantity-derived fields and status flags are **computed on read** from base records. They are not stored as independent attributes. However, certain fields that drive GSI queries — specifically `orderStatus`, `oaStatus`, `nextFollowUpDate`, `vendor`, and `poIssuedDate` — are stored on the `POHeader` item and duplicated into GSI key attributes so that DynamoDB can index them. This is the standard DynamoDB pattern for filtering: GSI keys are stored attributes, not separately persisted calculations.

The following are strictly derived (never stored):

| Derived Field | Formula | Computed by |
|---|---|---|
| Effective Ordered QTY | `orderedQty − cancelledQty` (line-level) | ApiLambda on read |
| Remaining to Ship | `effectiveOrderedQty − shippedQty` | ApiLambda on read |
| Remaining to Receive | `effectiveOrderedQty − receivedQty` | ApiLambda on read |
| Shipped QTY | `sum(ShipmentEvents.shipQty where not cancelled)` | ApiLambda on read |
| Received QTY | `sum(ReceiptEvents.recvQty where not cancelled)` | ApiLambda on read |
| OA Overdue flag | `oaStatus == PENDING && oaExpectedDate < today` | ApiLambda on read |
| Vendor Shipment Overdue flag | `remainingToShip > 0 && vendorEsd < today` | ApiLambda on read |
| Vendor Delivery Overdue flag | `remainingToReceive > 0 && vendorEta < today` | ApiLambda on read |
| ESD Delay (days) | `currentEsd − firstConfirmedEsd` (when both exist) | ApiLambda on read |
| Customer Due Date At Risk | `remainingToReceive > 0 && customerDueDate − today ≤ warningWindowDays` | ApiLambda on read |
| Customer Due Date Overdue | `remainingToReceive > 0 && customerDueDate < today` | ApiLambda on read |

The stored fields that feed these derivations (`orderStatus`, `oaStatus`, `nextFollowUpDate`) are updated by ApiLambda whenever a write operation changes the underlying state. `orderStatus` on `POHeader` reflects the aggregate line state and is recalculated after every shipment or receipt event write.

---

## 3. Database Schema

### 3.1 DynamoDB Single-Table Design

**Table name:** `POTracker`
**Billing:** On-demand (pay per request)
**Encryption:** AWS-managed key (SSE-DDB, no extra cost)

#### Partition Key / Sort Key Patterns

| Entity | PK | SK | GSI keys carried? |
|---|---|---|---|
| POHeader | `PO#<ourPoNumber>` | `HEADER` | gsi1pk/sk, gsi2pk/sk, gsi4pk/sk |
| POLineItem | `PO#<ourPoNumber>` | `LINE#<lineId>` | None |
| ShipmentEvent | `PO#<ourPoNumber>` | `SHIP#<lineId>#<eventId>` | None |
| ReceiptEvent | `PO#<ourPoNumber>` | `RECV#<lineId>#<eventId>` | None |
| OARecord (header) | `PO#<ourPoNumber>` | `OA#HEADER#<eventId>` | None |
| OARecord (line) | `PO#<ourPoNumber>` | `OA#LINE#<lineId>#<eventId>` | None |
| FollowUpTask (header) | `PO#<ourPoNumber>` | `FOLLOW#HEADER#<taskId>` | gsi3pk/sk |
| FollowUpTask (line) | `PO#<ourPoNumber>` | `FOLLOW#LINE#<lineId>#<taskId>` | gsi3pk/sk |
| AuditEntry | `AUDIT#<entityType>#<entityId>` | `TS#<isoTimestamp>#<auditId>` | None |

All items within one PO share the same PK, so a full PO with all its lines, events, and OA records is retrieved in a single `Query` call.

Audit entries use a separate PK prefix to keep them off the main PO partition and allow independent TTL or archival.

**GSI key ownership summary:** Only `POHeader` and `FollowUpTask` items carry GSI key attributes. `ShipmentEvent`, `ReceiptEvent`, `OARecord`, and `AuditEntry` items carry no GSI attributes. `POLineItem` items carry no GSI attributes; line-level date and status flags are derived on read.

#### Global Secondary Indexes (GSIs)

| GSI | PK attribute | SK attribute | Carried by | Projected attributes | Purpose |
|---|---|---|---|---|---|
| `GSI-Status` | `gsi1pk` = `orderStatus` | `gsi1sk` = `poIssuedDate` | POHeader | `ourPoNumber`, `vendor`, `oaStatus`, `nextFollowUpDate`, `updatedAt` | Filter PO list by order status |
| `GSI-Vendor` | `gsi2pk` = `vendor` | `gsi2sk` = `poIssuedDate` | POHeader | `ourPoNumber`, `orderStatus`, `oaStatus`, `nextFollowUpDate`, `updatedAt` | Filter PO list by vendor |
| `GSI-FollowUp` | `gsi3pk` = `followUpOwner` | `gsi3sk` = `dueDate` | FollowUpTask (header + line) | `ourPoNumber`, `lineId` (nullable), `dueDate`, `completedAt`, `contactPerson`, `notes` | Follow-up work queue across all POs |
| `GSI-OAStatus` | `gsi4pk` = `oaStatus` | `gsi4sk` = `oaExpectedDate` | POHeader | `ourPoNumber`, `vendor`, `orderStatus`, `nextFollowUpDate` | OA overdue dashboard query |

**Notes on GSI-FollowUp:** `followUpOwner` is set to the fixed value `"ACTIVE"` on all incomplete follow-up tasks and cleared (or set to `"DONE"`) on completion. This allows a single-key query (`gsi3pk = "ACTIVE"`) sorted by `dueDate` to retrieve the entire work queue across all POs in one GSI query, without scanning the full table.

**Notes on search:** Keyword search across Our PO#, Customer PO#, Part Number, Vendor, and Tracking# is handled by ApiLambda using DynamoDB `Scan` with `FilterExpression`. See Section 3.3 for pagination, limits, and the fallback plan.

#### Key Attribute Reference — POHeader

```
PK               String   "PO#2024-00123"
SK               String   "HEADER"
ourPoNumber      String   "2024-00123"           required
vendor           String   "Acme Aerospace"       required
poIssuedDate     String   "2024-11-15"           required; ISO-8601 date
customerPoNumber String   "CPO-9981"             optional
oaExpectedDate   String   "2024-11-22"           optional
vendorEsd        String   "2024-12-01"           optional (header-level default)
vendorEta        String   "2024-12-10"           optional (header-level default)
customerDueDate  String   "2024-12-15"           optional (header-level default)
nextFollowUpDate String   "2024-11-29"           optional; earliest outstanding task due date
buyer            String   "J. Williams"          optional
notes            String   "Urgent — AOG"         optional
headerOnly       Boolean  false
orderStatus      String   "OPEN"                 enum; stored; drives GSI-Status
oaStatus         String   "PENDING"              enum; stored; drives GSI-OAStatus
createdBy        String   "user-uuid"
createdAt        String   "2024-11-15T18:32:00Z"
updatedBy        String   "user-uuid"
updatedAt        String   "2024-11-15T18:32:00Z"
version          Number   1                      optimistic locking
gsi1pk           String   "OPEN"                 = orderStatus
gsi1sk           String   "2024-11-15"           = poIssuedDate
gsi2pk           String   "Acme Aerospace"       = vendor
gsi2sk           String   "2024-11-15"           = poIssuedDate
gsi4pk           String   "PENDING"              = oaStatus
gsi4sk           String   "2024-11-22"           = oaExpectedDate
```

#### Key Attribute Reference — POLineItem

```
PK               String   "PO#2024-00123"
SK               String   "LINE#01"
lineId           String   "01"                   unique within PO
partNumber       String   "MS21042-3"            required; stored as text
orderedQty       Number   20                     required
cancelledQty     Number   0                      line-level only; default 0
uom              String   "EA"                   required
partDescription  String   optional
manufacturer     String   optional
specification    String   optional
unitPrice        Number   optional
currency         String   "USD"                  optional
customerPoNumber String   optional
customerLineNum  String   optional
vendorEsd        String   optional               line-level; overrides header default
vendorEta        String   optional               line-level; overrides header default
customerDueDate  String   optional               line-level; overrides header default
firstConfirmedEsd String  optional               set once on first vendorEsd write; never updated
notes            String   optional
lineStatus       String   "OPEN"                 enum
version          Number   1
```

#### Key Attribute Reference — ShipmentEvent

```
PK              String  "PO#2024-00123"
SK              String  "SHIP#01#evt-7f3a"
eventId         String  "evt-7f3a"
lineId          String  "01"
shipQty         Number  8
shipDate        String  "2024-12-02"
trackingNumber  String  optional; stored as text
referenceNumber String  optional
notes           String  optional
cancelled       Boolean false
cancelledReason String  optional
recordedBy      String  "user-uuid"
recordedAt      String  "2024-12-02T14:10:00Z"
```

#### Key Attribute Reference — ReceiptEvent

```
PK                   String  "PO#2024-00123"
SK                   String  "RECV#01#evt-8b2c"
eventId              String  "evt-8b2c"
lineId               String  "01"
recvQty              Number  5
recvDate             String  "2024-12-09"
referenceNumber      String  optional
notes                String  optional
cancelled            Boolean false
cancelledReason      String  optional
shipmentUnconfirmed  Boolean false          true when no matching shipment event exists at record time
recordedBy           String  "user-uuid"
recordedAt           String  "2024-12-09T10:05:00Z"
```

#### Key Attribute Reference — OARecord

```
PK              String  "PO#2024-00123"
SK              String  "OA#HEADER#evt-3d9e"    or "OA#LINE#01#evt-4a1f"
eventId         String  "evt-3d9e"
scope           String  "HEADER"               or "LINE"
lineId          String  null                   populated only for line-level OA
oaAction        String  "RECEIVED"             enum: RECEIVED | REVISED | NOTE
receiptDate     String  "2024-11-20"           required for RECEIVED action
referenceNumber String  optional
notes           String  optional
recordedBy      String  "user-uuid"
recordedAt      String  "2024-11-20T09:15:00Z"
```

OARecord items carry no GSI attributes. OA status (`oaStatus`) and `oaExpectedDate` are stored on the `POHeader` and updated by ApiLambda when an OA event is recorded.

#### Key Attribute Reference — FollowUpTask

```
PK              String  "PO#2024-00123"
SK              String  "FOLLOW#HEADER#task-5c7d"   or "FOLLOW#LINE#01#task-6e2a"
taskId          String  "task-5c7d"
scope           String  "HEADER"               or "LINE"
lineId          String  null                   populated only for line-level tasks
dueDate         String  "2024-11-29"           required
contactMethod   String  optional
contactPerson   String  optional
notes           String  optional
completedAt     String  null                   ISO-8601 timestamp when completed
completionNotes String  optional
createdBy       String  "user-uuid"
createdAt       String  "2024-11-15T18:32:00Z"
followUpOwner   String  "ACTIVE"               set to "ACTIVE" while incomplete; "DONE" on completion
gsi3pk          String  "ACTIVE"               = followUpOwner
gsi3sk          String  "2024-11-29"           = dueDate
```

When a task is completed, ApiLambda updates `completedAt`, sets `followUpOwner` to `"DONE"`, and clears `gsi3pk`/`gsi3sk` (or sets them to values excluded by the query predicate) so the item drops out of the active follow-up GSI query.

#### Key Attribute Reference — AuditEntry

```
PK            String  "AUDIT#POHEADER#2024-00123"
SK            String  "TS#2024-11-15T18:40:00Z#aud-9c1b"
entityType    String  "POHEADER"
entityId      String  "2024-00123"
field         String  "vendorEsd"
previousValue String  "2024-12-01"
newValue      String  "2024-12-10"
reason        String  "Supplier revised — email 15-Nov"
changedBy     String  "user-uuid"
changedAt     String  "2024-11-15T18:40:00Z"
```

### 3.2 Local Development Database

DynamoDB Local (via Docker or the downloadable JAR) replicates the same table structure on the developer's machine. The SAM CLI injects `AWS_ACCESS_KEY_ID=local`, `AWS_SECRET_ACCESS_KEY=local`, and `AWS_ENDPOINT_URL=http://localhost:8000` to redirect SDK calls locally without touching the AWS account.

### 3.3 Search Design: Pagination, Scan Limits, and Fallback Plan

#### Approach

Keyword search across Our PO#, Customer PO#, Part Number, Vendor, and Tracking# is performed by ApiLambda using DynamoDB `Scan` with `FilterExpression`. GSI queries handle filtered list views (by status, vendor, or OA state). Scan is acceptable for Phase 1 volumes (≤10,000 PO Headers) because:

- 10,000 headers at ~1 KB each = ~10 MB of item data.
- A single-segment DynamoDB Scan at the default read unit rate completes in well under 3 seconds at this size on on-demand capacity.
- Scan cost at 10,000 items: approximately 10,000 RCUs (eventually consistent reads) = ~$0.013 per scan — negligible.

#### Pagination

All list and search endpoints return paginated results:

- Default page size: 50 items.
- DynamoDB `LastEvaluatedKey` is base64-encoded and returned as a `nextPageToken` in the API response.
- The frontend passes `nextPageToken` to retrieve the next page.
- The PO list UI shows the current page with "Previous / Next" controls.

#### Scan Limits and Circuit Breaker

- Each Scan call uses `Limit: 200` items scanned per page segment to bound latency.
- ApiLambda accumulates results across paginated Scan calls until the requested page of matching items is filled, or a maximum of 10 sequential Scan pages (2,000 items scanned) is reached per API call.
- If the circuit breaker triggers before the page is filled, the API returns whatever matched items were found plus a `searchTruncated: true` flag. The UI displays a notice: "Search results may be incomplete — refine your filters for more accurate results."

#### 3-Second Benchmark Requirement

The 3-second search response target (Req 3.6) is defined as: a keyword search over 10,000 PO Headers returning the first page of 50 results, measured from API Gateway receipt to response, under representative test conditions with DynamoDB on-demand capacity. This benchmark must be verified during local integration testing against DynamoDB Local seeded with 10,000 synthetic PO Header items before the first AWS deployment.

#### Fallback Plan

If the 3-second target cannot be met with Scan + FilterExpression at the target data volume, the following upgrade path applies — in order:

1. **Parallel Scan:** Split the Scan into 4 concurrent segments (supported natively by DynamoDB SDK). Expected to reduce latency by roughly 2–3×. No schema change required.
2. **In-memory index on Lambda warm instances:** ApiLambda caches a lightweight keyword index (PO#, Vendor, Part Number strings) in the Lambda execution environment's module-scope memory. The index is refreshed on cold start and invalidated on writes. Effective for single-user Phase 1 workloads with predictable warm instance reuse. Adds complexity; evaluate only if parallel scan is insufficient.
3. **Amazon OpenSearch Serverless:** An OpenSearch collection replaces the Scan for keyword search. DynamoDB Streams triggers a Lambda to sync items to OpenSearch on every write. The API route for search is redirected to OpenSearch; all other routes continue to use DynamoDB. No data model changes required. This is the recommended upgrade path if data volume exceeds 50,000 POs or if search latency remains unacceptable after options 1 and 2.

The fallback upgrade does not require approval before implementation begins, but must be reported to the user before activating any option beyond option 1 (parallel scan), because options 2 and 3 add operational complexity or cost.

---

## 4. Data Flow

### 4.1 PO Creation Flow

```
User fills quick-create form
  → Frontend validates required fields (Our PO#, Vendor, PO Issue Date)
  → POST /pos  →  API Gateway  →  ApiLambda (route: POST /pos)
      → Trim ourPoNumber; check for duplicate (GetItem by PK)
      → If duplicate: return 409 Conflict
      → TransactWriteItems:
          - Put POHeader (version = 1, orderStatus = OPEN, oaStatus = PENDING)
          - Put AuditEntry (action: CREATED)
      → Return 201 + created PO
  ← Frontend navigates to PO detail page
```

### 4.2 Partial Shipment Flow

```
User records shipment from PO Line Item detail
  → POST /pos/{ourPoNumber}/lines/{lineId}/shipments
  → ApiLambda (route: POST /pos/{id}/lines/{lineId}/shipments)
      → Query all existing ShipmentEvents for this lineId
      → Compute shippedQty; check: shippedQty + newQty > effectiveOrderedQty?
          → If yes: return 422 with over-quantity error message
      → TransactWriteItems:
          - Put ShipmentEvent
          - Update POLineItem version (optimistic lock check)
          - Put AuditEntry
      → Recompute POHeader orderStatus from all line states
      → Update POHeader (orderStatus, updatedAt, version)
      → Return 201 + updated line summary with derived quantities
```

### 4.3 Optimistic Locking (Conflict Prevention — Req 2.5)

Every mutable item carries a `version` attribute (Number). Update requests include the `version` they last read. The ApiLambda condition expression on `UpdateItem` or `TransactWriteItems` is:

```
ConditionExpression: "version = :expectedVersion"
```

If the item was updated by another operation between the read and the write, DynamoDB returns `ConditionalCheckFailedException`. ApiLambda returns `409 Conflict` with the message: "This record was updated by another operation. Please refresh and review the latest version before saving."

### 4.4 Excel Export Flow (Q7: synchronous)

```
User clicks Export on PO list (with active filters)
  → POST /exports  { filters }  →  API Gateway  →  ExportLambda
      → Validate JWT claims (same Cognito JWT Authorizer as ApiLambda)
      → Query DynamoDB for matching PO Headers (GSI or Scan with filter)
      → For each header: Query all LINE# items in the same PO partition
      → Build in-memory workbook (ExcelJS or SheetJS):
          Sheet 1: PO Headers (columns per Req 11.2)
          Sheet 2: PO Line Items (columns per Req 11.3)
          - PO#, Part Number, Customer PO#, Tracking# → TYPE_STRING cells
          - Values starting with =, +, -, @ → prefixed with tab (formula injection defense)
      → Write .xlsx buffer to private S3 exports bucket:
          key: exports/<cognitoUserId>/<PO_Export_YYYYMMDD_HHMMSS.xlsx>
      → Generate S3 presigned GET URL (TTL: 60 seconds)
      → Return { downloadUrl, filename, recordCount } to frontend
  ← Frontend triggers browser download via downloadUrl
  → S3 lifecycle rule deletes exports/ objects after 24 hours
```

---

## 5. Application Architecture

### 5.1 Component Diagram

```
 ┌──────────────────────────────────────────┐
 │            Developer Machine              │
 │  Vite dev server  :5173                   │
 │  DynamoDB Local   :8000                   │
 │  SAM CLI (sam local start-api)  :3001     │
 └────────────────┬─────────────────────────┘
                  │  git push
 ┌────────────────▼─────────────────────────┐
 │            GitHub (private)               │
 │  feature/* branches → main                │
 │  GitHub Actions CI: lint + test (no deploy)│
 └────────────────┬─────────────────────────┘
                  │  manual: sam deploy + s3 sync
 ┌────────────────▼─────────────────────────┐
 │            AWS us-east-2                  │
 │                                           │
 │  CloudFront (OAC) ──→ S3 spa-bucket       │
 │    (HTTPS only; direct S3 access blocked) │
 │                                           │
 │  Cognito User Pool                        │
 │    └─ App Client (SPA, PKCE)             │
 │    └─ TOTP MFA required (production)      │
 │                                           │
 │  API Gateway HTTP API                     │
 │    └─ Cognito JWT Authorizer              │
 │    └─ ApiLambda  (all app routes)         │
 │    └─ ExportLambda  (POST /exports)       │
 │                                           │
 │  DynamoDB (POTracker table, on-demand)    │
 │  S3 spa-bucket (private, OAC only)        │
 │  S3 exports-bucket (private, presigned)   │
 │  CloudWatch Logs + Metrics + Alarms       │
 └──────────────────────────────────────────┘
```

### 5.2 Lambda Function Design (Q3: ApiLambda + ExportLambda)

Two Lambda functions handle the entire application backend.

#### ApiLambda

Handles all application routes. Internal routing is based on `event.routeKey` (HTTP method + path pattern). All business logic, DynamoDB reads/writes, audit writes, and status derivations run inside this function.

| Route group | Routes |
|---|---|
| PO | `GET /pos`, `POST /pos`, `GET /pos/{id}`, `PATCH /pos/{id}` |
| Line Items | `GET /pos/{id}/lines`, `POST /pos/{id}/lines`, `PATCH /pos/{id}/lines/{lineId}` |
| Shipments | `POST /pos/{id}/lines/{lineId}/shipments`, `PATCH /pos/{id}/lines/{lineId}/shipments/{eventId}` |
| Receipts | `POST /pos/{id}/lines/{lineId}/receipts`, `PATCH /pos/{id}/lines/{lineId}/receipts/{eventId}` |
| Follow-ups | `GET /followups`, `POST /pos/{id}/followups`, `PATCH /pos/{id}/followups/{taskId}` |
| OA | `PATCH /pos/{id}/oa`, `PATCH /pos/{id}/lines/{lineId}/oa` |
| Audit | `GET /pos/{id}/audit` |

#### ExportLambda

Handles only `POST /exports`. Separated because:

- It may run up to 29 seconds (API Gateway HTTP API timeout) for large exports and should not share a cold-start budget with interactive routes.
- It requires `s3:PutObject` on the exports bucket; keeping this permission isolated to one function limits blast radius.
- It can be given a higher memory allocation (e.g., 512 MB for in-memory workbook building) independently of ApiLambda.

#### Lambda Runtime

Both functions use the **currently supported AWS Lambda LTS runtime for Node.js at the time of implementation**. As of this document's writing, Node.js 22.x is the current LTS and Node.js 20.x remains in active support; however, the actual runtime version must be confirmed from the [AWS Lambda runtimes documentation](https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html) immediately before the first `sam deploy`. The `template.yaml` `Runtime:` field must reflect the current supported LTS version at that time, not a version that may have reached end-of-support.

#### Shared Layer

A Lambda Layer (`po-tracker-layer`) contains the DynamoDB client wrapper, validation utilities, audit-write helper, and quantity-calculation functions. Both ApiLambda and ExportLambda reference this layer, keeping the shared code in one place without duplication.

---

## 6. Page and Navigation Structure

### 6.1 Top-Level Navigation

```
[ Dashboard ]  [ PO List ]  [ Follow-up Queue ]  [ Settings ]
```

Future Phase 2 modules add entries to this navigation bar without modifying existing pages.

### 6.2 Page Inventory

#### Dashboard (`/dashboard`)

Displays the following KPI cards, each clickable to the filtered work list:

| Card | Underlying query |
|---|---|
| Active POs | GSI-Status: `gsi1pk` not in {CLOSED, CANCELLED} (multi-query or scan) |
| Pending OA | GSI-OAStatus: `gsi4pk = "PENDING"` |
| OA Overdue | GSI-OAStatus: `gsi4pk = "PENDING"` → filter `gsi4sk < today` client-side |
| Follow-up Today | GSI-FollowUp: `gsi3pk = "ACTIVE"` and `gsi3sk = today` |
| Follow-up Overdue | GSI-FollowUp: `gsi3pk = "ACTIVE"` and `gsi3sk < today` |
| Vendor Shipment Overdue | Scan / GSI-Status filter + derive on read |
| Customer Due Date At Risk | Scan / GSI-Status filter + derive on read |
| Customer Due Date Overdue | Scan / GSI-Status filter + derive on read |

Below KPI cards: a prioritized list of orders requiring action today, and recently modified POs (last 10, sorted by `updatedAt`).

#### PO List (`/pos`)

- Paginated table, page size 50 (default).
- Default columns: Our PO#, Customer PO#, Vendor, PO Date, OA Status, Vendor ESD, Next Follow-up, Order Status, Remaining QTY indicator, Notes, Last Updated.
- Inline editable cells: OA Status, Vendor ESD, Next Follow-up Date, Notes (each save uses optimistic lock).
- Filter panel: Vendor, Order Status, OA Status, Follow-up state, date ranges, delay/risk flags.
- Sort: Our PO#, PO Date, Vendor ESD, Customer Due Date, Last Updated.
- Search bar: Our PO#, Customer PO#, Vendor, Part Number, Tracking# (see Section 3.3 for behavior).
- Session-persistent filter state; one-click reset.
- "New PO" button opens quick-create modal.
- Row click navigates to PO Detail.

#### PO Detail (`/pos/:ourPoNumber`)

Sections:

1. **PO Header** — all header fields; Edit button opens inline edit form with validation.
2. **Line Items** — expandable table; "Add Line" button; each line shows Part Number, Ordered QTY, UOM, Shipped QTY, Received QTY, Remaining to Ship, Remaining to Receive, Line Status, Vendor ESD, Customer Due Date.
3. **Shipments & Receipts** — per-line accordion; "Record Shipment" / "Record Receipt" buttons; lists all events with date, QTY, Tracking#, recorded by; "Correct / Cancel" per event (with confirmation and reason).
4. **OA** — header-level OA status, receipt date, reference, notes; optional line-level OA tabs.
5. **Follow-up Tasks** — list of open and completed tasks; "Add Follow-up" button; quick completion with next-date prompt.
6. **Change History** — read-only audit log: timestamp, user, field, previous value, new value, reason.

#### Follow-up Queue (`/followups`)

- Three sections: Overdue, Due Today, Upcoming (next 7 days).
- Columns: Our PO#, Vendor, Due Date, Contact, Notes, Quick-Edit link.
- Date-range filter and search by PO# or vendor.
- Quick "Complete + Schedule Next" action without leaving the page.

#### Settings (`/settings`)

- User profile (display name, email — read-only from Cognito).
- Warning window configuration (Customer Due Date At Risk days, default 7).
- Business timezone setting (default America/Los_Angeles).
- Future: User management (Admin role).

#### PO Quick-Create Modal

Triggered from PO List or Dashboard:

- Our PO# (required, trimmed, uniqueness checked on submit)
- Vendor (required)
- PO Issue Date (required, date picker, default today)
- Customer PO# (optional)
- Notes (optional)
- "Save and Add Lines" / "Save Header Only"

### 6.3 URL Structure

```
/                        → redirect to /dashboard
/dashboard
/pos                     → PO List
/pos/new                 → Quick-create (modal on /pos, or dedicated route)
/pos/:ourPoNumber        → PO Detail
/pos/:ourPoNumber/audit  → Full audit trail
/followups               → Follow-up Queue
/settings
/login                   → Cognito Hosted UI redirect
```

---

## 7. Business Logic

### 7.1 Quantity Rules (Line-Level)

All quantity calculations are scoped to a single `POLineItem`. There is no cross-line or cross-UOM quantity aggregation.

```
cancelledQty          stored on POLineItem; default 0; updated by cancellation operations
effectiveOrderedQty   = orderedQty − cancelledQty               (derived on read)
shippedQty            = Σ ShipmentEvent.shipQty (not cancelled) (derived on read)
receivedQty           = Σ ReceiptEvent.recvQty  (not cancelled) (derived on read)
remainingToShip       = effectiveOrderedQty − shippedQty        (derived on read)
remainingToReceive    = effectiveOrderedQty − receivedQty       (derived on read)
```

**Guards (enforced server-side by ApiLambda):**

- `newShipQty > 0` and `newShipQty ≤ remainingToShip` — else return `422`.
- `newRecvQty > 0` and `newRecvQty ≤ remainingToReceive` — else return `422`.
- Over-quantity requires an explicit authorized quantity increase: user submits a corrected `orderedQty` (new value > current, with reason), which is recorded in an AuditEntry, then the shipment/receipt is re-submitted.

**Header-only POs:** `cancelledQty` on a header-only PO has no meaning for quantity calculation (there are no line items to cancel). Header-only POs support manual `orderStatus` assignment from the full enum. Any cancellation of a header-only PO cancels the entire PO record (not individual quantities) and requires confirmation and a reason.

**Partial cancellation of a line:** `cancelledQty` is increased on `POLineItem`. All existing `ShipmentEvent` and `ReceiptEvent` records are retained. `effectiveOrderedQty` recalculates automatically on the next read. If `cancelledQty` would bring `effectiveOrderedQty` below the already-shipped or already-received quantity, ApiLambda returns `422` with an explanation.

**UOM guard:** The system never sums quantities across lines with different UOMs. PO-level completion is expressed as "X of Y lines complete" or a per-UOM breakdown displayed in the UI.

### 7.2 Order Status Transitions

```
OPEN (initial)
  → PARTIALLY_SHIPPED   when first ShipmentEvent recorded and remainingToShip > 0
  → SHIPPED             when remainingToShip == 0 across all active lines
  → PARTIALLY_RECEIVED  when first ReceiptEvent recorded and remainingToReceive > 0
  → RECEIVED            when remainingToReceive == 0 across all active lines
  → CLOSED              manual; authorized (ADMIN role); requires remainingToReceive == 0
                         or all lines cancelled; reason recommended
  → CANCELLED           manual; authorized (ADMIN role); reason required
  → ON_HOLD             flag/substate; may coexist with any status above;
                         reason and optional next-review date required

Header-only POs:         manual status assignment from full enum;
                         quantity-based transitions are unavailable.

Backorder:               flag on a POLineItem; coexists with PARTIALLY_SHIPPED or OPEN;
                         records revised ESD and notes.
```

Closed and Cancelled POs are read-only. Reopening requires ADMIN authorization and creates an AuditEntry with reason.

The `orderStatus` on `POHeader` is recomputed and stored after every write to ShipmentEvent or ReceiptEvent, so that GSI-Status remains accurate for dashboard queries.

### 7.3 OA Status Rules

```
PENDING      → default on PO creation
RECEIVED     → user records OA receipt via PATCH /pos/{id}/oa
               (records date, optional reference, optional notes; original date never overwritten)
OVERDUE      → derived on read: oaStatus == PENDING && oaExpectedDate < today
               (oaExpectedDate absent → shown as PENDING/No Date, never OVERDUE)
NOT_REQUIRED → user sets explicitly with mandatory reason
```

OA status is independent of shipment/receipt status. A PO may progress through shipping and receiving while OA remains PENDING (Req 7.4). `oaStatus` on `POHeader` is updated by ApiLambda when an OARecord event is written, so that GSI-OAStatus remains accurate.

Additional OA notes do not overwrite the original receipt date. Receipt corrections create a new OARecord event and an AuditEntry.

### 7.4 ESD / ETA Change Rules

The first time `vendorEsd` is set on a `POLineItem`, ApiLambda simultaneously writes the same value to `firstConfirmedEsd`. `firstConfirmedEsd` is write-once: subsequent `vendorEsd` updates do not modify it. ESD delay = `vendorEsd − firstConfirmedEsd` (computed on read when both fields are present).

Date consistency validation (Req 5.5):

| Condition | Behavior |
|---|---|
| `vendorEsd < poIssuedDate` | Warning; requires explicit user confirmation to save |
| `vendorEta < vendorEsd` | Warning; requires explicit user confirmation to save |
| `customerDueDate < poIssuedDate` | Warning; requires explicit user confirmation to save |
| `vendorEsd > customerDueDate` | Informational warning: potential customer delay; non-blocking |

Validations are enforced both client-side (immediate UI feedback) and server-side (authoritative; frontend bypass is rejected).

### 7.5 Follow-up Logic

- A `POHeader` or `POLineItem` may have multiple `FollowUpTask` records.
- The `nextFollowUpDate` on `POHeader` reflects the earliest `dueDate` across all incomplete tasks for that PO (header-level and line-level). ApiLambda updates this field after every follow-up write.
- Completing a task records `completedAt`, sets `followUpOwner` to `"DONE"`, and clears the GSI-FollowUp keys. The task record is retained; it is not deleted.
- After completing a task, the user is prompted (not required) to schedule the next task.
- Overdue: `dueDate < today && completedAt is null`.
- Due Today: `dueDate == today && completedAt is null`.

### 7.6 Shipment-Before-Receipt Exception (Q6: allow with warning)

If a receipt is submitted and no matching ShipmentEvent exists for the quantity being received:

- ApiLambda records the ReceiptEvent with `shipmentUnconfirmed: true`.
- The API response body includes `{ warning: "No matching shipment found. Please record the corresponding shipment or acknowledge this exception." }`.
- The PO detail view displays an unresolved-exception badge on the affected line until a matching ShipmentEvent is recorded or the exception is explicitly acknowledged (a user action that records an AuditEntry).
- ApiLambda does not invent a shipment date or create a synthetic ShipmentEvent.

---

## 8. Authentication and Authorization

### 8.1 Identity: Amazon Cognito User Pool

- **Region:** us-east-2
- **Initial configuration:** single user (Q1), email/password sign-in
- **MFA:** TOTP MFA required for the production deployment (Q4). Cognito enforces MFA at the User Pool level for all users. Local development may use a separate User Pool with MFA optional.
- **Password policy:** minimum 12 characters, mixed case + number + symbol
- **App client:** public SPA client (no client secret); PKCE authorization code flow
- **Hosted UI:** Cognito Managed Login handles sign-in, MFA enrollment, password reset, and session expiry. No custom login page in Phase 1.
- **Tokens:** ID token (JWT, 1-hour TTL), access token (JWT, 1-hour TTL), refresh token (30-day TTL). Tokens are stored in browser `sessionStorage` (not `localStorage`) to limit cross-tab persistence.

### 8.2 API Authorization

API Gateway HTTP API uses the native **Cognito JWT Authorizer** (no extra Lambda cold start required).

- Every API route requires a valid `Authorization: Bearer <access_token>` header.
- API Gateway validates the JWT signature and expiry against the Cognito JWKS endpoint before the request reaches ApiLambda or ExportLambda.
- Unauthorized requests return `401` before Lambda is invoked — no cost and no code-path exposure.

### 8.3 Role Model

| Role | Capabilities |
|---|---|
| `USER` | Read, create, edit POs and all sub-entities; export; complete follow-ups |
| `ADMIN` | All USER capabilities + close/reopen/cancel POs; manage users; view all audit logs |

Roles are stored as Cognito User Pool Group memberships. ApiLambda reads the `cognito:groups` claim from the JWT and enforces server-side role checks. The Phase 1 single user is a member of both groups. Hiding a UI control is not a substitute for server authorization (Req 12.3).

### 8.4 HTTPS and Transport Security

- CloudFront enforces HTTPS (`redirect-to-https` viewer protocol policy). Direct S3 access is blocked (OAC enforced — see Section 13.1).
- API Gateway HTTP API endpoints are HTTPS only.
- `Strict-Transport-Security: max-age=31536000; includeSubDomains` added via CloudFront response headers policy.
- CORS on API Gateway: allowed origin locked to the CloudFront distribution domain. `http://localhost:5173` is allowed only in the local-dev SAM configuration and must not be present in the production `template.yaml`.

---

## 9. Excel Export Design

### 9.1 Format

| Sheet | Columns |
|---|---|
| PO Headers | Our PO#, Customer PO#, Vendor, PO Date, OA Status, OA Receipt Date, Vendor ESD, Vendor ETA, Customer Due Date, Next Follow-up, Order Status, Buyer/Owner, Notes, Last Updated |
| PO Line Items | Our PO#, Line#, Customer PO#, Customer Line#, Part Number, Description, Manufacturer, Specification, Ordered QTY, Cancelled QTY, UOM, Unit Price, Currency, Vendor ESD, Vendor ETA, Customer Due Date, Shipped QTY, Received QTY, Remaining to Ship, Remaining to Receive, Tracking References, Line Status, Notes |

### 9.2 Data Safety

- PO numbers, Part Numbers, Customer PO#, and Tracking# columns are written as Excel `TYPE_STRING` cells (not numeric type) to preserve leading zeros and special characters.
- Any cell value beginning with `=`, `+`, `-`, or `@` is prefixed with a tab character to prevent formula injection.
- ExportLambda runs under a least-privilege IAM role (see Section 13.2).

### 9.3 File Naming and Lifecycle

- Filename: `PO_Export_YYYYMMDD_HHMMSS.xlsx` (UTC timestamp at export time).
- S3 object key: `exports/<cognitoUserId>/<filename>`.
- S3 exports bucket is private; no public access. Presigned URL TTL: 60 seconds (Q8). The browser download must start within this window.
- S3 lifecycle rule: objects in the `exports/` prefix expire after 24 hours.
- Path enumeration is mitigated because object keys include the Cognito user ID; no cross-user access is possible via the presigned URL mechanism.

### 9.4 Performance Target

Export of 10,000 PO Headers and their line items within 10 seconds (Req 11.5), measured from ExportLambda invocation to presigned URL returned. The DynamoDB query strategy:

- If filters are applied: use GSI query to retrieve matching PO Header keys, then batch-fetch full PO partitions.
- If no filters: parallel Scan with up to 4 segments to retrieve all PO Headers, then batch-fetch lines.

A progress spinner is shown in the UI for exports taking more than 2 seconds, with the last-known record count displayed.

---

## 10. AWS Architecture Alternatives

### Option A — Serverless Full-Stack (Selected)

| Component | Service |
|---|---|
| Frontend hosting | S3 (private) + CloudFront (OAC) |
| API | API Gateway HTTP API + ApiLambda |
| Export | API Gateway HTTP API + ExportLambda |
| Database | DynamoDB on-demand |
| Auth | Cognito User Pool (MFA required) |
| File storage | S3 spa-bucket + S3 exports-bucket |
| IaC | AWS SAM |
| Monitoring | CloudWatch Logs + Metrics |

**Pros:**
- No minimum hourly charge. Phase 1 usage (single user, <10,000 POs) falls within the AWS Free Tier.
- No server OS management or patching.
- Scales if multi-user access is added.
- Full deployment and rollback with `sam deploy`.

**Cons:**
- DynamoDB requires upfront access-pattern design; ad-hoc queries need a Scan or GSI rather than arbitrary SQL.
- Lambda cold starts (HTTP API + Node.js LTS; typical interactive cold start < 400 ms for this workload).
- DynamoDB single-table design has a learning curve.

---

### Option B — Containerized Server + RDS (Not Selected)

| Component | Service |
|---|---|
| Frontend hosting | S3 + CloudFront |
| API + Backend | ECS Fargate (Node.js) or EC2 t3.micro |
| Database | RDS PostgreSQL db.t3.micro |
| Auth | Cognito User Pool |
| File storage | S3 |

**Pros:**
- PostgreSQL supports arbitrary SQL and JOINs with no upfront access-pattern decisions.
- Familiar relational schema for SQL-familiar developers.
- Full-text search via `tsvector` without an additional service.

**Cons:**
- RDS db.t3.micro: minimum ~$13/month even with zero traffic (preliminary estimate — verify at deployment time).
- ECS Fargate 0.25 vCPU / 0.5 GB: minimum ~$9/month (preliminary estimate).
- Combined: ~$22–27/month before data transfer and backups.
- More operational surface: RDS maintenance windows, minor version upgrades, Fargate task definitions, VPC configuration.
- RDS Free Tier covers 12 months only; billing starts on expiry.

**Verdict:** Option B is appropriate if relational query flexibility or SQL familiarity is a hard requirement. For Phase 1, access patterns are well-defined, and Option A is significantly cheaper and simpler to operate.

---

## 11. Estimated AWS Costs

> **Important:** The cost figures in this section are **preliminary estimates for planning purposes only**. They are based on publicly available AWS pricing information and simplified usage assumptions. Actual costs depend on current AWS pricing (which changes without notice), exact usage patterns, region-specific rates, and Free Tier eligibility at the time of deployment.
>
> **Required action before first AWS deployment:** Generate a verified cost estimate using the [AWS Pricing Calculator](https://calculator.aws/pricing/2/home) for us-east-2, using the actual resource configuration from `template.yaml`. Present the Pricing Calculator output for user approval before provisioning any paid resources.

### 11.1 Option A — Phase 1 Preliminary Estimates (Single User)

The following preliminary figures assume Phase 1 usage: one user, fewer than 10,000 PO Headers, light daily activity.

| Service | Usage assumption | Preliminary estimate |
|---|---|---|
| DynamoDB on-demand | <1M read/write requests/month, <1 GB storage | ~$0 (perpetual free tier: 25 GB, 25 WCU/RCU) |
| Lambda | <1M invocations/month, <400,000 GB-seconds | ~$0 (perpetual free tier: 1M requests) |
| API Gateway HTTP API | <1M requests/month | ~$0 (12-month free tier: 1M requests) |
| S3 | <5 GB storage, <20,000 GET/PUT | ~$0 (perpetual free tier: 5 GB, 20K GET) |
| CloudFront | <1 TB transfer, <10M requests | ~$0 (perpetual free tier: 1 TB transfer) |
| Cognito | 1 MAU | ~$0 (perpetual free tier: 50,000 MAU) |
| CloudWatch | Basic metrics + <5 GB logs | ~$0 (free tier: 10 metrics, 5 GB logs/month) |
| **Phase 1 total** | | **~$0–$5/month preliminary** |

After Free Tier limits are exceeded (higher usage or after 12-month tiers expire), projected for a small team with 5 users and 50,000 POs:

| Service | Preliminary estimate |
|---|---|
| DynamoDB | ~$1–5/month |
| Lambda + API Gateway | ~$1–3/month |
| S3 + CloudFront | ~$1–2/month |
| Cognito | ~$0 (under 50K MAU) |
| **Team scale total** | **~$3–10/month preliminary** |

These estimates do not include data transfer out costs, CloudWatch custom metric costs beyond the free tier, or AWS Budgets (free for the first two budgets).

### 11.2 Option B — Preliminary Estimates (for comparison)

| Service | Preliminary estimate |
|---|---|
| RDS PostgreSQL db.t3.micro single-AZ | ~$13–15/month |
| ECS Fargate 0.25 vCPU / 0.5 GB (730 hours) | ~$8–11/month |
| S3 + CloudFront | ~$1–2/month |
| Cognito | ~$0 |
| **Option B total** | **~$22–28/month preliminary** |

### 11.3 Cost Controls

- DynamoDB on-demand: no minimum charge; cost scales only with actual requests.
- Lambda and API Gateway both have free tiers that cover Phase 1 usage.
- S3 lifecycle rule on `exports/` prefix (24-hour expiry) prevents unbounded storage growth.
- CloudWatch log group retention: 30 days.
- AWS Budgets alert: configured at $10/month threshold to notify before unexpected charges accumulate. This is set up as part of the initial deployment checklist.

---

## 12. GitHub and Deployment Workflow

### 12.1 Branch Strategy

```
main                         ← stable; intended for production deployment
  └─ feature/01-po-tracking  ← current feature development
  └─ feature/02-*            ← future phases
  └─ fix/<description>       ← bug fixes
```

No direct commits to `main`. All changes go through a Pull Request.

### 12.2 GitHub Actions CI (Q9: block merges on failure)

A workflow file `.github/workflows/ci.yml` runs on every push to any `feature/*` branch and on all PRs to `main`:

```yaml
jobs:
  ci:
    steps:
      - Checkout
      - npm ci
      - ESLint (lint)
      - tsc --noEmit (type-check)
      - Vitest (unit + integration tests against DynamoDB Local)
      - Report results
```

This workflow does **not** deploy to AWS. A GitHub branch protection rule on `main` requires the `ci` job to pass before a PR can be merged (Q9).

### 12.3 Deployment Process (Q10: manual for Phase 1)

No automatic deployment on merge to `main`. Every deployment is manually triggered by the developer after explicit review.

**Deploy steps (run locally with the `kiro-dev` AWS profile):**

```bash
# 1. Build the React SPA
npm run build                         # output → dist/

# 2. Build and deploy backend (SAM)
sam build
sam deploy --config-env prod          # uses samconfig.toml
                                      # no secrets in CLI args

# 3. Sync frontend to S3 (private bucket)
aws s3 sync dist/ s3://<spa-bucket-name> --delete

# 4. Invalidate CloudFront cache
aws cloudfront create-invalidation \
  --distribution-id <dist-id> \
  --paths "/*"
```

All infrastructure is defined in `template.yaml` (AWS SAM). The IaC file is version-controlled in the repository. Bucket names and distribution ID are outputs of the SAM stack, stored in `samconfig.toml` (committed, containing no secrets).

**Frontend runtime configuration** (Cognito User Pool ID, App Client ID, API Gateway endpoint URL) is public non-secret configuration that the React SPA needs at runtime. It is injected as build-time environment variables via `.env.production`. Because these values are not secret — they are visible to anyone who loads the SPA — they may be committed to `.env.production.example` with real values after deployment, or retrieved from SAM stack outputs during the deploy step and written to `.env.production` locally. The `.env.production` file itself is excluded from the repository by `.gitignore` to avoid accidental drift; the source of truth is the SAM stack output.

**Actual secrets** (database encryption keys, any third-party API credentials if added in future phases) are stored in AWS SSM Parameter Store as `SecureString` values and injected into Lambda environment variables by SAM at deploy time. No secrets appear in `template.yaml`, `samconfig.toml`, or any committed file.

### 12.4 Rollback

**Lambda / API Gateway:** Lambda versions are retained on each `sam deploy`. Rolling back redeploys from the previous Git tag: `git checkout <tag> && sam build && sam deploy --config-env prod`.

**DynamoDB:** PITR is enabled on the `POTracker` table. Restore to any second in the last 35 days is available via a DynamoDB table restore to a new table, followed by renaming (swap table names in the SAM parameter). RTO: approximately 1–2 hours depending on data volume.

**Frontend (S3 + CloudFront):** S3 versioning is enabled on `spa-bucket`. Rolling back re-syncs the previous `dist/` build and invalidates CloudFront. RTO: under 10 minutes.

---

## 13. Security, Backup, and Recovery

### 13.1 S3 Bucket Access: Private Buckets with CloudFront OAC

Both S3 buckets (`spa-bucket` and `exports-bucket`) are configured with:

- `BlockPublicAcls: true`
- `BlockPublicPolicy: true`
- `IgnorePublicAcls: true`
- `RestrictPublicBuckets: true`

**spa-bucket** is accessible only through the CloudFront distribution via an Origin Access Control (OAC) policy. The bucket policy allows `s3:GetObject` only from the CloudFront distribution's service principal. Direct S3 URL access returns `403 Forbidden`.

**exports-bucket** is accessible only via S3 presigned URLs generated by ExportLambda. The bucket policy allows `s3:GetObject` from presigned URLs signed by the ExportLambda IAM role only. No CloudFront distribution is placed in front of the exports bucket.

### 13.2 Configuration and Secrets Handling

| Item | Category | Storage | Access |
|---|---|---|---|
| Cognito User Pool ID | Public frontend config | SAM stack output → `.env.production` (local, not committed) | Built into React SPA bundle |
| Cognito App Client ID | Public frontend config | SAM stack output → `.env.production` (local, not committed) | Built into React SPA bundle |
| API Gateway endpoint URL | Public frontend config | SAM stack output → `.env.production` (local, not committed) | Built into React SPA bundle |
| DynamoDB table name | Lambda config (non-secret) | SAM `Environment` variable (in `template.yaml`) | ApiLambda, ExportLambda at runtime |
| Future third-party API keys | Secret | SSM Parameter Store (SecureString) | Lambda via IAM role at runtime |
| AWS credentials for local dev | Local credential | `~/.aws/credentials`, profile `kiro-dev` | Never committed |
| `.env.production` | Local build file | Local machine only; excluded by `.gitignore` | Populated from SAM outputs during deploy |

The Cognito User Pool ID, App Client ID, and API endpoint URL are not secrets — any user who loads the application can read them from the JavaScript bundle. They do not need SSM Parameter Store. Only values that grant privileged access (API keys, signing secrets, database passwords) belong in SSM.

No secrets appear in source code, commit history, `template.yaml` plaintext, `samconfig.toml`, or any CloudFormation output that is visible without IAM authorization.

### 13.3 IAM Least Privilege

| Lambda | DynamoDB permissions | S3 permissions | Other |
|---|---|---|---|
| ApiLambda | `GetItem`, `Query`, `PutItem`, `UpdateItem`, `TransactWriteItems` on `POTracker` table ARN | None | `logs:CreateLogGroup`, `logs:PutLogEvents` |
| ExportLambda | `Query`, `Scan` on `POTracker` table ARN | `s3:PutObject` on `exports-bucket/exports/*`, `s3:GetObject` for presigned URL signing | `logs:CreateLogGroup`, `logs:PutLogEvents` |

No Lambda function has `dynamodb:*`, `s3:*`, `iam:*`, or any wildcard resource permission. SAM generates separate IAM execution roles for ApiLambda and ExportLambda.

### 13.4 Data Encryption

| Data at rest | Encryption |
|---|---|
| DynamoDB `POTracker` | SSE with AWS-managed key (SSE-DDB, default, no extra cost) |
| S3 `spa-bucket` | SSE-S3 (default) |
| S3 `exports-bucket` | SSE-S3 (default) |

| Data in transit | Enforcement |
|---|---|
| Browser ↔ CloudFront | TLS 1.2+ minimum; `redirect-to-https` policy |
| Browser ↔ API Gateway | TLS 1.2+ (enforced by API Gateway) |
| Lambda ↔ DynamoDB | TLS 1.2+ (enforced by AWS SDK within AWS network) |
| Lambda ↔ S3 | TLS 1.2+ (enforced by AWS SDK within AWS network) |

Customer-managed KMS keys may be substituted if a company key management policy requires it. Not required for Phase 1.

### 13.5 Backup and Recovery

| Resource | Backup method | RTO |
|---|---|---|
| DynamoDB `POTracker` | PITR enabled (35-day rolling window); on-demand backup before schema migrations | ~1–2 hours (restore to new table + rename) |
| S3 `spa-bucket` | S3 versioning enabled; previous builds retained | <10 minutes (re-sync + invalidate) |
| S3 `exports-bucket` | No versioning needed (ephemeral, 24-hour lifecycle) | Not applicable |
| Lambda + API Gateway | Defined in `template.yaml`; version-controlled in GitHub | <15 minutes (re-deploy from Git) |
| Cognito User Pool | Manual config backup; user import CSV for multi-user expansion | Low urgency for single-user Phase 1 |

Backup testing: a DynamoDB PITR restore to a staging table is verified once after initial deployment and documented in the deployment checklist before real data is entered.

### 13.6 Dependency and Supply-Chain Security

- `npm audit` runs in the CI workflow and fails the build on high or critical severity findings.
- All dependencies are pinned to exact versions in `package-lock.json` (committed).
- GitHub Dependabot alerts are enabled on the repository.
- Lambda runtime is the current AWS Lambda LTS Node.js version at implementation time (see Section 5.2). AWS manages runtime security patches.

---

## 14. Testing Strategy

### 14.1 Test Layers

| Layer | Tool | Scope |
|---|---|---|
| Unit tests | Vitest | Business logic: quantity calculations, status transitions, date flag derivations, formula-injection sanitization, OA and follow-up rules |
| Lambda integration tests | Vitest + DynamoDB Local | Full request → ApiLambda / ExportLambda → DynamoDB Local → response cycle for each route group |
| Frontend component tests | Vitest + React Testing Library | Form validation, inline edit, error states, loading/empty states, accessibility labels |
| End-to-end tests | Playwright (optional for MVP) | Critical happy paths: create PO → record shipment → record receipt → export |
| Search benchmark test | Vitest + DynamoDB Local (10K seed) | Verify 3-second search target at 10,000 PO Headers before first deployment |
| Manual acceptance test | Checklist | Req 15.4: local end-to-end covering all Req 15.3 scenarios |

### 14.2 Synthetic Test Data Set (Req 15.2)

Approximately 20 synthetic POs covering:

| Scenario | Count |
|---|---|
| Single-line PO, fully received | 2 |
| Multi-line PO, partially received | 2 |
| Multi-line PO, multiple customer PO references | 2 |
| Multiple UOMs on same PO (EA and FT) | 1 |
| Partial shipment → partial receipt → backorder | 2 |
| Missing / unconfirmed ESD (blank) | 2 |
| Changed ESD (original retained in firstConfirmedEsd) | 2 |
| Overdue OA (expected date passed, not received) | 2 |
| Overdue Follow-up (due date passed, not completed) | 2 |
| On Hold PO | 1 |
| Cancelled PO (reason required) | 1 |
| Closed PO (read-only) | 1 |

For the search benchmark test, 10,000 synthetic PO Header items are seeded into DynamoDB Local. These are generated by a seed script (`scripts/seed-benchmark.ts`) committed to the repository.

### 14.3 Key Test Assertions (Req 15.3)

```
TC-01  Creating a PO with a duplicate Our PO# returns 409; no second record is created.

TC-02  Ordering 20 EA, shipping 8 EA, receiving 5 EA:
         Remaining to Ship    = 12 EA
         Remaining to Receive = 15 EA

TC-03  Recording receipt for 5 EA does not change lineStatus to RECEIVED or
       orderStatus to RECEIVED when remainingToReceive > 0.

TC-04  A line with vendorEsd = null is not flagged as Vendor Shipment Overdue.

TC-05  After updating vendorEsd, firstConfirmedEsd retains its original value.

TC-06  Writing a ShipmentEvent does not change oaStatus; oaStatus changes only
       via PATCH /pos/{id}/oa.

TC-07  A FollowUpTask with completedAt = null and dueDate < today appears in
       GSI-FollowUp results; marking it complete removes it from that query.

TC-08  Attempting to aggregate Ordered QTY across lines with different UOMs
       returns a per-UOM breakdown, not a single numeric total.

TC-09  GET /pos without a valid JWT returns 401 before ApiLambda is invoked.
       A USER-role request to PATCH /pos/{id} with { orderStatus: "CLOSED" }
       returns 403.

TC-10  After DynamoDB Local is stopped and restarted with the same data directory,
       all previously saved records are present and all derived calculations
       produce consistent results.

TC-11  A keyword search over 10,000 seeded PO Headers returns the first page of
       results within 3 seconds (DynamoDB Local benchmark; must pass before
       first AWS deployment).

TC-12  A receipt recorded before any shipment event creates a ReceiptEvent with
       shipmentUnconfirmed: true and the API response contains a warning message.
       The PO detail shows an exception badge on the affected line.
```

### 14.4 Definition of Done (Req 15.5)

Before AWS deployment is requested:

- All unit and Lambda integration tests pass with no known blocking failures.
- All 20 synthetic test PO scenarios are exercised in a local end-to-end session.
- TC-11 search benchmark passes against 10,000 seeded items in DynamoDB Local.
- The manual acceptance checklist (Req 15.4) is completed and results recorded in a test report.
- No high or critical `npm audit` findings.
- The test report documents actual results, known limitations, and any deferred defects.
- AWS Pricing Calculator estimate for the production stack is generated and presented for user approval.

---

## 15. Approved Design Decisions

The following decisions were confirmed by the user and are incorporated throughout this document. They are recorded here for traceability.

| Decision | Choice |
|---|---|
| Q1 — User scope | Single user initially; Cognito group structure supports adding users later |
| Q2 — IaC tool | AWS SAM (`template.yaml`) |
| Q3 — Lambda design | Two functions: ApiLambda (all application routes) + ExportLambda (POST /exports) |
| Q4 — MFA | TOTP MFA required for the production Cognito User Pool |
| Q5 — Database | DynamoDB single-table design (Option A) |
| Q6 — Receipt before shipment | Allow with warning badge; non-blocking; user resolves asynchronously |
| Q7 — Export mechanism | Synchronous Lambda for Phase 1 (fits within 29-second API Gateway timeout) |
| Q8 — Presigned URL TTL | 60 seconds |
| Q9 — CI merge gate | GitHub branch protection blocks merges to main when CI fails |
| Q10 — Deployment | Manual deployment for Phase 1; automated deployment evaluated after MVP validation |
