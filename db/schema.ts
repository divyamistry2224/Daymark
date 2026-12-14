import {
  sqliteTable,
  text,
  integer,
  real,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/sqlite-core";
export const versions = sqliteTable(
  "releases",
  {
    series: text("series").notNull(),
    digest: text("digest").notNull(),
    observed: text("observed").notNull(),
    period: text("period").notNull(),
    count: integer("count").notNull(),
    value: real("value").notNull(),
    payload: text("payload").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.series, t.digest] }),
    index("release_order").on(t.series, t.observed),
  ],
);
export const refreshes = sqliteTable(
  "refreshes",
  {
    series: text("series").notNull(),
    slot: integer("slot").notNull(),
    checked: text("checked").notNull(),
    digest: text("digest").notNull(),
    revisions: integer("revisions").notNull(),
    added: integer("added").notNull(),
  },
  (t) => [primaryKey({ columns: [t.series, t.slot] })],
);
export const teams = sqliteTable("teams", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  created: integer("created").notNull(),
  customer: text("customer"),
  checkout: text("checkout"),
  subscription: text("subscription"),
  plan: text("plan").notNull().default("pilot"),
  verified: integer("verified").notNull().default(0),
});
export const members = sqliteTable(
  "members",
  {
    id: text("id").primaryKey(),
    team: text("team").notNull(),
    actor: text("actor").notNull(),
    alias: text("alias").notNull(),
    role: text("role").notNull(),
    joined: integer("joined").notNull(),
  },
  (t) => [
    index("members_actor").on(t.actor),
    uniqueIndex("member_unique").on(t.team, t.actor),
  ],
);
export const invites = sqliteTable(
  "invites",
  {
    digest: text("digest").primaryKey(),
    team: text("team").notNull(),
    role: text("role").notNull(),
    expires: integer("expires").notNull(),
    used: text("used"),
  },
  (t) => [index("team_invites").on(t.team)],
);
export const decisions = sqliteTable(
  "decisions",
  {
    id: text("id").primaryKey(),
    team: text("team").notNull(),
    author: text("author").notNull(),
    snapshot: text("snapshot").notNull(),
    status: text("status").notNull(),
    revision: integer("revision").notNull(),
    updated: integer("updated").notNull(),
  },
  (t) => [index("decisions_by_team").on(t.team, t.updated)],
);
export const responses = sqliteTable(
  "responses",
  {
    team: text("team").notNull(),
    member: text("member").notNull(),
    result: text("result").notNull(),
    score: integer("score").notNull(),
    message: text("message").notNull(),
    updated: integer("updated").notNull(),
  },
  (t) => [primaryKey({ columns: [t.team, t.member] })],
);
export const health = sqliteTable(
  "health",
  {
    slot: integer("slot").notNull(),
    route: text("route").notNull(),
    requests: integer("requests").notNull(),
    faults: integer("faults").notNull(),
    fallbacks: integer("fallbacks").notNull(),
    duration: integer("duration").notNull(),
  },
  (t) => [primaryKey({ columns: [t.slot, t.route] })],
);
export const feedState = sqliteTable("feed_state", {
  series: text("series").primaryKey(),
  attempted: text("attempted").notNull(),
  ok: integer("ok").notNull(),
  provider: text("provider").notNull(),
  verified: integer("verified").notNull(),
  period: text("period").notNull(),
  digest: text("digest").notNull(),
});

// One immutable evaluation per release and scoring policy.
export const modelScores = sqliteTable(
  "model_scores",
  {
    series: text("series").notNull(),
    digest: text("digest").notNull(),
    policy: text("policy").notNull(),
    evaluated: text("evaluated").notNull(),
    period: text("period").notNull(),
    status: text("status").notNull(),
    recent: real("recent"),
    reference: real("reference"),
    baseline: real("baseline"),
    details: text("details").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.series, t.digest, t.policy] }),
    index("score_timeline").on(t.series, t.policy, t.evaluated),
    index("score_review").on(t.policy, t.status, t.period),
  ],
);
export const ingestLog = sqliteTable(
  "ingest_log",
  {
    series: text("series").notNull(),
    slot: integer("slot").notNull(),
    attempted: text("attempted").notNull(),
    outcome: text("outcome").notNull(),
    provider: text("provider").notNull(),
    digest: text("digest").notNull(),
    verified: integer("verified").notNull(),
    reason: text("reason").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.series, t.slot] }),
    index("ingest_recent").on(t.attempted),
  ],
);
export const assistantBudget = sqliteTable(
  "assistant_budget",
  {
    day: text("day").notNull(),
    actor: text("actor").notNull(),
    uses: integer("uses").notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.actor] })],
);
