# Implementation Plan: PO Tracking System MVP

## Overview

Build a full-stack PO tracking web app: React + TypeScript frontend, AWS SAM backend (Lambda + API Gateway + DynamoDB), deployed to AWS. Work proceeds through 8 phases from local scaffolding to production deployment. Each task is self-contained and testable; complete them in order and check off as verified.

## Tasks

### Phase 1: Project Scaffolding

- [ ] 1. **T01** Initialize React + TypeScript + Vite project (`npm create vite@latest`)
- [ ] 2. **T02** Install dependencies: `react-router-dom`, `@tanstack/react-query`, `axios`, `dayjs`
- [ ] 3. **T03** Create folder structure: `src/components`, `src/hooks`, `src/types`, `src/pages`
- [ ] 4. **T04** Add `.env.local` and `.env.production` to `.gitignore` (already present; verify)
- [ ] 5. **T05** Create `src/types/po.ts` with TypeScript interfaces for POHeader, POLineItem, ShipmentEvent, ReceiptEvent
- [ ] 6. **T06** Create `src/hooks/useAPI.ts` — Axios instance with `x-api-key` header from env var

### Phase 2: AWS Backend Infrastructure

- [ ] 7. **T07** Create `template.yaml` (AWS SAM) defining:
  - ApiLambda function (Node.js current LTS)
  - API Gateway HTTP API with `x-api-key` usage plan
  - DynamoDB `POTracker` table (on-demand, PK=`pk` String, SK=`sk` String)
  - GSI-Status (`gsi1pk`, `gsi1sk`)
  - GSI-Vendor (`gsi2pk`, `gsi2sk`)
  - IAM role for ApiLambda (DynamoDB least-privilege on table ARN)
- [ ] 8. **T08** Create `backend/src/index.ts` — ApiLambda entry point with route dispatcher
- [ ] 9. **T09** Create `backend/src/handlers/po.ts` — GET /pos, POST /pos, GET /pos/{id}, PATCH /pos/{id}, DELETE /pos/{id}
- [ ] 10. **T10** Create `backend/src/handlers/lines.ts` — GET/POST/PATCH/DELETE line items
- [ ] 11. **T11** Create `backend/src/handlers/events.ts` — POST shipment and receipt events
- [ ] 12. **T12** Create `backend/src/lib/dynamo.ts` — DynamoDB client wrapper (supports local endpoint override)
- [ ] 13. **T13** Create `backend/src/lib/quantities.ts` — `computeLineSummary()`: derives shippedQty, receivedQty, remainingToShip, remainingToReceive
- [ ] 14. **T14** Create `backend/src/lib/status.ts` — `deriveOrderStatus()`: computes POHeader orderStatus from all line summaries
- [ ] 15. **T15** Add `GET /health` route — returns `{ status: "ok", timestamp }` (no auth)

### Phase 3: Local DynamoDB Testing

- [ ] 16. **T16** Start DynamoDB Local (Docker) and create `POTracker` table with `aws dynamodb create-table` using local endpoint
- [ ] 17. **T17** Run `sam local start-api` and verify `GET /health` returns 200
- [ ] 18. **T18** Test `POST /pos` creates a PO header in DynamoDB Local; verify with `GET /pos/{id}`
- [ ] 19. **T19** Test `POST /pos/{id}/lines` adds a line item; verify quantities via `GET /pos/{id}`
- [ ] 20. **T20** Test partial shipment: POST shipment → verify remainingToShip decreases correctly
- [ ] 21. **T21** Test partial receipt: POST receipt → verify remainingToReceive decreases correctly
- [ ] 22. **T22** Test duplicate PO# returns 409
- [ ] 23. **T23** Test over-quantity shipment returns 422

### Phase 4: Frontend — PO List

- [ ] 24. **T24** Create `ListPage.tsx` — fetches `GET /pos`, renders paginated table
- [ ] 25. **T25** Add columns: Our PO#, Customer PO#, Vendor, PO Date, OA Status, Vendor ESD, Next Follow-up, Order Status, Notes
- [ ] 26. **T26** Add search bar (filters by ourPoNumber, vendor client-side for MVP)
- [ ] 27. **T27** Add status filter dropdown
- [ ] 28. **T28** Add "New PO" button that opens `POForm` modal
- [ ] 29. **T29** Row click navigates to `/po/:id`

