---
name: pr-description
title: PR description
summary: A pull request description the owner can glance at on a phone and trust, with what changed in plain words, how to undo it, a one-tap preview link and screenshots, and the engineering detail folded away.
use-when: You open a pull request, rewrite a PR body, or update one after a follow-up push. `gh pr create`, `gh pr edit`, a PR template, adding screenshots or a preview link to a PR.
---

# PR description

A pull request description the owner can glance at on a phone and trust, with what changed in
plain words, how to undo it, a one-tap preview link and screenshots, and the engineering detail
folded away. The reviewer sees what changed and can trust it without opening the code or building a
link.

Use this when you open a pull request, rewrite its body, or push a follow-up to one.

Each rule has a status. `owner` rules are settled. `to try` rules are still being decided; follow
them, and flag the case in your summary.

The body has six parts, in this order: what changed (rule 1), the door (rule 2), the preview link
(rule 3), screenshots (rule 4), engineering notes (rule 5) and the thread link (rule 6).

## Setup

| Host | Preview link (rule 3) | Screenshots (rule 4) |
|---|---|---|
| GitHub + Vercel | copy the URL from Vercel's PR comment (below) | `gh pr create --attach` / `gh pr comment --attach` |
| GitHub, other preview host | copy the URL from that host's PR comment or check | same |
| No preview deploys | skip rule 3 and say so in one line | same |

**Vercel:** after pushing, wait until Vercel's PR comment shows Ready, then:

```sh
gh pr view <number> --json comments -q '.comments[]|select(.author.login=="vercel")|.body' \
  | grep -o 'https://[a-z0-9-]*-git-[a-z0-9-]*\.vercel\.app' | head -1
```

## Template

Copy this, fill it in, and delete the parts a rule says to skip.

````md
- <What the page now shows or does, in words a visitor would understand.>
- <Second change, if any. Three bullets at most.>

**Two-way door:** <how a revert puts everything back>
<!-- or -->
**One-way door:** <what cannot be undone>. <What you did to make it safe.>

> 👉 **Check Link:** <preview URL + path of changed page 1>  
> 👉 **Check Link:** <preview URL + path of changed page 2>

| Before | After |
|---|---|
| ![Before, mobile](<attached image>) | ![After, mobile](<attached image>) |
| ![Before, desktop](<attached image>) | ![After, desktop](<attached image>) |

<!-- Motion: a recording instead. Nothing visible: "Nothing to see: <why>." -->

<details>
<summary>Engineering notes</summary>

- Why: <the reason for the change>
- Tricky: <what was hard or surprising>
- Not verified: <e.g. not tested on a real iPhone>

</details>

Amp thread: <session URL>
````

## 1. Open with 1–3 plain bullets a visitor would understand

`status: owner`

Start with what the page now shows or does, as one to three bullets. No file names, identifiers or
library names.

**Why:** The owner reviews by glancing, often on a phone. If the first lines are file paths, he has
to open the code to learn what changed.

**Code:**

```md
<!-- yes -->
- The photo album now shows the manta dive, between Komodo and Bali.

<!-- no -->
- Add `AlbumItem` to `src/pages/photos/content.ts` and bump `aspect`.
```

**Check:** Read the bullets aloud to someone who has never seen the repo. They should know what
changed on the site.

## 2. Say whether it is a two-way or one-way door

`status: owner`

One line after the bullets: `**Two-way door:** <how to undo>` when a revert puts everything back
(copy, styling, a new photo), or `**One-way door:** <what cannot be undone>` (a database migration
or data rewrite, deleting hosted assets, changing or removing a public URL, RSS item or slug,
anything already sent to readers). For a one-way door, also say what you did to make it safe. When
unsure, call it one-way and say why.

**Why:** It tells the reviewer how careful to be before merging. A wrong "two-way" is the expensive
mistake, so the default when unsure is one-way.

**Code:**

```md
**Two-way door:** a revert puts the old menu back.
**One-way door:** renames the `/blog/foo` slug; old links break. Added a redirect from the old URL.
```

