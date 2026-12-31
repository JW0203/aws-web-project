# Requirements Document

## Introduction

Develop a web application that allows an aerospace-materials procurement specialist to track, in one place, the status of purchase orders (POs) issued in QuickBooks Desktop, supplier order acknowledgements (OAs), estimated shipping dates, partial shipments and receipts, remaining quantities, and follow-up schedules.

This system is not intended to replace QuickBooks or create official purchase orders or accounting documents. Its purpose is to track already-issued POs and reduce duplicate entry, unnecessary work, and missed delivery dates.

Phase 1 is the PO Tracking System. Phase 2 will add the Shelf Life Calculator as an independent module. The project is developed on macOS with Kiro IDE, using the existing project folder on an external drive and the GitHub private repository. The default AWS Region is us-east-2.

### Scope

#### Phase 1 (MVP)

- Manual PO creation, editing, viewing, and search
- Multiple Line Items under one PO
- OA receipt, Vendor ESD, and customer due-date management
- Partial shipments, partial receipts, Backorders, and remaining-quantity tracking
- Follow-up schedules, delay indicators, and an operational dashboard
- Excel export, change history, authentication, and access control
- AWS deployment only after local development, testing, and explicit approval

#### Out of Scope (Phase 1)

- Real-time integrations with QuickBooks, Outlook, or Microsoft Lists, and automatic email sending
- Creation or modification of official POs, SOs, invoices, or accounting data
- Automated purchasing, payment, or supplier-order execution
- Uploading actual certificates, shipping documents, or OA PDFs (the initial release manages only reference numbers or notes)
- Actual implementation of the Shelf Life Calculator (Phase 2)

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

| Term | Definition |
|---|---|
| Our PO# | The unique PO number issued by the company to a supplier |
| Customer PO# | The customer PO number associated with the purchase |
| PO Header | Information shared by the PO, such as Our PO#, supplier, and issue date |
| PO Line Item | An individual item within a PO, such as line number, P/N, QTY, and UOM |
| OA | Order Acknowledgement; supplier confirmation of the order |
| Vendor ESD | Estimated shipping date provided by the supplier |
| Vendor ETA | Estimated arrival date provided by the supplier or carrier |
| Customer Due Date | The date required for delivery to the customer; separate from the supplier's estimated shipping date |
| Follow-up | A task to check order progress with the supplier |
| Shipped QTY | Cumulative quantity actually shipped by the supplier |
| Received QTY | Cumulative quantity actually received by the company |
| Remaining to Ship | Effective ordered quantity minus cumulative shipped quantity |
| Remaining to Receive | Effective ordered quantity minus cumulative received quantity |
| Backorder | Outstanding quantity that the supplier has not yet shipped and is tracking as a balance |
| Active PO | A PO that has not been cancelled or closed and remains subject to tracking |
| User | An authenticated business user |
| Admin | A user who manages users and access permissions |

## Requirements

### Requirement 1: PO Data Structure and Registration

**User Story:** As a procurement specialist, I want to enter the minimum required information quickly and add detailed items when needed so that I can manage each PO consistently.

#### Acceptance Criteria

1.1 THE System SHALL store PO Headers and PO Line Items separately in a one-to-many relationship.

1.2 THE System SHALL provide a quick creation form requiring only Our PO#. The issue date defaults to today. Do not collect supplier names or identifiers. A User MAY add Line Items during creation or later. A PO without Line Items SHALL be explicitly marked as header-only; quantitative status and remaining quantities SHALL NOT be inferred.

1.3 THE System SHALL support optional PO Header fields: Customer PO#, OA Expected Date, Vendor ESD, Vendor ETA, Customer Due Date, Next Follow-up Date, Buyer/Owner, and Notes.

1.4 THE System SHALL allow multiple Customer PO references on a PO and an optional Customer PO# and Customer Line# on each PO Line Item, since a vendor PO may cover multiple customer orders.

