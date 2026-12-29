# Requirements Document

## Introduction

항공자재 구매 담당자가 QuickBooks Desktop에서 발행한 구매발주(PO)의 진행 상태, 공급업체 주문 확인서(OA), 예상 선적일, 부분 배송·입고, 잔량 및 Follow-up 일정을 한 곳에서 빠르게 추적하는 웹 애플리케이션을 개발한다.

본 시스템은 QuickBooks를 대체하거나 공식 구매발주서·회계 문서를 생성하는 시스템이 아니다. 이미 발행된 PO를 추적하여 중복 입력, 불필요한 업무 및 납기 누락을 줄이는 것을 목표로 한다.

Phase 1은 PO Tracking System이며, Phase 2에서 Shelf Life Calculator를 독립된 모듈로 추가한다. 현재 프로젝트는 Mac에서 Kiro IDE로 개발하고 외장하드의 기존 프로젝트 폴더와 GitHub Private Repository를 사용한다. AWS 기본 리전은 us-east-2이다.

### Scope

#### Phase 1 (MVP)

- 수동 PO 등록·수정·조회 및 검색
- 하나의 PO에 여러 Line Item 등록
- OA 수령, Vendor ESD 및 고객 납기 관리
- 부분 배송, 부분 입고, Backorder 및 잔량 추적
- Follow-up 일정 및 지연 표시, 업무 대시보드
- Excel 내보내기, 변경 이력, 인증 및 접근 제어
- 로컬 개발·테스트 후 승인된 AWS 배포

#### Out of Scope (Phase 1)

- QuickBooks, Outlook, Microsoft Lists와의 실시간 연동 및 이메일 자동 발송
- 공식 PO, SO, Invoice 및 회계 데이터 생성·수정
- 자동 구매, 결제 및 공급업체 주문 실행
- 실제 인증서, 선적서류 및 OA PDF 업로드 기능(초기에는 참조 번호 또는 메모만 관리)
- Shelf Life Calculator 실제 구현(Phase 2)

### Decisions to Review Before Design Approval

- Confirm whether Phase 1 is for individual use first or multiple authorized colleagues.
- Confirm whether the default navigation and list columns match the user's actual purchasing workflow.
- Confirm which date warning thresholds should be configurable.
- Select the simplest appropriate AWS architecture after comparing estimated costs and security requirements.
- Confirm whether deployment should be manual initially or connected to the GitHub main branch after user approval.

### Spec Workflow and Approval Gates

1. Review this Requirements document with the User and resolve any open questions.
2. After requirements approval, create design.md, including data relationships, page layouts, workflow rules, architecture alternatives, security, and estimated costs. Show the PO Header → PO Line Item → Shipment/Receipt/Follow-up relationships explicitly.
3. After design approval, create tasks.md with incremental implementation and test milestones.
4. Do not implement application features until the requirements and design have been approved and the User authorizes implementation.
5. Develop and test locally first, retain GitHub history, and do not create, modify, delete, or deploy AWS resources without explicit approval.
6. After the PO Tracking System MVP is validated, start a separate Phase 2 Spec for Shelf Life Calculator.

## Glossary

