# Implementation Plan: PO Tracker

## Overview

The [requirements](requirements.md) define the acceptance criteria. The [design](design.md) describes the implementation. Checked items record completed work. Unchecked items remain open.

## Tasks

### Local MVP

- [x] 1. **R1** Register unique PO numbers, support header-only orders, and create numbered lines atomically.
- [x] 2. **R1** Validate PO numbers and initial line counts, preserve cleared optional dates, and reject stale writes.
- [x] 3. **R2** Track OA receipt separately from line receipt and flag pending OAs after three weekdays.
- [x] 4. **R3** Support line notes, manual ESD and ETA entry, AOG priority, receipt reversal, and status aggregation.
- [x] 5. **R3** Reject line changes on closed or cancelled orders and exclude cancelled lines from progress.
- [x] 6. **R4** Display one row per PO with five interactive cards, priority sorting, search, status filters, and receipt progress.
- [x] 7. **R4** Show completed orders on request and provide line controls and follow-up dates in the detail view.
- [x] 8. **R5** Restrict local access, keep the API key on the server, and omit retired private fields from responses.
- [x] 9. **R5** Supervise local servers, protect occupied ports, and recover from failed health checks or process exits.

### Browser and routing checks

- [x] 10. Verify that the default view shows two open POs and Show Completed displays all five synthetic POs.
- [x] 11. Add four temporary synthetic POs and verify that AOG, OA Overdue, Delivery Overdue, and Due Today each select the expected PO.
- [x] 12. Remove only the temporary records and confirm that the local database matches its pre-test snapshot.
- [x] 13. Verify default-route handling with simulated Lambda events.

### Before merging

- [x] 14. Address the five review findings covering order locks, default routing, OA receipt, PO number validation, and optional date clearing.
- [x] 15. Align the three specification documents with the local MVP.
- [ ] 16. Review the documentation changes and verify the latest PR checks after publication.
- [ ] 17. Merge [PR #1](https://github.com/JW0203/aws-web-project/pull/1) only after explicit approval.
- [ ] 18. Verify the CI run on main after the merge.

### Before cloud deployment

- [ ] 19. Resolve hosted browser authentication without embedding a server key in the frontend.
- [ ] 20. Review the deployment script, IAM permissions, current AWS pricing, and spending controls.
- [ ] 21. Obtain explicit approval before creating or changing AWS resources or using paid services.
- [ ] 22. Verify the deployed API, browser access, and receipt workflow with synthetic data.

## Task Dependency Graph

Each wave lists the task numbers that can proceed after the preceding wave.

```json
{
  "waves": [
    [1, 8, 9],
    [2, 3, 4],
    [5, 6, 7, 13],
    [10, 14],
    [11],
    [12],
    [15],
    [16],
    [17],
    [18],
    [19, 20],
    [21],
    [22]
  ]
}
```

## Notes

### Verification record

| Check | Evidence | Verified result |
| --- | --- | --- |
| Backend | [PO tests](../../../backend/test/po.test.js), [line tests](../../../backend/test/lines.test.js), [authentication and routing tests](../../../backend/test/auth.test.js) | 26 tests passed |
| Frontend | [ETA tests](../../../frontend/test/eta.test.mjs), [date tests](../../../frontend/test/poDates.test.mjs), [dashboard tests](../../../frontend/test/dashboard.test.mjs) | 7 tests passed |
| Supervisor | [Process tests](../../../scripts/test_supervisor.py) | 6 tests passed |
| Frontend build | TypeScript and Vite | Passed |
| GitHub Actions | [First successful CI run](https://github.com/JW0203/aws-web-project/actions/runs/53066529674) | Passed on the feature PR |

The 39 automated tests cover application logic, mocked backend requests, and isolated supervisor behavior. The browser checks below were performed separately.

Use the [CI commands](../../../README.md#continuous-integration) to repeat the automated checks. Do not run deployment commands as part of local verification.

### Future work

Evaluate larger datasets, audit history, and exports when needed. Keep the Shelf Life Calculator in a separate specification.
