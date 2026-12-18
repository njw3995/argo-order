# Repository instructions

## Git workflow

Use `main` as the single integration branch. Keep it deployable. Each Argo app releases independently.

1. Check `git status`, the open PRs and linked worktrees. Fetch `origin` with pruning. Preserve unrelated edits and commits. Start new work from the current `origin/main` and check for pending source imports before editing older code.
2. Use one short-lived branch per independently reviewable change. Reuse it across prompts and commits until merged. Give parallel tasks their own worktrees. Split large changes into small, compatible increments.
3. Open one draft PR into `main` per change. Review the complete diff, run the affected checks and record the results. Resolve conflicts and required reviews before merging. Keep shared API and data changes compatible during rollout.
4. Squash ordinary PRs. Preserve commit history when importing a verified release or when commit identity matters. Never force-push `main`. After verifying the merge, remove the merged branch locally and on the remote once no worktree or other PR needs it.
5. Release separately from Git integration. Qualify the exact integrated commit and artifact using this app's release procedure. Keep the commit, artifact identity and rollback target in the release record. Check automation before pushing a tag. A merge alone does not authorize deployment.

For a hotfix, check the deployed commit first. If it differs from `main` and releasing `main` would include unrelated changes, branch from the deployed commit, then integrate the fix into `main` promptly.
