function buildSemanticSearchResponse({ query, results, embedModel, totalCandidates }) {
  return {
    kind: 'nvidia_semantic_search',
    description: `Semantic search powered by ${embedModel}.`,
    query,
    total_candidates: totalCandidates,
    results
  };
}

module.exports = { buildSemanticSearchResponse };
