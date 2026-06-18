const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSemanticSearchResponse } = require('./aiResponse');

test('buildSemanticSearchResponse marks kind and includes results', () => {
  const body = buildSemanticSearchResponse({
    query: 'test',
    embedModel: 'nvidia/nv-embed-v1',
    totalCandidates: 12,
    results: [
      {
        id: 'message:1',
        kind: 'message',
        title: 'General',
        content_snippet: 'hello',
        normalized_text: 'hello',
        score: 0.95
      }
    ]
  });
  assert.equal(body.kind, 'nvidia_semantic_search');
  assert.equal(body.query, 'test');
  assert.ok(body.description.includes('nvidia/nv-embed-v1'));
  assert.equal(body.total_candidates, 12);
  assert.equal(body.results.length, 1);
  assert.equal(body.results[0].content_snippet, 'hello');
});
