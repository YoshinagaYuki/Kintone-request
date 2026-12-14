# Automatic replacement of conflicting equipment numbers

2026-12-14: A requested/current equipment number is a preference. When that number collides, saving selects a free normal-stock number for the same product across the occupied rental/shipping/return period. It never changes the requested equipment count, dates or negotiated money, and never moves an unrelated customer's reservation. Safe explicit manual rotations remain valid; the existing manual buffer rules remain intact.

Registered application edits, calendar bundle edits, new hold batches, confirmations, monthly billing preparation, extension/copy preparation and registration, direct calendar operations, and custom-business holds/edits use this policy. Intentional unassigned edits stay unassigned. If no valid alternative exists, the complete operation fails with the input retained.

Related physical groups are allocated together, considering future stock reductions and reserve exclusions. Safe sibling slots are reserved before replacements are selected. Replaced stale unit-switch plans are cleared in the same clock-guarded database transaction as the equipment assignment. Sibling assignments are stored atomically, preventing the UI from showing a safe plan that is not actually saved. Availability and collision checks remain enabled.

Validation includes manual hard-conflict replacement, retained manual buffer rotations, stale unit switches, linked monthly spans, multi-device conflicts, reserve/future-stock limits, custom-business amounts, complete inventory regression tests, and a rolled-back database test for sibling assignments and switch resets. No customer application is submitted and no notification is sent for testing.
