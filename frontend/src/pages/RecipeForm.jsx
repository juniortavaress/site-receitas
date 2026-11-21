import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import Layout, { Hero } from '../components/Layout';
import { CameraIcon, LinkIcon, PencilIcon, TrashIcon, UploadIcon } from '../components/Icons';
import { Loading } from '../components/bits';
import CroppedPreview from '../components/CroppedPreview';
import PhotoCropper from '../components/PhotoCropper';
import { useConfirm, useToast } from '../context';
import { NUTRITION, lineText } from '../format';
import { prepareUpload } from '../lib/crop';
import { forget, refresh, useData } from '../store';

/** Keep exactly one empty line at the end so there is always a place to type the next ingredient. */
export function withTrailingBlank(values, blank = '', isBlank = (x) => x === '') {
  const v = values.slice();
  while (v.length > 1 && isBlank(v[v.length - 1]) && isBlank(v[v.length - 2])) v.pop();
  if (!isBlank(v[v.length - 1])) v.push(blank);
  return v;
}

// An ingredient row: its text, and optionally the recipe on the site it links to (e.g. the pizza dough).
const BLANK_ING = { text: '', rid: null, open: false };
const ingBlank = (x) => x.text === '';
const withBlankIng = (values) => withTrailingBlank(values, BLANK_ING, ingBlank);

const blankSection = () => ({ title: '', values: [BLANK_ING] });
const blankSteps = () => ({ title: '', values: [''] });

function fromRecipe(r) {
  return {
    name: r.name,
    category: r.cat,
    time: r.time,
    serves: `${r.servesN} ${r.servesUnit}`,
    difficulty: r.difficulty,
    sections: r.sections.length
      ? r.sections.map((s) => ({
        title: s.title,
        values: withBlankIng(s.items.map((it) => ({ text: lineText(it), rid: it.rid || null, open: false }))),
      }))
      : [blankSection()],
    steps: r.steps.length ? r.steps.map((s) => ({ title: s.title, values: withTrailingBlank(s.items) })) : [blankSteps()],
    nutOn: !!r.nutrition,
    serving: r.nutrition?.serving || '',
    nut: r.nutrition?.values || {},
  };
}

const EMPTY = {
  name: '', category: '', time: '', serves: '', difficulty: 'Fácil',
  sections: [blankSection()], steps: [blankSteps()], nutOn: false, serving: '', nut: {},
};

export default function RecipeForm() {
  const { id } = useParams();
  const recipe = useData(id ? `recipes/${id}` : null);
  if (id && recipe.loading) return <Layout><Loading screen /></Layout>;
  if (id && !recipe.data) return <Layout><Loading empty="Receita não encontrada." /></Layout>;
  return (
    <Form key={id || 'new'} id={id} initial={id ? fromRecipe(recipe.data) : EMPTY} currentImg={recipe.data?.img}
      currentOriginal={recipe.data?.imgOriginal} currentCrop={recipe.data?.crop} />
  );
}

