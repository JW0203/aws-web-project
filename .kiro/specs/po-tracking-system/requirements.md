# Requirements Document

## Introduction

PO Tracker helps a buyer find outstanding purchase orders (POs), check whether an order acknowledgment (OA) has arrived, and follow up on late deliveries. The buyer enters an existing PO number. The application does not issue orders, perform accounting, or send messages.

This specification covers the local MVP. Use only synthetic data. See the [design](design.md) for implementation details and the [task list](tasks.md) for verification and remaining work.

### Scope boundaries

The MVP tracks receipt by line. It does not calculate remaining quantities, collect customer due dates, or record new shipment events. Historical events may still appear on the detail page.

Cloud deployment, browser authentication for a hosted application, multi-user permissions, exports, audit history, and external integrations remain outside the verified MVP. The Shelf Life Calculator is a separate project.

## Glossary

| Term | Meaning |
| --- | --- |
| PO | Purchase order identified by a unique PO number. |
| Line | A numbered entry within a PO that can be received independently. |
| OA | Order acknowledgment confirming that the supplier has accepted the order. |
| ESD | Estimated ship date provided by the supplier. |
| ETA | Estimated arrival date entered by the buyer. |
| AOG | Aircraft on ground, a priority flag for urgent lines. |
| MVP | Minimum viable product for local use with synthetic data. |

## Requirements

### Requirement 1: Register and edit a purchase order

**User Story:** As a buyer, I want to register a PO once and add its lines as information becomes available.

#### Acceptance Criteria

- **R1.1** Require a unique PO number containing only ASCII letters, digits, hyphens, and underscores. Reject whitespace and duplicates. Keep the number fixed after creation.
- **R1.2** Default the PO date to the browser's local date when the creation form opens. Allow the buyer to change it.
- **R1.3** Accept zero to 99 initial lines. A blank count creates a header only. Create the header and any initial lines together.
- **R1.4** Assign line numbers automatically, starting at 01. When adding a line, use the highest existing number plus one, including cancelled lines.
- **R1.5** Allow the buyer to edit the buyer name, PO notes, expected OA date, estimated ship date (ESD), estimated arrival date (ETA), and next follow-up date. Clearing an optional date must persist after reload.
- **R1.6** Reject stale updates instead of silently overwriting a newer version.

### Requirement 2: Track acknowledgment separately from delivery

**User Story:** As a buyer, I want to see which orders still need acknowledgment even when their delivery schedules differ.

#### Acceptance Criteria

- **R2.1** Default the OA status to Pending. Checking OA Received records the local calendar date. Unchecking it returns the OA to Pending and clears the receipt date.
- **R2.2** Preserve the original OA receipt date during unrelated edits. Changing OA receipt must not mark a line as received.
- **R2.3** For an open PO with a pending OA, count weekdays after the PO date through today. Exclude weekends and the issue date. Do not exclude public holidays.
- **R2.4** Flag the OA as overdue on the fourth weekday. The expected OA date does not override this rule. For a PO issued on Friday, Wednesday is day three and Thursday is day four.
- **R2.5** Display an existing Not Required status as N/A and exclude it from OA alerts.

### Requirement 3: Track individual lines

**User Story:** As a buyer, I want to identify each line by number and record whether it arrived.

#### Acceptance Criteria

- **R3.1** Support a line note of up to 2,000 characters, ESD, ETA, status, and an aircraft on ground (AOG) priority flag. Do not require part names, part numbers, quantities, or units.
- **R3.2** Record the ESD supplied on the OA and the ETA estimated by the buyer. Each line date takes precedence over the corresponding default on the PO header. A blank line date inherits the header value.
- **R3.3** Checking Received records the receipt time and previous status. Unchecking it restores that status, falling back to Open when no previous status exists.
- **R3.4** Keep AOG independent of receipt. Ignore received and cancelled lines when identifying urgent work or computing delivery alerts.
- **R3.5** Exclude cancelled lines from receipt progress. Count only fully received lines in the numerator. For example, one received line, one open line, and one cancelled line produce 1/2.
- **R3.6** Block line additions, edits, and cancellations on closed or cancelled orders. Preserve existing records when cancelling an order or line.

### Requirement 4: Prioritize outstanding orders

**User Story:** As a buyer, I want one row per PO so I can decide which order to open first.

#### Acceptance Criteria

| Card | Count an order once when |
| --- | --- |
| AOG | At least one outstanding line has AOG enabled. |
| OA Overdue | The OA is pending and more than three weekdays have elapsed. |
| Delivery Overdue | At least one outstanding ETA is before today. |
| Due Today | At least one outstanding ETA is today. |
| Open POs | The order is active and still has work outstanding, including an open header without lines. |

- **R4.1** Exclude completed, closed, and cancelled orders from all five cards. Count each qualifying PO once per card. An order can qualify for several cards.
- **R4.2** Selecting a card filters the table. Selecting it again clears the card filter. Keep the card totals independent of table search results.
- **R4.3** Display AOG, PO#, PO Date, OA Received, ETA, Received, and Notes in that order. Show PO notes in the list and line notes on the detail page.
- **R4.4** Display the earliest outstanding ETA and the number of calendar days overdue. If a different line is due today, show both indicators. Show No ETA when no usable date exists. Use the header ETA for an open PO without lines.
- **R4.5** Sort by AOG, overdue delivery, overdue OA, delivery due today, then other open orders. Break ties by earliest ETA, placing missing dates last, then by PO number.
- **R4.6** Support case-insensitive PO number search, status filtering, and a No ETA filter. Hide completed orders by default. Show Completed includes completed orders while cancelled orders remain accessible through the status filter.
- **R4.7** Open the detail view from the PO row or number. Display follow-up dates there and distinguish overdue dates from dates due today.

### Requirement 5: Protect data and operate locally

**User Story:** As a developer, I want to run and test the tracker locally without exposing credentials or confidential data.

#### Acceptance Criteria

- **R5.1** Use synthetic IDs and notes only. Omit supplier identities, customer PO numbers, and retired item and quantity fields from normal API responses. Free text must contain no confidential information.
- **R5.2** Keep credentials out of the browser, source control, and test fixtures. Reject unauthorized data requests at the Lambda handler. Limit local development traffic to loopback.
- **R5.3** Start both application servers with one command after setup. Detect occupied ports without stopping unrelated processes. Recover managed servers after crashes or failed health checks.
- **R5.4** Run automated tests and the frontend build for pull requests targeting main and pushes to main. Keep deployment separate from CI.
