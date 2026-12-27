import { fileURLToPath } from 'node:url';
import express from 'express'; import helmet from 'helmet'; import rateLimit from 'express-rate-limit';
import pg from 'pg'; import bcrypt from 'bcryptjs'; import jwt from 'jsonwebtoken'; import clean from 'sanitize-html';

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 32) throw new Error('JWT_SECRET must be 32+ characters');
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DYNO ? { rejectUnauthorized: false } : false });
const q = async (sql, p) => (await db.query(sql, p)).rows;
const app = express();
app.set('trust proxy', 1);
app.use(helmet(), express.json({ limit: '500kb' }));
app.use(express.static(fileURLToPath(new URL('../web/dist', import.meta.url))));

const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (v, max, name) => (typeof v === 'string' && v.trim() && v.length <= max) ? v.trim() : fail(400, `Invalid ${name}`);
const staff = u => ['admin', 'editor'].includes(u?.role);

// Role is read from the database so changes apply immediately
app.use(async (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (token) {
    let id;
    try { id = jwt.verify(token, SECRET, { algorithms: ['HS256'] }).id; } catch { fail(401, 'Session expired'); }
    [req.user] = await q('SELECT id,email,role FROM users WHERE id=$1', [id]);
  }
  next();
});
const need = (...roles) => (req, res, next) =>
  !req.user ? fail(401, 'Sign in first') : roles.length && !roles.includes(req.user.role) ? fail(403, 'Not allowed') : next();
const writer = need('admin', 'editor', 'author');

const limit = rateLimit({ windowMs: 15 * 60000, limit: 20 });
const session = u => ({ token: jwt.sign({ id: u.id }, SECRET, { expiresIn: '8h' }), user: { id: u.id, email: u.email, role: u.role } });
app.post('/api/register', limit, async (req, res) => {
  const email = text(req.body?.email, 200, 'email').toLowerCase();
  const pw = text(req.body?.password, 72, 'password');
  if (pw.length < 10) fail(400, 'Password needs 10+ characters');
  const [u] = await q('INSERT INTO users (email,password_hash) VALUES ($1,$2) RETURNING *', [email, await bcrypt.hash(pw, 12)]);
  res.status(201).json(session(u));
});
app.post('/api/login', limit, async (req, res) => {
  const [u] = await q('SELECT * FROM users WHERE email=$1', [String(req.body?.email).toLowerCase()]);
  if (!u || !await bcrypt.compare(String(req.body?.password), u.password_hash)) fail(401, 'Wrong email or password');
  res.json(session(u));
});
app.get('/api/users', need('admin'), async (req, res) => res.json(await q('SELECT id,email,role FROM users ORDER BY id')));
app.put('/api/users/:id/role', need('admin'), async (req, res) => {
  if (+req.params.id === req.user.id) fail(400, 'You cannot change your own role');
  await q('UPDATE users SET role=$1 WHERE id=$2', [req.body?.role, +req.params.id]); res.sendStatus(204);
});
app.get('/api/categories', async (req, res) => res.json(await q('SELECT * FROM categories ORDER BY name')));

