---
name: next
description: Build the next unfinished task in the current milestone. Use when the owner says "next", "next task" or "keep going", with or without playtest notes.
argument-hint: "[playtest notes]"
---
The owner's playtest notes on the last task: $ARGUMENTS

1. If the notes report a problem, fix only that, open a pull request and stop.
   If they give numbers or settings, use them.
2. The current milestone is the first one in docs/MILESTONES.md whose entry
   doesn't end with "Done." Open its plan, docs/MILESTONE-<number>.md. If there
   is no plan, stop and tell the owner to plan it in a new session with Opus.
3. The next task is the first one in the plan whose heading isn't marked
   "(done)". Check the code and recent merged pull requests in case it was built
   but never marked. If a pull request for it is still open, stop and say so.
4. Say in one line which task it is, then build that task and nothing else. If
   the plan is unclear or looks wrong, ask before writing code.
5. Run the typecheck, tests and balance commands. Take screenshots for anything
   visible and look at them.
6. In the same pull request, mark the task's heading "(done)", along with any
   earlier finished task that was missed.
7. If it was the milestone's last task, have the reviewer compare the milestone
   against docs/MILESTONES.md and docs/DESIGN.md, and fix correctness gaps only.
   End the milestone's entry in docs/MILESTONES.md with "Done."
8. Open the pull request. Finish with at most five things to try on the phone
   and any numbers to report back. Never merge.