1.5 FOR EACH PO Line Item, THE System SHALL require a unique line identifier within the PO, Part Number, Ordered QTY, and UOM. Part Description, Manufacturer, Specification, Unit Price, Currency, Customer PO#, Customer Line#, Vendor ESD, Vendor ETA, Customer Due Date, and Notes SHALL be optional. Line-specific dates SHALL take precedence over header-level default dates.

1.6 WHEN a User submits a new PO, THE System SHALL trim surrounding whitespace from Our PO# and prevent duplicates using a database-level uniqueness constraint. Repeated submission SHALL NOT create a second PO. Multiple lines under the same PO SHALL remain valid.

1.7 THE System SHALL preserve PO numbers, Part Numbers, and reference numbers as text, including leading zeros and punctuation.

1.8 THE System SHALL validate required fields, valid dates, positive ordered quantities, nonnegative optional unit prices, and consistent UOM values. Unknown values SHALL remain blank instead of being invented.

1.9 WHEN a PO is created, THE System SHALL record its creator and creation timestamp and initialize its order status as Issued and OA status as Pending unless the User explicitly supplies a valid existing status.

1.10 THE System SHALL allow a User to open an existing PO and add or modify its Line Items without duplicating the PO Header.

### Requirement 2: Editing, Cancellation, and Change History

**User Story:** As a procurement specialist, I want to update information quickly while retaining the reason and history for changes and cancellations.

#### Acceptance Criteria

2.1 THE System SHALL allow authorized Users to edit PO Header and Line Item information through a detail form and update commonly changed fields from the PO list without repeatedly opening individual pages.

2.2 WHEN a User saves a change, THE System SHALL apply the same data validation rules as creation and preserve previously entered data on validation failure.

2.3 THE System SHALL record the timestamp, User identifier, changed entity/field, previous value, new value, and optional reason for meaningful edits, including OA, dates, status, quantity and Follow-up changes.

2.4 THE System SHALL prevent silent hard deletion of POs, Line Items and shipment/receipt records. Cancellation or correction SHALL require confirmation, preserve historical information, and record a reason. Closed or cancelled PO records SHALL be read-only by default; an authorized reopening or correction SHALL be explicitly recorded.

2.5 THE System SHALL prevent stale browser data from silently overwriting a newer saved record. Conflicting updates SHALL prompt the User to refresh or review the latest record.

### Requirement 3: PO Search and List

**User Story:** As a procurement specialist, I want to find the required POs and follow-up items within seconds.

#### Acceptance Criteria

3.1 THE System SHALL provide case-insensitive keyword search across Our PO#, Customer PO#, Part Number, and Tracking#.

3.2 THE System SHALL support filters by order status, OA status, Follow-up state, date ranges, and delay/risk state, plus sorting by PO number, dates and last updated time.

3.3 THE System SHALL display one row per PO in a default summary list and allow expansion or navigation to its individual Line Items. A separate line-level view or filter SHALL be available.

3.4 THE default PO list SHALL show Our PO#, Customer PO#, PO Date, OA Status, Vendor ESD, Next Follow-up, Status, Remaining Quantity indicator, and Notes/last updated information. For POs with multiple different line dates, the list SHALL indicate the earliest outstanding relevant date or display Multiple, without implying that all items share a date.

3.5 THE System SHALL support rapid editing of OA status, Vendor ESD, Next Follow-up and Notes, subject to validation and audit history.

3.6 THE System SHALL offer pagination or virtualization and handle at least 10,000 PO Headers with multiple lines. The initial performance target SHALL be search results within 3 seconds under documented representative test conditions.

3.7 THE System SHALL preserve search and filter selections during the current browser session and allow one-click reset.

### Requirement 4: OA Management

**User Story:** As a procurement specialist, I want to identify orders with missing OAs and record the supplier-confirmation status.

#### Acceptance Criteria

4.1 THE System SHALL manage OA status independently from shipment/receipt status, with Pending, Received, Overdue, and Not Required (with reason).

