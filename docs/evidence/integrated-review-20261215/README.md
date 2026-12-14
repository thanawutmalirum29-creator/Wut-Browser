# Integrated source review — 15 December 2026

QA independently reviewed `618537f28974d1564a62452a46d19e9bbcd03f67` after Root combined the SessionStore rejection barrier, Cloud lease phase repair, receiver lifecycle reconciliation/legacy pointer containment, and Desktop startup retention repair.

All 11 changed runtime/test files match their separately reviewed author bytes. Workflow gates, deadlines, production Web pin, versions, package/build files, existing test titles and the strict eight-stream input predicate are unchanged. The retained source inventory and exact tree are in `review.json`.

A single combined execution of the relevant lease/timer and receiver/ordered-control modules passed **22/22**, with no skips or cancellations (2,188 ms). This is scoped functional proof using actual source and controlled fixtures; it does not establish browser or device behavior. The known local browser startup restriction was not bypassed or retried.

Source-only `git diff --check` passed. The full patch check returned exit 2 for 168 whitespace warnings in verbatim evidence logs/XML, with zero source warnings. Original evidence bytes are preserved; no raw output was stripped or normalized. Raw output is stored losslessly as gzip with original and encoded hashes in `review.json`.

The Android observer refresh repair is not in this reviewed tree. It requires its own independent review and native diagnostic/qualification evidence. Original PR31 failures remain failures; original-source endurance results cannot qualify the repaired source.

## Final declarations and observer source

The later `34f463c` tree adds the independently reviewed 15-line Android observer refresh and makes the three Desktop startup scenario names visible to the unchanged release inventory validator. Every Desktop assertion, scenario and timeout remains the same. The first integrated Desktop run failed before executing the fixture because the worktree lacked `desktop/node_modules`; its original JUnit is retained. After linking an existing dependency installation with an identical package lock, the independent execution passed **3/3**, and the unchanged `validate_node` accepted all three actual JUnit names/files. No validator rule was relaxed.

`final-components-34f463c.json` binds all final changed source/test files and the setup correction. Separate observer and JVM evidence reviews are included. The earlier combined 22-test receiver/lease result applies to identical component bytes; the Android observer still needs fresh device evidence.