| 용어 | 정의 |
|---|---|
| Our PO# | 회사가 공급업체에 발행한 고유 PO 번호 |
| Customer PO# | 해당 구매에 연결되는 고객 PO 번호 |
| PO Header | PO 공통 정보(Our PO#, 공급업체, 발주일 등) |
| PO Line Item | PO 내 개별 품목(라인 번호, P/N, QTY, UOM 등) |
| OA | Order Acknowledgement, 공급업체 주문 확인 |
| Vendor ESD | 공급업체가 안내한 예상 선적일 |
| Vendor ETA | 공급업체 또는 운송사가 안내한 예상 입고일 |
| Customer Due Date | 고객에게 요구되는 납품일. 공급업체 예상 선적일과 별개 |
| Follow-up | 공급업체에 진행 상태를 확인하는 후속 업무 |
| Shipped QTY | 공급업체가 실제 선적한 누적 수량 |
| Received QTY | 회사가 실제 입고 확인한 누적 수량 |
| Remaining to Ship | 유효 주문 수량 − 누적 선적 수량 |
| Remaining to Receive | 유효 주문 수량 − 누적 입고 수량 |
| Backorder | 아직 선적되지 않고 공급업체가 잔량으로 관리하는 주문 |
| Active PO | 취소 또는 종료되지 않은 추적 대상 PO |
| User | 인증된 업무 담당자 |
| Admin | 사용자와 접근 권한을 관리하는 관리자 |

## Requirements

### Requirement 1: PO 데이터 구조 및 등록

**User Story:** 구매 담당자로서 최소한의 정보를 빠르게 등록하고, 필요하면 세부 품목을 추가하여 하나의 PO를 일관되게 관리하고 싶다.

#### Acceptance Criteria

1.1 THE System SHALL store PO Headers and PO Line Items separately in a one-to-many relationship.

1.2 THE System SHALL provide a quick creation form requiring only Our PO#, Vendor, and PO Issue Date. A User MAY add Line Items during creation or later. A PO without Line Items SHALL be explicitly marked as header-only; quantitative status and remaining quantities SHALL NOT be inferred.

1.3 THE System SHALL support optional PO Header fields: Customer PO#, OA Expected Date, Vendor ESD, Vendor ETA, Customer Due Date, Next Follow-up Date, Buyer/Owner, and Notes.

1.4 THE System SHALL allow multiple Customer PO references on a PO and an optional Customer PO# and Customer Line# on each PO Line Item, since a vendor PO may cover multiple customer orders.

1.5 FOR EACH PO Line Item, THE System SHALL require a unique line identifier within the PO, Part Number, Ordered QTY, and UOM. Part Description, Manufacturer, Specification, Unit Price, Currency, Customer PO#, Customer Line#, Vendor ESD, Vendor ETA, Customer Due Date, and Notes SHALL be optional. Line-specific dates SHALL take precedence over header-level default dates.

1.6 WHEN a User submits a new PO, THE System SHALL trim surrounding whitespace from Our PO# and prevent duplicates using a database-level uniqueness constraint. Repeated submission SHALL NOT create a second PO. Multiple lines under the same PO SHALL remain valid.

1.7 THE System SHALL preserve PO numbers, Part Numbers, and reference numbers as text, including leading zeros and punctuation.

1.8 THE System SHALL validate required fields, valid dates, positive ordered quantities, nonnegative optional unit prices, and consistent UOM values. Unknown values SHALL remain blank instead of being invented.

1.9 WHEN a PO is created, THE System SHALL record its creator and creation timestamp and initialize its order status as Issued and OA status as Pending unless the User explicitly supplies a valid existing status.

1.10 THE System SHALL allow a User to open an existing PO and add or modify its Line Items without duplicating the PO Header.

### Requirement 2: 수정, 취소 및 변경 이력

**User Story:** 구매 담당자로서 신속하게 정보를 수정하면서 변경과 취소의 근거를 남기고 싶다.

#### Acceptance Criteria

2.1 THE System SHALL allow authorized Users to edit PO Header and Line Item information through a detail form and update commonly changed fields from the PO list without repeatedly opening individual pages.

2.2 WHEN a User saves a change, THE System SHALL apply the same data validation rules as creation and preserve previously entered data on validation failure.

2.3 THE System SHALL record the timestamp, User identifier, changed entity/field, previous value, new value, and optional reason for meaningful edits, including OA, dates, status, quantity and Follow-up changes.

2.4 THE System SHALL prevent silent hard deletion of POs, Line Items and shipment/receipt records. Cancellation or correction SHALL require confirmation, preserve historical information, and record a reason. Closed or cancelled PO records SHALL be read-only by default; an authorized reopening or correction SHALL be explicitly recorded.

2.5 THE System SHALL prevent stale browser data from silently overwriting a newer saved record. Conflicting updates SHALL prompt the User to refresh or review the latest record.

### Requirement 3: PO 검색 및 목록

**User Story:** 구매 담당자로서 필요한 PO와 후속 조치 대상을 몇 초 안에 확인하고 싶다.

#### Acceptance Criteria

3.1 THE System SHALL provide case-insensitive keyword search across Our PO#, Customer PO#, Vendor, Part Number, and Tracking#.

3.2 THE System SHALL support filters by Vendor, order status, OA status, Follow-up state, date ranges, and delay/risk state, plus sorting by PO number, dates and last updated time.

3.3 THE System SHALL display one row per PO in a default summary list and allow expansion or navigation to its individual Line Items. A separate line-level view or filter SHALL be available.

3.4 THE default PO list SHALL show Our PO#, Customer PO#, Vendor, PO Date, OA Status, Vendor ESD, Next Follow-up, Status, Remaining Quantity indicator, and Notes/last updated information. For POs with multiple different line dates, the list SHALL indicate the earliest outstanding relevant date or display Multiple, without implying that all items share a date.

3.5 THE System SHALL support rapid editing of OA status, Vendor ESD, Next Follow-up and Notes, subject to validation and audit history.

3.6 THE System SHALL offer pagination or virtualization and handle at least 10,000 PO Headers with multiple lines. The initial performance target SHALL be search results within 3 seconds under documented representative test conditions.

3.7 THE System SHALL preserve search and filter selections during the current browser session and allow one-click reset.

### Requirement 4: OA 관리

**User Story:** 구매 담당자로서 OA 미수령 주문을 식별하고 공급업체 확인 상태를 기록하고 싶다.

#### Acceptance Criteria

4.1 THE System SHALL manage OA status independently from shipment/receipt status, with Pending, Received, Overdue, and Not Required (with reason).

4.2 WHEN OA is received, THE System SHALL allow the User to record receipt date, optional reference number, and optional remarks. The receipt date SHALL default to today and be editable.

4.3 WHEN an active PO has no received OA and today is later than its recorded OA Expected Date, THE System SHALL flag it as Overdue. A missing expected date SHALL be shown as Pending/No Date rather than incorrectly flagged as Overdue.

4.4 THE System SHALL display and filter all active POs with pending or overdue OA and show OA receipt status in the PO list.

4.5 THE System SHALL retain OA receipt and revision history. Additional OA notes SHALL NOT overwrite the original receipt date unless an explicit correction is recorded.

4.6 IF a vendor separately confirms individual lines, THE System SHALL allow optional line-level OA confirmation or notes without requiring every PO to have line-level OA data.

### Requirement 5: Vendor ESD, ETA 및 고객 납기

**User Story:** 구매 담당자로서 공급업체 예상 선적일과 고객 납기일을 혼동하지 않고 관리하고 싶다.

#### Acceptance Criteria

5.1 THE System SHALL maintain distinct fields for Vendor ESD, Vendor ETA, and Customer Due Date at the PO/Line Item levels. None SHALL be automatically treated as equivalent.

5.2 THE System SHALL allow unknown or unconfirmed dates to remain blank and display them as TBD or Not Confirmed.

5.3 WHEN an ESD or ETA changes, THE System SHALL store its previous and new value, timestamp, User identifier, and optional reason.

5.4 THE System SHALL retain the first confirmed ESD and display changes in days compared with the original confirmed date and the previous confirmed date, when both dates are available.

5.5 IF a date is logically inconsistent (for example ESD before PO Issue Date or ETA before ESD), THE System SHALL display a clear warning and require correction or an explicitly recorded confirmation where the business situation legitimately permits it.

5.6 THE System SHALL calculate date comparisons using the configured business timezone (initial default America/Los_Angeles) and store audit timestamps consistently.

### Requirement 6: 부분 선적, 부분 입고 및 잔량 관리

**User Story:** 구매 담당자로서 분할 선적과 입고가 발생할 때 실제 받은 수량과 아직 남은 수량을 정확하게 확인하고 싶다.

#### Acceptance Criteria

6.1 THE System SHALL support multiple shipment and receipt events against each Line Item, recording quantity, actual date, optional Tracking#, optional reference number, notes, and User identifier. A shipment reference MAY be linked to more than one Line Item.

6.2 THE System SHALL calculate cumulative Shipped QTY and Received QTY from valid non-cancelled events and SHALL NOT permit manual double-counting of cumulative totals.

6.3 THE System SHALL calculate Effective Ordered QTY as Ordered QTY minus approved cancelled QTY, Remaining to Ship as Effective Ordered QTY minus Shipped QTY, and Remaining to Receive as Effective Ordered QTY minus Received QTY.

6.4 IF a User records a shipment or receipt that would exceed the applicable effective ordered quantity, THE System SHALL prevent silent over-quantity entry and require an authorized correction or an explicitly approved quantity increase with audit history. The System SHALL support partial cancellation of outstanding quantities without losing historical events.

6.5 IF a receipt is entered before its shipment was recorded, THE System SHALL prompt the User to reconcile the corresponding shipment quantity and date where known, or record a clearly identified shipment-unconfirmed receipt exception that can be resolved later. It SHALL NOT silently invent shipment dates.

6.6 THE System SHALL distinguish Shipped, Partially Shipped, Partially Received, and Received states. Receiving part of a line SHALL NOT mark the entire PO as fully received.

6.7 WHEN a PO has multiple lines, THE System SHALL derive its quantity completion from all active Line Items. It SHALL NOT sum quantities across different UOMs as if they were comparable. The PO summary SHALL show outstanding line counts or a per-UOM breakdown where appropriate.

6.8 THE System SHALL allow marking outstanding quantities as Backorder and recording revised ESD and notes.

6.9 THE System SHALL allow correction or cancellation of an individual shipment/receipt event with confirmation and audit history and recalculate the derived totals.

### Requirement 7: 주문 상태 관리

**User Story:** 구매 담당자로서 복잡한 실제 상황을 불필요한 상태 전환 제약 없이 추적하고 싶다.

#### Acceptance Criteria

7.1 THE System SHALL distinguish the operational order status (Issued/Open, Partially Shipped, Shipped, Partially Received, Received, Closed, Cancelled) from independent OA status and follow-up flags.

7.2 THE System SHALL support On Hold and Backorder as independent flags or substates, and allow a User to record a reason and optional next review date. A PO MAY have outstanding or received quantities while on hold.

7.3 THE System SHALL derive quantity-based status when adequate line-level quantity data exists. Header-only POs SHALL support manually recorded operational status with a clear indication that quantity tracking is unavailable.

7.4 THE System SHALL allow a PO to progress without mandatory OA receipt when the vendor ships without an OA. It SHALL retain the OA status separately.

7.5 THE System SHALL require actual shipment/receipt dates for recorded events when known and SHALL display unknown dates explicitly rather than inventing them.

7.6 WHEN all active quantities are received or validly cancelled, THE System SHALL mark quantitative completion and allow an authorized User to close the PO. It SHALL NOT automatically close a PO solely because its ESD or ETA has passed.

7.7 THE System SHALL preserve status change history and reasons for manual overrides, reopening and cancellation.

### Requirement 8: Follow-up 관리

**User Story:** 구매 담당자로서 오늘 확인할 주문과 기한이 지난 업무를 놓치지 않고, 다음 확인 일정을 지정하고 싶다.

#### Acceptance Criteria

8.1 THE System SHALL allow a Next Follow-up Date to be entered or updated from the PO list or detail view with minimal clicks, including for header-only POs. A Line Item MAY also have a specific follow-up task.

8.2 THE System SHALL maintain one or more Follow-up records per PO/Line Item, supporting due date, optional contact method, contact person, notes, completion date, and optional completion notes.

8.3 THE System SHALL display separate lists/counts for Overdue (due before today and incomplete), Due Today, Upcoming, and No Date.

8.4 WHEN a Follow-up is completed, THE System SHALL retain the history and allow the User to schedule the next date. The PO summary SHALL reflect the earliest outstanding follow-up date if multiple tasks exist.

8.5 THE System SHALL show a dedicated follow-up work queue across all active POs with search, sort, date-range filters and quick links to edit the relevant PO.

8.6 THE System SHALL NOT send emails to vendors or customers automatically during Phase 1. In-app indicators and queues are sufficient for the initial release.

### Requirement 9: 납기 지연 및 위험 모니터링

**User Story:** 구매 담당자로서 공급업체 납기 지연과 고객 납기 위험을 각각 판단하여 우선순위를 정하고 싶다.

#### Acceptance Criteria

9.1 WHEN a Vendor ESD has passed and the relevant PO/Line Item still has quantity remaining to ship, THE System SHALL flag Vendor Shipment Overdue. For header-only records, the manually recorded shipment state SHALL be used.

9.2 WHEN Vendor ETA has passed and quantity remains to receive (or a header-only record has not been received), THE System SHALL flag Vendor Delivery Overdue.

9.3 WHEN Vendor ESD or ETA has been revised later than the first confirmed date, THE System SHALL display the delay in days even if the revised forecast has not yet passed.

9.4 WHEN a known Customer Due Date is within a configurable warning window (initial default 7 calendar days) and the relevant order is not completed, THE System SHALL flag Customer Due Date At Risk. WHEN the date has passed and outstanding work remains, THE System SHALL flag Customer Due Date Overdue.

9.5 IF a known Vendor ESD or Vendor ETA falls after Customer Due Date, THE System SHALL display a potential customer delay warning. The System SHALL NOT claim actual customer delivery confirmation because outbound customer shipments are outside the Phase 1 scope.

9.6 THE System SHALL exclude closed/cancelled records from active delay counts and distinguish missing dates from actual delays.

9.7 THE System SHALL present actionable delay indicators in the PO list and dashboard, with click-through filters.

### Requirement 10: 대시보드 및 사용자 인터페이스

**User Story:** 구매 담당자로서 시스템에 로그인했을 때 지금 해야 할 업무를 먼저 확인하고 빠르게 처리하고 싶다.

#### Acceptance Criteria

10.1 THE System SHALL provide a responsive desktop-first UI with navigation for Dashboard, PO List, Follow-up, and Settings. Future modules SHALL be able to add navigation entries.

10.2 THE Dashboard SHALL show counts for Active POs, Pending OA, OA Overdue, Follow-up Today, Follow-up Overdue, Vendor Shipment Overdue, and Customer Due Date At Risk/Overdue.

10.3 WHEN a User clicks a KPI card, THE System SHALL navigate to the relevant filtered work list.

10.4 THE Dashboard SHALL display prioritized actionable orders and recently modified POs. Charts MAY supplement but SHALL NOT replace work queues.

10.5 THE System SHALL refresh data after successful edits and provide a manual refresh control. IF scheduled refresh is implemented, it SHALL preserve unsaved edits.

10.6 THE System SHALL use consistent date formatting, status labels and accessible indicators that do not rely on color alone. Labels for PO, OA, ESD, ETA, QTY and UOM SHALL be displayed in familiar business English.

10.7 THE System SHALL provide clear loading, empty, success and error states and prevent repeated form submissions.

### Requirement 11: Excel Export

**User Story:** 구매 담당자로서 현재 조회한 PO를 Excel로 내려받아 분석할 수 있기를 원한다.

#### Acceptance Criteria

11.1 THE System SHALL export currently filtered data to an .xlsx file with one sheet for PO Headers and one for Line Items, when present. The export SHALL include only records that the authenticated User is authorized to access.

11.2 THE Header sheet SHALL include Our PO#, Customer PO#, Vendor, PO Date, OA Status, OA Receipt Date, Vendor ESD, Vendor ETA, Customer Due Date, Next Follow-up, Order Status, Buyer/Owner, Notes, and Last Updated.

11.3 THE Line Items sheet SHALL include Our PO#, Line#, Customer PO#, Customer Line#, Part Number, Description, Manufacturer, Specification, Ordered QTY, Cancelled QTY, UOM, Unit Price, Currency, Vendor ESD, Vendor ETA, Customer Due Date, Shipped QTY, Received QTY, Remaining to Ship, Remaining to Receive, Tracking references, status and notes.

11.4 THE System SHALL export PO numbers and Part Numbers as text with leading zeros preserved and ensure that user-provided text is not interpreted as an executable spreadsheet formula.

11.5 THE System SHALL name the file PO_Export_YYYYMMDD_HHMMSS.xlsx and show a clear warning if no records are available. The initial performance target SHALL be exporting 10,000 PO Headers within 10 seconds under documented representative test conditions, or provide progress for larger exports.

### Requirement 12: 인증, 권한 및 데이터 보안

**User Story:** 사용자는 업무 데이터가 승인된 사용자에게만 공개되며 안전하게 저장되기를 원한다.

#### Acceptance Criteria

12.1 THE System SHALL require authenticated access to all operational pages and APIs in any deployed environment that stores or handles business data.

12.2 THE System SHALL initially support an authorized individual user and define extensibility for shared-team access with clearly documented Admin and User permissions. Whether multiple users share the same orders or access is owner-scoped SHALL be explicitly approved before team access is enabled.

12.3 THE System SHALL validate authorization on the server, including read, edit, export and administrative actions. Hiding UI controls alone SHALL NOT be treated as authorization.

12.4 THE System SHALL use a supported identity provider or authentication implementation, HTTPS in deployed environments, secure session handling, and encrypted data at rest using suitable cloud service settings.

12.5 THE System SHALL store data persistently across browser refresh, application restart and deployment. A browser-only database or temporary file SHALL NOT be the source of truth for a deployed multi-user system.

12.6 THE System SHALL define and document backup, recovery, and deletion/retention practices appropriate to the selected architecture, including how recovery is tested.

12.7 THE System SHALL NOT write AWS credentials, GitHub tokens, passwords, authentication caches, real company data, or local database files into the source repository. .gitignore and a sample environment file with placeholders SHALL be created before implementation files are committed.

12.8 THE System SHALL use synthetic test data during initial development and deployment testing. Real company PO data SHALL NOT be uploaded to AWS or GitHub until permission, access controls and the applicable company data policy are confirmed.

### Requirement 13: Phase 2 Shelf Life Calculator 확장 준비

**User Story:** 구매 담당자로서 향후 별도의 Shelf Life Calculator를 같은 웹사이트에서 사용하고 싶다.

#### Acceptance Criteria

13.1 THE System SHALL use a modular application structure that allows a Shelf Life Calculator page to be added without redesigning the PO Tracking data model.

13.2 THE System SHALL reuse common navigation, authentication, layout and configuration where appropriate, while keeping PO tracking and Shelf Life calculation logic independently testable.

13.3 THE System SHALL retain Part Numbers and related product identifiers in a form that can be referenced by a future Shelf Life module, without requiring an unnecessary shared product master for the MVP.

13.4 Phase 2 SHALL be specified and approved separately. Its expected functions include DOM, DOE, Total Shelf Life, remaining percentage, configurable acceptance threshold (initial default 75%), threshold date, and invalid-date/inconsistent-input validation. The Phase 1 implementation SHALL NOT introduce unapproved Phase 2 functionality.

### Requirement 14: AWS, GitHub 및 개발·배포 원칙

**User Story:** 개발자는 비용과 권한을 통제하면서 안정적으로 개발하고, 모든 중요한 변경 이력을 GitHub에 남기고 싶다.

#### Acceptance Criteria

14.1 THE project SHALL use the existing local project folder on the external drive and the existing GitHub Private Repository aws-web-project. THE System SHALL NOT create another repository or change its visibility without approval.

14.2 THE proposed AWS architecture SHALL use us-east-2 as the default workload region and be reviewed for supported services, security, operational complexity and cost. THE design SHALL compare practical options, including a low-cost managed/serverless architecture versus a conventional server/database architecture, rather than mandate EC2, ECS, RDS, DynamoDB, S3 or any specific paid service before review.

14.3 BEFORE any AWS resource is created, modified or deleted, Kiro SHALL present the intended actions, region, permissions, estimated recurring and usage-based costs, potential free-tier restrictions, and cleanup/rollback procedure for explicit User approval.

14.4 Kiro SHALL use the configured AWS MCP Server with the kiro-dev AWS profile where appropriate to validate the account context and AWS architecture, using read-only operations during planning. Root credentials and unnecessarily broad IAM permissions SHALL NOT be requested or used.

14.5 THE deployment design SHALL include secure secret handling, least-privilege permissions, reproducible deployment instructions, and infrastructure-as-code or equivalent version-controlled deployment definitions where practical.

14.6 THE System SHALL be developed and tested locally before deployment. Local testing SHALL use synthetic data and SHALL NOT require creation of paid AWS resources.

14.7 THE development workflow SHALL preserve requirements, design, tasks, source code, test cases, and meaningful commit history in GitHub. Each commit SHALL have a descriptive message. No secrets or real business data SHALL be committed.

14.8 THE design SHALL evaluate GitHub-based automated deployment. Automatic deployment SHALL NOT be enabled before its target environment, approval gates and cost implications are approved. Application release approval and infrastructure provisioning approval SHALL be treated separately.

14.9 THE documentation SHALL include setup/run instructions, environment configuration, deployment/rollback instructions, architecture decisions, and known limitations.

### Requirement 15: 검증 및 개발 완료 기준

**User Story:** 구매 담당자로서 실제 업무에 적용하기 전에 정확성과 입력 편의성을 검증하고 싶다.

#### Acceptance Criteria

15.1 THE System SHALL include automated unit/integration tests for validation, database persistence, duplicate PO prevention, date comparisons, quantity calculations, partial shipment/receipt, cancellation, status transitions, OA status, Follow-up logic, Excel export, and permission boundaries.

15.2 THE System SHALL include approximately 20 synthetic test POs covering single-line and multi-line orders, multiple customer references, multiple UOMs, partial shipment and receipt, missing/unconfirmed dates, changed ESD, overdue OA, overdue Follow-up, Backorder, On Hold and cancelled/closed orders.

15.3 THE test cases SHALL verify that:
- A duplicate Our PO# cannot be created, but multiple lines within a PO can be created.
- Ordering 20 EA, shipping 8 EA and receiving 5 EA produces Remaining to Ship = 12 EA and Remaining to Receive = 15 EA.
- Partial receipt does not mark an entire PO as received or closed.
- A missing ESD is not classified as overdue.
- An updated ESD retains its original value in history.
- OA status remains independent from actual shipment status.
- Overdue Follow-up does not disappear until completed or rescheduled.
- Quantities in different UOMs are not incorrectly added together.
- Unauthorized requests cannot read, modify, or export protected records.
- Saved records remain available after application restart.

15.4 THE System SHALL be verified through a local end-to-end test of PO creation, editing, partial shipment/receipt, follow-up completion, search, dashboard filtering, and Excel export.

15.5 THE completed MVP SHALL meet all approved acceptance criteria, have no known blocking defects, and include a test report with actual results and known limitations before AWS deployment is requested.