4.2 WHEN OA is received, THE System SHALL allow the User to record receipt date, optional reference number, and optional remarks. The receipt date SHALL default to today and be editable.

4.3 WHEN an active PO has no received OA and today is later than its recorded OA Expected Date, THE System SHALL flag it as Overdue. A missing expected date SHALL be shown as Pending/No Date rather than incorrectly flagged as Overdue.

4.4 THE System SHALL display and filter all active POs with pending or overdue OA and show OA receipt status in the PO list.

4.5 THE System SHALL retain OA receipt and revision history. Additional OA notes SHALL NOT overwrite the original receipt date unless an explicit correction is recorded.

4.6 IF a vendor separately confirms individual lines, THE System SHALL allow optional line-level OA confirmation or notes without requiring every PO to have line-level OA data.

### Requirement 5: Vendor ESD, ETA, and Customer Due Dates

**User Story:** As a procurement specialist, I want to manage supplier estimated shipping dates and customer due dates separately so that they are not confused.

#### Acceptance Criteria

5.1 THE System SHALL maintain distinct fields for Vendor ESD, Vendor ETA, and Customer Due Date at the PO/Line Item levels. None SHALL be automatically treated as equivalent.

5.2 THE System SHALL allow unknown or unconfirmed dates to remain blank and display them as TBD or Not Confirmed.

5.3 WHEN an ESD or ETA changes, THE System SHALL store its previous and new value, timestamp, User identifier, and optional reason.

5.4 THE System SHALL retain the first confirmed ESD and display changes in days compared with the original confirmed date and the previous confirmed date, when both dates are available.

5.5 IF a date is logically inconsistent (for example ESD before PO Issue Date or ETA before ESD), THE System SHALL display a clear warning and require correction or an explicitly recorded confirmation where the business situation legitimately permits it.

5.6 THE System SHALL calculate date comparisons using the configured business timezone (initial default America/Los_Angeles) and store audit timestamps consistently.

### Requirement 6: Partial Shipments, Partial Receipts, and Remaining Quantities

**User Story:** As a procurement specialist, I want to see the actual and remaining quantities accurately when shipments and receipts occur in multiple parts.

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

### Requirement 7: Order Status Management

**User Story:** As a procurement specialist, I want to track real-world order situations without unnecessary restrictions on status changes.

#### Acceptance Criteria

7.1 THE System SHALL distinguish the operational order status (Issued/Open, Partially Shipped, Shipped, Partially Received, Received, Closed, Cancelled) from independent OA status and follow-up flags.

7.2 THE System SHALL support On Hold and Backorder as independent flags or substates, and allow a User to record a reason and optional next review date. A PO MAY have outstanding or received quantities while on hold.

7.3 THE System SHALL derive quantity-based status when adequate line-level quantity data exists. Header-only POs SHALL support manually recorded operational status with a clear indication that quantity tracking is unavailable.

7.4 THE System SHALL allow a PO to progress without mandatory OA receipt when the vendor ships without an OA. It SHALL retain the OA status separately.

7.5 THE System SHALL require actual shipment/receipt dates for recorded events when known and SHALL display unknown dates explicitly rather than inventing them.

7.6 WHEN all active quantities are received or validly cancelled, THE System SHALL mark quantitative completion and allow an authorized User to close the PO. It SHALL NOT automatically close a PO solely because its ESD or ETA has passed.

7.7 THE System SHALL preserve status change history and reasons for manual overrides, reopening and cancellation.

### Requirement 8: Follow-up Management

**User Story:** As a procurement specialist, I want to avoid missing orders that require attention today or are overdue and set the next follow-up date.

#### Acceptance Criteria

8.1 THE System SHALL allow a Next Follow-up Date to be entered or updated from the PO list or detail view with minimal clicks, including for header-only POs. A Line Item MAY also have a specific follow-up task.

