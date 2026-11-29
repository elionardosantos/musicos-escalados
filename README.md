# Musicos Escalados · React + Supabase

O aplicativo **Músicos Escalados** foi criado para facilitar o gerenciamento das escalas dos músicos, evitando sobrecargas e gerenciando indisponibilidades para simplificar o trabalho dos líderes.

## Executar

Requisitos: Node.js 22.12+ (ou 24+) e um projeto Supabase.

```powershell
cd react-supabase
npm install
Copy-Item .env.example .env
```

Preencha `.env` com a **Project URL** e a **publishable key** (ou chave legada `anon`) do painel do Supabase. **Nunca coloque `service_role` ou secret keys no frontend.**

1. Para uma instalação inicial, execute **uma vez** [`001_initial.sql`](supabase/migrations/001_initial.sql) no SQL Editor do Supabase. Esse arquivo reúne a estrutura e o gerenciamento de usuários em uma única transação. Alternativamente, use Supabase CLI em um projeto vinculado. **Não reexecute em um banco já migrado**; se já aplicou as antigas migrations 001 e 002, nenhuma alteração no banco é necessária.
2. Em **Authentication → URL Configuration**, configure a Site URL e as Redirect URLs: `http://localhost:5173` no desenvolvimento e a URL HTTPS da aplicação em produção.
3. Habilite o provedor de e-mail/senha e **desabilite novos cadastros** em Authentication. As contas são provisionadas por super usuários, sem confirmação por e-mail. A migration também bloqueia cadastros públicos no banco. Não há cadastro público nem recuperação de senha na aplicação.
4. Inicie a aplicação:

```powershell
npm run dev
```

### Primeiro super usuário

Abra [`supabase/bootstrap_admin.sql`](supabase/bootstrap_admin.sql), substitua `admin@example.com` pelo **e-mail real** do primeiro super usuário e execute no SQL Editor, depois da migration.

O script cria o perfil **Admin**, com o e-mail informado e senha inicial **`admin`**, diretamente no banco. O login usa **e-mail e senha**, não o nome “Admin”. O script não cria outra conta nem redefine senhas quando já existe um super usuário.

Acesse a aplicação e, em **Organizações e acessos**, edite sua conta para substituir imediatamente a senha inicial por uma senha forte. Essa senha curta é uma exceção apenas para o bootstrap; novas senhas exigem pelo menos 8 caracteres (máximo de 72 bytes).

No mesmo painel, crie, edite ou exclua administradores e outros super usuários, incluindo nome, **e-mail obrigatório**, senha e papel. Ao editar, deixe a senha vazia para preservá-la. Vincule administradores às organizações desejadas; novas contas não recebem vínculos automaticamente. Super usuários têm acesso global. As contas e senhas existentes são preservadas pela migration.

## Permissões

| Ação | Administrador | Super usuário |
|---|---|---|
| Gerenciar músicos, funções, eventos, escalas e indisponibilidades | Somente organizações vinculadas | Todas |
| Relatórios, WhatsApp, backup/importação | Somente organizações vinculadas | Todas |
| Criar, renomear e excluir organizações | Não | Sim |
| Criar, editar e excluir administradores e super usuários | Não | Sim, exceto excluir a própria conta |
| Vincular usuários e alterar papéis | Não | Sim |

RLS e funções SQL verificam permissões no servidor. Alterar a interface ou enviar requisições diretas não concede acesso a outra organização. O banco impede excluir a própria conta ou rebaixar o último super usuário. Não use o SQL Editor para rebaixar/excluir o último super usuário sem substituí-lo antes. Redefinir uma senha revoga as sessões anteriores; tokens JWT já emitidos permanecem válidos até sua expiração. Excluir uma conta remove seu perfil e vínculos, impedindo o acesso aos dados mesmo com um token anterior.

## Dados e persistência

