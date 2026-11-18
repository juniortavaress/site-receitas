import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Layout, { Hero } from '../components/Layout';
import { PencilIcon, TrashIcon } from '../components/Icons';
import { Loading, Photo } from '../components/bits';
import { useAuth, useConfirm, useToast } from '../context';
import { refresh, useData } from '../store';

const refreshAll = () => refresh((k) => k === 'categories' || k.startsWith('recipes'));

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

function CategoryCard({ c, admin }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(c.name);
  const empty = c.count === 0;

  async function save(e) {
    e.preventDefault();
    const next = name.trim();
    if (!next) return;
    if (next === c.name) { setEditing(false); return; }
    try {
      await api.put(`categories/${c.id}`, { name: next });
      await refreshAll(); // recipes show the category name too
      setEditing(false);
    } catch (err) {
      toast(err.status === 409 ? 'Já existe uma categoria com esse nome.' : 'Não foi possível renomear a categoria.');
    }
  }

  async function remove() {
    const yes = await confirm({
      title: `Apagar a categoria "${c.name}"?`, message: 'Ela está vazia e será removida da lista.', confirmLabel: 'Apagar',
    });
    if (!yes) return;
    try {
      await api.del(`categories/${c.id}`);
      await refreshAll();
    } catch (err) {
      toast(err.status === 409 ? 'Só dá para apagar categorias sem receitas.' : 'Não foi possível apagar a categoria.');
    }
  }

  return (
    <div className="cat-item">
      {editing ? (
        <div className="cat-card">
          <Photo src={c.img} alt="" className="cat-img" />
          <form className="cat-edit" onSubmit={save}>
            <label htmlFor={`cat-${c.id}`} className="sr-only">Nome da categoria</label>
            <input id={`cat-${c.id}`} autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && (setName(c.name), setEditing(false))} />
            <button type="submit" className="pill dark">Salvar</button>
            <button type="button" className="pill light" onClick={() => { setName(c.name); setEditing(false); }}>Cancelar</button>
          </form>
        </div>
      ) : (
        <Link to={`/?c=${c.slug}`} className="cat-card">
          <Photo src={c.img} alt="" className="cat-img" loading="lazy" />
          <span className="cat-row">
            <span className="cat-name">{c.name}</span>
            <span className="cat-label">{c.count} {c.count === 1 ? 'receita' : 'receitas'}</span>
          </span>
        </Link>
      )}
      {admin && !editing && (
        <div className="card-actions always">
          <button type="button" className="fav-btn card-act" aria-label={`Editar ${c.name}`} title="Renomear" onClick={() => setEditing(true)}>
            <PencilIcon />
          </button>
          <button type="button" className="fav-btn card-act" aria-label={`Apagar ${c.name}`} disabled={!empty}
            title={empty ? 'Apagar categoria' : 'Só dá para apagar categorias sem receitas'} onClick={remove}>
            <TrashIcon />
          </button>
        </div>
      )}
    </div>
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
            {data.map((c) => <CategoryCard key={c.id} c={c} admin={admin} />)}
            {admin && <NewCategory />}
          </div>
        )}
      </section>
    </Layout>
  );
}
