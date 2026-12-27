import { test } from 'node:test'; import assert from 'node:assert/strict';
const base = 'http://localhost:4000/api';
async function call(path, { token, method = 'GET', body } = {}) {
  const r = await fetch(base + path, { method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
  const t = await r.text(); return { status: r.status, data: t.startsWith('{') || t.startsWith('[') ? JSON.parse(t) : null };
}
test('permissions, workflow, conflicts and restore', async () => {
  const admin = (await call('/login', { method: 'POST', body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } })).data.token;
  const reg = (await call('/register', { method: 'POST', body: { email: `t${Date.now()}@test.dev`, password: 'long-test-password' } })).data;
  const token = reg.token, draft = { title: 'First', content: '<p>Hi</p><script>x()</script>' };
  assert.equal((await call('/posts', { token, method: 'POST', body: draft })).status, 403);
  await call(`/users/${reg.user.id}/role`, { token: admin, method: 'PUT', body: { role: 'author' } });
  const p = (await call('/posts', { token, method: 'POST', body: draft })).data;
  assert.equal(p.content, '<p>Hi</p>');
  assert.equal((await call(`/posts/${p.id}`)).status, 404);
  const status = (tok, to, version) => call(`/posts/${p.id}/status`, { token: tok, method: 'PUT', body: { status: to, version } });
  assert.equal((await status(token, 'published', 1)).status, 403);
  assert.equal((await status(token, 'review', 1)).status, 204);
  assert.equal((await status(admin, 'published', 1)).status, 204);
  const edit = () => call(`/posts/${p.id}`, { token, method: 'PUT', body: { ...draft, title: 'Second', version: 1 } });
  assert.equal((await edit()).data.status, 'draft');
  assert.equal((await edit()).status, 409);
  const restored = await call(`/posts/${p.id}/restore/1`, { token, method: 'POST', body: { version: 2 } });
  assert.equal(restored.data.title, 'First');
});
