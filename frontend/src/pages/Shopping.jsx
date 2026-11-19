import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import Layout, { Hero } from '../components/Layout';
import { CloseIcon, CopyIcon, ShareIcon } from '../components/Icons';
import { Loading, Photo, Qty } from '../components/bits';
import { useAuth, useToast } from '../context';
import { mergeItems } from '../format';
import { refresh, setData, useData } from '../store';

const itemText = (i) => [i.qty, i.name].filter(Boolean).join(' ');

export default function Shopping() {
  const { admin } = useAuth();
  const toast = useToast();
  const { data, error, loading } = useData('shopping');
  const [copied, setCopied] = useState(false);

  const groups = data ? data.groups : [];
  const lines = mergeItems(groups.flatMap((g) => g.items.filter((i) => !i.bought))).map(itemText);
  const left = lines.length;

  const mutate = (fn) => setData('shopping', (d) => ({ ...d, groups: fn(d.groups) }));
  const fail = () => { toast('Não foi possível salvar. Tente de novo.'); refresh((k) => k === 'shopping'); };

  async function toggle(item) {
    const bought = !item.bought;
    mutate((gs) => gs.map((g) => ({ ...g, items: g.items.map((i) => (i.id === item.id ? { ...i, bought } : i)) })));
    try { await api.patch(`shopping/items/${item.id}`, { bought }); } catch { fail(); }
  }

  async function removeGroup(g) {
    mutate((gs) => gs.filter((x) => x !== g));
    try { await api.del(`shopping/recipes/${g.recipeId}`); } catch { fail(); }
  }

  const text = lines.join('\n');
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { toast('Não foi possível copiar.'); }
  }
  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: 'Lista de compras', text }); } catch { /* cancelled */ }
    } else copy();
  }

  return (
    <Layout hero={<Hero kicker={`${left} ${left === 1 ? 'item faltando' : 'itens faltando'}`} title="Lista de compras" />}>
      <section className="wrap page shop">
        <div className="shop-main">
          {loading || (error && !data) ? <Loading error={error && !data} /> : null}
          {groups.map((g) => (
            <div className="panel" key={g.recipeId}>
              <div className="shop-head">
                <Photo src={g.img} alt="" className="shop-img" />
                <span className="shop-title">
                  <span className="mini-label">da receita</span>
                  <Link to={`/receitas/${g.recipeId}`}>{g.title}</Link>
                </span>
                {admin && (
                  <button type="button" className="round" aria-label="Tirar esta receita da lista" title="Tirar da lista" onClick={() => removeGroup(g)}>
                    <CloseIcon />
                  </button>
                )}
              </div>
              {g.items.map((i) => (
                <label key={i.id} className={`check center ${i.bought ? 'done' : ''}`}>
                  <input type="checkbox" checked={i.bought} disabled={!admin} onChange={() => toggle(i)} />
                  <span><Qty value={i.qty} /> {i.name}</span>
                </label>
              ))}
            </div>
          ))}
          {data && !groups.length && <p className="state shop-empty">Sua lista está vazia. Adicione itens a partir de uma receita.</p>}
        </div>
        <aside className="shop-side">
          <div className="note">
            <div className="note-head">
              <h2>Resumo</h2>
              <span>{left} {left === 1 ? 'item' : 'itens'}</span>
            </div>
            <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
            {data && left === 0 && <p className="note-empty">Nada faltando por aqui.</p>}
          </div>
          <div className="row">
            <button type="button" className="pill dark grow" onClick={share} disabled={!left}><ShareIcon />Enviar</button>
            <button type="button" className="pill light grow" onClick={copy} disabled={!left}><CopyIcon />{copied ? 'Copiado!' : 'Copiar texto'}</button>
          </div>
        </aside>
      </section>
    </Layout>
  );
}
