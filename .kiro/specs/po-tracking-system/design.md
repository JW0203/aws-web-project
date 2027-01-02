# PO Tracker design

## Overview

This document describes the local MVP and its tested behavior. The [requirements](requirements.md) define the user workflows. The [task list](tasks.md) separates completed work from deployment prerequisites.

## Architecture

| Component | Local implementation | Responsibility |
| --- | --- | --- |
| Browser | React, TypeScript, Vite on port 5173 | Render the dashboard, edit POs, and calculate alerts using the local date. |
| HTTP adapter | Node.js on port 3001 | Check the host and origin, then translate requests into Lambda events. |
| Request handler | TypeScript compiled for Node.js | Authenticate requests, match routes, validate changes, and call DynamoDB. |
| Storage | DynamoDB Local in Docker on port 8000 | Store headers, lines, and any historical events in the POTracker table. |
| Supervisor | Python on macOS | Start, monitor, and stop the managed Node.js and Vite processes. |

The browser uses Axios through [useAPI.ts](../../../frontend/src/hooks/useAPI.ts). The local adapter invokes the same [handler](../../../backend/src/index.ts) used by the Lambda deployment package. Local development does not require a running AWS service.

### Local operation and security

Follow the [local setup instructions](../../../README.md#quick-start-local) before starting the application.

```bash
bash scripts/start-local.sh
python3 scripts/po-local.py status
python3 scripts/po-local.py restart
bash scripts/stop-local.sh
```

The [supervisor](../../../scripts/po-local.py) checks ports, prepares the local database connection, compiles the backend, and monitors its children. It uses a lock to prevent duplicate supervisors and writes logs under `.runtime/`. Stopping the application leaves DynamoDB running. The alternate test ports share the same database.

The local adapter accepts loopback hosts and restricts browser origins. It supplies a random per-process key to the handler. The browser receives no API key. The handler exempts health checks and preflight requests from authentication and rejects data requests with missing or invalid credentials.

The [response serializer](../../../backend/src/lib/response.ts) omits known legacy private fields. It cannot detect confidential text in notes. Use synthetic data throughout development and demonstrations.

### Cloud deployment boundaries

The [deployment script](../../../infra/deploy.sh) targets DynamoDB, IAM, Lambda, and an API Gateway HTTP API in `us-east-2`. The cloud path has not been verified against live AWS resources. Hosted browser authentication remains unresolved. Do not expose a server credential through a frontend environment variable.

## Components and Interfaces

### HTTP interface

The handler matches the HTTP method and `rawPath`, including events from the API Gateway default route that lack named path parameters.

| Method | Path | Behavior |
| --- | --- | --- |
| GET | `/health` | Report handler availability and numbered-line support. |
| GET | `/pos` | List headers with optional status and PO number filters. |
| GET | `/pos?tracking=1` | Return headers with compact line summaries for the dashboard. |
| POST | `/pos` | Create a header and optional initial lines. |
| GET | `/pos/{id}` | Return the header, numerically sorted lines, and legacy events. |
| PATCH | `/pos/{id}` | Update permitted header fields using the current version. |
| DELETE | `/pos/{id}` | Mark the order as cancelled. |
| POST | `/pos/{id}/lines` | Append a numbered line. |
| PATCH | `/pos/{id}/lines/{lineId}` | Update a line, including receipt and AOG changes. |
| DELETE | `/pos/{id}/lines/{lineId}` | Mark the line as cancelled. |

The detail response includes all lines returned by the order query. There is no separate line-list endpoint. New shipment and receipt event endpoints are not part of this API.

### Dashboard and detail views

[ListPage.tsx](../../../frontend/src/pages/ListPage.tsx) requests tracking data on load and refresh. The backend scans all pages, groups lines by partition key, and returns line IDs, ETAs, statuses, and AOG flags alongside each header.

[dashboard.ts](../../../frontend/src/dashboard.ts) produces one summary per PO. The five card counts use the complete set of summaries. The table filters and sorts those summaries according to [R4](requirements.md#requirement-4-prioritize-outstanding-orders).

- The OA clock counts weekdays after the issue date. The delivery clock counts calendar days. Both use the browser's current local date.
- A line inherits the header ETA when its own ETA is empty. The earliest outstanding ETA determines lateness. Every outstanding ETA participates in the Due Today check.
- For example, if one outstanding line was due yesterday and another is due today, the PO contributes once to each delivery card. The table shows one row with both indicators.
- Receipt progress counts received lines over all non-cancelled lines. An open header without lines displays No lines.

[DetailPage.tsx](../../../frontend/src/pages/DetailPage.tsx) loads the selected order at `/po/:id`. It provides header and line forms, AOG and Received checkboxes, follow-up indicators, and historical event details. After a successful checkbox update, the page reloads the order.

## Data Models

The partition key is `pk = PO#<ourPoNumber>`. The sort key `sk` identifies the record within the order. The UI labels the internal field `ourPoNumber` as PO#.

| Record | Sort key | Purpose |
| --- | --- | --- |
| Header | `HEADER` | Store order dates, OA status, buyer, notes, order status, and version. |
| Line | `LINE#<lineId>` | Store the line number, schedule, AOG flag, notes, status, and receipt metadata. |
| Legacy shipment | `SHIP#<lineId>#<eventId>` | Display historical shipment information. |
| Legacy receipt | `RECV#<lineId>#<eventId>` | Display historical receipts and recognize eligible earlier receipts. |

New tables define one secondary index, `GSI-Status`. Header records use `gsi1pk` for order status and initialize `gsi1sk` from the issue date. The status-filtered list uses this index. The dashboard uses a separate scan.

### Header writes

[PO handlers](../../../backend/src/handlers/po.ts) use a conditional put for a header-only order. With initial lines, a transaction inserts the header and up to 99 lines. Each put checks that the target record does not exist.

The header starts at version 1 with an open order status. The form supplies the local issue date. If the API receives no issue date, it defaults to the UTC date. Header updates check the submitted version and increment it on success. Cancelling a PO updates its status and retains the records.

OA receipt is independent of order status. A received OA requires a valid calendar date. The form sends the local date when the checkbox changes to checked. Reversing receipt clears the date. Unrelated edits omit the OA transition fields. Optional schedule fields can be cleared with empty strings.

### Line writes and receipt history

[Line handlers](../../../backend/src/handlers/lines.ts) read the order consistently, reject changes to closed or cancelled orders, and check the line version for edits. A transaction writes the line and updates the header with a version condition. A conflicting write returns HTTP 409 so the user can reload.

- A new line uses the largest existing numeric line ID plus one, padded to at least two digits.
- The first nonempty line ESD is retained in `firstConfirmedEsd`. Later changes update the current ESD.
- Entering Received sets `receivedAt` and saves `previousStatus`. Undoing receipt through the checkbox requests `restorePrevious` and removes the receipt metadata.
- Historical receipt records can supply a receipt date for a line already marked received or belonging to a received order. The `receiptManaged` flag prevents historical data from overriding an explicit reversal.

When a line is added or its status changes, the first matching rule determines the header status. Cancelled lines do not participate.

| Active lines | Result |
| --- | --- |
| None | CANCELLED |
| All received | RECEIVED |
| Any received or partially received | PARTIALLY_RECEIVED |
| All shipped | SHIPPED |
| Any remaining status other than open | PARTIALLY_SHIPPED |
| All open | OPEN |

A newly created header without lines starts open. Editing only notes, dates, or AOG preserves the existing order status.

### Known limits

The dashboard scans the table and filters results in memory. The ordinary list endpoint limits results but does not return a continuation token. The detail query reads one page, and line mutations reject orders that require another page. Revisit these limits before using large datasets.

## Correctness Properties

Each property describes an observable rule. Numeric references correspond to the criteria in [requirements.md](requirements.md), where 1.1 denotes R1.1.

### Property 1: Unique registration

A duplicate PO number cannot overwrite an existing order. A failed initial transaction leaves no new lines behind.

**Validates: Requirements 1.1, 1.3**

### Property 2: Independent receipts

Recording an OA leaves line receipt states unchanged. Reversing a line receipt restores its previous status when available.

**Validates: Requirements 2.2, 3.3**

### Property 3: Receipt progress

The number of received lines never exceeds the number of non-cancelled lines. Cancelling an open line removes it from the denominator.

**Validates: Requirements 3.5**

### Property 4: Order protection

A line mutation on a closed or cancelled PO cannot change the order or its lines.

**Validates: Requirements 3.6**

### Property 5: Alert counts

A pending OA becomes overdue on the fourth weekday after issue. Multiple late lines count once per PO. A separate line due today can place the same PO on both delivery cards.

**Validates: Requirements 2.3, 2.4, 4.1, 4.4**

## Error Handling

| Response | Example | Expected recovery |
| --- | --- | --- |
| 400 Bad Request | Invalid PO number or inconsistent OA date | Correct the input and resubmit. |
| 401 Unauthorized | Missing or invalid server key | Check server configuration without exposing the key to the browser. |
| 404 Not Found | Unknown route or missing PO | Verify the path or refresh the order list. |
| 409 Conflict | Duplicate PO, stale version, or locked order | Review the current order before retrying. Do not retry a prohibited change. |
| 500 Internal Server Error | Unexpected storage failure | Inspect server logs and verify the saved state before retrying. |

If a required application port is occupied, the supervisor stops startup and leaves the existing listener alone.

## Testing Strategy

- **Backend tests** exercise validation, authentication, routing, version checks, and transaction construction with mocked DynamoDB calls.
- **Frontend tests** cover ETA boundaries, OA weekday counting, dashboard priority, receipt progress, and clearing optional dates.
- **Supervisor tests** exercise process isolation, startup checks, and recovery using disposable child processes.
- **Manual browser checks** use synthetic orders in DynamoDB Local. Verify each card against the expected PO, remove only the temporary records, and compare the final database state with the original snapshot.

See the [verification record](tasks.md#verification-record) for results and the [local test commands](../../../README.md#continuous-integration) for reproduction.

[PO Tracker CI](../../../.github/workflows/ci.yml) runs on Ubuntu with Node.js 22 and Python 3. It installs locked dependencies, compiles and tests the backend, tests and builds the frontend, and tests the supervisor. The workflow has read-only repository contents access and no deployment step.
