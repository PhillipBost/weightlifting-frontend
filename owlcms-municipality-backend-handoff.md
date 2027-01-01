# OWLCMS review and enrichment deployment verification

The frontend now passes p_uploader_selections to submit_owlcms_review_request. Separate-meet approval reads the stored object from getReview and applies the same publication fields as a direct upload. The raw file and its hashes remain independent of these selections.

Please complete these checks in the backend environment.

1. Apply add_owlcms_review_uploader_selections.sql before releasing the frontend. Verify the updated procedure is available to the service and still accepts older callers that omit selections.
2. Run the transactional review tests. Confirm string identifiers, explicit host country and cleared fields survive submission, retrieval and separate-meet approval. A duplicate request must leave the original selections intact. Retry approval with the same key and verify a single published meet. Verify revision version checks and both file hashes.
3. Compare a direct upload with a separate-meet approval for 3055 Bd Rome, Brossard, QC J4Y 1S9 and a Canadian host selection. Expect Brossard, Qu?bec and CA-QC after enrichment. A cleared city stays null. Clearing only the subdivision preserves Brossard. Conflicting country evidence leaves the city null. Legacy requests with null selections should use file evidence.
4. Verify first enrichment and retries preserve manual corrections. Regenerate affected shards after deployment. Check the authenticated archive callback after persistence and confirm a fresh archive visit shows the same host subdivision in the row and filter, independently of the regional organization. Report representative IDs, elapsed processing times and unresolved cases.
