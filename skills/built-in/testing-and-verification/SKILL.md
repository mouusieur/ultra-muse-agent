---
name: testing-and-verification
description: Verify code changes with targeted tests, builds, static checks, and runtime checks; report precisely what ran and what remains unverified. Use after edits or when correctness matters.
license: MIT
---
# Testing and verification

1. Find the project's documented test and build commands before choosing checks.
2. Run the narrowest relevant test first, then typecheck/lint/build as appropriate.
3. Check the exit code and inspect failures; do not hide or dismiss them.
4. Add a regression test for a fixed bug when practical.
5. Distinguish verified facts from inferred behavior and platform-only checks that were not run.
6. Finish with a concise report of tests run, result, and remaining risk.