8.2 THE System SHALL maintain one or more Follow-up records per PO/Line Item, supporting due date, optional contact method, contact person, notes, completion date, and optional completion notes.

8.3 THE System SHALL display separate lists/counts for Overdue (due before today and incomplete), Due Today, Upcoming, and No Date.

8.4 WHEN a Follow-up is completed, THE System SHALL retain the history and allow the User to schedule the next date. The PO summary SHALL reflect the earliest outstanding follow-up date if multiple tasks exist.

8.5 THE System SHALL show a dedicated follow-up work queue across all active POs with search, sort, date-range filters and quick links to edit the relevant PO.

8.6 THE System SHALL NOT send emails to vendors or customers automatically during Phase 1. In-app indicators and queues are sufficient for the initial release.

### Requirement 9: Delivery Delay and Risk Monitoring

**User Story:** As a procurement specialist, I want to assess supplier delays and customer-delivery risks separately so that I can set priorities.

#### Acceptance Criteria

9.1 WHEN a Vendor ESD has passed and the relevant PO/Line Item still has quantity remaining to ship, THE System SHALL flag Vendor Shipment Overdue. For header-only records, the manually recorded shipment state SHALL be used.

9.2 WHEN Vendor ETA has passed and quantity remains to receive (or a header-only record has not been received), THE System SHALL flag Vendor Delivery Overdue.

9.3 WHEN Vendor ESD or ETA has been revised later than the first confirmed date, THE System SHALL display the delay in days even if the revised forecast has not yet passed.

9.4 WHEN a known Customer Due Date is within a configurable warning window (initial default 7 calendar days) and the relevant order is not completed, THE System SHALL flag Customer Due Date At Risk. WHEN the date has passed and outstanding work remains, THE System SHALL flag Customer Due Date Overdue.

9.5 IF a known Vendor ESD or Vendor ETA falls after Customer Due Date, THE System SHALL display a potential customer delay warning. The System SHALL NOT claim actual customer delivery confirmation because outbound customer shipments are outside the Phase 1 scope.

9.6 THE System SHALL exclude closed/cancelled records from active delay counts and distinguish missing dates from actual delays.

9.7 THE System SHALL present actionable delay indicators in the PO list and dashboard, with click-through filters.

### Requirement 10: Dashboard and User Interface

**User Story:** As a procurement specialist, I want to see the tasks that require attention first when I log in and process them quickly.

#### Acceptance Criteria

10.1 THE System SHALL provide a responsive desktop-first UI with navigation for Dashboard, PO List, Follow-up, and Settings. Future modules SHALL be able to add navigation entries.

10.2 THE Dashboard SHALL show counts for Active POs, Pending OA, OA Overdue, Follow-up Today, Follow-up Overdue, Vendor Shipment Overdue, and Customer Due Date At Risk/Overdue.

10.3 WHEN a User clicks a KPI card, THE System SHALL navigate to the relevant filtered work list.

10.4 THE Dashboard SHALL display prioritized actionable orders and recently modified POs. Charts MAY supplement but SHALL NOT replace work queues.

10.5 THE System SHALL refresh data after successful edits and provide a manual refresh control. IF scheduled refresh is implemented, it SHALL preserve unsaved edits.

10.6 THE System SHALL use consistent date formatting, status labels and accessible indicators that do not rely on color alone. Labels for PO, OA, ESD, ETA, QTY and UOM SHALL be displayed in familiar business English.

10.7 THE System SHALL provide clear loading, empty, success and error states and prevent repeated form submissions.

### Requirement 11: Excel Export

**User Story:** As a procurement specialist, I want to export the currently filtered POs to Excel for analysis.

#### Acceptance Criteria

11.1 THE System SHALL export currently filtered data to an .xlsx file with one sheet for PO Headers and one for Line Items, when present. The export SHALL include only records that the authenticated User is authorized to access.

