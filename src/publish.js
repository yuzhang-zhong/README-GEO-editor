// Used inside GitHub Actions: store a suggestion as <request_id>.json on the
// `readme-geo-suggestions` branch, where the editor picks it up.

export const SUGGESTION_BRANCH = 'readme-geo-suggestions';

export async function publishResult({ repo, token, requestId, result, api = 'https://api.github.com', fetchFn = fetch }) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error('GITHUB_REPOSITORY is missing.');
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(requestId || '')) throw new Error('Bad request id.');
  const gh = async (method, path, body) => {
    const r = await fetchFn(`${api}/repos/${repo}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = r.status === 204 ? null : await r.json().catch(() => null);
    return { status: r.status, data };
  };

  // Create the branch as an orphan the first time, so it never touches your code history.
  const ref = await gh('GET', `/git/ref/heads/${SUGGESTION_BRANCH}`);
  if (ref.status === 404) {
    const blob = await gh('POST', '/git/blobs', { content: 'Suggestions written by the README GEO suggest workflow. Safe to delete.\n', encoding: 'utf-8' });
    const tree = await gh('POST', '/git/trees', { tree: [{ path: 'README.md', mode: '100644', type: 'blob', sha: blob.data.sha }] });
    const commit = await gh('POST', '/git/commits', { message: 'Start suggestions branch', tree: tree.data.sha, parents: [] });
    const made = await gh('POST', '/git/refs', { ref: `refs/heads/${SUGGESTION_BRANCH}`, sha: commit.data.sha });
    if (made.status !== 201 && made.status !== 422) throw new Error(`Could not create ${SUGGESTION_BRANCH}: ${made.status}`);
  } else if (ref.status !== 200) {
    throw new Error(`Could not read ${SUGGESTION_BRANCH}: ${ref.status}`);
  }

  const content = Buffer.from(JSON.stringify({ id: requestId, ...result }, null, 2)).toString('base64');
  for (let attempt = 0; attempt < 5; attempt++) {
    const put = await gh('PUT', `/contents/${requestId}.json`, { message: `Suggestion ${requestId}`, content, branch: SUGGESTION_BRANCH });
    if (put.status === 200 || put.status === 201) return put.data;
    if (put.status !== 409 && put.status !== 422) throw new Error(`Could not save the suggestion: ${put.status}`);
    await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
  }
  throw new Error('Could not save the suggestion after 5 tries.');
}