async function load(req) {
  const [p] = await q('SELECT * FROM posts WHERE id=$1', [+req.params.id || 0]);
  const u = req.user;
  if (!p || !(p.status === 'published' || staff(u) || (u && p.author_id === u.id))) fail(404, 'Post not found');
  return p;
}
const mayEdit = (u, p) => staff(u) || (u?.role === 'author' && p.author_id === u.id);
const fields = b => [
  text(b?.title, 200, 'title'),
  clean(text(b?.content, 100000, 'content')),
  String(b?.meta_description ?? '').slice(0, 160),
  [...new Set((Array.isArray(b?.tags) ? b.tags : []).map(t => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 10),
  +b?.category_id || null,
];
async function tx(work) {
  const c = await db.connect();
  try { await c.query('BEGIN'); const r = await work(c); await c.query('COMMIT'); return r; }
  catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
const snapshot = (c, p, uid) => c.query('INSERT INTO post_versions (post_id,version,title,content,edited_by) VALUES ($1,$2,$3,$4,$5)',
  [p.id, p.version, p.title, p.content, uid]);

app.get('/api/posts', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  res.json(await q(`SELECT id,title,status,tags,author_id FROM posts
    WHERE (status='published' OR $1 OR author_id=$2)
    AND ($3='' OR to_tsvector('simple', title||' '||content) @@ websearch_to_tsquery('simple',$3))
    ORDER BY updated_at DESC LIMIT 20 OFFSET $4`,
    [staff(req.user), req.user?.id ?? null, String(req.query.search ?? ''), (page - 1) * 20]));
});
app.get('/api/posts/:id', async (req, res) => {
  const p = await load(req);
  if (p.status === 'published') await q('UPDATE posts SET views=views+1 WHERE id=$1', [p.id]);
  const comments = await q('SELECT id,body,approved FROM comments WHERE post_id=$1 AND (approved OR $2) ORDER BY id', [p.id, staff(req.user)]);
  // Content-based recommendations: most shared tags, then views
  const related = await q(`SELECT id,title FROM posts WHERE status='published' AND id<>$1 AND tags && $2
    ORDER BY cardinality(ARRAY(SELECT unnest(tags) INTERSECT SELECT unnest($2::text[]))) DESC, views DESC LIMIT 3`, [p.id, p.tags]);
  res.json({ ...p, comments, related });
});
app.post('/api/posts', writer, async (req, res) => {
  const f = fields(req.body);
  const slug = `${f[0].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}-${Date.now().toString(36)}`;
  res.status(201).json(await tx(async c => {
    const p = (await c.query(`INSERT INTO posts (title,content,meta_description,tags,category_id,slug,author_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [...f, slug, req.user.id])).rows[0];
    await snapshot(c, p, req.user.id); return p;
  }));
});
// Optimistic locking: a stale version number is rejected, never overwritten
async function save(req, p, f) {
  return tx(async c => {
    const n = (await c.query(`UPDATE posts SET title=$1,content=$2,meta_description=$3,tags=$4,category_id=$5,
      version=version+1, updated_at=now(), status=CASE WHEN $6 THEN status ELSE 'draft' END
      WHERE id=$7 AND version=$8 RETURNING *`, [...f, staff(req.user), p.id, +req.body?.version])).rows[0];
    if (!n) fail(409, 'Someone else saved this post. Reload before editing.');
    await snapshot(c, n, req.user.id); return n;
  });
}
app.put('/api/posts/:id', writer, async (req, res) => {
  const p = await load(req); if (!mayEdit(req.user, p)) fail(403, 'Not allowed');
  res.json(await save(req, p, fields(req.body)));
});
app.get('/api/posts/:id/versions', writer, async (req, res) => {
  const p = await load(req); if (!mayEdit(req.user, p)) fail(403, 'Not allowed');
  res.json(await q('SELECT version,title,created_at FROM post_versions WHERE post_id=$1 ORDER BY version DESC', [p.id]));
});
app.post('/api/posts/:id/restore/:v', writer, async (req, res) => {
  const p = await load(req); if (!mayEdit(req.user, p)) fail(403, 'Not allowed');
  const [v] = await q('SELECT title,content FROM post_versions WHERE post_id=$1 AND version=$2', [p.id, +req.params.v || 0]);
  if (!v) fail(404, 'Version not found');
  res.json(await save(req, p, [v.title, v.content, p.meta_description, p.tags, p.category_id]));
});
app.put('/api/posts/:id/status', writer, async (req, res) => {
  const p = await load(req), to = req.body?.status;
  const ok = staff(req.user) ? ['draft', 'review', 'published', 'archived'].includes(to)
    : mayEdit(req.user, p) && p.status === 'draft' && to === 'review';
  if (!ok) fail(403, 'That status change is not allowed');
  const done = await q('UPDATE posts SET status=$1 WHERE id=$2 AND version=$3 RETURNING id', [to, p.id, +req.body?.version]);
  if (!done.length) fail(409, 'The post changed. Reload and review it again.');
  res.sendStatus(204);
});
app.post('/api/posts/:id/comments', need(), async (req, res) => {
  const p = await load(req); if (p.status !== 'published') fail(400, 'Comments are closed');
  await q('INSERT INTO comments (post_id,user_id,body) VALUES ($1,$2,$3)', [p.id, req.user.id, text(req.body?.body, 2000, 'comment')]);
  res.sendStatus(201);
});
app.put('/api/comments/:id/approve', need('admin', 'editor'), async (req, res) => {
  await q('UPDATE comments SET approved=true WHERE id=$1', [+req.params.id || 0]); res.sendStatus(204);
});
app.get('/api/stats', need('admin', 'editor'), async (req, res) =>
  res.json(await q('SELECT status, count(*)::int AS posts, sum(views)::int AS views FROM posts GROUP BY status')));

app.use((e, req, res, next) => {
  const status = e.status || (e.code === '23505' ? 409 : ['23503', '23514', '23502'].includes(e.code) ? 400 : 500);
  if (status === 500) console.error(e);
  res.status(status).json({ error: status === 500 ? 'Server error' : e.code ? 'Invalid or duplicate value' : e.message });
});
const port = process.env.PORT || 4000;
app.listen(port, () => console.log(`Listening on ${port}`));
