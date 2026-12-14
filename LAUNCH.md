# Daymark pilot operations

## Access and boundaries

Daymark uses the Sites host’s authenticated identity header. The host must enforce its own audience and overwrite incoming identity headers. A team code cannot grant access to the Site itself. Local Node mode is personal only. No substitute sign-in or local impersonation route is exposed. Never expose the Worker directly through an untrusted proxy.

Guests see a browser-only team simulation. Signed-in visitors can open it explicitly at /workspace?team=demo. The role switcher changes the simulation only. The live team API continues to require authenticated identity and membership. Reloading clears demo changes.

A signed-in user can create a team or redeem a 24-hour bearer code. Share codes privately after granting the intended participants Site access. Only one pending code per team and role is intended. Generating a new code replaces the previous unused one. Revoke all pending codes when a collaborator leaves. A consumed code cannot be reused.

The owner controls seats, plan management, member removal, role changes and removal of shared summaries. Editors publish action summaries and update their statuses. Viewers can read a board and give feedback. Updating a status checks the team's record revision. Refresh after a conflict. Sharing is a copy, without the original CSV, private notes or history. Action names and metric names can still be sensitive. Review the confirmation before sharing. The current limit is 100 decisions per team, and 12 memberships per account.

Personal state is stored in browser storage scoped to the signed-in account or the guest profile. Use a private device. Earlier device-only data remains under the prior browser key, without automatic adoption by another identity. Previously saved R2 records can be restored in Settings. Download the current backup before restoring. Signing out cannot erase files or data previously saved on a device.

## Payment setup

The Worker reads server settings listed in .env.example. Set them through the hosting control plane. Never commit credentials. Use a Stripe sandbox key, a matching recurring Stripe Price, and a configured Stripe customer portal. Start with test mode and verify checkout, cancellation, price, tax, refunds, customer portal access and portal return using an authorized test customer. Do not enable live transactions until pricing, legal terms, privacy policies and payment controls have been reviewed. Live billing requires an explicit enabled value for the live switch as well as matching production configuration. No payment keys ship with the source.

Only an owner may request Checkout. Stripe hosts the payment form. Use Verify subscription after returning. The server checks checkout ownership, environment, subscription metadata, price and status directly through Stripe. An active or trialing subscription authorizes additional seats, up to 20, for 24 hours from verification. Reverify before adding seats after that window. Without current verification new joins above three are blocked. Existing members are not removed. This is an enrollment gate with manual reconciliation, not continuous entitlement enforcement. No unattended webhook receiver is deployed.

## Pilot protocol

Use public examples or de-identified aggregate measures only. Ask willing participants to join as viewers. In Teams → Pilot, participants can try a target, run the optimizer, create a private action and report completion, usefulness and friction. The owner sees individual responses with aliases. Participants can withdraw. Member removal also removes their response. The completion count excludes the owner's response. It measures self-reported success only. Employee testing, simulations and automated tests are not customer validation. Obtain permission before publishing any quotes.

Suggested release review: recruit five independent target users, watch where they get stuck, record completion and time, fix blockers and retest. Check willingness to pay separately. Avoid collecting sensitive business or identity data in the free-text fields.

## Operations

Settings → Service health queries /api/health. Hourly counters cover catalog, public feeds, team and workspace APIs. Counts aggregate service errors, fallback responses and latency. No user ID, request body or metric name is written to this telemetry. The view covers 24 UTC hourly buckets. Up to a week of historical buckets is retained and pruned on traffic. Current health uses the last outcome for each checked public series plus server faults in the two most recent hourly buckets. A successful retry resolves only its own feed warning. Earlier fallbacks remain in the hourly totals. The feed_state table contains public series identifiers, source details and status, never private imports. An unreachable database returns HTTP 503. A quiet chart does not prove uptime.

For incidents inspect the latest operator logs and release history, check whether all sources or just one failed, restore from the last verified version if necessary, and recheck access boundaries. Configure independent availability alerts before promising an SLA. No external paging or uptime service is included.

## Database deployment

Apply pending drizzle SQL migrations in order. The first migration creates the release ledger. The second adds teams, members, invitations, shared decisions, pilot feedback and monitoring. The third adds current source status. The fourth adds indexed evaluation and ingestion records. The fifth enforces hosted assistant limits. On Sites these use the existing DB binding. The private workspace file uses BUCKET. Never copy live data to a test database. The included tests use isolated, ephemeral SQLite data and simulated payment responses.


## Public release recovery

Daymark stores public releases independently of personal plans. After D1 commits a release, Daymark mirrors the public rows in R2 under a content-addressed, write-once key. Failure to mirror does not roll back the verified D1 release. A subsequent feed read retries it. For a recovery check, select a series in Model monitor and expand the monthly results. Download the JSON source and verify SHA-256 over the UTF-8 encoding of JSON.stringify(rows) against the digest from /api/monitor. The release endpoint can serve the R2 copy by series and digest even if D1 is unavailable. It checks the hash before serving the data and falls back to the verified D1 release if needed.

Do not restore private plans from public snapshots. For a full incident, recover the managed database using the hosting provider's recovery process. Verify membership and access before enabling collaborative writes. A public release mirror only covers economic data.