**Check:** The line is there, right after the bullets, and a one-way door names its safety step.

## 3. Link the changed page, copied from the preview host

`status: owner`

When the change is visible, add a blockquote that holds only the preview URL with the path (and
query or `#hash`) of the page that changed, so one tap lands on it. One line per page; end every
line but the last with two spaces.

```md
> 👉 **Check Link:** https://web-v2-git-feat-foo-owner.vercel.app/photos
```

Copy the URL from the preview host's PR comment (Setup). Never build it from the branch name. Open
it once before posting.

**Why:** Vercel shortens long branch names and adds a hash, so a hand-built URL often 404s. The
host root makes the reviewer navigate on a phone; the full path does not. The URL follows the
branch, so it stays valid after later pushes.

**Check:** Tap the link on a phone. It lands on the changed page, not a 404 or the home page.

## 4. Show the final result: one image per state, a recording for motion

`status: owner`

For every visible change, add screenshots of the final result: one per affected state (mobile and
desktop when the layout differs, light and dark when colours change), each labelled with what it
shows. Use before and after side by side for a fix or a redesign. Use a short recording (GIF or
MP4) when the change moves: animation, video, hover, scroll, drag. Crop to the part that changed.
Upload with `gh ... --attach` and check the images render. When there is nothing to see, say so in
one line instead.

**Why:** The reviewer trusts what he sees, not a claim. One image per state catches the dark mode
or mobile layout nobody opened. A still cannot show motion.

**Code:**

```md
| Before | After |
|---|---|
| ![Before, mobile](…) | ![After, mobile](…) |
```

**Check:** Open the PR on GitHub. Every image renders (no broken link), is labelled, and is cropped
to the change.

## 5. Fold the engineering notes into a `<details>` block

`status: owner`

Put why, what was tricky, and what was **not** verified (for example "not tested on a real iPhone")
in a collapsed `<details>` block after the screenshots.

**Why:** The detail matters for a later reader but clutters the glance. What was not verified has
to be written down, or the reviewer assumes it was.

**Code:**

```md
<details>
<summary>Engineering notes</summary>

- Why …
- Not verified: a real iPhone.

</details>
```

**Check:** The PR page shows the block collapsed, and it names at least one thing not verified or
says everything was.

## 6. End with the session link

`status: owner`

The last line is `Amp thread: <url>`, or the equivalent session link for the agent that did the
work.

**Why:** It lets the owner jump back into the session that made the change to ask why or ask for a
follow-up.

**Check:** The body's last line is the session link and it opens.

## 7. Keep the description in sync with the branch

`status: owner`

After any follow-up push (a copy tweak, a new section, new screenshots), update the title and body
so they describe the **final** version, not an earlier revision. Replace old screenshots instead
of stacking new ones under them. Read the current body before editing, and keep other people's
edits.

**Why:** The reviewer reads the description, not the commit list. A stale one shows him something
that is no longer what merges.

**Check:** After the last push, every bullet, screenshot and link matches what the branch does now.

## Done when

Run these on the PR page on GitHub, on a phone-width screen, after the last push. Each line names
the rule it proves.

**GitHub, 390px wide**

- [ ] The first lines say what changed in plain words, with no file names (rule 1).
- [ ] A two-way or one-way door line follows, and a one-way door says how it was made safe (rule 2).
- [ ] The Check Link opens the changed page itself (rule 3).
- [ ] Every screenshot renders, is labelled, and there is one per affected state; motion has a
      recording (rule 4).
- [ ] Engineering notes are collapsed and name what was not verified (rule 5).
- [ ] The last line is the session link (rule 6).
- [ ] Title, bullets and images describe the branch as it is now (rule 7).

## Tests

None. A PR description is not rendered in a browser this repo controls, so every rule is checked
by hand on the PR page with the Done when list.

## Sources

- theodorusclarence/web-v2 `AGENTS.md` › Pull request descriptions, written by the owner
  (commit `5d82b3e`, "docs: add pull request description guide for agents").
