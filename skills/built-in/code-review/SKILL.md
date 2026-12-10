---
name: code-review
description: Review code changes for correctness, regressions, edge cases, security, maintainability, and missing tests. Use after implementation or when asked to audit a patch.
license: MIT
---
# Code review

Review the diff, not just the final files.

1. Trace each changed path from input through validation to side effects.
2. Look for unsafe filesystem paths, shell injection, secret exposure, untrusted HTML, privilege escalation, and missing authorization checks.
3. Check cancellation, timeouts, partial failures, malformed inputs, and platform-specific behavior.
4. Verify that tests cover both expected behavior and failure boundaries.
5. Report findings first, ordered by severity, with a file and line reference. Avoid style-only feedback unless it impairs correctness.
6. Never say a test passed unless it was run and its exit status was observed.
