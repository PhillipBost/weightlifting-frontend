# owlcms review integration follow-up

The frontend implements explicit review submission via POST /api/owlcms/upload with mode "request_review", request-based listing, preview, approval, rejection and rollback. It has not been deployed. Please confirm owner execution of add_owlcms_review_queue.sql before rollout.

## Separate competitions
A name and start date collision can represent two distinct competitions. The old accept_upload path created an independent meet. The new apply operation always modifies the parent. Please define an atomic, audited, idempotent operation for creating an independent meet from a pending revision without changing the parent. It must reject exact duplicates, recheck the proposed file and parent version, record the new meet ID, define archival and reversal behavior, and return the resulting review status. Please supply the server invocation and example responses. The frontend currently blocks this action.

## Comparison consistency
Please check the shared diff against the initial upload mapping. The frontend importer resolves category references and sessionPattern, supports alternate lift fields, and derives missing best lifts and totals. The comparison library reads categoryCode/category, sessionName, explicit actual lifts, bests and totals. For an unchanged export these differences can propose clearing or replacing values. Please align normalization in the authoritative library and supply an unchanged-export fixture with category references and derived totals. Confirm how to handle an exact duplicate with no applicable changes, since applying empty mutations currently advances the version.

## Submission and recovery
The contract specifies separate request and submitted-audit inserts. A failure between them leaves a pending request without its submission audit. Please supply a transactional submission operation or a reconciliation procedure. Also confirm the recovery process for post-approval archive copy failures and any pending files already in quarantine before migration. The new queue lists request rows only. Legacy history manifests remain untouched.
