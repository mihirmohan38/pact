/**
 * FeaturesSection — four core product pillars.
 *
 * DESIGN.md rules applied:
 * - bg-white section (alternating from bg-background Stats section)
 * - Alternating text-left/visual-right layout per row
 * - NO bordered cards on the feature visuals — they sit directly on the white background
 * - Feature number: large, text-foreground/10 — structural decoration only
 * - Feature H3: Lora 28px, tracking-[-0.01em]
 * - Bullet list: small dot (bg-primary), text-muted-foreground — two levels max
 * - Visual panels: bg-background (paper) with a single border-border border — they lift off white
 */

const FEATURES = [
  {
    number: "01",
    title: "One document. No forks.",
    description:
      "Every version, redline, and comment layer exists on a single canonical document. No file clones. No 'contract_v7_FINAL_reviewed.docx' appearing in anyone's Dropbox.",
    details: [
      "CRDT-based document with full version history",
      "Snapshot checkpoints, not file copies",
      "Diff any two snapshots side-by-side",
      "Import from .docx or draft from scratch",
    ],
    visual: <DocVersionVisual />,
  },
  {
    number: "02",
    title: "Internal comments that stay internal.",
    description:
      "Comments are scoped at the server layer — internal, external, or group-specific. Your counterparty receives a response that is physically incapable of containing your internal discussion.",
    details: [
      "Three scopes: internal · external · group",
      "Enforced at the API — not a UI toggle that can be mis-clicked",
      "Threaded replies within each scope",
      "Clean export strips all comments automatically",
    ],
    visual: <CommentScopeVisual />,
  },
  {
    number: "03",
    title: "Share with precise permissions. No attachments.",
    description:
      "Generate a signed external link with exactly the access level you choose. Counterparties redline directly in the document. The single source of truth is never broken.",
    details: [
      "Access scopes: view · comment · redline",
      "Links expire — you define the window",
      "Redlines attributed to party and author",
      "No download/re-upload loop, ever",
    ],
    visual: <ShareLinkVisual />,
  },
  {
    number: "04",
    title: "AI that remembers every deal you've closed.",
    description:
      "When you resolve a redline, Pact records the clause, the proposed text, your internal reasoning, and the outcome. Future contracts surface this history automatically — before you even ask.",
    details: [
      "Clause classification and risk flagging",
      "Outcome history per clause type across all contracts",
      "\"You rejected this indemnity clause 5 times\" — surfaced proactively",
      "Semantic clause search powered by pgvector",
    ],
    visual: <AIMemoryVisual />,
  },
];

