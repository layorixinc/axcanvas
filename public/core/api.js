import { state } from '/core/state.js';
import { newId } from '/core/dom.js';

export async function api(tool, args = {}, sessionId = state.graph?.sessionId) {
  const r = await fetch('/api/agent/v1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestId: newId(), sessionId, tool, arguments: args, actor: 'user' }) });
  const data = await r.json();
  if (!r.ok || data.isError) { const error = new Error([`${data.error?.code ?? r.status}: ${data.error?.message ?? 'Request failed'}`, data.error?.recovery?.instructions, data.error?.details ? JSON.stringify(data.error.details) : ''].filter(Boolean).join('\n')); error.status = r.status; error.payload = data; throw error; }
  return data.result;
}