11.2 THE Header sheet SHALL include Our PO#, Customer PO#, PO Date, OA Status, OA Receipt Date, Vendor ESD, Vendor ETA, Customer Due Date, Next Follow-up, Order Status, Buyer/Owner, Notes, and Last Updated.

11.3 THE Line Items sheet SHALL include Our PO#, Line#, Customer PO#, Customer Line#, Part Number, Description, Manufacturer, Specification, Ordered QTY, Cancelled QTY, UOM, Unit Price, Currency, Vendor ESD, Vendor ETA, Customer Due Date, Shipped QTY, Received QTY, Remaining to Ship, Remaining to Receive, Tracking references, status and notes.

11.4 THE System SHALL export PO numbers and Part Numbers as text with leading zeros preserved and ensure that user-provided text is not interpreted as an executable spreadsheet formula.

11.5 THE System SHALL name the file PO_Export_YYYYMMDD_HHMMSS.xlsx and show a clear warning if no records are available. The initial performance target SHALL be exporting 10,000 PO Headers within 10 seconds under documented representative test conditions, or provide progress for larger exports.

### Requirement 12: Authentication, Authorization, and Data Security

**User Story:** As a user, I want business data to be available only to authorized users and stored securely.

#### Acceptance Criteria

12.1 THE System SHALL require authenticated access to all operational pages and APIs in any deployed environment that stores or handles business data.

12.2 THE System SHALL initially support an authorized individual user and define extensibility for shared-team access with clearly documented Admin and User permissions. Whether multiple users share the same orders or access is owner-scoped SHALL be explicitly approved before team access is enabled.

12.3 THE System SHALL validate authorization on the server, including read, edit, export and administrative actions. Hiding UI controls alone SHALL NOT be treated as authorization.

12.4 THE System SHALL use a supported identity provider or authentication implementation, HTTPS in deployed environments, secure session handling, and encrypted data at rest using suitable cloud service settings.

12.5 THE System SHALL store data persistently across browser refresh, application restart and deployment. A browser-only database or temporary file SHALL NOT be the source of truth for a deployed multi-user system.

12.6 THE System SHALL define and document backup, recovery, and deletion/retention practices appropriate to the selected architecture, including how recovery is tested.

12.7 THE System SHALL NOT write AWS credentials, GitHub tokens, passwords, authentication caches, real company data, or local database files into the source repository. .gitignore and a sample environment file with placeholders SHALL be created before implementation files are committed.

12.8 THE System SHALL use synthetic test data during initial development and deployment testing. Real company PO data SHALL NOT be uploaded to AWS or GitHub until permission, access controls and the applicable company data policy are confirmed.

### Requirement 13: Phase 2 Shelf Life Calculator Extensibility

**User Story:** As a procurement specialist, I want to use a separate Shelf Life Calculator in the same website in the future.

#### Acceptance Criteria

13.1 THE System SHALL use a modular application structure that allows a Shelf Life Calculator page to be added without redesigning the PO Tracking data model.

13.2 THE System SHALL reuse common navigation, authentication, layout and configuration where appropriate, while keeping PO tracking and Shelf Life calculation logic independently testable.

13.3 THE System SHALL retain Part Numbers and related product identifiers in a form that can be referenced by a future Shelf Life module, without requiring an unnecessary shared product master for the MVP.

13.4 Phase 2 SHALL be specified and approved separately. Its expected functions include DOM, DOE, Total Shelf Life, remaining percentage, configurable acceptance threshold (initial default 75%), threshold date, and invalid-date/inconsistent-input validation. The Phase 1 implementation SHALL NOT introduce unapproved Phase 2 functionality.

### Requirement 14: AWS, GitHub, and Development/Deployment Principles

**User Story:** As a developer, I want to develop reliably while controlling cost and permissions and retain all important change history in GitHub.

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

### Requirement 15: Validation and Definition of Done

**User Story:** As a procurement specialist, I want to verify accuracy and ease of data entry before applying the system to real work.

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
