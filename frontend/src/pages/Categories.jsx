import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Layout, { Hero } from '../components/Layout';
import { Loading, Photo } from '../components/bits';
import { useAuth, useToast } from '../context';
import { refresh, useData } from '../store';

function NewCategory() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api.post('categories', { name: name.trim() });
      await refresh((k) => k === 'categories');
      setName('');
      setOpen(false);
    } catch (err) {
      toast(err.status === 409 ? 'Essa categoria já existe.' : 'Não foi possível criar a categoria.');
    }
  }

  if (!open) {
    return (
      <button type="button" className="cat-new" onClick={() => setOpen(true)}>
        <span aria-hidden="true">+</span>
        <b>Nova categoria</b>
      </button>
    );
  }
  return (
    <form className="cat-new" onSubmit={submit}>
      <label htmlFor="nova-cat" className="sr-only">Nome da categoria</label>
      <input id="nova-cat" autoFocus value={name} maxLength={40} placeholder="ex: Saladas"
        onChange={(e) => setName(e.target.value)} />
      <div className="row">
        <button type="submit" className="pill dark">Criar</button>
        <button type="button" className="pill light" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </form>
  );
}

export default function Categories() {
  const { admin } = useAuth();
  const { data, error, loading } = useData('categories');
  const n = (data || []).length;
  return (
    <Layout hero={<Hero kicker={`${n} ${n === 1 ? 'categoria' : 'categorias'}`} title="Categorias" />}>
      <section className="wrap page">
        {loading || (error && !data) ? (
          <Loading error={error && !data} />
        ) : (
          <div className="grid">
            {data.map((c) => (
              <Link key={c.slug} to={`/?c=${c.slug}`} className="cat-card">
                <Photo src={c.img} alt="" className="cat-img" loading="lazy" />
                <span className="cat-row">
                  <span className="cat-name">{c.name}</span>
                  <span className="cat-label">{c.count} {c.count === 1 ? 'receita' : 'receitas'}</span>
                </span>
              </Link>
            ))}
            {admin && <NewCategory />}
          </div>
        )}
      </section>
    </Layout>
  );
}
