// A request to the app's Worker about one organization, as the person signed
// in: its content's address (sourceFiles.ts) and the assistant (assistantCall.ts).
import { reportsServer } from '../reports/reportsServer';
import { limitedFetch } from '../server/sessionSafeFetch';

export async function orgCall(orgId: string, what: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  if (!reportsServer) throw new Error('no server'); // i18n-ignore: for logs
  const token = await reportsServer.token();
  if (!token) throw new Error('signed out'); // i18n-ignore: for logs
  return (reportsServer.fetch ?? limitedFetch)(`${reportsServer.baseUrl}/api/orgs/${encodeURIComponent(orgId)}/${what}`, {
    method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), ...(signal ? { signal } : {})
  });
}
