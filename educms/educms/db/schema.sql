CREATE TABLE users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'subscriber' CHECK (role IN ('admin','editor','author','subscriber')));
CREATE TABLE categories (id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL);
CREATE TABLE posts (
  id SERIAL PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, content TEXT NOT NULL,
  meta_description TEXT NOT NULL DEFAULT '', tags TEXT[] NOT NULL DEFAULT '{}',
  category_id INT REFERENCES categories ON DELETE SET NULL,
  author_id INT REFERENCES users ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published','archived')),
  version INT NOT NULL DEFAULT 1, views INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE post_versions (
  post_id INT REFERENCES posts ON DELETE CASCADE, version INT, title TEXT NOT NULL, content TEXT NOT NULL,
  edited_by INT REFERENCES users ON DELETE SET NULL, created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (post_id, version));
CREATE TABLE comments (
  id SERIAL PRIMARY KEY, post_id INT NOT NULL REFERENCES posts ON DELETE CASCADE,
  user_id INT REFERENCES users ON DELETE SET NULL, body TEXT NOT NULL,
  approved BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ DEFAULT now());
CREATE INDEX ON posts USING GIN (to_tsvector('simple', title || ' ' || content));
INSERT INTO categories (name) VALUES ('Programming'), ('Data science');
