# User Interview — Mihir (Wise, Partnerships BD) — 2026-03-14

## Profile
- Role: Partnerships BD at Wise (listed fintech)
- Deals with: Banking contracts, partner agreements (40+ pages)
- Legal team context: 1-2 person legal teams everywhere; always underwater
- Leverage: Typically high (Wise), but has been on the weaker side too
- Contract frequency: Regular, driven by new bank partnerships
- Has an internal playbook (Banking Contracts Review & Negotiation) but outgrew it quickly

---

## Raw Pain Points (in order of emotional intensity)

### 1. Procrastination & Dread
> "Contracts are the worst shit ever. It's like cleaning your room except you also need to call pest control."

- Contract arrives via Gmail → sits there for days
- Actively tries to punt to legal first
- The task feels massive, unstructured, and unrewarding
- The fun part is strategy and commercials; the contract is the tax you pay

### 2. No One Gives You Their Full Attention
- Snap-your-fingers wish: "Everyone gives me their attention and keeps this top of their heads"
- Chasing people is the #1 time sink (KYC, legal, compliance, privacy team)
- People don't respond. You forget. It stalls.
- Some teams require Jira tickets just to review a clause
- No way to know where you are in the process (% complete, who's blocking)

### 3. Every Round-Trip Resets Coordination Cost
- Counterparty sends back a new Word doc
- You upload to Google Docs, re-tag everyone, re-explain context
- 2-4 rounds typical; complex deals (bank sponsorship, credit) much more
- No version history across rounds
- Can't tell if counterparty silently deleted something (no diff)
- Can't see previous conversation/negotiation history on a clause

### 4. "I Don't Know What's Normal"
- Doesn't know market standard for SLA windows, notice periods, etc.
- Can't trust ChatGPT to know either
- Falls back to: ask legal, ask colleagues, or just go optimistic and let counterparty push back
- Internal playbook exists but is too basic for real negotiations (good for onboarding, not in-the-moment decisions)

### 5. AI Is Helpful But Not Contextual
- Dumps contract into ChatGPT, asks for red flags
- Gets a generic list that's hard to map back to the actual document
- Can prompt for specifics (bilateral indemnity, privacy risk) but output is disconnected from the reading flow
- Gemini in Google Docs is better (inline, can highlight a clause and ask)
- Core issue: AI output is a separate artifact, not integrated into the review flow

### 6. Can't Understand the Legalese
- 10-15 times per 40-page contract, genuinely doesn't understand what a clause means practically
- Has to copy clause → paste into LLM → get plain English → go back
- "I always don't understand what indemnity is and what this specifically translates to for us"

### 7. Internal/External Context Separation is Manual
- Must make a copy before sending externally
- Strip internal comments, keep external ones
- Preserve internal context while creating clean external version
- Easy to accidentally leak internal notes

### 8. Post-Signature Obligation Extraction
- Compliance teams need to extract obligations, data privacy terms, SLAs after signing
- Today: manual spreadsheet work
- User acknowledges AI can likely do this now

### 9. No Institutional Memory
- "How did we handle this clause in past contracts?" → go by memory
- Only dig through old contracts when hard proof is needed
- Playbook knowledge lives in people's heads, not systems
- Context builds faster than documentation can keep up

---

## Playbook Analysis (Banking Contracts Review & Negotiation)

### What It Covers
1. **Obligations on Wise** — 4-question framework per obligation (Can we do this? Who's responsible? What's the breach risk? When is it triggered?)
2. **Obligations on Other Side** — What tasks, SLAs, consequences
3. **Qualified vs Unqualified Obligations** — Efforts qualifiers spectrum (nothing → best endeavours → absolute)
4. **Negotiation Ladders** — Initial position → Fallback 1 → 2 → 3 (e.g., No SLAs → 2BD → 7BD → 10BD)
5. **Flow of Funds** — Credit risk, segregation, liens, set-off rights
6. **Liabilities & Indemnities** — Caps (£100k-£500k for banks, 12mo fees for partnerships, 5-6x or £500k super cap), bilateral vs one-sided
7. **Termination** — Convenience vs cause, notice periods, effects of termination
8. **Customer Data** — Ownership, usage restrictions, privacy team involvement, SCCs

### What It Doesn't Cover (Gaps = Product Opportunities)
- No clause-level "how far can we push" guidance beyond the SLA example
- No benchmarks per contract type (banking vs SaaS vs partnership)
- No link to actual past contracts or outcomes
- No decision tree for "when to escalate to legal vs handle yourself"
- Static document that gets stale fast

---

## Website Copy Insights

### Emotional Hook (What Resonates)
- "You shouldn't need to be a lawyer to negotiate a contract"
- The dread/procrastination angle — contracts are the thing you know you should do but keep putting off
- "Focus on the deal, not the document"
- The coordination tax — you're a project manager when you should be a dealmaker

### Trust Signals Enterprises Care About
- Data privacy and where contract data lives
- Who can see what (internal vs external separation)
- Whether AI hallucination risk is addressed (user explicitly said "can I trust ChatGPT?")
- Security posture (fintech-grade)

### Language to Use (From User's Mouth)
- "I never want to do contracts"
- "It's just a lot of friction"
- "I don't know what the normal standard is"
- "I can't even understand what the clause is saying"
- "When it comes back, you gotta tag all the people again"
- "Sometimes you don't know if they've just deleted something"
- "Everyone's legal team is underwater"
- "The cool part is just signing the deal"

### Language to Avoid
- Don't lead with "AI-powered" — user's experience with AI is "helpful but not contextual"
- Don't promise "automated contract review" — user wants guidance, not replacement
- Don't say "enterprise-grade" — user is at a large company but thinks like a pragmatic builder

---

## Feature Priority Signals (from interview)

### Highest Signal (User Described Pain Repeatedly)
1. **Smart AI review that maps findings to exact locations in the document** — not a separate list, inline
2. **Assignment & notification system** — tag someone on a clause, they get pinged, you get notified when done
3. **Progress tracking** — "you're 60% through review, these 3 clauses are blocking"
4. **Diff across versions** — detect silent deletions, show what changed between rounds
5. **Plain English clause explanation** — inline, contextual, not copy-paste-to-ChatGPT

### Medium Signal (Mentioned Once, Strong Emotion)
6. **Internal/external context separation** — no more manual copy-stripping
7. **Negotiation memory** — "how did we handle this before" across contracts
8. **Playbook integration** — upload your org's playbook, AI uses it as context for review
9. **Obligation extraction post-signature** — auto-extract to structured format

### Lower Signal (Acknowledged but Not Top of Mind)
10. **Negotiation position suggestions** — initial position → fallback ladder (playbook has this pattern)
11. **Market benchmarks** — "what's normal for this clause type"
12. **Deadline/timeline management** — everyone knows the target date
