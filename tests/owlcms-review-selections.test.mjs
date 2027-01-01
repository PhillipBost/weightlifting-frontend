import test from 'node:test'
import assert from 'node:assert/strict'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { checkCollision } from '../lib/owlcms/reviewSubmission.ts'
import { publicationFields } from '../lib/owlcms/municipality.ts'

const canada = {
  continent_id: null, country_id: '002', organizer_id: '42', host_country_code: 'CAN',
  competition_scope: 'local', additional_notes: 'retain separately', cleared: []
}
const file = { competition: { competitionCity: '3055 Bd Rome, Brossard, QC J4Y 1S9' } }
const hash = data => createHash('sha256').update(data).digest('hex')

// In-memory request and storage doubles. No database or network access.
for (const selections of [canada, { ...canada, cleared: ['city'] }, null]) {
  test('review submission preserves the file and selections across retries ' + JSON.stringify(selections), async () => {
    const raw = JSON.stringify(file)
    const compressedBuffer = gzipSync(raw)
    const input = {
      rawPayloadHash: hash(raw), rawStorageHash: hash(compressedBuffer), compressedBuffer,
      sanitizedFileName: 'meet.json.gz', submitterName: 'Tester', submitterEmail: 'test@example.org',
      request: { parentMeetId: 7, fileName: 'meet.json', explanation: 'Different competition' },
      uploaderSelections: selections
    }
    const calls = []
    const uploads = []
    const db = {
      storage: { from: () => ({
        list: () => ({ data: [] }),
        upload: (path, bytes) => { uploads.push(bytes); return {} }
      }) },
      from: table => {
        const chain = {
          data: [],
          select: () => chain, eq: () => chain, order: () => chain, limit: () => chain, like: () => chain,
          maybeSingle: () => ({ data: table === 'owlcms_meets' ? { meet_id: 7 }
            : calls.length ? { request_id: 'saved' } : null })
        }
        return chain
      },
      rpc: (name, args) => {
        assert.equal(name, 'submit_owlcms_review_request')
        calls.push(structuredClone(args))
        return { data: { request_id: 'saved' } }
      }
    }
    assert.equal((await checkCollision(db, input)).status, 201)
    const retry = await checkCollision(db, { ...input, uploaderSelections: { cleared: ['venue'] } })
    assert.equal(retry.body.code, 'DUPLICATE_PENDING_REQUEST')
    assert.equal(calls.length, 1)
    assert.deepEqual(uploads, [gzipSync(raw)])
    assert.equal(calls[0].p_proposed_payload_hash, hash(raw))
    assert.equal(calls[0].p_proposed_storage_hash, hash(uploads[0]))
    assert.deepEqual(calls[0].p_uploader_selections, selections)
  })
}

for (const [name, selections, country, city, code] of [
  ['selected host', canada, null, 'Brossard', 'CAN'],
  ['cleared city', { ...canada, cleared: ['city'] }, null, null, 'CAN'],
  ['cleared subdivision', { ...canada, cleared: ['host_subdivision_code'] }, null, 'Brossard', 'CAN'],
  ['cleared host', { ...canada, cleared: ['host_country_code'] }, 'Canada', 'Brossard', null],
  ['conflicting host', canada, 'United States', null, 'CAN'],
  ['legacy request', null, 'Canada', 'Brossard', 'CAN'],
  ['omitted selections', undefined, 'Canada', 'Brossard', 'CAN'],
  ['federation alone', { country_id: '002', cleared: [] }, null, null, null]
]) {
  test('separate meet staging respects ' + name, () => {
    const payload = { ...file, country }
    const original = structuredClone({ payload, selections })
    const direct = publicationFields(payload, selections)
    for (let attempt = 0; attempt < 2; attempt++) {
      const { fields } = publicationFields(payload, structuredClone(selections) ?? null)
      assert.deepEqual(fields, direct.fields)
      assert.equal(fields.city, city)
      assert.equal(fields.host_country_code, code)
      assert.equal(fields.organizer_federation_id, selections?.organizer_id ?? null)
      assert.equal(fields.competition_scope, selections?.competition_scope ?? null)
      assert.deepEqual(fields.uploader_selections, selections ?? null)
      assert.deepEqual({ payload, selections }, original)
    }
  })
}
