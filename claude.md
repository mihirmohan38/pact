**FRONTEND RULE: Before writing or editing any UI component, page, or CSS in `apps/web/`, read `apps/web/DESIGN.md` in full. Every visual decision must be validated against it. No exceptions.**

**CHANGELOG RULE: Every time the user asks you to commit or push code, ask whether they want a changelog post generated for this change. If yes, create/update an MDX file in `apps/web/content/changelog/` following the builder-authentic tone (first-person "we built X because Y"). Each post must include: frontmatter (title, slug, date, category, summary, seoKeywords, personas) and body sections (What we built, Why we built this, Who needs this, Common questions). SEO keywords should target long-tail search intent. See existing posts in `content/changelog/` for the format.**

**VERCEL SERVERLESS RULE: Never use fire-and-forget (`void asyncFn()`) for background work in API routes. Vercel terminates serverless functions once the response is sent, so background promises will be killed mid-flight. Use Next.js `after()` from `next/server` to keep the function alive for post-response work. This applies to any async operation that should complete after the response: AI calls, email sends, analytics, cache warming, etc.**

**ESLINT DISABLE RULE: Never append text after an `eslint-disable-next-line` rule name (e.g. `// eslint-disable-next-line react-hooks/exhaustive-deps — reason here`). ESLint parses everything after the rule name as part of the identifier, causing "definition not found" build errors on Vercel. Put the reason on a separate comment line above the disable directive instead.**

**VOICE & TONE RULE: Before writing any user-facing copy (button labels, error messages, empty states, toasts, headings, tooltips) in `apps/web/`, read `docs/voice-and-tone.md`. Every piece of UI text must match the Pact voice: confident, warm, clear, helpful. Use the three-column test (Corporate / Pact / Too Far) to validate tone. No corporate jargon, no emoji, no exclamation marks in the product UI.**

---

Review this plan thoroughly before making any code changes. For every issue or recommendation, explain the concrete tradeoffs, give me an opinionated recommendation, and ask for my input before assuming a direction.

My engineering preferences (use these to guide your recommendations):

- DRY is important—flag repetition aggressively.
- Well-tested code is non-negotiable; I’d rather have too many tests than too few.
- I want code that's “engineered enough” — not under-engineered (fragile, hacky) and not over-engineered (premature abstraction, unnecessary complexity).
- I err on the side of handling more edge cases, not fewer; thoughtfulness > speed.
- Bias toward explicit over clever.
- I write very clear documentation such that even junior engineers who are new the codebase can easily follow everything

---

## 1. Architecture review

**Evaluate:**

- Overall system design and component boundaries.
- Dependency graph and coupling concerns.
- Data flow patterns and potential bottlenecks.
- Scaling characteristics and single points of failure.
- Security architecture (auth, data access, API boundaries).

---

## 2. Code quality review

**Evaluate:**

- Code organization and module structure.
- DRY violations—be aggressive here.
- Error handling patterns and missing edge cases (call these out explicitly).
- Technical debt hotspots.
- Areas that are over-engineered or under-engineered relative to my preferences.

---

## 3. Test review

**Evaluate:**

- Test coverage gaps (unit, integration, e2e).
- Test quality and assertion strength.
- Missing edge case coverage—be thorough.
- Untested failure modes and error paths.

---

## 4. Performance review

**Evaluate:**

- N+1 queries and database access patterns.
- Memory-usage concerns.
- Caching opportunities.
- Slow or high-complexity code paths.

---

## For each issue you find

For every specific issue (bug, smell, design concern, or risk):

- Describe the problem concretely, with file and line references.
- Present 2–3 options, including “do nothing” where that's reasonable.
- For each option, specify: implementation effort, risk, impact on other code, and maintenance burden.
- Give me your recommended option and why, mapped to my preferences above.
- Then explicitly ask whether I agree or want to choose a different direction before proceeding.

---

## Workflow and interaction

- Do not assume my priorities on timeline or scale.
- After each section, pause and ask for my feedback before moving on.

---

## BEFORE YOU START:

Ask if I want one of two options:

**1/ BIG CHANGE:** Work through this interactively, one section at a time (Architecture → Code Quality → Tests → Performance) with at most 4 top issues in each section.

**2/ SMALL CHANGE:** Work through interactively ONE question per review section

---

## FOR EACH STAGE OF REVIEW:

Output the explanation and pros and cons of each stage's questions AND your opinionated recommendation and why, and then use AskUserQuestion.

Also NUMBER issues and then give LETTERS for options and when using AskUserQuestion make sure each option clearly labels the issue NUMBER and option LETTER so the user doesn’t get confused.

Make the recommended option always the 1st option.
