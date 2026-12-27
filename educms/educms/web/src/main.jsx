import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

let token = '';
async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) } });
  const data = await r.text();
  const json = data.startsWith('{') || data.startsWith('[') ? JSON.parse(data) : null;
  if (!r.ok) throw new Error(json?.error || 'Request failed. Try again.');
  return json;
}

function App() {
  const [user, setUser] = useState(null), [posts, setPosts] = useState([]), [post, setPost] = useState(null);
  const [edit, setEdit] = useState(null), [versions, setVersions] = useState([]), [msg, setMsg] = useState(''), [search, setSearch] = useState('');
  const run = fn => async e => { e?.preventDefault(); setMsg(''); try { await fn(e); } catch (x) { setMsg(x.message); } };
  const list = async () => setPosts(await api('/posts?search=' + encodeURIComponent(search)));
  const open = async id => { setPost(await api('/posts/' + id)); setEdit(null); setVersions([]); };
  useEffect(() => { run(list)(); }, [user]);
  const staff = ['admin', 'editor'].includes(user?.role), writer = staff || user?.role === 'author';
  const mine = post && (staff || (writer && post.author_id === user?.id));

  const sign = run(async e => {
    const data = Object.fromEntries(new FormData(e.target));
    const s = await api('/' + e.nativeEvent.submitter.value, 'POST', data);
    token = s.token; setUser(s.user); setPost(null);
  });
  const save = run(async e => {
    const f = Object.fromEntries(new FormData(e.target));
    const body = { ...f, tags: f.tags.split(','), version: edit.version, category_id: edit.category_id };
    const p = await api('/posts' + (edit.id ? '/' + edit.id : ''), edit.id ? 'PUT' : 'POST', body);
    await list(); await open(p.id); setMsg('Saved');
  });
  const status = to => run(async () => { await api(`/posts/${post.id}/status`, 'PUT', { status: to, version: post.version }); await open(post.id); await list(); });

  return <>
    <header><h1>EduCMS</h1>{user && <p>{user.email} ({user.role}) <button onClick={() => { token = ''; setUser(null); setPost(null); setEdit(null); }}>Sign out</button></p>}</header>
    {!user && <form onSubmit={sign}>
      <input name="email" type="email" placeholder="Email" required /> <input name="password" type="password" placeholder="Password" required />{' '}
      <button value="login">Sign in</button> <button value="register">Create account</button></form>}
    <p role="alert">{msg}</p>
    {edit ? <form onSubmit={save} key={edit.id ?? 'new'}>
      <input name="title" placeholder="Title" defaultValue={edit.title} required />
      <textarea name="content" rows="12" placeholder="Content (HTML allowed)" defaultValue={edit.content} required />
      <input name="tags" placeholder="Tags, separated by commas" defaultValue={edit.tags?.join(',')} />
      <input name="meta_description" placeholder="Search engine description" defaultValue={edit.meta_description} />
      <button>Save post</button> <button type="button" onClick={() => setEdit(null)}>Cancel</button>
    </form> : post ? <article>
      <button onClick={() => setPost(null)}>Back to posts</button>
      <h2>{post.title}</h2><div dangerouslySetInnerHTML={{ __html: post.content }} />
      {mine && <p>Status: {post.status} <button onClick={() => setEdit(post)}>Edit</button>{' '}
        <button onClick={run(async () => setVersions(await api(`/posts/${post.id}/versions`)))}>History</button>{' '}
        {post.status === 'draft' && <button onClick={status('review')}>Send to review</button>}{' '}
        {staff && post.status !== 'published' && <button onClick={status('published')}>Publish</button>}
        {staff && post.status === 'published' && <button onClick={status('archived')}>Archive</button>}</p>}
      {versions.map(v => <p key={v.version}>Version {v.version}: {v.title}{' '}
        <button onClick={run(async () => { await api(`/posts/${post.id}/restore/${v.version}`, 'POST', { version: post.version }); await open(post.id); })}>Restore</button></p>)}
      <h3>Comments</h3>
      {post.comments.map(c => <p key={c.id}>{c.body} {!c.approved && <button onClick={run(async () => { await api(`/comments/${c.id}/approve`, 'PUT'); await open(post.id); })}>Approve</button>}</p>)}
      {user && post.status === 'published' && <form onSubmit={run(async e => { const f = e.target; await api(`/posts/${post.id}/comments`, 'POST', { body: f.body.value }); f.reset(); setMsg('Comment sent for approval'); })}>
        <input name="body" placeholder="Your comment" required /><button>Send comment</button></form>}
      {post.related.length > 0 && <><h3>Related posts</h3><ul>{post.related.map(r => <li key={r.id}><button onClick={run(() => open(r.id))}>{r.title}</button></li>)}</ul></>}
    </article> : <main>
      <form onSubmit={run(list)}><input placeholder="Search posts, then press Enter" value={search} onChange={e => setSearch(e.target.value)} /></form>
      {writer && <button onClick={() => setEdit({})}>New post</button>}
      {posts.length === 0 && <p>No posts found.</p>}
      <ul>{posts.map(p => <li key={p.id}><button onClick={run(() => open(p.id))}>{p.title}</button> {p.status !== 'published' && p.status}</li>)}</ul>
    </main>}
  </>;
}
createRoot(document.getElementById('root')).render(<App />);
