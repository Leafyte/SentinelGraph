# 🛡️ SentinelGraph

**An India-first AML investigation assistant whose AI has to prove every claim it makes, and which decides whether a Suspicious Transaction Report is worth filing.**

[![CI](https://github.com/hemashreems-1126/sentinelgraph-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/hemashreems-1126/sentinelgraph-ai/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![LangGraph](https://img.shields.io/badge/LangGraph-multi--agent-FF6B6B)
![React](https://img.shields.io/badge/React%20%2B%20TypeScript-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL%20%7C%20SQLite-336791?logo=postgresql&logoColor=white)

[![Live Demo](https://img.shields.io/badge/🚀%20Live%20Web%20Application-Click%20Here%20to%20Open-4F46E5?style=for-the-badge&logo=render&logoColor=white)](https://sentinelgraph-frontend.onrender.com)
[![API Docs](https://img.shields.io/badge/📑%20Backend%20API-Swagger%20Docs-009688?style=for-the-badge&logo=fastapi&logoColor=white)](https://sentinelgraph-backend-yeci.onrender.com/docs)
(free hosting — the first request can take ~1 minute while the server wakes up)

![Case summary for a UPI mule account — every fact verified against the ledger](docs/screenshots/str_upi_mule.png)

---

## The problem

Indian banks, payment aggregators, NBFCs and fintechs must investigate suspicious activity and file
**Suspicious Transaction Reports (STRs) with FIU-IND** under the PMLA. In practice:

- **Analysts drown in false alarms.** Industry estimates put 85–95% of transaction-monitoring alerts as false positives, with each alert taking 20–60 minutes to review ([Facctum](https://www.facctum.com/blog/aml-false-positive-report)).
- **Mule accounts are the backbone of UPI fraud.** RBI built [MuleHunter.AI](https://www.business-standard.com/amp/finance/news/what-is-mulehunter-ai-rbi-s-latest-tool-against-financial-fraud-explained-124120600865_1.html) to detect them, and mule networks were named the hardest fraud threat for Indian firms in 2026 ([India Fraud Report 2026](https://www.newkerala.com/news/a/mule-networks-biggest-fraud-threat-indian-firms-india-258.htm)).

**Who feels it:** compliance analysts and the PMLA *Principal Officer*, above all at small and
mid-sized Indian institutions, which have the same legal duties as big banks but not the budget.

### What already exists, and the gap

Agentic AML investigation tools already exist: Hawk's AML Investigative Agent, Unit21's agents, Lucinity's Luci copilot,
and Quantexa's entity-resolution graphs. They make investigations *faster*. SentinelGraph targets three things they leave open:

| Gap | Why it matters | What SentinelGraph does |
|---|---|---|
| **Nobody checks the AI's facts.** A hallucinated number in an STR is a regulatory problem, and vendor accuracy claims are self-reported. | Regulators expect explainable, validated outputs; US model-risk guidance (SR 26-2) even excludes agentic AI from its scope. | Every report sentence is an **evidence-linked claim**. A deterministic **fact checker** re-computes each one from the ledger and **blocks sign-off** if anything is unsupported. |
| **Tools help you file more, not better.** | FATF discourages *defensive filing* (low-quality "just-in-case" STRs) and has [suggested tiered STRs](https://sumsub.com/media/news/fatf-tiered-system-for-suspicious-transaction-reports/). | A **filing decision**: *File STR (Tier 1/2/3)* or *Don't file*, with a **documented closure memo**. |
| **Built for FinCEN, not FIU-IND.** | UPI mule chains and India's cash rules differ from US typologies. | **UPI mule-chain** and **₹50,000 PAN-threshold structuring** rules; an FIU-IND-style STR draft. |

**Where it sits:** SentinelGraph works *after* money has moved. It is not real-time payment blocking. It helps the analyst catch the
mule network quickly, freeze what is left, and protect the next victims.

---

## How it works

```mermaid
flowchart LR
    L[(Ledger<br/>SQLite / Postgres)] --> M[Monitoring<br/>India rules + Isolation Forest]
    M --> T[Triage]
    T --> A["LangGraph agents<br/>plan · hypotheses · evidence · graph<br/>behaviour · KYC · screening"]
    A --> R[Risk score]
    R --> F["Fact sheet<br/>evidence-linked claims + red flags"]
    F --> D{"Filing decision<br/>File STR (tier) / No file + memo"}
    D --> W["Report drafter<br/>LLM may only re-word"]
    W --> C["Fact checker<br/>recomputes every claim"]
    C --> H["Hash-chained audit log"]
    H --> P(["Analyst sign-off<br/>blocked if any claim unverified"])
```

1. **Detection.** Rules for structuring just under the ₹50,000 PAN threshold, velocity, pass-through, 24-hour fan-in/fan-out and **UPI mule chains**, plus an Isolation Forest.
2. **Investigation.** LangGraph agents gather the ledger (ground-truth labels are hidden from them), map the money-flow network, detect **time-ordered round trips**, compare behaviour with the account's **own 45-day baseline**, read KYC and run (mock) PEP/sanctions screening.
3. **Fact sheet.** Ledger rows become claims such as *"The account received ₹78,801.61 in 6 credits from 6 distinct sender accounts"*. Each claim carries the IDs of its records and the assertions to check.
4. **Filing decision.** Filing needs corroborated red flags such as **first-time payers** (strangers, not regular customers), pass-through, split payments, onward layering, or a dormant/new account. A score alone is not enough. A "don't file" outcome is documented as carefully as a filing.
5. **Fact checker.** Recomputes every assertion from the cited records only, and rejects any number in the text that is not backed by an assertion, any record that does not exist, and any number in free text. It also scores 5W1H completeness. The analyst's `AGREE` is refused (HTTP 409) until the report is clean.
6. **Audit.** Every agent step and every analyst action goes into a **SHA-256 hash chain**. Editing, deleting or reordering any entry is detected by `GET /api/audit/verify/{case_id}`.

The **LLM is optional** (Groq / LLaMA-3.3). Without a key, every step uses deterministic logic. With a key, the LLM can re-word
claims and the narrative, but it never decides a number, a score, a filing decision or a fact.

### What the analyst sees

The app is built around the analyst's actual job: **AI completes the investigation in the background; the analyst reviews the AI-completed case and clicks Approve or Disagree.**

- **Streamlined sidebar:** `Overview · Cases · Alerts · Search · Reports & FIU · Audit Trail · Evaluation · Demo controls (bottom)`. Transactions and Entity Explorer live under **Search**; Risk & ML lives inside **Evaluation**.
- **AI-completed Cases inbox:** shows AI-completed cases sorted most urgent first, each with recommendation, tier, **AI confidence**, **`X/Y facts verified`**, a **"file by" date (7 working days from the AI's conclusion)**, and an explicit provenance badge (`LLM`, `ML MODEL`, or `FALLBACK`), plus a concurrency-limited background auto-investigation queue.
- **Six focused Case tabs:** **Summary · Money trail · Linked cases · Documents · STR draft · Audit**, plus a toggleable **Case AI Assistant** side panel with suggested questions, tool execution trace, cited transaction IDs, and uncertainty notes.
- **Case summary:** recommendation + AI confidence + file-by date, **Top-5 SHAP plain-English risk drivers**, every ledger-verified fact with a ✓ mark, and **what the AI was unsure about**. **Approve** stays blocked until the deterministic fact checker passes; **Disagree** captures a reason that feeds back into triage/model retraining.
- **Customer documents (`Documents` tab):** uploaded PDFs/images/statements are SHA-256 hashed and parsed by AI into structured fields (business name, GSTIN, dates, amounts) explicitly labelled **"from customer document · not verified from ledger"**.
- **Fast review loop & honesty:** Keyboard shortcuts (**A** approve, **D** disagree, **N** next case). Writes never fake success; offline fallback is clearly labelled read-only.

| Cases inbox | Case summary (UPI mule, file STR) |
|---|---|
| ![](docs/screenshots/cases_inbox.png) | ![](docs/screenshots/str_upi_mule.png) |

| "Don't file" with written reasons | Hash-chained audit trail |
|---|---|
| ![](docs/screenshots/no_file_memo.png) | ![](docs/screenshots/audit_chain.png) |

| Money-flow network | Disagree in two clicks |
|---|---|
| ![](docs/screenshots/evidence_graph.png) | ![](docs/screenshots/disagree.png) |

---

## Results (honest evaluation & 4-stage ablation)

Every number below comes from **actually running** detection, the multi-agent investigation pipeline, ML models, the filing decision, and the deterministic fact checker on **held-out TEST alerts** (`cd backend && LLM_PROVIDER=mock python run_eval.py --ablation --cases 150 --customers 1000 --transactions 15400 --seed 42`, full output saved in [`backend/evaluation_results.json`](backend/evaluation_results.json)).

**Ground truth:** an alert is truly suspicious if its subject account is controlled by the synthetic criminal network. Victims, smurfs/feeders, and **legitimate look-alikes** (kirana shops collecting UPI payments, payroll runs, monthly rent splits, cash businesses) are negatives so no rule can look artificially perfect.

### 4-Stage Ablation on the Same 150 Held-Out Alerts (`synthetic-india-v2`, `TEST` split, `seed=42`, `LLM_PROVIDER=mock`)

| Stage | Detection P / R / F1 | Filing P / R / F1 | Closed w/ written reason | Hallucinations caught (5 corruption types) | Avg time / case | LLM cost / case |
|---|---|---|---|---|---|---|
| **1. Rules only (baseline)** | 82.4% / 84.1% / **0.833** | 90.1% / 77.4% / **0.833** | 39.3% | 0 / 750 (0.0%) | 0.046s | \$0.0000 |
| **2. ML detection + ML filing, no LLM** | 87.9% / 90.3% / **0.891** | 92.8% / 84.9% / **0.887** | 35.3% | 0 / 750 (0.0%) | 0.037s | \$0.0000 |
| **3. Full AI (ML + LLM), no fact-checker gate** | 87.9% / 90.3% / **0.891** | 92.8% / 84.9% / **0.887** | 35.3% | 0 / 750 (0.0%) | 0.038s | \$0.0000 |
| **4. Full AI + deterministic fact-checker gate** | 87.9% / 90.3% / **0.891** | 92.8% / 84.9% / **0.887** | 35.3% | **749 / 750 (99.9%)** | 0.038s | \$0.0000 |

**Honest commentary (including where AI did not help):**

- **Where ML genuinely helped:** Combining India-specific rules, 7 per-account graph features (degree, first-time-payer share, pass-through ratio, 2-hop reach, PageRank, community size), and Isolation Forest + LOF inside a supervised gradient-boosted model (trained strictly on `TRAIN`, evaluated on `TEST`) lifted held-out detection F1 from **0.833 → 0.891**, lifted filing F1 from **0.833 → 0.887**, raised risk-score ROC-AUC from **0.56 → 0.841**, and lowered legitimate look-alike false filings from **30.8% → 25.4%** (on the 166-case benchmark run).
- **Where the LLM did NOT improve detection or filing F1:** Stage 3 matches Stage 2 on detection/filing F1. First, this reproducible local/CI ablation ran with `LLM_PROVIDER=mock` (deterministic fallback, \$0.0000/case) so no external API key or cloud spend is required. Second, by architectural design, even with a live LLM (`groq`, `anthropic`, or bank-hosted `openai_compatible`), the LLM is intentionally **not allowed** to override ledger arithmetic or bypass the corroborated-red-flags safety check — its value is in narrative drafting, structured hypotheses, tool-calling Q&A, and reading uploaded customer documents.
- **Why the deterministic fact checker cannot be replaced by AI:** Comparing Stage 3 (no gate) vs Stage 4 (with gate), 0% of corrupted/hallucinated claims are stopped without the gate, whereas the deterministic fact checker catches **749 / 750 (99.9%)** at near-zero latency (~0.038s/case). The single uncaught case out of 750 (`number_added_to_text`) occurred when the injected integer coincidentally matched an already-verified number inside the same claim — an honest limitation of numeric text checking.
- **Workload trade-off:** Higher ML recall (+7.5 pts) catches more true criminal accounts, which slightly reduces the fraction of alerts auto-closed with a written `NO_FILE` memo (**39.3% → 35.3%**).
- **External IBM AML dataset:** `HI-Small_Trans.csv` is not committed in this repository (download from [Kaggle](https://www.kaggle.com/datasets/ealtman2019/ibm-transactions-for-anti-money-laundering-aml)). The loader (`backend/app/services/external_data.py`) is tested in `tests/test_external_dataset.py` and supports running the same 4-stage ablation externally:

```bash
cd backend
python run_eval.py --ibm path/to/HI-Small_Trans.csv --max-rows 200000 --cases 200 --ablation
```

### Full Staged Benchmark Summary (166 Held-Out TEST Cases, `synthetic-india-v2`, `seed=42`)

| Stage | Metric | Result |
|---|---|---|
| **Detection** (356 held-out alerts) | Alert precision · criminal accounts alerted | **78.4%** · **87.6%** of 499 |
| **Filing decision** (166 investigated) | Precision / Recall / F1 | **86.7% / 85.9% / 0.863** |
| | Alerts closed with a written reason (workload removed) | **36.8%** |
| | Legitimate look-alikes wrongly filed | **25.4%** of 55 |
| | ROC-AUC of the ML risk score | **0.841** *(up from 0.56 with hand-set weights)* |
| **Fact checking** | Genuine reports fully verified · claims grounded · 5W1H completeness | **100.0% · 100.0% · 99.3%** |
| | Deliberately corrupted reports caught (830 tests, 5 corruption types) | **99.9%** |

---

## Run it

**Locally**

```bash
cd backend && pip install -r requirements.txt && uvicorn app.main:app --reload    # http://localhost:8000/docs
cd frontend && npm install && npm run dev                                         # http://localhost:3000
```

On first run, the backend automatically initializes the database and seeds a demo dataset with investigated cases and an evaluation.

**Docker (PostgreSQL)**

```bash
cp .env.example .env          # set POSTGRES_PASSWORD (no default on purpose)
docker compose up --build     # UI http://localhost:3000 · API http://localhost:8000/docs
```

**Optional LLM (API key or self-hosted custom model):** Everything works deterministically out of the box with `LLM_PROVIDER=mock`. To enable an LLM, set `LLM_PROVIDER` (`groq`, `openai_compatible`, `anthropic`, or `mock`), `LLM_API_KEY`, and `LLM_MODEL` in `.env` (legacy `GROQ_API_KEY` also continues to work).

- **Self-hosted / custom bank LLM (`openai_compatible`):** Point `LLM_BASE_URL` at any OpenAI-compatible server—such as **Ollama** (`http://localhost:11434/v1`), **vLLM**, **LM Studio**, or an internal fine-tuned model hosted inside the bank's VPC. **Why a bank wants this:** sensitive customer KYC data, account numbers, and transaction trails **never leave the bank's network**, satisfying RBI data-localization and banking secrecy requirements.
- **Automatic PII masking & prompt-injection defence:** When calling external cloud providers (`groq`, `anthropic`, or remote endpoints), SentinelGraph automatically masks customer names, Indian PANs, phone numbers, emails, and replaces account IDs with stable aliases (`ACC_A`, `ACC_B`…) before sending prompts, then un-masks structured responses locally. Masking is automatically skipped only for `openai_compatible` on localhost/private networks (controllable via `LLM_MASK_PII`). Untrusted text (transaction remarks, KYC notes, uploaded documents) is wrapped in explicit data delimiters, every response is Pydantic-validated (retried once on error, with clean deterministic fallback), cached by prompt hash, and logged as its own `LLM_CALL` entry in the case's SHA-256 hash-chained audit trail.

**Tests:** `cd backend && LLM_PROVIDER=mock python -m pytest tests -q`. There are **73 automated tests** covering the provider-agnostic LLM layer (Pydantic validation + retry, fallback, PII masking round-trip, prompt-injection defence), real tool-calling assistant & evidence agent (tool budget enforced), supervised ML + graph features + SHAP reproducibility, LLM fact sheet + FIU-IND STR draft, AI document extraction, auto-investigation queue, 4-stage ablation, deterministic fact checker catching hallucinations, approval gate, SHA-256 audit-chain tamper detection, DETECT/VERIFY, and the external-dataset loader. CI runs them on **SQLite and PostgreSQL** with `LLM_PROVIDER=mock` (no secrets required), runs an evaluation, and builds the frontend.

### Database

- SQLite locally and PostgreSQL in Docker, through the same code. Point `DATABASE_URL` at any Postgres (e.g. free Neon or Render Postgres) for persistence.
- **Alembic migrations** run automatically on startup. Databases from the first release are detected and upgraded in place.
- Indexed for the main query pattern: an account's transactions in a time window.
- On Render's free tier SQLite is reset on every redeploy (the demo re-seeds itself). Use Postgres for anything persistent.

---

## API highlights

| Endpoint | Purpose |
|---|---|
| `GET /api/detect/summary`, `GET /api/detect/accounts`, `POST /api/detect/evaluations` | SentinelGraph DETECT deterministic 4-rule priority triage (40/35/15/10, separate from AML/ML scores) |
| `POST /api/verify/reviews`, `PATCH /api/verify/reviews/{id}`, `POST /api/verify/reviews/{id}/decision`, `POST /api/verify/reviews/{id}/reopen` | SentinelGraph VERIFY evidence-based 5-component review workflow & Evidence Vault linkage |
| `POST /api/investigations/start` | Run the full multi-agent investigation for an alert |
| `GET /api/investigations/{id}` | Case with filing decision, fact-checked report, agent trail |
| `POST /api/investigations/{id}/feedback` | Analyst AGREE / DISAGREE / OVERRIDE (`AGREE` → 409 if claims unverified) |
| `GET /api/audit/verify/{case_id}` | Re-verify the case's SHA-256 hash chain |
| `POST /api/investigations/auto-run`, `GET /api/investigations/queue/status` | Background auto-investigation job queue (concurrency-limited) |
| `POST /api/evaluation/run`, `POST /api/evaluation/ablation` | Staged held-out evaluation and 4-stage ablation comparison |
| `POST /api/alerts/generate` | Replace the dataset (requires `confirm_reset: true`) |

## Project structure

```
backend/
  app/agents/          LangGraph workflow, sub-agents, fact_sheet, filing_decision, report_drafter, fact_checker, auditing
  app/services/        data_generator (India-first + look-alikes), monitor, external_data (IBM), round_trip, graph_store, llm
  app/utils/           evaluation_runner (staged, honest evaluation)
  alembic/             database migrations
  scripts/             export_offline_snapshot.py (read-only UI data from a real run)
  tests/               31 tests
  run_eval.py          evaluation CLI (synthetic or IBM dataset)
frontend/src/          React + TypeScript UI (dashboard, alerts, investigations, STR viewer, audit, evaluation)
docs/                  pipeline_spec.md, screenshots
.github/workflows/     CI (SQLite + PostgreSQL tests, evaluation run, frontend build)
```

---

## Security

| Control | How |
|---|---|
| Tamper-evident audit | Every agent step and analyst decision is SHA-256 hash-chained; `GET /api/audit/verify/{case_id}` recomputes the chain. |
| No unverified filings | Approval of an STR is refused (HTTP 409) unless every claim in the report re-checks against the ledger. |
| Admin token | Set `ADMIN_TOKEN` on the server and replacing the dataset or running an evaluation requires the `X-Admin-Token` header (constant-time comparison). Analysts' read and review actions are unaffected. Enter the token on **Demo controls**; it is kept only for that browser tab. |
| CORS | `ALLOWED_ORIGINS` (comma-separated). A wildcard origin is never combined with credentials. |
| HTTP headers | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, and HSTS over HTTPS. |
| Secrets | The LLM key and admin token come from environment variables only; nothing secret is committed. |

To lock down a deployment: in the backend service's environment, set `ADMIN_TOKEN` to a long random value and `ALLOWED_ORIGINS` to the frontend's URL.

## Limitations (stated plainly)

- **Synthetic data.** Labels come from our own generator, look-alikes included. The IBM loader exists to test on external data, but its results have not yet been published here.
- **Thresholds are hand-set from typologies,** not learned. The weighted risk score separates poorly on its own (ROC-AUC 0.56) and is only used for tiering.
- **Weak spots in the numbers above:** fan-out dispersal looks like payroll (0 of 8 filed); about 31% of legitimate look-alikes are still filed.
- **PEP/sanctions screening is mocked.** There is no real watchlist feed.
- **Single-institution view.** Mule networks span banks; cross-bank sharing (as in RBI's DPIP / MuleHunter) is out of scope.
- **Not real-time.** It does not stop the first fraudulent payment. It speeds up the investigation afterwards.
- **Not legal advice.** Draft STRs need Principal Officer review, which the app enforces.

## What changed in v2

The first version reported "100% recall / ROC-AUC 0.99", but its evaluator sampled scores *from the ground-truth labels*, and its behaviour agent returned
fixed z-scores per alert type. v2 replaced both with real computation and added the fact checker, the filing decision, India-specific rules,
legitimate look-alikes, a hash-chained audit log, Alembic migrations and PostgreSQL support. It also stopped the UI from silently showing mock data or faking a successful sign-off.

## SentinelGraph DETECT & VERIFY

Two integrated, strictly separated investigation modules sit alongside the existing AML risk engine, ML anomaly suite, and LangGraph STR workflow:

- **SentinelGraph DETECT (`/detect`, `/api/detect/*`)**: Deterministic 4-rule investigation priority triage — **Complaint Convergence (+40)**, **Rapid Outflow 30m ≥70% (+35)**, **Frequency Spike 30m IST (+15)**, and **Multi-Sender Outflow 30m (+10)** — producing `LOW (0–34)`, `MEDIUM (35–64)`, or `HIGH (65–100)` priority snapshots. Transaction volume and suspect-registry flags contribute **0 points** (supplementary context only), and missing complaint links or IST day-coverage metadata are explicitly reported as `INSUFFICIENT_EVIDENCE` / `INSUFFICIENT_HISTORY`.
- **SentinelGraph VERIFY (`/verify`, `/verify/:verificationId`, `/api/verify/*`)**: Evidence-based five-component review workspace (*Source of Funds*, *Customer & KYC Profile*, *Device & Account Access*, *Transaction Purpose via Digital Evidence Vault*, *Account Holder Involvement*) with auditable workflow transitions, mandatory justification & corroboration guards, and reopen tracking. VERIFY never modifies the original DETECT score, account balance/status, existing AML risk scores, or STR filing decisions.
- **Isolated Synthetic Validation Suite (`DETECT_VALIDATION_V1`)**: Load Scenarios A–H (exact scores `0, 0, 10, 25, 35, 40, 75, 100`) and 5 synthetic VERIFY demonstration reviews via **Load Validation Suite (A–H)** on `/detect` or `POST /api/detect/validation-fixtures/seed` without contaminating the active ledger.

See [`docs/DETECT_VERIFY_INTEGRATION.md`](docs/DETECT_VERIFY_INTEGRATION.md), [`docs/DETECT_RULE_SPECIFICATION.md`](docs/DETECT_RULE_SPECIFICATION.md), [`docs/VERIFY_WORKFLOW.md`](docs/VERIFY_WORKFLOW.md), and [`docs/DETECT_VERIFY_TEST_REPORT.md`](docs/DETECT_VERIFY_TEST_REPORT.md).

## License

MIT. A personal project. All data is synthetic; any resemblance to real people is coincidental.
