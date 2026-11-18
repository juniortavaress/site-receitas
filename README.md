# Minhas Receitas

Site de receitas pessoal: **Flask + SQLite** no back, **React (JSX) + Vite** no front, seguindo o design "Lousa e Papel".
Um único container serve a API e o front.

## Rodar local

Dê dois cliques em `start-local.bat` (precisa de Python instalado). Ele prepara o ambiente, sobe o site e abre `http://localhost:5000`. Clique em "Entrar" no topo (abre um modal) e use a senha `admin` (ou defina `ADMIN_PASSWORD` antes).

- Os dados locais ficam em `backend/data/` (fora do Git). Para recomeçar do zero, apague essa pasta.
- A pasta `local/` (fora do Git) tem os dados de exemplo do design; o script os carrega no banco local. Eles não vão para produção.
- Para mexer no front com recarga automática: `cd frontend && npm install && npm run dev` (porta 5173, com o back rodando).

## Testes

```bash
cd backend  && python -m pytest          # testes (API, auth, upload, parser de ingredientes)
cd frontend && npm test                  # 32 testes (páginas e fluxos)
```

## Deploy

```bash
docker build -t receitas .
docker run -p 8000:8000 -v receitas-data:/data -e ADMIN_PASSWORD=sua-senha receitas
```

| Variável | Obrigatória | Função |
|---|---|---|
| `ADMIN_PASSWORD` | **sim** | Senha para criar/editar. Sem ela, toda escrita responde 503. |
| `DATA_DIR` | não (`/data` no Docker) | Onde ficam o SQLite e as fotos. **Precisa ser um volume persistente.** |
| `SECRET_KEY` | não | Assina o cookie de sessão; se vazio é derivada de `ADMIN_PASSWORD`. |
| `TRUST_PROXY` | não (`1` no Docker) | Confia nos headers do proxy (HTTPS, IP real). |
| `PORT` | não (`8000`) | Porta do gunicorn. |

## Como funciona

- **Leitura pública, escrita só com senha.** Visitantes veem tudo, mas favoritar, lista de compras e edição exigem login (botão "Entrar", em qualquer página). Cookie HttpOnly, SameSite=Lax, validade de 30 dias.
- **Endpoints enxutos:**
  `GET /api/recipes?q=` (lista leve) · `GET|PUT|DELETE /api/recipes/:id` · `POST /api/recipes` · `PUT /api/recipes/:id/favorite` · `POST|DELETE /api/recipes/:id/image` ·
  `GET|POST /api/categories` · `GET /api/shopping` · `PUT|DELETE /api/shopping/recipes/:id` · `POST /api/shopping/items` · `PATCH|DELETE /api/shopping/items/:id` · `/api/login|logout|me`
- **Velocidade:** gzip, ETag + `304` nas leituras, fotos convertidas para WebP (1200px e miniatura de 480px) com cache `immutable`, SQLite em WAL, filtro de categoria/favoritas feito no cliente sobre a lista já carregada, bundle de ~61 kB gzip com rotas pesadas em lazy-load.
- **Ingredientes** são digitados como texto livre ("1 1/2 xícara de leite"). O back separa quantidade e texto, o que permite escalar as porções e montar a lista de compras.
