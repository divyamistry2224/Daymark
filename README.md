# Daymark · Demand forecasting and capacity planning

[Open Daymark](https://daymark.divyamistry2224-642.workers.dev/) · [Try the fleet planner](https://daymark.divyamistry2224-642.workers.dev/workspace?demand=1) · [Explore the data](data/README.md) · [Reproduce the model](pipeline/README.md)

**How many vehicles should be on the road on Friday evening?** Daymark forecasts pickups by shift, converts that forecast into a fleet plan, and shows how the plan changes if demand rises or each vehicle takes fewer trips. The NYC case study uses **114,768,748 yellow taxi records** from 30 monthly files.

![Daymark Demand lab showing forecast demand and fleet capacity by shift](docs/demand.png)

Teams can also load a monthly CSV or explore 16 public economic indicators, test a budget, save a decision and compare it with actual results later. An optional on-device language model routes questions to forecasting and planning tools. The core workflow runs without an API key.

| Explore | What you can check |
| --- | --- |
| [Public SQLite database](data/daymark-public.sqlite) | Query 3,656 shift counts, 2,281 economic observations and 224 held-out forecasts offline. |
| [Source manifest](data/sources.csv) | Inspect all 30 official Parquet URLs, SHA-256 checksums, file sizes and rejected row counts. |
| [Forecast evaluation](releases/evaluation.json) | Compare the validation and test windows, model settings and predictions for each shift. |
| [Planning assistant](https://daymark.divyamistry2224-642.workers.dev/workspace?assistant=1) | Ask “What if demand falls 5%?” and inspect the selected calculation. |

## Deploy to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/divyamistry2224/Daymark)

Connect this repository directly to Cloudflare Workers Builds on `main`, or use the button above to create a separate repository. Set the build command to `npm run build` and the deploy command to `npm run deploy`. The build token needs Worker deployment access and D1 edit access. If the setup has already assigned a database ID, the deployment uses it. Otherwise it finds or creates `daymark-public` in the selected account, applies the SQL migrations and publishes the Worker. Reserve that database name for Daymark. The resolved ID stays in a temporary build file.

The public build offers forecasts, CSV analysis, on-device inference and the team demo. D1 holds public release history and service metrics. Personal plans stay in the browser. The Worker discards incoming identity headers and leaves private accounts, cloud backups, paid inference and checkout disabled. No R2 bucket or paid API key is required. Free plan limits apply.

Check `/api/health` on the deployed hostname for database connectivity and `/workspace?demand=1` for the fleet planner. To test locally after installing dependencies, run `npm run check:worker` and `npx wrangler dev --local`. The other hosting instructions below cover deployments with a trusted authentication proxy.

## Quick start

With Node.js 24 and `zip` installed, run `npm ci --ignore-scripts`, `npm run build` and `npm start`. Open [localhost:3030](http://localhost:3030/workspace?demand=1). To verify the data and forecast errors offline, run `python pipeline/evidence.py` with Python 3.11 or newer. [Full test instructions](#run-and-test)

## Demand lab

[Run a two-week fleet planning replay](https://daymark.divyamistry2224-642.workers.dev/workspace?demand=1) using real NYC yellow taxi records. Choose a six-hour shift, compare LightGBM with two weekly baselines and change trips per vehicle or the assumed demand adjustment. Inspect the training release, export the daily plan and download the held-out errors. In Assistant try “When is NYC taxi demand highest?”

The May 2024–October 2026 run processed 114,768,748 rows across 30 TLC Parquet files with DuckDB. It retained 114,767,976 in-month pickups and excluded 772 outside their file month. November 1–14, 2026 is a historical forecast window. Weighted absolute percentage error (WAPE) divides total absolute forecast error by total observed trips. Lower is better. The raw files total 1,957,316,522 bytes.

| Method | Validation WAPE | Final test WAPE |
|---|---:|---:|
| Last week | 12.28% | 10.26% |
| Four-week mean | 11.92% | 11.32% |
| LightGBM | 10.08% | 7.81% |

The four-week mean remains the default. LightGBM won three of six validation blocks against it. Promotion requires four and a 2% relative reduction in aggregate error. The final 224 shift outcomes were reserved for reporting. The model is available for comparison and is scored inside the deployed Worker. [Training, source checks, MLflow restoration and limitations](pipeline/README.md).

## Planning assistant and industry workspaces

[Ask the assistant](https://daymark.divyamistry2224-642.workers.dev/workspace?assistant=1) about the selected metric. Try “Forecast six months ahead”, “Will we hit our target?” and “What if demand falls 5%?” For a rate metric try “What if rates rise 50 bps?” A follow-up keeps the horizon for that selection. The assistant never automatically updates a plan. Change the selected metric to ask about a different series, including a local CSV.

The model in advisor.js learns a multiclass logistic regression from curated example questions using word and character features. It chooses a calculation, then the forecast, benchmark or scenario engine computes the answer. An unknown class and low-margin check handle uncertain inputs. The small training set limits phrasing and scope. Answers are templated, single-metric calculations. Local calculations are the default. Try “Forecast and check accuracy” for two tools in one answer. The optional Browser AI mode needs the browser Prompt API, an eligible device and potentially a model download. Hosted routing needs a signed-in user, D1 and a server-side OPENAI_API_KEY. OpenAI receives only your question, the previous tool name and the horizon with store disabled. Avoid typing confidential information. No rows, targets, account identifiers or chat transcripts are sent automatically. Every returned tool and horizon is validated before one to three local calculations run. Daymark never displays unverified generated numbers. Hosted requests are capped at 20 per account per UTC day and 200 per day for this site. When a model is unavailable, answers are labeled as local calculations. Treat responses as decision support and check the selected metric and period. Chat history stays in memory and resets on reload.

### On-device SmolLM2

In Assistant choose **Download · 105 MB**. Daymark fetches the [quantized SmolLM2-135M-Instruct weights](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF) from Hugging Face only after that click. The download exposes ordinary connection information to the file host. It carries no questions. The browser verifies the size and SHA-256 before loading and on cache reuse. **Remove model** clears the browser cache for these weights and releases the model in this tab. If the cache is unavailable, the model can run for one session. WebAssembly SIMD and enough free memory are needed. Local calculations remain available on smaller devices.

SmolLM2 runs on the CPU in a Web Worker using Wllama and llama.cpp. The frozen model produces a 576-dimensional representation per clause. A softmax classifier trained on 126 examples, the local classifier and explicit safety and intent rules select up to three read-only tools. Forecasts, units and results come from the planner. The model supplies no free-form text or numbers. No provider API key or paid inference is involved. The taxi tool retrieves the public demand release without sending the question.

The combined router scored 29/30 on development questions and **26/30 on separate test questions** with three examples per class including unsupported requests. It confused an objective with a forecast, past prediction quality with trend, next steps with a forecast, and publisher with trend. These small hand-written sets measure routing only. They do not establish accuracy on customer requests. Check the tool names shown beside each answer.

To reproduce with Node 24, run `npm ci`, download the exact GGUF referenced in `smol.js` outside the checkout, then run `node pipeline/train-router.mjs /path/to/model.gguf`. This checks the file digest, rebuilds `releases/semantic.json` using the same CPU runtime and prints validation and test errors. Run `npm run quality`. For the optional browser test with a real model transfer, run `DAYMARK_MODEL_TEST=1 npx playwright test --project=desktop -g 'Real SmolLM2'`. Runtime licenses are in [THIRD_PARTY.md](THIRD_PARTY.md).

[Industries](https://daymark.divyamistry2224-642.workers.dev/workspace?industry=retail) provides five calculators covering inventory orders, shift gaps, dispatch capacity, machine hours and floating-rate interest. Choose a national indicator to open it in Forecast lab or Assistant. National data provides context. Only the finance calculator uses a public value as an editable input. Industry examples are illustrative. Use Set comparison before changing inputs to estimate a cost difference. Download the text brief before reloading.

## Model monitoring and ingestion

[Model monitor](https://daymark.divyamistry2224-642.workers.dev/workspace?monitor=1) compares two groups of six consecutive three-month-ahead backtests per public series. Each origin uses only earlier months of that data vintage. A review flag requires recent weighted absolute percentage error to reach both 1.5 times the previous WAPE and 0.20 percentage points above it. A zero denominator yields an insufficient-data result. This operational rule can flag a temporary change or a revision. It does not establish a structural break and never retrains or promotes a model automatically.

The read-only public monitor API is /api/monitor. Revalidating /api/feed/{series} accepts no submitted records or source URLs. Official sources include FRED, BLS series tables, the Census advance grocery table and Federal Reserve G.17. Industrial indexes require a matching 2022 reference year. /api/catalog uses the most recent saved release for each series with a packaged fallback. D1 stores immutable release snapshots and one backtest per series, digest and policy. A single transaction also records check status and history. Detailed attempt logs retain 90 days in five-minute buckets. Failed checks leave the last successful dataset intact. Reviews are separate from refresh warnings, which reflect a failed attempt or 36 hours without a check.

### When a data provider is unreachable

Cloudflare sometimes receives HTTP 520 from FRED. The Worker can read the Federal Reserve G.17 total industrial production index (B50001, seasonally adjusted, 2022 base) and the Census advance retail tables directly. Total retail and food service sales combine retail excluding food services with food services and drinking places for matching months.

Twice a day a separate GitHub runner checks six official FRED series. It publishes monthly observations from 2015 onward, source URLs, check times and SHA-256 digests on the [economic-data branch](https://github.com/divyamistry2224/Daymark/blob/economic-data/fred.json). Only the fixed public sources are accepted. When direct sources fail, the Worker validates the scheduled copy, checks monthly continuity and rejects a shorter history or a check older than 26 hours. The dashboard labels this route **FRED via GitHub Actions** and shows the original check date. A failed upstream fetch cannot renew the timestamp. If all sources fail, Daymark keeps the previous values and warns about the failed check.

Run `node pipeline/check-hosted.mjs` to check the public endpoints and compare all 16 digests with D1 monitoring data. Forks need their own schedule, public data branch and Worker hostname.

## Interactive team demo

Open the [sample team board](https://daymark.divyamistry2224-642.workers.dev/workspace?team=demo) or select Teams as a guest. Change a status to Closed to compare a forecast against a withheld public observation. Review a sample action, add it to the board, switch roles under View as, and inspect Activity. Reset demo or reload to start over.

The people, budgets and actions are illustrative. Public data comes from the bundled FRED snapshot. Each three-month prediction excludes the last three observations. Results show forecast error and do not establish whether a team action worked. Demo controls use in-memory state in teamDemo.js. They never publish personal actions, issue invitations, save feedback or initiate billing.

## Team pilot

Open Teams to create a workspace, generate a single-use invite code, share a selected action summary and run a usability pilot. Settings displays service health. The sign-in boundary, permission matrix, optional billing configuration and validation steps are documented in [LAUNCH.md](LAUNCH.md). The hosted and local editions have different permissions.

## What to try first

Open [Try a demo](https://daymark.divyamistry2224-642.workers.dev/?demo=RSFSDP) to make a choice using real US food service sales. The replay hides the latest three months from training. Reveal the reported value and absolute errors, then open Forecast lab to see how selection performed across multiple cutoffs. The replay uses the packaged release. The live planner checks for updates on selection. Select **Report** on a chart to export an HTML brief containing the selected metric, its source, target and validation results.

Choose **Industrial production** and open Forecast lab to compare five methods and inspect the ridge regression contribution chart. In Optimizer, set a budget, then compare how often different mixes hit your goal. Select any point, save it as a scenario and turn it into a decision in Action board. The assumptions start as examples.

Use 12, 18 or 36 months of history, focus chart points for exact values, and switch from the heatmap to Table for numeric comparisons. A missing month is a dash. An increase can be undesirable on a ceiling target. Status follows the chosen direction.

## Try a full decision cycle

1. In Data studio download the example CSV of US retail sales. Keep a complete copy. Import a second copy without the final three months. Select the month and sales columns and label the units USD millions.
2. Set a minimum of 745000 with a three-month horizon. Review the forecast, model ranking, and walk-forward check. Click Test an intervention and enter a proposed improvement, cost and delivery fraction.
3. Save a scenario and create an action. Record the assumption and choose a review date. Export a brief.
4. In Data studio, update that private metric using the complete file. Open Action board to compare the realized outcome with the frozen plan. Close the action with a note. The change in performance cannot establish that an intervention caused it.

## Product architecture

```text
16 public economic series → Worker API → D1 release ledger / snapshot
                                              ↓
CSV column mapper → schema and cadence validation → monthly series
                                              ↓
rolling model selection → error replay → Monte Carlo optimizer → scenarios
                                              ↓
frozen decisions → outcome matching → activity history → text export
                                              ↓
device persistence + optional authenticated cloud copy (conditional R2 write)
```

Hospital employment uses the [seasonally adjusted BLS monthly table](https://data.bls.gov/timeseries/CES6562200001) first. When it covers only a rolling window, Daymark validates the series identity and dates, applies revisions to the overlapping months and retains the verified earlier history. It rejects gaps and regressions in coverage. Alternative official sources include the BLS employment report and FRED. The hospital endpoint returns the count rechecked separately from the complete series length.

The visible Overview, Forecast lab and Healthcare views automatically check for updates. A successful public check is cached for six hours, and after a failed check an open view can retry in five minutes. Closing the page stops that timer. The [economic refresh workflow](.github/workflows/economic.yml) also checks all 16 live endpoints at 04:27 and 16:27 UTC, verifies the returned digests and checks the stored backtests. [Data studio](https://daymark.divyamistry2224-642.workers.dev/workspace?data=1) shows the state of the current tab. Search by metric, sector or series ID, filter by source state, or check one source manually.

In Operations overview, select Backtest to compare the active horizon against repeating the last observed value. The chart plots the reported values and both forecast paths. Download results exports one CSV row per historical cutoff, including the forecast error. The relative win count and weighted absolute percentage error measure different things. A model can win more months and still make larger errors overall.

The public feed adapter requests updates on selection and manual refresh, with a six-hour cache. The server checks series identity and date coverage before using the response. Data releases lag calendar time. A bundled snapshot keeps the application usable during upstream failures. The client labels the check date separately from the observation month. Open Data studio for original sources. Reloading the dashboard retrieves current release metadata from D1. Offline copies remain labeled as saved data.

## Methods and boundaries

- Import UTF-8 comma-separated files with a header, 36–600 consecutive monthly observations and finite decimal numbers. Values must be in consistent units. Missing and duplicate months block the import. A replacement must cover the initial range.
- Forecast one to six months out. Compare last observed value, seasonal naive, a 12-month regression with damped slope, and seasonal forecasts plus median annual change over six months. With enough training data, include an L2-regularized linear model of the horizon change. Fit standardized lags, momentum, prior seasonal change and 12-month trend with penalty 8 using at most 72 months. Refit preprocessing inside each fold. The decomposition displays the contributions of this model even when a different model wins. Rank by mean absolute error over up to 36 rolling origins. WAPE is total absolute error divided by absolute observed volume. A zero denominator has no percentage score.
- The separate walk-forward check repeats selection at each past origin. The final 12 observed months are scored when history allows. Historical revisions, correlated outcomes and the small number of series limit generalization.
- The shaded endpoint range uses the 80th percentile of absolute selection errors. The sensitivity panel adds signed historical errors to the planned endpoint. The result is descriptive, without a probability guarantee. An anomaly is a monthly change at least three robust standard deviations from the median using 23 earlier changes. A zero median absolute deviation yields no score.
- Default targets are editable illustrative assumptions. Cost is user-entered USD. Intervention size is an additive change in the selected unit multiplied by the delivery fraction. Plans are additive scenarios with a linear ramp. No causal effects, guaranteed outcomes or returns are inferred.

## Reproducible snapshot benchmark

Run node benchmark.js. For three-month forecasts, using the packaged release with 2,281 monthly observations and 192 held-out forecasts, the results were as follows.

| FRED series | Adaptive WAPE | Last-value WAPE |
|---|---:|---:|
| RSAFS |1.368%|1.540%|
| INDPRO |0.391%|0.534%|
| HOUST |6.306%|6.799%|
| PAYEMS |0.137%|0.123%|
| CES6562000001 |0.147%|0.517%|
| IPG2211A2N |2.761%|18.587%|
| USLAH |0.218%|0.183%|
| RSFSDP |0.589%|1.582%|
| RSGCS |0.516%|0.546%|
| CES4349300001 |0.391%|0.391%|
| CES4349200001 |1.705%|1.472%|
| IPG311S |0.736%|0.712%|
| USGOOD |0.232%|0.232%|
| GS10 |4.565%|5.187%|
| FEDFUNDS |4.492%|4.333%|
| CES6562200001 |0.124%|0.515%|

Model selection beat the baseline on nine series, tied on two and lost on five. Mean WAPE across the 16 series was 1.54% versus 2.70%. The large gain on electricity and gas utilities heavily influences this equal-weight comparison. These scores describe the supplied data only. Data comes from the US Census Bureau, Federal Reserve Board and US Bureau of Labor Statistics via [FRED, Federal Reserve Bank of St. Louis](https://fred.stlouisfed.org/). See series.js for source IDs. Review source terms before commercial redistribution.

## Resource optimization

Search zero through twenty units for each of two resources, under a hard dollar budget. Simulate 4,000 common draws for every feasible combination, sampling historical endpoint residuals with replacement and per-unit independent Bernoulli delivery. The seed is fixed for reproducibility. Choose the least expensive mix meeting the requested hit rate, breaking ties on hit rate and then average shortfall. If none qualifies, show the best rate achievable under the cap. Choices are exhaustive for the discrete grid. Simulation quality depends on user assumptions, data stability and sample size. Correlated vendor failures, changing demand regimes and economic causation are outside this model.

## Release ledger

Public observations are versioned by SHA-256 in SQLite locally and D1 on Sites. A composite primary key deduplicates identical series releases. An atomic batch writes the release and its check. One check per series per UTC six-hour slot is retained. Data studio → History shows up to 25 checks. A missing prior month fails validation. A prior successful payload can be used during an outage. Health checks run on request. Private CSV contents are excluded from this ledger. The optional R2 workspace copy stores private planning records separately under the signed-in user identity.

## Data refresh and recovery

Run `npm run refresh` to check all public series and show changes without writing files. To update the release, run `npm run refresh -- --write` then rerun the benchmark and review any changed fixtures and scores before publishing. The release script validates each monthly series before replacing the snapshot. Each manifest entry records its source URL, first and last month, count and SHA-256 digest. The digest checks consistency with this release. FRED can revise past observations.

Use Settings → Download backup before changing devices. The JSON contains private records. Keep it secure. In Settings → Restore file, compare incoming counts and confirm replacement. Review previous copy can restore the last saved device state when available. An outdated tab will warn before saving over a newer local record. Export unsaved edits before reloading. Clear this device removes local records and the recovery copy for this browser profile. Shared boards and cloud copies have separate lifecycles.

## Run and test

Requires Node.js 24 and zip on PATH. On Windows use WSL. No production npm dependencies.

```sh
npm ci --ignore-scripts
npm run quality
npm start
# http://localhost:3030
```

To run browser checks on the public version with an installed Chromium binary, set DAYMARK_LIVE=1 and DAYMARK_CHROMIUM to the executable path before running npx playwright test. Public tests use a clean guest context. Most intercept feed refreshes for repeatability. The production healthcare checks use the deployed feed and verify its source status, monthly coverage and charts at both screen sizes. For local visual QA run npx playwright install chromium, then npx playwright test. The GitHub Actions workflow runs the suite on pushes and pull requests. The production build needs only Node and zip.

Use localhost or HTTPS for browser crypto support. Rebuild after changes. Local workspace records stay on device. The Node adapter creates daymark.sqlite and applies the numbered SQL migrations for public feed history. In hosting, deploy dist/server/index.js as an ES module Worker. Bind a D1 database as DB and apply drizzle/*.sql in order. The optional cloud store uses a BUCKET R2 binding and a trusted authentication proxy injecting oai-authenticated-user-id. Never expose that binding to arbitrary client-supplied identity headers. Production hosting must strip untrusted authentication headers. GET /api/catalog serves the starter data, GET /api/feed/{series} refreshes approved IDs, GET and PUT /api/workspace read and save a private versioned workspace.

## Release scope

Pilot release. Team boards use separate membership and server-side authorization. Private workspace uploads require an explicit save. Owner labels on personal actions do not send email. Local activity history is editable, so it should not be used as an audit log. Stripe checkout requires merchant configuration. Production browser validation, external pilot results, recovery drills, legal review, independent security review and payment verification are prerequisites to a commercial rollout. Do not use personal, medical or regulated data.

## Source map

- series.js — parsing, validations, forecasts, residual stress test and sequential evaluation
- worker.js — data access, host identity boundary, cache, cloud persistence
- home.html, home.css, home.js — public introduction and data explorer
- theme.css, mark.svg and assets/ — shared styles, vector wordmark and locally hosted DM fonts with licenses
- index.html, style.css, client.js — responsive decision workspace
- economic.json and refresh.js — timestamped observations and reproducible public import
- build.js, local.js — portable packaging and Node adapter
- test.js, quality.test.js, ui.test.js, dashboard.spec.js, benchmark.js — automated checks and evaluation
- ledger.js, database.js, db/, drizzle/ — versioned SQL schema and data access
- planning.js, validate.js, recovery.js and recovery.test.js — discrete optimization, uncertainty simulation and local recovery
- service.js and teams.js — tenant permissions, shared boards, opt-in pilot responses, billing and service health
- service.test.js and team-ui.test.js — isolated API and simulated interface tests