export function FeaturesSection() {
  return (
    <section id="features" className="bg-white py-[120px] px-6">
      <div className="mx-auto max-w-6xl">

        {/* Header */}
        <div className="mb-24 text-center">
          <p className="mb-4 font-sans text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            Features
          </p>
          <h2 className="mb-6 font-serif text-5xl font-semibold leading-[1.1] tracking-[-0.02em] text-foreground">
            Built for how legal teams actually work
          </h2>
          <p className="mx-auto max-w-[520px] font-sans text-base leading-[1.7] text-muted-foreground">
            Not a generic document editor with a contract label.
            Every feature was designed for the specific pain of negotiation.
          </p>
        </div>

        {/* Feature rows */}
        <div className="space-y-32">
          {FEATURES.map((feature, index) => (
            <div
              key={feature.number}
              className={`flex flex-col gap-16 md:flex-row md:items-center ${
                index % 2 === 1 ? "md:flex-row-reverse" : ""
              }`}
            >
              {/* Text */}
              <div className="flex-1">
                <p className="mb-3 font-serif text-7xl font-semibold leading-none text-foreground/[0.06]">
                  {feature.number}
                </p>
                <h3 className="mb-5 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
                  {feature.title}
                </h3>
                <p className="mb-6 font-sans text-base leading-[1.7] text-muted-foreground">
                  {feature.description}
                </p>
                <ul className="space-y-3">
                  {feature.details.map((d) => (
                    <li key={d} className="flex items-start gap-3">
                      <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-primary" />
                      <span className="font-sans text-sm text-muted-foreground">{d}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Visual — sits on white background, one border only */}
              <div className="flex-1">{feature.visual}</div>
            </div>
          ))}
        </div>

      </div>
    </section>
  );
}

/* ── Feature visuals ─────────────────────────────────────────────────────── */

function DocVersionVisual() {
  return (
    <div className="rounded-xl border border-border bg-background p-7">
      <p className="mb-5 font-sans text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        Service Agreement · Version history
      </p>
      <div className="space-y-3">
        {[
          { label: "Signed — v1.0", date: "Mar 1", active: false },
          { label: "External review — redlines from ACME", date: "Feb 27", active: false },
          { label: "Internal review — compliance notes", date: "Feb 24", active: true },
          { label: "Draft — imported from .docx", date: "Feb 22", active: false },
        ].map((v) => (
          <div key={v.label} className="flex items-center justify-between rounded-md px-3 py-2">
            <div className="flex items-center gap-3">
              <span className={`size-2 rounded-full ${v.active ? "bg-primary" : "bg-border"}`} />
              <span className={`font-sans text-sm ${v.active ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                {v.label}
              </span>
            </div>
            <span className="font-sans text-xs text-foreground/30">{v.date}</span>
          </div>
        ))}
      </div>
      <p className="mt-5 font-sans text-xs text-foreground/30">
        Same document ID across every stage. Zero forks.
      </p>
    </div>
  );
}

function CommentScopeVisual() {
  return (
    <div className="rounded-xl border border-border bg-background p-7">
      <p className="mb-5 font-sans text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        § 4. Indemnification — comments
      </p>
      <div className="space-y-3">
        <div className="rounded-lg border border-blue-100 bg-blue-50 p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-blue-500" />
            <span className="font-sans text-[10px] font-semibold uppercase tracking-widest text-blue-600">Internal</span>
          </div>
          <p className="font-sans text-sm text-muted-foreground">
            &ldquo;Do NOT accept mutual form — compliance said hard no.&rdquo;
          </p>
          <p className="mt-1.5 font-sans text-xs text-muted-foreground">Sarah K. · Legal</p>
        </div>
        <div className="rounded-lg border border-amber-100 bg-amber-50 p-4">
          <div className="mb-2 flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-amber-500" />
            <span className="font-sans text-[10px] font-semibold uppercase tracking-widest text-amber-600">External</span>
          </div>
          <p className="font-sans text-sm text-muted-foreground">
            &ldquo;Can we align on the limited-form indemnity language?&rdquo;
          </p>
          <p className="mt-1.5 font-sans text-xs text-muted-foreground">J. Park · ACME Legal</p>
        </div>
      </div>
      <div className="mt-4 rounded-md border border-border bg-white px-3 py-2">
        <p className="font-sans text-xs text-muted-foreground">
          Counterparty view: only the amber thread is present in the API response.
        </p>
      </div>
    </div>
  );
}

function ShareLinkVisual() {
  return (
    <div className="rounded-xl border border-border bg-background p-7">
      <p className="mb-5 font-sans text-xs font-semibold uppercase tracking-widest text-muted-foreground">
        Share link · ACME Corp
      </p>
      <div className="space-y-3 mb-5">
        {[
          { label: "Recipient", value: "j.park@acme.com" },
          { label: "Access level", value: "Redline + comment" },
          { label: "Visibility", value: "External comments only" },
          { label: "Expires", value: "14 days" },
        ].map((row) => (
          <div key={row.label} className="flex items-center justify-between border-b border-border pb-3">
            <span className="font-sans text-xs text-muted-foreground">{row.label}</span>
            <span className="font-sans text-xs font-medium text-foreground">{row.value}</span>
          </div>
        ))}
      </div>
      <div className="flex h-9 items-center justify-center rounded-md bg-primary font-sans text-sm font-medium text-primary-foreground">
        Generate link
      </div>
    </div>
  );
}

function AIMemoryVisual() {
  return (
    <div className="rounded-xl border border-border bg-background p-7">
      <div className="mb-5 flex items-center gap-2.5">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary font-sans text-[9px] font-bold text-white">
          AI
        </span>
        <span className="font-sans text-sm font-semibold text-foreground">Negotiation Memory</span>
      </div>
      <p className="mb-4 font-sans text-sm font-semibold text-foreground">
        § 4. Indemnification — Mutual Form
      </p>
      <div className="mb-4 space-y-2">
        {[
          { label: "Times negotiated", value: "7 contracts" },
          { label: "Rejected", value: "5× limited form" },
          { label: "Accepted", value: "2× modified" },
          { label: "Most recent", value: "Fintech partner deal, Feb 2026" },
        ].map((r) => (
          <div key={r.label} className="flex items-center justify-between">
            <span className="font-sans text-xs text-muted-foreground">{r.label}</span>
            <span className="font-sans text-xs font-semibold text-foreground">{r.value}</span>
          </div>
        ))}
      </div>
      <div className="rounded-lg bg-white border border-border p-3">
        <p className="font-sans text-xs leading-relaxed text-muted-foreground">
          <span className="font-semibold text-primary">✦ Suggestion</span> — Use limited-form language based on 5 prior acceptances in fintech partner agreements.
        </p>
      </div>
    </div>
  );
}
