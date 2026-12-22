import { boundaryRoles } from './flows.js';
const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();

/** Index semantic text once; camera changes do not require rebuilding it. */
export function createSearchIndex(graph) {
  const relations = new Map();
  for (const edge of graph.edges) {
    if (edge.status !== 'active') continue;
    for (const id of new Set([edge.source, edge.target])) {
      if (!relations.has(id)) relations.set(id, []);
      relations.get(id).push(edge.relation);
    }
  }
  return graph.nodes.map(node => ({ node, roles: boundaryRoles(graph, node.id), tags: new Set((node.tags ?? []).map(normalize)), fields: [
    ['Label', node.label, 80], ['ID', node.id, 90], ['Detail', node.detail, 20], ['Tag', (node.tags ?? []).join(' · '), 70],
    ['Source', node.sources.map(source => source.ref).join(' · '), 10],
    ['Relationship', (relations.get(node.id) ?? []).join(' · '), 15],
  ].map(([name, text, weight]) => ({ name, text, weight, normalized: normalize(text) })) }));
}

/** Literal AND matching with deterministic, field-weighted ranking. */
export function searchNodes(index, query, { allowedIds = null, kind = '', includeRetired = false, limit = 50, role = '', roleFlowId = undefined } = {}) {
  const q = normalize(query), terms = [...new Set(q.split(' ').filter(Boolean))];
  if (!terms.length && !role) return { matches: [], total: 0 };
  const matches = [];
  for (const row of index) {
    const { node, fields } = row;
    if ((!includeRetired && node.status === 'retired') || (kind && node.kind !== kind) || (allowedIds && !allowedIds.has(node.id))) continue;
    const roles = row.roles.filter(item => roleFlowId === undefined || item.flowId === roleFlowId);
    const hasRole = name => roles.some(item => name === 'start' ? item.start : name === 'end' ? item.end : false);
    if (role && !hasRole(role)) continue;
    let score = 0, matched = true;
    for (const term of terms) {
      if (term.startsWith('is:')) {
        if (!hasRole(term.slice(3))) { matched = false; break; }
        score += 120; continue;
      }
      if (term.startsWith('#')) {
        if (!row.tags.has(term.slice(1))) { matched = false; break; }
        score += 120; continue;
      }
      let best = 0;
      for (const field of fields) if (field.normalized.includes(term)) best = Math.max(best, field.weight);
      if (!best) { matched = false; break; }
      score += best;
    }
    if (!matched) continue;
    const label = fields[0].normalized, id = fields[1].normalized;
    score += label === q ? 20000 : id === q ? 10000 : label.startsWith(q) ? 5000 : label.includes(q) ? 2000 : 0;
    const field = fields.find(field => terms.some(term => term.startsWith('#') ? field.name === 'Tag' && row.tags.has(term.slice(1)) : !term.startsWith('is:') && field.normalized.includes(term)));
    const matchedTerm = field && terms.find(term => term.startsWith('#') ? field.name === 'Tag' && row.tags.has(term.slice(1)) : !term.startsWith('is:') && field.normalized.includes(term)).replace(/^#/, '');
    const offset = field ? Math.max(0, field.normalized.indexOf(matchedTerm) - 32) : 0;
    const roleText = roles.map(item => `${item.label} · ${[item.start ? 'START' : '', item.end ? 'END' : ''].filter(Boolean).join(' + ')}`).join('; ');
    const snippet = field ? `${offset ? '…' : ''}${field.text.slice(offset, offset + 160)}${field.text.length > offset + 160 ? '…' : ''}` : roleText;
    matches.push({ node, score, field: field?.name ?? 'Flow role', snippet, label, roleText });
  }
  matches.sort((a, b) => b.score - a.score || (a.label < b.label ? -1 : a.label > b.label ? 1 : a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0));
  return { matches: matches.slice(0, limit), total: matches.length };
}
