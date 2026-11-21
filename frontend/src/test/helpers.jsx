import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import { Providers } from '../context';
import { resetCache } from '../store';

/** Fake backend: routes is {"GET recipes": data | (url, body) => data}. Records every call. */
export function mockApi(routes, { admin = true } = {}) {
  const calls = [];
  const table = { 'GET me': { admin }, ...routes };
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    const method = opts.method || 'GET';
    const path = String(url).replace(/^\/api\//, '');
    const body = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body;
    calls.push({ method, path, body });
    const key = `${method} ${path}`;
    const handler = key in table ? table[key] : table[`${method} ${path.split('?')[0]}`];
    if (handler === undefined) return new Response(JSON.stringify({ error: 'nope' }), { status: 404 });
    const data = await (typeof handler === 'function' ? handler(path, body) : handler);
    if (data instanceof Response) return data;
    return data === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(data), { status: 200 });
  });
  // Uploads go through XMLHttpRequest (for the progress bar); route them to the same fake backend.
  globalThis.XMLHttpRequest = class FakeXHR {
    upload = {};
    open(method, url) { this.method = method; this.url = url; }
    async send(body) {
      try {
        const res = await globalThis.fetch(this.url, { method: this.method, body });
        this.status = res.status;
        this.responseText = await res.text();
        this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 1 });
        this.onload?.();
      } catch { this.onerror?.(); }
    }
  };
  return calls;
}

export function renderApp(ui, { path = '/', route = '*', state } = {}) {
  resetCache();
  return render(
    <MemoryRouter initialEntries={[state ? { pathname: path, state } : path]}>
      <Providers>
        <Routes>
          <Route path={route} element={ui} />
          <Route path="/lista" element={<p>página da lista</p>} />
          <Route path="/entrar" element={<p>página de login</p>} />
          <Route path="/receitas/:id" element={<p>página da receita</p>} />
        </Routes>
      </Providers>
    </MemoryRouter>,
  );
}

export const summary = (over = {}) => ({
  id: 1, name: 'Bolo', cat: 'doces', catName: 'Doces', time: '1h', serves: '10 fatias', fav: false, img: null, ...over,
});

export const detail = (over = {}) => ({
  ...summary(), servesN: 10, servesUnit: 'fatias', difficulty: 'Fácil',
  sections: [
    { title: 'Massa', items: [{ q: 3, t: 'ovos' }, { q: 1.5, t: 'xícara de açúcar' }] },
    { title: 'Cobertura', items: [{ q: 300, t: 'g de frutas' }] },
  ],
  steps: [{ title: '', items: ['Misture.', 'Asse.'] }], nutrition: { serving: '1 fatia (80 g)', values: { kcal: '260' } }, ...over,
});