### Phase 5: Frontend — PO Detail

- [ ] 30. **T30** Create `DetailPage.tsx` — fetches `GET /pos/{id}`, shows header + lines + events
- [ ] 31. **T31** Show PO Header fields with inline edit (PATCH /pos/{id})
- [ ] 32. **T32** Show line items table with Ordered QTY, Shipped QTY, Received QTY, Remaining to Ship, Remaining to Receive
- [ ] 33. **T33** "Add Line" button opens `LineItemForm`
- [ ] 34. **T34** "Record Shipment" / "Record Receipt" buttons per line open `ShipmentForm`
- [ ] 35. **T35** Show OA status with quick-edit (Pending → Received)
- [ ] 36. **T36** Show Next Follow-up Date with overdue highlight (red if past today)

### Phase 6: Synthetic Data & End-to-End Test

- [ ] 37. **T37** Create `scripts/seed.ts` — inserts ~10 synthetic POs covering: single-line, multi-line, partial shipment, overdue OA, overdue follow-up, closed, cancelled
- [ ] 38. **T38** Run seed script against DynamoDB Local; verify all POs appear in the list
- [ ] 39. **T39** Manually test: create PO → add lines → record shipment → record receipt → verify quantities
- [ ] 40. **T40** Verify order status auto-updates: Open → Partially Shipped → Shipped → Partially Received → Received
- [ ] 41. **T41** Verify overdue follow-up indicator appears for a PO with nextFollowUpDate in the past

### Phase 7: AWS Deployment (when local tests pass)

- [ ] 42. **T42** Run `sam deploy --guided` to provision API Gateway, Lambda, DynamoDB in us-east-2
- [ ] 43. **T43** Verify `GET /health` on the deployed API URL returns 200
- [ ] 44. **T44** Run seed script against deployed DynamoDB table
- [ ] 45. **T45** Set `VITE_API_BASE_URL` to the deployed API URL in `.env.production`
- [ ] 46. **T46** Run `npm run build` and test `npm run preview` against the deployed backend
- [ ] 47. **T47** (Optional) Deploy frontend to Cloudflare Pages or Render

### Phase 8: Documentation & Commit

- [ ] 48. **T48** Update `README.md` with: local setup instructions, environment variables, how to run, how to deploy
- [ ] 49. **T49** Review all files for secrets before committing
- [ ] 50. **T50** Commit completed implementation following git-workflow rules

## Task Dependency Graph

```
T01 → T02 → T03 → T04 → T05 → T06
                              ↓
T07 → T08 → T09 ─────────────→ T16 → T17 → T18 → T19 → T20 → T21 → T22 → T23
      T08 → T10 ↗
      T08 → T11 ↗
      T08 → T12 ↗
      T08 → T13 ↗
      T08 → T14 ↗
      T08 → T15 ↗

T06 → T24 → T25 → T26 → T27 → T28 → T29   (Phase 4, requires T09)
T06 → T30 → T31 → T32 → T33 → T34 → T35 → T36   (Phase 5, requires T09–T11)

T23 + T29 + T36 → T37 → T38 → T39 → T40 → T41   (Phase 6)

T41 → T42 → T43 → T44 → T45 → T46 → T47   (Phase 7)

T46 → T48 → T49 → T50   (Phase 8)
```

## Notes

- **Environment variables:** Never commit `.env.local` or `.env.production`. Use `.env.example` as a placeholder template.
- **DynamoDB Local:** Phases 3 and 6 require Docker running with DynamoDB Local on port 8000. The Lambda client reads `DYNAMODB_ENDPOINT` from the environment to switch between local and AWS.
- **API key:** The `x-api-key` header value must be set in both the SAM template (for API Gateway) and the frontend env var (`VITE_API_KEY`). Do not hardcode it.
- **Status derivation:** `deriveOrderStatus()` (T14) must be called after every shipment/receipt event write to keep `orderStatus` consistent; it is not computed at read time.
- **Phase 7 prerequisite:** All Phase 3 and Phase 6 tests must pass before running `sam deploy`.
- **Post-MVP backlog** (out of scope for this release): Excel export, audit/change history, dashboard KPI cards, Cognito authentication + MFA, customer due-date at-risk indicators, backorder tracking, OpenSearch full-text search, Shelf Life Calculator.