- `profiles`: nome, e-mail obrigatório e papel global. Identidade, sessão e hash de senha são gerenciados pelo **Supabase Auth**. O e-mail de login é mantido sincronizado com o perfil.
- `organizations`: organizações independentes.
- `organization_members`: relação muitos-para-muitos entre administradores e organizações.
- `organization_data`: documento JSONB exclusivo de cada organização, contendo funções musicais (`roles`), músicos (`people`), eventos e atribuições (`events`), indisponibilidades (`blocks`). Funções musicais não são os papéis de acesso.

O formato JSONB mantém compatibilidade com os backups do HTML e permite salvar grupos e escalas atomicamente. Todos os cadastros ficam no Supabase; **localStorage não é usado como banco de dados da aplicação**. O Supabase Auth pode armazenar a sessão localmente. Filtros e abas são estado temporário da interface.

Cada alteração aguarda a confirmação do banco antes de atualizar os dados locais. A RPC `save_organization_data` usa uma revisão otimista: se outro administrador salvou primeiro, a alteração é rejeitada; recarregue e repita. O app não funciona offline e não possui sincronização em tempo real: use **Recarregar dados** para buscar alterações feitas em outra sessão. Escritas são documentos completos (limite de 10 MB por organização); para volumes muito grandes, considere normalizar os cadastros em tabelas específicas.

Ocorrências recorrentes ainda sem atribuições são derivadas das regras ao abrir um período. Ao editar uma escala ou gerar equipes, as instâncias envolvidas e suas atribuições são persistidas no Supabase. Ao editar um evento, instâncias geradas futuras são recriadas; instâncias passadas já materializadas são preservadas. Exclusão de evento principal remove filhos e ocorrências. Importação e exclusão de organização exigem confirmação.

## Recursos

- Login por e-mail e senha; cadastro, edição e exclusão de contas somente por super usuários, sem recuperação pública de senha.
- Músicos com múltiplas funções e habilitação para direção musical.
- Eventos individuais, grupos com filhos e equipe compartilhada por ciclo.
- Recorrências diária, semanal, quinzenal, mensal, dias da semana e intervalo em dias.
- Indisponibilidades por período, inclusive recorrentes.
- Geração automática por matching de funções, com prioridade para diretor, cobertura e distribuição de participações; respeita indisponibilidades e conflitos dos eventos cadastrados/materializados.
- Edição manual com alertas de pendências, conflitos e funções incompatíveis.
- Relatório mensal por músico, contando somente eventos encerrados com atribuições persistidas.
- Impressão/PDF pelo navegador, texto e link para WhatsApp.
- Exportação e importação de JSON, incluindo o formato legado. Não importa usuários nem permissões.

### Migrar dados do HTML

1. Abra o HTML antigo no mesmo navegador em que os dados foram cadastrados.
2. Exporte o JSON na aba **Backup**.
3. Na aplicação React, selecione a organização de destino e importe o arquivo em **Backup**.
4. Confira os cadastros e as escalas. Repita com arquivos distintos para outras organizações.

O importador não acessa automaticamente o armazenamento do HTML e nunca mistura organizações. Faça uma exportação antes de substituir dados existentes.

## Verificação e deploy

```powershell
npm test
npm run build
npm run preview
```

Os testes cobrem recorrências, matching, grupos, conflitos, relatórios e backup. A suíte de segurança executa as migrations em PostgreSQL embarcado (PGlite), simulando o contexto de autenticação do Supabase para verificar RLS, acesso anônimo, tentativas de elevação de papel, vínculos múltiplos, revogação, concorrência, bootstrap, e-mail obrigatório, senhas com bcrypt e gerenciamento de contas. Isso não substitui a validação de login no seu projeto Supabase real.

Publique a pasta `dist` em um host estático (Vercel, Netlify, Cloudflare Pages etc.). Configure as duas variáveis `VITE_SUPABASE_*` **antes do build** e ajuste as URLs de autenticação no Supabase. Use HTTPS e políticas de backup do banco em produção.

Não há credenciais Supabase incluídas. Sem configurar `.env` e executar a migration no seu projeto, o login e a persistência remota não estarão disponíveis.
