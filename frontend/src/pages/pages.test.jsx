import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { detail, mockApi, renderApp, summary } from '../test/helpers';
vi.mock('../lib/crop', async (importOriginal) => ({
  ...(await importOriginal()),
  loadImage: vi.fn(async () => ({ naturalWidth: 2000, naturalHeight: 1500, src: 'blob:photo' })),
  cropToBlob: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' })),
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
    expect(screen.getByRole('heading', { name: 'Minhas receitas' })).toBeInTheDocument();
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

describe('Edit and delete', () => {
  it('deletes a recipe from its card after confirming', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    let items = [...list];
    const calls = mockApi({
      'GET recipes': () => items, 'GET categories': cats,
      'DELETE recipes/1': () => { items = items.filter((r) => r.id !== 1); return null; },
    });
    renderApp(<Home />);
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Bolo' }));
    await waitFor(() => expect(screen.queryByText('Bolo', { selector: '.card-title' })).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE' && c.path === 'recipes/1')).toBe(true);
  });

  it('does nothing when the confirmation is declined', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const calls = mockApi({ 'GET recipes': list, 'GET categories': cats });
    renderApp(<Home />);
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Bolo' }));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('links the card to the editor and offers edit/delete on the recipe page', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockApi({ 'GET recipes': list, 'GET categories': cats, 'GET recipes/1': detail(), 'DELETE recipes/1': null });
    renderApp(<Home />);
    expect(await screen.findByRole('link', { name: 'Editar Bolo' })).toHaveAttribute('href', '/receitas/1/editar');
    renderApp(<Recipe />, { path: '/receitas/1', route: '/receitas/:id' });
    await screen.findByText('Ingredientes');
    expect(screen.getByRole('link', { name: 'Editar' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Excluir' }));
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
    await userEvent.type(screen.getByLabelText('Passo 1'), 'Misture tudo.');
    await userEvent.click(screen.getByLabelText(/Tabela nutricional/));
    await userEvent.type(screen.getByLabelText('Calorias'), '260');
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));

    expect(await screen.findByText('página da receita')).toBeInTheDocument();
    const post = calls.find((c) => c.method === 'POST' && c.path === 'recipes');
    expect(post.body).toMatchObject({
      name: 'Bolo de cenoura', category: 'massas', difficulty: 'Fácil',
      sections: [{ title: '', items: ['2 ovos', '1 xícara de leite'] }],
      steps: ['Misture tudo.', ''],
      nutrition: { serving: '', values: { kcal: '260' } },
    });
  });

  it('requires a name', async () => {
    const calls = mockApi({ 'GET categories': cats });
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar receita' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Dê um nome');
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('opens the crop dialog for a chosen photo and uploads the cropped result after saving', async () => {
    const calls = mockApi({
      'GET categories': cats, 'POST recipes': { ...detail(), id: 7 },
      'POST recipes/7/image': { img: '/uploads/x.webp' }, 'GET recipes': [], 'GET recipes/7': detail(),
    });
    URL.createObjectURL = () => 'blob:preview';
    URL.revokeObjectURL = () => {};
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Doces' });
    await userEvent.type(screen.getByLabelText('Nome da receita'), 'Pudim');
    fireEvent.change(document.getElementById('foto'), {
      target: { files: [new File(['x'], 'p.png', { type: 'image/png' })] },
    });
    // nothing is uploaded until the user adjusts and confirms the crop
    const dialog = await screen.findByRole('dialog', { name: 'Ajustar a foto' });
    expect(calls.some((c) => c.path === 'recipes/7/image')).toBe(false);
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Usar esta foto' })).toBeEnabled());
    await userEvent.click(within(dialog).getByRole('button', { name: 'Usar esta foto' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Ajustar recorte da foto' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Salvar receita' }));
    await screen.findByText('página da receita');
    const upload = calls.find((c) => c.path === 'recipes/7/image');
    expect(upload.body).toBeInstanceOf(FormData);
    expect(upload.body.get('image').name).toBe('foto.jpg');
    expect(upload.body.get('image').type).toBe('image/jpeg');
  });

  it('cancelling the crop dialog keeps the form without a photo', async () => {
    mockApi({ 'GET categories': cats });
    renderApp(<RecipeForm />, { path: '/receitas/nova', route: '/receitas/nova' });
    await screen.findByRole('option', { name: 'Doces' });
    fireEvent.change(document.getElementById('foto'), {
      target: { files: [new File(['x'], 'p.png', { type: 'image/png' })] },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ajustar recorte da foto' })).toBeNull();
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
