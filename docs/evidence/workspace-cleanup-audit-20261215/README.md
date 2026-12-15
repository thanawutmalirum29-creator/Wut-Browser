# Workspace cleanup evidence

The worktree audit records exact branches, tracked state and local-only content before Root's cleanup decisions. Agent 2 did not remove any worktree. The original dirty web-negative test patch is retained with its base/source hashes; shared dependency symlink targets were identified so removal could not silently discard dependencies.

The installer audit compared five downloaded distributions with their installed members, checked 24 critical byte hashes and version probes, and retained complete inventories. Original execute-bit differences remain reported: platform-tools and Gradle each had an archive-mode difference; build-tools35 also had a non-executable lld path. No permissions were changed and those three installer archives were retained.

Root explicitly authorized deletion only of platform36.zip and jdk.tar.gz after their archive hashes and nine installed critical hashes were rechecked. Exactly 269,495,291 bytes were removed. Installed distributions and critical bytes remained unchanged. The separate removal receipt preserves exact paths, sizes, hashes and before/after critical checks. Source, test artifacts and original CI evidence were not deleted.

These are historical receipts, not an instruction to repeat deletions or recreate already removed downloads. The audit script is retained for reproducibility; running it now against the original download inventory would correctly find the two authorized archive paths absent.
