---
inclusion: always
---

# Git and GitHub Workflow

## Repository and branch policy

- Work only in the current project repository (aws-web-project). Verify the repository root, current branch, origin, and working tree before Git operations.
- main is the stable branch. New features must use independent feature branches. Do not commit or push directly to main.
- Use numbered, descriptive branch names:
  - feature/01-po-tracking
  - feature/02-shelf-life-calculator
  - feature/03-<feature-name> for later features
  - fix/<short-description> for bug fixes
- Start each new feature from an up-to-date main after checking that existing work is safe.
- If there are uncommitted changes on main (for example existing Spec files), report them first. With the user's approval, create the appropriate feature branch while preserving those changes, provided it is safe. Never discard or silently stash changes.
- Do not switch branches or start a new feature while unfinished changes would conflict. Explain the issue and request a decision.
- Include the feature's relevant .kiro/specs files, implementation, tests, documentation and steering updates in version control, unless they contain secrets or private business data.

## User commands

Interpret these Korean or English requests as follows. Do not perform a later action merely because an earlier action was requested.

| User command | Authorized action |
|---|---|
| "상태 확인해" / "Git status" | Report current branch, staged and unstaged changes, upstream and synchronization status. Fetch only if requested or needed for a remote status check. |
| "Feature 1 시작" / "Feature 2 시작" | Check status and create or switch safely to the corresponding feature branch. Do not commit automatically. |
| "커밋해" / "Commit" | Review the relevant diff, run appropriate available tests, stage only intended safe files, and create a local commit on the current feature branch. Do not push. |
| "GitHub에 올려" / "Push" | Push already committed changes to the current feature branch on origin, setting upstream if needed. Do not commit pending changes unless requested. |
| "GitHub에 커밋해" / "Commit and push" | Review, test, commit intended safe changes, and push the current feature branch. |
| "PR 만들어" / "Create pull request" | Review committed and pushed changes, create a Pull Request from the current feature branch into main, and report the PR URL. If the branch is not pushed, ask before pushing. |
| "Pull 해" / "Pull" | Fetch/pull the current branch safely using fast-forward-only behavior; do not overwrite or discard local work. |
| "PR 머지해" / "Merge PR" | Merge the specifically identified PR only after explicit authorization, confirming checks/conflicts and acknowledging deployment implications if applicable. |
| "main 동기화해" | Once the feature branch is clean and the PR is merged, switch safely to main and fetch/pull the updated main using fast-forward-only behavior. |

When a command is explicit and the action is safe and within its defined scope, execute it without asking redundant confirmation. Respect Kiro tool-level approval prompts. If target branch, files, authorization, tests or consequences are unclear, ask instead of guessing.

## Commit and review standards

- Review git status and the actual staged diff. Never blindly run git add . or include unrelated changes.
- Commit only after confirming the intended scope and checking for credentials, tokens, secrets, .env files, AWS authentication caches, local data, real company records, and generated dependencies. Use a suitable .gitignore; allow placeholder-only .env.example.
- Run relevant tests/checks when possible. Report tests actually run, results and any limitations. If a relevant test fails, do not represent the change as validated; ask before committing known broken work.
- Use clear English Conventional Commit-style messages:
  - docs: define PO tracking requirements
  - feat: add PO registration and search
  - feat: track partial shipments and receipts
  - fix: prevent duplicate PO numbers
  - test: verify remaining quantity calculation
  - chore: configure Git workflow
- Use separate meaningful commits for completed milestones within a feature.
- Never commit or push automatically just because a file was saved or a coding task was completed. Wait for a user command.
- After committing, report branch name, commit hash, commit message, changed files summary, and checks. After pushing, report origin branch and actual push result.

## Pull requests

- Use GitHub CLI (gh) if installed and authenticated, or guide the user to create the PR in the GitHub web interface. Never ask for passwords or tokens in chat.
- Ensure the PR base is main and head is the intended feature branch; do not create a duplicate PR.
- Include a title, purpose, summary of changes, test results, known limitations, related Spec, and deployment implications if relevant.
- Prefer a merge commit when the user wants the full development history preserved. Do not automatically merge, squash, close PRs, or delete feature branches.
- If the PR is not ready, use a draft only when the user requests it.
- After an approved merge, verify the result and report next steps. Do not start another feature until directed.

## Safety

- Do not force-push, reset --hard, clean -fd, rewrite published history, delete branches, resolve conflicts by discarding changes, or modify GitHub permissions/rules without explicit, specific authorization.
- If a pull or push fails, inspect the error and report a safe resolution. Do not use destructive commands as a shortcut.
- Do not expose real company data or credentials in GitHub, even in a private repository. Keep all test data synthetic unless company authorization is confirmed.
- GitHub may trigger CI/CD after a push or merge. If a configured workflow can deploy or change AWS resources, disclose that effect and obtain explicit approval before triggering it. Git operations alone do not authorize AWS provisioning or deployment.
- Distinguish local changes, local commits, pushed commits, open PRs, merged PRs, and actual deployments. Never claim an operation succeeded without verifying its result.