function Form({ id, initial, currentImg, currentOriginal, currentCrop }) {
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const cats = useData('categories');
  const [f, setF] = useState(initial);
  // Photo: the WHOLE picture is uploaded and the chosen crop is stored next to it, so it can be adjusted later.
  const [file, setFile] = useState(null); // a newly picked picture (shrunk only if huge), not yet uploaded
  const [fileUrl, setFileUrl] = useState(null); // blob: URL to show it
  const [crop, setCrop] = useState(currentCrop || null);
  const [cropDirty, setCropDirty] = useState(false); // crop of the already-saved photo was changed
  const [removed, setRemoved] = useState(false); // the saved photo was deleted from this screen
  const [cropping, setCropping] = useState(null); // { source, initial, fresh } while the dialog is open
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const focusNext = useRef(null);

  const set = (patch) => setF((prev) => ({ ...prev, ...patch }));
  const sortedCats = [...(cats.data || [])].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const category = f.category || sortedCats[0]?.slug || '';
  const everyRecipe = useData('recipes');
  const linkable = [...(everyRecipe.data || [])]
    .filter((r) => String(r.id) !== String(id))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);
  useEffect(() => {
    if (focusNext.current) {
      document.getElementById(focusNext.current)?.focus();
      focusNext.current = null;
    }
  });

  function pickFile(picked) {
    if (!picked || !picked.type.startsWith('image/')) return;
    setCropping({ source: picked, initial: null, fresh: picked });
  }

  // The picture the crop is drawn on: a newly picked one, the stored original, or (older photos that
  // have no original) the picture that is already saved.
  const savedImg = removed ? null : currentImg;
  const photoUrl = fileUrl || (removed ? null : currentOriginal) || savedImg;
  const hasPhoto = !!photoUrl;
  const showCrop = !!crop && (!!fileUrl || (!removed && !!currentOriginal) || cropDirty);

  async function cropChosen(chosen, img) {
    const dialog = cropping;
    setCropping(null);
    setCrop(chosen);
    if (dialog.fresh) {
      try {
        const upload = await prepareUpload(dialog.fresh, img);
        setFile(upload);
        setFileUrl(URL.createObjectURL(dialog.fresh));
      } catch {
        toast('Não foi possível preparar essa foto.');
        setCrop(currentCrop || null);
      }
    } else if (!file) {
      setCropDirty(true); // the saved photo is kept; only its crop changes
    }
  }

  async function deletePhoto() {
    if (file) { // a new picture that was not saved yet: just drop it and go back to what is saved
      setFile(null);
      setFileUrl(null);
      setCrop(removed ? null : currentCrop || null);
      setCropDirty(false);
      return;
    }
    const yes = await confirm({
      title: 'Apagar a foto desta receita?', message: 'Você poderá enviar outra foto depois.', confirmLabel: 'Apagar',
    });
    if (!yes) return;
    try {
      await api.del(`recipes/${id}/image`);
      setRemoved(true);
      setCrop(null);
      setCropDirty(false);
      await refresh((k) => k.startsWith('recipes') || k === 'categories');
    } catch {
      toast('Não foi possível apagar a foto.');
    }
  }

  const setSection = (si, patch) =>
    set({ sections: f.sections.map((s, i) => (i === si ? { ...s, ...patch } : s)) });

  const setStepSection = (si, patch) =>
    set({ steps: f.steps.map((s, i) => (i === si ? { ...s, ...patch } : s)) });

  function onStep(si, i, value) {
    const values = f.steps[si].values.slice();
    values[i] = value;
    setStepSection(si, { values: withTrailingBlank(values) });
  }

  function onStepEnter(e, si, i) { // Enter starts the next step; Shift+Enter breaks the line inside one
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const values = f.steps[si].values.slice();
    values.splice(i + 1, 0, '');
    focusNext.current = `passo${si}_${i + 1}`;
    setStepSection(si, { values: withTrailingBlank(values) });
  }

  function onIngredient(si, ii, patch) {
    const values = f.sections[si].values.slice();
    values[ii] = { ...values[ii], ...patch };
    setSection(si, { values: withBlankIng(values) });
  }

  function onEnter(e, si, ii) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const values = f.sections[si].values.slice();
    values.splice(ii + 1, 0, BLANK_ING);
    focusNext.current = `ing${si}_${ii + 1}`;
    setSection(si, { values: withBlankIng(values) });
  }

  async function submit(e) {
    e.preventDefault();
    if (!f.name.trim()) {
      setError('Dê um nome à receita.');
      document.getElementById('nome')?.focus();
      return;
    }
    setBusy(true);
    setError('');
    const body = {
      name: f.name,
      category,
      time: f.time,
      serves: f.serves,
      difficulty: f.difficulty,
      sections: f.sections.map((s) => ({
        title: s.title,
        items: s.values.filter((v) => v.text.trim()).map((v) => (v.rid ? { line: v.text, rid: v.rid } : v.text)),
      })),
      steps: f.steps.map((s) => ({ title: s.title, items: s.values.filter((v) => v.trim()) })),
      nutrition: f.nutOn ? { serving: f.serving, values: f.nut } : null,
    };
    try {
      const saved = id ? await api.put(`recipes/${id}`, body) : await api.post('recipes', body);
      if (file) {
        const form = new FormData();
        form.append('image', file);
        if (crop) form.append('crop', JSON.stringify(crop));
        try { await api.post(`recipes/${saved.id}/image`, form); } catch { toast('Receita salva, mas a foto não pôde ser enviada.'); }
      } else if (cropDirty && crop) {
        try { await api.put(`recipes/${saved.id}/image/crop`, crop); } catch { toast('Receita salva, mas o recorte da foto não pôde ser salvo.'); }
      }
      await refresh((k) => k === 'recipes' || k === 'categories' || k.startsWith('recipes'));
      navigate(`/receitas/${saved.id}`);
    } catch (err) {
      setError(err.status === 401 ? 'Sua sessão expirou. Entre novamente.' : err.message || 'Não foi possível salvar.');
      setBusy(false);
    }
  }

  async function remove() {
    const yes = await confirm({
      title: 'Excluir esta receita?', message: 'Ela será apagada e não dá para desfazer.', confirmLabel: 'Excluir',
    });
    if (!yes) return;
    try {
      await api.del(`recipes/${id}`);
      forget(`recipes/${id}`);
      await refresh((k) => k.startsWith('recipes') || k === 'categories' || k === 'shopping');
      navigate('/');
    } catch {
      toast('Não foi possível excluir.');
    }
  }

  const hero = (
    <section className="wrap hero-simple">
      <p className="kicker">{id ? 'ajustando os detalhes' : 'anote'}</p>
      <h1 className="title">{id ? 'Editar receita' : 'Nova receita'}</h1>
    </section>
  );


  return (
    <Layout hero={hero}>
      {cropping && <PhotoCropper source={cropping.source} initial={cropping.initial} onCancel={() => setCropping(null)} onConfirm={cropChosen} />}
      <form className="wrap page form" onSubmit={submit} noValidate>
        <div className="form-side">
          <div className="drop-area"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files[0]); }}>
            {hasPhoto ? (
              <div className="drop has">
                {showCrop ? <CroppedPreview src={photoUrl} crop={crop} alt="Pré-visualização da foto" />
                  : <img src={photoUrl} alt="Foto atual" />}
                <div className="drop-actions">
                  <label htmlFor="foto" className="icon-btn" title="Trocar foto" aria-label="Trocar foto"><UploadIcon /></label>
                  <button type="button" className="icon-btn" title="Ajustar recorte" aria-label="Ajustar recorte da foto"
                    onClick={() => setCropping({ source: photoUrl, initial: crop, fresh: null })}>
                    <PencilIcon />
                  </button>
                  {(id || file) && (
                    <button type="button" className="icon-btn" aria-label={file ? 'Descartar a foto nova' : 'Apagar foto'}
                      title={file ? 'Descartar a foto nova' : 'Apagar foto'} onClick={deletePhoto}>
                      <TrashIcon />
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <label htmlFor="foto" className="drop">
                <CameraIcon />
                <span className="drop-title">Adicionar foto</span>
                <span>Clique ou arraste a imagem aqui</span>
              </label>
            )}
            <input id="foto" type="file" accept="image/*" className="sr-only"
              onChange={(e) => { pickFile(e.target.files[0]); e.target.value = ''; }} />
          </div>
          <div className="field">
            <label htmlFor="categoria">Categoria</label>
            <select id="categoria" className="input" value={category} onChange={(e) => set({ category: e.target.value })}>
              {sortedCats.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
            </select>
          </div>
          <div className="two">
            <div className="field">
              <label htmlFor="tempo">Tempo de preparo</label>
              <input id="tempo" className="input" placeholder="ex: 40 min" value={f.time} maxLength={30} onChange={(e) => set({ time: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="porcoes">Rende</label>
              <input id="porcoes" className="input" placeholder="ex: 4 porções" value={f.serves} maxLength={40} onChange={(e) => set({ serves: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="dificuldade">Dificuldade</label>
            <select id="dificuldade" className="input" value={f.difficulty} onChange={(e) => set({ difficulty: e.target.value })}>
              <option>Fácil</option><option>Média</option><option>Difícil</option>
            </select>
          </div>
        </div>

        <div className="form-main">
          <div className="field">
            <label htmlFor="nome">Nome da receita</label>
            <input id="nome" className="input-name" placeholder="ex: Bolo de cenoura" value={f.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} />
          </div>

          <div className="panel">
            <h2 className="h2 sm">Ingredientes</h2>
            <p className="hint">Separe em partes se precisar, como massa e cobertura. Ex: “2 xícaras de farinha”.</p>
            {f.sections.map((s, si) => (
              <div className="sec" key={si}>
                <label htmlFor={`parte${si}`} className="sr-only">Nome da parte {si + 1}</label>
                <input id={`parte${si}`} className="sec-title" placeholder="Nome da parte (ex: Massa)" value={s.title} maxLength={80}
                  onChange={(e) => setSection(si, { title: e.target.value })} />
                {s.values.map((v, ii) => (
                  <div className="ing" key={ii}>
                    <span aria-hidden="true">•</span>
                    <label htmlFor={`ing${si}_${ii}`} className="sr-only">Ingrediente {ii + 1}</label>
                    <input id={`ing${si}_${ii}`} className="input" value={v.text} maxLength={500}
                      placeholder={ii === 0 ? 'ex: 2 xícaras de farinha' : 'Próximo ingrediente'}
                      onChange={(e) => onIngredient(si, ii, { text: e.target.value })} onKeyDown={(e) => onEnter(e, si, ii)} />
                    {v.text && (
                      <button type="button" className={`link-btn ${v.rid ? 'on' : ''}`} title="Ligar a outra receita do site"
                        aria-label={`Ligar o ingrediente ${ii + 1} a uma receita`} aria-pressed={!!v.rid}
                        onClick={() => onIngredient(si, ii, { open: !v.open })}>
                        <LinkIcon size={18} />
                      </button>
                    )}
                    {v.text && (v.open || v.rid) && (
                      <select className="input link-select" aria-label={`Receita ligada ao ingrediente ${ii + 1}`} value={v.rid || ''}
                        onChange={(e) => onIngredient(si, ii, { rid: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">Sem link</option>
                        {linkable.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    )}
                  </div>
                ))}
              </div>
            ))}
            <button type="button" className="text-btn" onClick={() => set({ sections: [...f.sections, blankSection()] })}>+ Nova parte</button>
          </div>

          <div className="panel">
            <h2 className="h2 sm">Modo de preparo</h2>
            <p className="hint">Escreva um passo por linha e aperte Enter para o próximo. Separe em partes se precisar, como recheio e massa.</p>
            {f.steps.map((sec, si) => (
              <div className="sec" key={si}>
                <label htmlFor={`parteP${si}`} className="sr-only">Nome da parte {si + 1} do preparo</label>
                <input id={`parteP${si}`} className="sec-title" placeholder="Nome da parte (ex: Recheio)" value={sec.title} maxLength={80}
                  onChange={(e) => setStepSection(si, { title: e.target.value })} />
                {sec.values.map((s, i) => (
                  <div className="step-row" key={i}>
                    <span className="num sm">{i + 1}</span>
                    <label htmlFor={`passo${si}_${i}`} className="sr-only">Passo {i + 1}</label>
                    <textarea id={`passo${si}_${i}`} rows={2} className="input" placeholder="Descreva o passo" value={s} maxLength={2000}
                      onChange={(e) => onStep(si, i, e.target.value)} onKeyDown={(e) => onStepEnter(e, si, i)} />
                  </div>
                ))}
              </div>
            ))}
            <button type="button" className="text-btn" onClick={() => set({ steps: [...f.steps, blankSteps()] })}>+ Nova parte</button>
          </div>

          <div className="panel">
            <label className="nut-toggle">
              <span>
                <span className="h2 sm block">Tabela nutricional</span>
                <span className="hint block">Opcional. Aparece na página da receita.</span>
              </span>
              <input type="checkbox" checked={f.nutOn} onChange={(e) => set({ nutOn: e.target.checked })} />
            </label>
            {f.nutOn && (
              <>
                <div className="field spaced">
                  <label htmlFor="nutPorcao">Porção</label>
                  <input id="nutPorcao" className="input" placeholder="ex: 1 fatia (80 g)" value={f.serving} maxLength={60} onChange={(e) => set({ serving: e.target.value })} />
                </div>
                <div className="nut-grid">
                  {NUTRITION.map((n) => (
                    <div className="field" key={n.key}>
                      <label htmlFor={`nut-${n.key}`}>{n.label}</label>
                      <div className="unit-input">
                        <input id={`nut-${n.key}`} inputMode="decimal" placeholder="0" value={f.nut[n.key] || ''}
                          onChange={(e) => set({ nut: { ...f.nut, [n.key]: e.target.value } })} />
                        <span>{n.unit}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

          {error && <p className="error" role="alert">{error}</p>}
          <div className="form-actions">
            {id && <button type="button" className="pill danger" onClick={remove}>Excluir</button>}
            <span className="grow" />
            <Link to={id ? `/receitas/${id}` : '/'} className="pill light">Cancelar</Link>
            <button type="submit" className="pill dark big" disabled={busy}>{busy ? 'Salvando…' : 'Salvar receita'}</button>
          </div>
        </div>
      </form>
    </Layout>
  );
}
