import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { detail, mockApi, renderApp, summary } from '../test/helpers';
vi.mock('../lib/crop', async (importOriginal) => ({
  ...(await importOriginal()),
  loadImage: vi.fn(async () => ({ naturalWidth: 2000, naturalHeight: 1500, src: 'blob:photo' })),
  prepareUpload: vi.fn(async (file) => file),
}));

import Categories from './Categories';
import Favorites from './Favorites';
import Home from './Home';
import Recipe from './Recipe';
import RecipeForm, { withTrailingBlank } from './RecipeForm';
import Shopping from './Shopping';

const cats = [
  { id: 1, slug: 'doces', name: 'Doces', count: 1, img: null },
  { id: 2, slug: 'massas', name: 'Massas', count: 1, img: null },
];
const list = [
  summary(),
  summary({ id: 2, name: 'Talharim', cat: 'massas', catName: 'Massas', fav: true }),
];

describe('Home', () => {
  it('lists recipes and filters by category chip', async () => {
    mockApi({ 'GET recipes': list, 'GET categories': cats });
    renderApp(<Home />);
    expect(await screen.findByRole('heading', { name: 'Minhas receitas' })).toBeInTheDocument();
    await screen.findAllByText('Talharim');
    await userEvent.click(screen.getByRole('button', { name: 'Massas' }));
    const grid = document.querySelector('.grid');
    expect(within(grid).queryByText('Bolo')).toBeNull();
    expect(within(grid).getByText('Talharim')).toBeInTheDocument();
  });

  it('searches on the server with the typed text', async () => {
    const calls = mockApi({
      'GET recipes': list, 'GET categories': cats,
      'GET recipes?q=talha': [list[1]],
    });
    renderApp(<Home />);
    await screen.findAllByText('Bolo');
    await userEvent.type(screen.getByRole('searchbox'), 'talha');
    await waitFor(() => expect(calls.some((c) => c.path === 'recipes?q=talha')).toBe(true));
    expect(await screen.findByText(/Resultados para/)).toBeInTheDocument();
  });

  it('keeps the grid on screen while a new search is loading', async () => {
    let release;
    mockApi({
      'GET recipes': list, 'GET categories': cats,
      'GET recipes?q=ta': () => new Promise((r) => { release = () => r([list[1]]); }),
    });
    renderApp(<Home />);
    await screen.findAllByText('Bolo');
    await userEvent.type(screen.getByRole('searchbox'), 'ta');
    await waitFor(() => expect(release).toBeTypeOf('function'));
    expect(screen.queryByText('Carregando…')).toBeNull();
    expect(document.querySelectorAll('.card').length).toBeGreaterThan(0);
    release();
    await waitFor(() => expect(document.querySelectorAll('.card')).toHaveLength(1));
  });

  it('only recipes with a photo can be the recipe of the day on the cover', async () => {
    const mixed = [
      summary({ id: 1, name: 'Sem foto A', img: null }),
      summary({ id: 2, name: 'Com foto', img: '/uploads/a-t.webp' }),
      summary({ id: 3, name: 'Sem foto B', img: null }),
    ];
    mockApi({ 'GET recipes': mixed, 'GET categories': cats });
    renderApp(<Home />);
    await screen.findAllByText('Com foto');
    const cover = document.querySelector('.hero');
    expect(within(cover).getByRole('heading', { level: 1 })).toHaveTextContent('Com foto'); // the only one with a photo
    expect(within(cover).queryByText(/Sem foto/)).toBeNull();
  });

  it('shows no recipe of the day when no recipe has a photo yet', async () => {
    mockApi({ 'GET recipes': [summary({ img: null })], 'GET categories': cats });
    renderApp(<Home />);
    await screen.findAllByText('Bolo');
    const cover = document.querySelector('.hero');
    expect(within(cover).queryByText('Receita do dia')).toBeNull();
    expect(within(cover).getByRole('heading', { level: 1 })).toHaveTextContent('Minhas receitas');
  });

  it('shows an empty state with a create link for the owner', async () => {
    mockApi({ 'GET recipes': [], 'GET categories': cats });
    renderApp(<Home />);
    expect(await screen.findByText('Criar a primeira')).toBeInTheDocument();
  });

  it('optimistically favourites and rolls back when the server fails', async () => {
    mockApi({
      'GET recipes': [summary()], 'GET categories': cats,
      'PUT recipes/1/favorite': new Response(JSON.stringify({ error: 'boom' }), { status: 500 }),
    });
    renderApp(<Home />);
    const btn = await screen.findByRole('button', { name: 'Marcar como favorita' });
    await userEvent.click(btn);
    expect(await screen.findByText(/Não foi possível salvar/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Marcar como favorita' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('hides write controls from visitors', async () => {
    mockApi({ 'GET recipes': [summary()], 'GET categories': cats }, { admin: false });
    renderApp(<Home />);
    await screen.findAllByText('Bolo');
    expect(screen.queryByRole('button', { name: /favorita/i })).toBeNull();
    expect(screen.queryByText('Nova receita')).toBeNull();
    expect(screen.getByText('Entrar')).toBeInTheDocument();
  });
});

describe('Login dialog', () => {
  it('opens over the page, signs in and closes without leaving the page', async () => {
    const calls = mockApi({ 'GET recipes': list, 'GET categories': cats, 'POST login': { admin: true } }, { admin: false });
    renderApp(<Home />);
    await screen.findAllByText('Bolo');
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Senha'), 'segredo');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Entrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.find((c) => c.path === 'login').body).toEqual({ password: 'segredo' });
    expect(await screen.findByText('Nova receita')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Minhas receitas', level: 2 })).toBeInTheDocument();
  });

  it('shows an error for a wrong password and closes with Esc', async () => {
    mockApi({
      'GET recipes': list, 'GET categories': cats,
      'POST login': new Response(JSON.stringify({ error: 'wrong' }), { status: 401 }),
    }, { admin: false });
    renderApp(<Home />);
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar' }));
    await userEvent.type(screen.getByLabelText('Senha'), 'x');
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Senha incorreta');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('Login errors', () => {
  it('does not blame the password when the server is unreachable', async () => {
    mockApi({ 'GET recipes': list, 'GET categories': cats }, { admin: false }); // POST login -> 404
    renderApp(<Home />);
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar' }));
    await userEvent.type(screen.getByLabelText('Senha'), 'x');
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível falar com o servidor');
  });
});

/** Click a button of the confirmation dialog (the site's own, not the browser's). */
const answer = async (label) => userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: label }));

describe('Edit and delete', () => {
  it('deletes a recipe from its card after confirming', async () => {
    let items = [...list];
    const calls = mockApi({
      'GET recipes': () => items, 'GET categories': cats,
      'DELETE recipes/1': () => { items = items.filter((r) => r.id !== 1); return null; },
    });
    renderApp(<Home />);
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Bolo' }));
    await answer('Excluir');
    await waitFor(() => expect(screen.queryByText('Bolo', { selector: '.card-title' })).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE' && c.path === 'recipes/1')).toBe(true);
  });

  it('does nothing when the confirmation is declined', async () => {
    const calls = mockApi({ 'GET recipes': list, 'GET categories': cats });
    renderApp(<Home />);
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Bolo' }));
    await answer('Cancelar');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('links the card to the editor and offers edit/delete on the recipe page', async () => {
    const calls = mockApi({ 'GET recipes': list, 'GET categories': cats, 'GET recipes/1': detail(), 'DELETE recipes/1': null });
    renderApp(<Home />);
    expect(await screen.findByRole('link', { name: 'Editar Bolo' })).toHaveAttribute('href', '/receitas/1/editar');
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    await screen.findByText('Ingredientes');
    expect(screen.getByRole('link', { name: 'Editar' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
    await answer('Excluir');
    expect(await screen.findByText('Minhas receitas', { selector: 'h2' })).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
  });

  it('hides edit and delete from visitors', async () => {
    mockApi({ 'GET recipes': list, 'GET categories': cats }, { admin: false });
    renderApp(<Home />);
    await screen.findAllByText('Bolo');
    expect(screen.queryByRole('button', { name: /Excluir/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Editar/ })).toBeNull();
  });
});

describe('Favorites', () => {
  it('shows only favourites', async () => {
    mockApi({ 'GET recipes': list });
    renderApp(<Favorites />);
    expect(await screen.findByText('Talharim')).toBeInTheDocument();
    expect(screen.queryByText('Bolo')).toBeNull();
    expect(screen.getByText('1 receita')).toBeInTheDocument();
  });
});

describe('Categories', () => {
  it('lists categories with counts and creates a new one', async () => {
    let created = null;
    const calls = mockApi({
      'GET categories': () => (created ? [...cats, created] : cats),
      'POST categories': (_p, body) => (created = { id: 3, slug: 'saladas', name: body.name, count: 0, img: null }),
    });
    renderApp(<Categories />);
    expect(await screen.findByText('Doces')).toBeInTheDocument();
    expect(screen.getByText('2 categorias')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /nova categoria/i }));
    await userEvent.type(screen.getByLabelText('Nome da categoria'), 'Saladas');
    await userEvent.click(screen.getByRole('button', { name: 'Criar' }));
    expect(await screen.findByText('Saladas')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST' && c.path === 'categories').body).toEqual({ name: 'Saladas' });
  });
});

describe('Categories: rename and delete', () => {
  const empty = [
    { id: 1, slug: 'doces', name: 'Doces', count: 2, img: null },
    { id: 2, slug: 'peixes', name: 'Peixes', count: 0, img: null },
  ];

  it('renames a category and refreshes the list', async () => {
    let name = 'Doces';
    const calls = mockApi({
      'GET categories': () => [{ ...empty[0], name }, empty[1]],
      'GET recipes': [],
      'PUT categories/1': (_p, body) => { name = body.name; return { id: 1, slug: 'x', name }; },
    });
    renderApp(<Categories />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Doces' }));
    const input = screen.getByLabelText('Nome da categoria');
    await userEvent.clear(input);
    await userEvent.type(input, 'Sobremesas');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Sobremesas')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT').body).toEqual({ name: 'Sobremesas' });
  });

  it('shows a message when the new name already exists, and Cancelar leaves it untouched', async () => {
    mockApi({ 'GET categories': empty, 'PUT categories/1': new Response(JSON.stringify({ error: 'x' }), { status: 409 }) });
    renderApp(<Categories />);
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Doces' }));
    const input = screen.getByLabelText('Nome da categoria');
    await userEvent.clear(input);
    await userEvent.type(input, 'Peixes');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Já existe uma categoria com esse nome.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByText('Doces')).toBeInTheDocument();
  });

  it('can only delete a category that has no recipes', async () => {
    let list = empty;
    const calls = mockApi({
      'GET categories': () => list, 'GET recipes': [],
      'DELETE categories/2': () => { list = [empty[0]]; return null; },
    });
    renderApp(<Categories />);
    expect(await screen.findByRole('button', { name: 'Apagar Doces' })).toBeDisabled(); // has recipes
    expect(screen.getByRole('button', { name: 'Apagar Doces' })).toHaveAttribute('title', 'Só dá para apagar categorias sem receitas');
    await userEvent.click(screen.getByRole('button', { name: 'Apagar Peixes' }));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Apagar a categoria "Peixes"?'); // the site's own dialog
    await answer('Apagar');
    await waitFor(() => expect(screen.queryByText('Peixes')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE' && c.path === 'categories/2')).toBe(true);
  });

  it('does not delete when the confirmation is declined', async () => {
    const calls = mockApi({ 'GET categories': empty });
    renderApp(<Categories />);
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar Peixes' }));
    await answer('Cancelar');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('explains when the server refuses to delete', async () => {
    mockApi({ 'GET categories': empty, 'DELETE categories/2': new Response(JSON.stringify({ error: 'category has recipes' }), { status: 409 }) });
    renderApp(<Categories />);
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar Peixes' }));
    await answer('Apagar');
    expect(await screen.findByText('Só dá para apagar categorias sem receitas.')).toBeInTheDocument();
  });

  it('visitors see no edit or delete buttons', async () => {
    mockApi({ 'GET categories': empty }, { admin: false });
    renderApp(<Categories />);
    await screen.findByText('Peixes');
    expect(screen.queryByRole('button', { name: /Editar|Apagar/ })).toBeNull();
  });
});

describe('Recipe', () => {
  const routes = { 'GET recipes/1': detail() };

  it('scales ingredients with the servings stepper', async () => {
    mockApi(routes);
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    expect(await screen.findByLabelText('1 1/2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Menos fatias' }));
    expect(screen.getByText('8 fatias')).toBeInTheDocument();
    expect(screen.getByLabelText('1 1/4')).toBeInTheDocument();
    expect(screen.getByLabelText('240')).toBeInTheDocument();
  });

  it('steps a measure like 200 ml by 100, never below 100', async () => {
    mockApi({ 'GET recipes/1': detail({ serves: '200 ml', servesN: 200, servesUnit: 'ml' }) });
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    expect(await screen.findByText('200 ml')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mais ml' }));
    expect(screen.getByText('300 ml')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mais ml' }));
    expect(screen.getByText('400 ml')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Menos ml' }));
    await userEvent.click(screen.getByRole('button', { name: 'Menos ml' }));
    await userEvent.click(screen.getByRole('button', { name: 'Menos ml' }));
    expect(screen.getByText('100 ml')).toBeInTheDocument();
  });

  it('steps a big measure like 1200 g by half the recipe, never below half', async () => {
    mockApi({ 'GET recipes/1': detail({ serves: '1200 g', servesN: 1200, servesUnit: 'g' }) });
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    expect(await screen.findByText('1200 g')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mais g' }));
    expect(screen.getByText('1800 g')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Menos g' }));
    await userEvent.click(screen.getByRole('button', { name: 'Menos g' }));
    await userEvent.click(screen.getByRole('button', { name: 'Menos g' }));
    expect(screen.getByText('600 g')).toBeInTheDocument();
  });

  it('sends only missing, scaled items to the shopping list', async () => {
    const calls = mockApi({ ...routes, 'PUT shopping/recipes/1': { count: 2 } });
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    await screen.findByText('Ingredientes');
    await userEvent.click(screen.getByLabelText(/ovos/));
    await userEvent.click(screen.getByRole('button', { name: /Adicionar 2 itens/ }));
    expect(await screen.findByText('página da lista')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PUT').body).toEqual({
      items: [{ qty: '1 ½', name: 'xícara de açúcar' }, { qty: '300', name: 'g de frutas' }],
    });
  });

  it('remembers what you already have at home', async () => {
    mockApi(routes);
    const first = renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    await userEvent.click(await screen.findByLabelText(/ovos/));
    first.unmount();
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    expect(await screen.findByLabelText(/ovos/)).toBeChecked();
  });

  it('shows nutrition only when present and not-found state', async () => {
    mockApi({ 'GET recipes/1': detail({ nutrition: null }) });
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    await screen.findByText('Ingredientes');
    expect(screen.queryByText('Tabela nutricional')).toBeNull();
  });

  it('links an ingredient to another recipe, but only while that recipe exists', async () => {
    const withLink = detail({ sections: [{ title: '', items: [{ q: 1, t: 'massa de pizza', rid: 20 }, { q: 2, t: 'ovos' }] }] });
    mockApi({ 'GET recipes/1': withLink, 'GET recipes': [{ id: 20, name: 'Massa' }] });
    const first = renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    expect(await screen.findByRole('link', { name: 'Abrir a receita massa de pizza' })).toHaveAttribute('href', '/receitas/20');
    expect(screen.queryByRole('link', { name: /ovos/ })).toBeNull();
    first.unmount();
    mockApi({ 'GET recipes/1': withLink, 'GET recipes': [] }); // the linked recipe was deleted
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    await screen.findByText('Ingredientes');
    expect(screen.queryByRole('link', { name: /massa de pizza/ })).toBeNull();
  });

  it('offers a way back to the recipe you came from through an ingredient link', async () => {
    mockApi(routes);
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id', state: { from: { id: 23, name: 'Pizza Paulista' } } });
    expect(await screen.findByRole('button', { name: '← Voltar para Pizza Paulista' })).toBeInTheDocument();
  });

  it('has no back button when opened directly', async () => {
    mockApi(routes);
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    await screen.findByText('Ingredientes');
    expect(screen.queryByRole('button', { name: /Voltar para/ })).toBeNull();
  });

  it('handles a missing recipe', async () => {
    mockApi({});
    renderApp(<Recipe />, { path: '/receitas/9', route: '/receitas/:id' });
    expect(await screen.findByText('Receita não encontrada.')).toBeInTheDocument();
  });
});

describe('Shopping', () => {
  const groups = {
    groups: [
      { recipeId: 1, title: 'Bolo', img: null, items: [
        { id: 10, qty: '1', name: 'xícara de leite', bought: false },
        { id: 11, qty: '300', name: 'g de frutas', bought: true },
      ] },
    ],
  };

  it('summarises what is missing and ticks items off', async () => {
    const calls = mockApi({ 'GET shopping': groups, 'PATCH shopping/items/10': { id: 10, bought: true } });
    renderApp(<Shopping />);
    expect(await screen.findByText('1 item faltando')).toBeInTheDocument();
    const summaryList = document.querySelector('.note ul');
    expect(within(summaryList).getByText('1 xícara de leite')).toBeInTheDocument();
    expect(within(summaryList).queryByText(/frutas/)).toBeNull();
    await userEvent.click(screen.getByLabelText(/xícara de leite/));
    expect(await screen.findByText('0 itens faltando')).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'PATCH').body).toEqual({ bought: true });
  });

  it('removes a recipe group', async () => {
    const calls = mockApi({ 'GET shopping': groups, 'DELETE shopping/recipes/1': null });
    renderApp(<Shopping />);
    await userEvent.click(await screen.findByRole('button', { name: /Tirar esta receita/ }));
    await waitFor(() => expect(screen.queryByText('Bolo')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE' && c.path === 'shopping/recipes/1')).toBe(true);
  });

  it('is read-only for visitors', async () => {
    mockApi({ 'GET shopping': groups }, { admin: false });
    renderApp(<Shopping />);
    expect(await screen.findByLabelText(/xícara de leite/)).toBeDisabled();
    expect(screen.queryByPlaceholderText('Adicionar outro item')).toBeNull();
  });
});

describe('RecipeForm', () => {
  it('withTrailingBlank keeps exactly one empty line', () => {
    expect(withTrailingBlank(['a'])).toEqual(['a', '']);
    expect(withTrailingBlank(['a', '', ''])).toEqual(['a', '']);
    expect(withTrailingBlank([''])).toEqual(['']);
  });

  it('grows ingredient lines while typing and saves the right payload', async () => {
    const calls = mockApi({
      'GET categories': cats,
      'POST recipes': (_p, body) => ({ ...detail(), id: 7, name: body.name }),
      'GET recipes': [], 'GET recipes/7': detail(),
    });
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Massas' });
    await userEvent.type(screen.getByLabelText('Nome da receita'), 'Bolo de cenoura');
    await userEvent.selectOptions(screen.getByLabelText('Categoria'), 'massas');
    await userEvent.type(screen.getByLabelText('Ingrediente 1'), '2 ovos{Enter}');
    expect(screen.getByLabelText('Ingrediente 2')).toHaveFocus();
    await userEvent.type(screen.getByLabelText('Ingrediente 2'), '1 xícara de leite');
    await userEvent.type(screen.getByLabelText('Passo 1'), 'Misture tudo.{Enter}');
    expect(screen.getByLabelText('Passo 2')).toHaveFocus();
    await userEvent.click(screen.getByLabelText(/Tabela nutricional/));
    await userEvent.type(screen.getByLabelText('Calorias'), '260');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));

    expect(await screen.findByText('página da receita')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.path === 'recipes');
    expect(post.body).toMatchObject({
      name: 'Bolo de cenoura', category: 'massas', difficulty: 'Fácil',
      sections: [{ title: '', items: ['2 ovos', '1 xícara de leite'] }],
      steps: [{ title: '', items: ['Misture tudo.'] }],
      nutrition: { serving: '', values: { kcal: '260' } },
    });
  });

  it('links an ingredient to another recipe', async () => {
    const calls = mockApi({
      'GET categories': cats, 'GET recipes': [{ id: 20, name: 'Massa de pizza' }],
      'POST recipes': { ...detail(), id: 7 }, 'GET recipes/7': detail(),
    });
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Massas' });
    await userEvent.type(screen.getByLabelText('Nome da receita'), 'Pizza Paulista');
    await userEvent.type(screen.getByLabelText('Ingrediente 1'), '1 massa de pizza');
    await userEvent.click(screen.getByRole('button', { name: 'Ligar o ingrediente 1 a uma receita' }));
    await userEvent.selectOptions(screen.getByLabelText('Receita ligada ao ingrediente 1'), '20');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));

    await screen.findByText('página da receita');
    const post = calls.find((c) => c.method === 'POST' && c.path === 'recipes');
    expect(post.body.sections).toEqual([{ title: '', items: [{ line: '1 massa de pizza', rid: 20 }] }]);
  });

  it('splits the method into named parts', async () => {
    const calls = mockApi({
      'GET categories': cats, 'POST recipes': { ...detail(), id: 7 }, 'GET recipes': [], 'GET recipes/7': detail(),
    });
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Massas' });
    await userEvent.type(screen.getByLabelText('Nome da receita'), 'Coxinha');
    await userEvent.type(screen.getByLabelText('Nome da parte 1 do preparo'), 'Recheio');
    await userEvent.type(screen.getByLabelText('Passo 1'), 'Refogue.');
    await userEvent.click(screen.getAllByRole('button', { name: '+ Nova parte' })[1]);
    await userEvent.type(screen.getByLabelText('Nome da parte 2 do preparo'), 'Massa');
    await userEvent.type(screen.getAllByLabelText('Passo 1')[1], 'Ferva.');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));

    await screen.findByText('página da receita');
    const post = calls.find((c) => c.method === 'POST' && c.path === 'recipes');
    expect(post.body.steps).toEqual([
      { title: 'Recheio', items: ['Refogue.'] }, { title: 'Massa', items: ['Ferva.'] },
    ]);
  });

  it('requires a name', async () => {
    const calls = mockApi({ 'GET categories': cats });
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Dê um nome');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('uploads the whole photo together with the crop chosen in the dialog', async () => {
    const calls = mockApi({
      'GET categories': cats, 'POST recipes': { ...detail(), id: 7 },
      'POST recipes/7/image': { img: '/uploads/x.webp' }, 'GET recipes': [], 'GET recipes/7': detail(),
    });
    URL.createObjectURL = () => 'blob:preview';
    URL.revokeObjectURL = () => {};
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Doces' });
    await userEvent.type(screen.getByLabelText('Nome da receita'), 'Pudim');
    const picked = new File(['whole photo'], 'p.png', { type: 'image/png' });
    fireEvent.change(document.getElementById('foto'), { target: { files: [picked] } });
    // nothing is uploaded until the user adjusts and confirms the crop
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar a foto' });
    expect(calls.some((c) => c.path === 'recipes/7/image')).toBe(false);
    const ok = within(dialog).getByRole('button', { name: 'Usar este recorte' });
    await waitFor(() => expect(ok).toBeEnabled());
    await userEvent.click(ok);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Ajustar recorte da foto' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await screen.findByText('página da receita');
    const upload = calls.find((c) => c.path === 'recipes/7/image');
    expect(upload.body.get('image')).toBe(picked); // the picture itself, not a cut-out
    const sent = JSON.parse(upload.body.get('crop'));
    expect(Object.keys(sent).sort()).toEqual(['w', 'x', 'y']);
    expect(sent.w).toBeCloseTo(0.82, 2); // starts a little inside the picture
  });

  it('the crop can be adjusted again before saving', async () => {
    const calls = mockApi({
      'GET categories': cats, 'POST recipes': { ...detail(), id: 7 }, 'POST recipes/7/image': {},
      'GET recipes': [], 'GET recipes/7': detail(),
    });
    URL.createObjectURL = () => 'blob:preview';
    URL.revokeObjectURL = () => {};
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Doces' });
    await userEvent.type(screen.getByLabelText('Nome da receita'), 'Pudim');
    fireEvent.change(document.getElementById('foto'), { target: { files: [new File(['x'], 'p.png', { type: 'image/png' })] } });
    await userEvent.click(await screen.findByRole('button', { name: 'Usar este recorte' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustar recorte da foto' }));
    const stage = await screen.findByRole('group');
    for (let i = 0; i < 5; i += 1) fireEvent.keyDown(stage, { key: '-' }); // smaller box
    await userEvent.click(screen.getByRole('button', { name: 'Usar este recorte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await screen.findByText('página da receita');
    expect(JSON.parse(calls.find((c) => c.path === 'recipes/7/image').body.get('crop')).w).toBeLessThan(0.8);
  });

  it('cancelling the crop dialog keeps the form without a photo', async () => {
    mockApi({ 'GET categories': cats });
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Doces' });
    fireEvent.change(document.getElementById('foto'), { target: { files: [new File(['x'], 'p.png', { type: 'image/png' })] } });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ajustar recorte da foto' })).toBeNull();
  });

  it('re-adjusts the crop of a saved photo without uploading it again', async () => {
    const saved = detail({ img: '/uploads/a.webp', imgOriginal: '/uploads/a-o.webp', crop: { x: 0.1, y: 0, w: 0.5 } });
    const calls = mockApi({
      'GET categories': cats, 'GET recipes/1': saved, 'PUT recipes/1': saved,
      'PUT recipes/1/image/crop': {}, 'GET recipes': [],
    });
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    await userEvent.click(await screen.findByRole('button', { name: 'Ajustar recorte da foto' }));
    const stage = await screen.findByRole('group');
    fireEvent.keyDown(stage, { key: '-' });
    fireEvent.keyDown(stage, { key: '-' });
    await userEvent.click(screen.getByRole('button', { name: 'Usar este recorte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await screen.findByText('página da receita');
    const put = calls.find((c) => c.method === 'PUT' && c.path === 'recipes/1/image/crop');
    expect(put.body.w).toBeCloseTo(0.5 * 0.93 * 0.93, 2);
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/image'))).toBe(false); // no re-upload
  });

  it('a saved photo whose crop was not touched sends nothing for the photo', async () => {
    const saved = detail({ img: '/uploads/a.webp', imgOriginal: '/uploads/a-o.webp', crop: { x: 0, y: 0, w: 1 } });
    const calls = mockApi({ 'GET categories': cats, 'GET recipes/1': saved, 'PUT recipes/1': saved, 'GET recipes': [] });
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    await screen.findByRole('button', { name: 'Ajustar recorte da foto' });
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await screen.findByText('página da receita');
    expect(calls.some((c) => c.path.includes('/image'))).toBe(false);
  });

  it('the photo has hover actions: replace it (upload), adjust the crop (pencil) and delete it (trash)', async () => {
    const saved = detail({ img: '/uploads/a.webp', imgOriginal: '/uploads/a-o.webp', crop: { x: 0, y: 0, w: 1 } });
    mockApi({ 'GET categories': cats, 'GET recipes/1': saved });
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    const area = (await screen.findByRole('button', { name: 'Ajustar recorte da foto' })).closest('.drop-actions');
    expect(within(area).getByLabelText('Trocar foto')).toHaveAttribute('for', 'foto');
    expect(within(area).getByRole('button', { name: 'Ajustar recorte da foto' })).toBeInTheDocument();
    expect(within(area).getByRole('button', { name: 'Apagar foto' })).toBeInTheDocument();
    expect(screen.queryByText('Adicionar foto')).toBeNull(); // the big add-photo prompt is only for empty recipes
  });

  it('an older photo without a stored original can still be adjusted and sends the new crop', async () => {
    const saved = detail({ img: '/uploads/old.webp', imgOriginal: null, crop: null });
    const calls = mockApi({
      'GET categories': cats, 'GET recipes/1': saved, 'PUT recipes/1': saved, 'PUT recipes/1/image/crop': {}, 'GET recipes': [],
    });
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    expect(await screen.findByAltText('Foto atual')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Ajustar recorte da foto' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Usar este recorte' }));
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await screen.findByText('página da receita');
    const put = calls.find((c) => c.method === 'PUT' && c.path === 'recipes/1/image/crop');
    expect(Object.keys(put.body).sort()).toEqual(['w', 'x', 'y']);
    expect(calls.some((c) => c.method === 'POST' && c.path.endsWith('/image'))).toBe(false);
  });

  it('deletes the saved photo after confirming', async () => {
    const saved = detail({ img: '/uploads/a.webp', imgOriginal: '/uploads/a-o.webp', crop: { x: 0, y: 0, w: 1 } });
    const calls = mockApi({ 'GET categories': cats, 'GET recipes/1': saved, 'DELETE recipes/1/image': null, 'GET recipes': [] });
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar foto' }));
    await answer('Apagar');
    expect(await screen.findByText('Adicionar foto')).toBeInTheDocument(); // back to the empty prompt
    expect(calls.some((c) => c.method === 'DELETE' && c.path === 'recipes/1/image')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Ajustar recorte da foto' })).toBeNull();
  });

  it('keeps the photo when the delete confirmation is declined', async () => {
    const saved = detail({ img: '/uploads/a.webp', imgOriginal: '/uploads/a-o.webp', crop: { x: 0, y: 0, w: 1 } });
    const calls = mockApi({ 'GET categories': cats, 'GET recipes/1': saved });
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    await userEvent.click(await screen.findByRole('button', { name: 'Apagar foto' }));
    await answer('Cancelar');
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(screen.queryByText('Adicionar foto')).toBeNull();
  });

  it('a new picture that is not saved yet is simply discarded, without calling the server', async () => {
    const calls = mockApi({ 'GET categories': cats, 'GET recipes/1': detail({ img: '/uploads/a.webp', imgOriginal: '/uploads/a-o.webp', crop: { x: 0, y: 0, w: 0.5 } }) });
    URL.createObjectURL = () => 'blob:preview';
    URL.revokeObjectURL = () => {};
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    await screen.findByRole('button', { name: 'Apagar foto' });
    fireEvent.change(document.getElementById('foto'), { target: { files: [new File(['x'], 'n.png', { type: 'image/png' })] } });
    await userEvent.click(await screen.findByRole('button', { name: 'Usar este recorte' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Descartar a foto nova' }));
    expect(screen.getByRole('button', { name: 'Apagar foto' })).toBeInTheDocument(); // the saved photo is back
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('edits an existing recipe using lossless ingredient text', async () => {
    const calls = mockApi({
      'GET categories': cats, 'GET recipes/1': detail(),
      'PUT recipes/1': detail(), 'GET recipes': [],
    });
    renderApp(<RecipeForm />, { path: '/receitas/1/editar', route: '/receitas/:id/editar' });
    expect(await screen.findByDisplayValue('1 ½ xícara de açúcar')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await screen.findByText('página da receita');
    const put = calls.find((c) => c.method === 'PUT');
    expect(put.body.sections[0].items).toEqual(['3 ovos', '1 ½ xícara de açúcar']);
    expect(put.body.serves).toBe('10 fatias');
  });
});
