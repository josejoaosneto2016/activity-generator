# Activity Generator

Aplicação web que cria atividades escolares com questões geradas por IA. O site é HTML, CSS e JavaScript; a função em `api/` chama o OpenRouter no servidor para manter a chave secreta fora do navegador.

## Como as partes conversam

```text
Navegador (HTML/CSS/JS) → /api/generate (Vercel) → OpenRouter → modelo de IA
```

Na primeira abertura, o site apresenta o gerador e permite comparar os planos. A assinatura começa pelo WhatsApp. Em **Entrar como assinante**, informe o nome de usuário e o e-mail e entre com um código ou com a senha da conta. O Supabase Auth autentica o assinante e o servidor confere o plano e a validade. Para abrir a Área Restrita, acrescente `?area=proprietario` ao endereço e informe e-mail, senha e o código de seis dígitos do aplicativo autenticador.

## Cadastrar assinantes

Depois de confirmar o pagamento, entre na **Área Restrita** e use **Cadastrar assinante**. Preencha o e-mail, o nome de usuário e o plano. Informe a data real do pagamento ou deixe o campo em branco para usar a data de hoje. Clique em **Salvar** para liberar o plano. Em **Entrar como assinante**, a pessoa informa o nome de usuário e o e-mail e escolhe **Enviar código**. Quem já tem senha pode continuar usando-a.

Para enviar códigos a assinantes, configure o SMTP do projeto e, no modelo de autenticação **Magic Link** do Supabase, inclua `{{ .Token }}` no corpo do e-mail. Veja o [guia de login por código do Supabase](https://supabase.com/docs/guides/auth/auth-email-passwordless#with-otp).

O acesso termina no início do dia do aniversário da assinatura, no horário de São Paulo. Por exemplo, um pagamento em 3 de setembro de 2026 libera o acesso até o início de 3 de setembro de 2027. Após o vencimento, o cartão sai da lista de assinantes ativos e o login é bloqueado. **Excluir** encerra o acesso imediatamente.

Configure `SUPABASE_SECRET_KEY` nas variáveis do servidor. Use a chave secreta `sb_secret_...` do mesmo projeto Supabase. Depois de configurar a tabela de assinantes, aplique `supabase/subscriber-management.sql` para habilitar o painel e `supabase/security.sql` para habilitar os limites de geração e de login e as sessões administrativas.

Para cadastrar manualmente ou gerenciar uma conta existente no Supabase:

1. Configure `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` no servidor e aplique `supabase/subscribers.sql` uma única vez se a tabela ainda não existir no projeto Supabase.
2. Após confirmar o pagamento, crie ou localize a conta em **Authentication → Users**.
3. Em **Table Editor → activity_generator_subscribers**, registre o ID daquela conta em `user_id`, o nome em `display_name`, um `username` único em minúsculas, o `plan` (`standard` ou `plus`) e o fim da vigência em `active_until`.
4. Oriente o assinante a entrar com o nome de usuário registrado, o e-mail de login e a senha da conta. Para renovar ou trocar de plano, atualize o registro existente.

Os assinantes podem entrar em outros dispositivos com as mesmas credenciais. O histórico fica no navegador. O contador anual é compartilhado entre aparelhos e começa a registrar gerações quando a atualização entra no ar. Os contadores antigos de cada navegador serão substituídos porque o servidor não consegue validá-los. Planos ativados apenas no navegador precisam de cadastro no Supabase.

## Rodar no seu computador

1. Use Node.js 22.9 ou superior.
2. Abra um terminal nesta pasta.
3. Se `.env.local` ainda não existir, copie `.env.example` para `.env.local`.
4. Peça a um adulto responsável para colocar a chave do OpenRouter em `OPENROUTER_API_KEY` dentro de `.env.local`. Não envie essa chave para ninguém e não a coloque em `js/app.js`.
5. Rode `npm run dev` e abra `http://127.0.0.1:3000/`. Mantenha o servidor rodando enquanto usa a Área Restrita.

Sem a chave, a página abre, mas a geração com IA não funciona. Não publique `.env.local` nem tire a regra de `.env.*` do `.gitignore`.

## Publicar com GitHub e Vercel

1. Um adulto cria um repositório no GitHub e envia este projeto para ele.
2. Na Vercel, escolha **Add New → Project**, conecte o repositório e importe o projeto. Não é preciso escolher um framework.
3. Configure as variáveis de ambiente indicadas em `.env.example` e aplique os arquivos SQL mencionados na seção de assinantes antes de publicar.
4. Gere uma chave para o aplicativo autenticador em um terminal privado:

   ```sh
   node -e "console.log(Array.from(require('node:crypto').randomBytes(32), byte => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[byte & 31]).join(''))"
   ```

   Adicione a chave à variável secreta `RESTRICTED_TOTP_SECRET` na Vercel. No aplicativo autenticador, cadastre a mesma chave manualmente como TOTP de seis dígitos, SHA-1 e intervalo de 30 segundos. Mantenha uma cópia segura para recuperação. A Área Restrita fica indisponível até a chave ser configurada.
5. Publique e confira o login do assinante, a geração de uma atividade e a entrada e saída da Área Restrita.

## Configuração da IA

- `OPENROUTER_API_KEY`: segredo criado na conta OpenRouter do seu pai.
- Configure um teto de gasto para essa chave na conta do OpenRouter para limitar o custo do projeto.
- `OPENROUTER_MODEL`: identificador do modelo no OpenRouter. O padrão é `openai/gpt-6-luna`; pode ser trocado pela variável de ambiente.
- A função valida os campos, limita o assunto a 2.000 caracteres, pede uma resposta estruturada e confere o formato antes de devolver as questões.
- A solicitação não pede nome, endereço ou outros dados pessoais. Mesmo assim, não digite informações pessoais no assunto.
- No formulário, escolha português, inglês ou espanhol para definir o idioma dos enunciados, alternativas e respostas gerados.
- Questões criadas por IA podem conter erros. Uma pessoa deve revisar o gabarito antes de usar ou distribuir a atividade.

## Próximos passos para crescer

1. Confira os alertas de uso e de custo no OpenRouter, as regras do Firewall na Vercel e a proteção contra senhas vazadas nas configurações do Supabase.
2. Se quiser salvar atividades, criar login com Supabase Auth e uma tabela no Supabase com regras RLS. A função do servidor deve verificar a identidade antes de salvar ou ler dados. Nunca coloque uma chave `service_role` no navegador.
3. Antes de abrir para uso de crianças, peça a um adulto para revisar as orientações atuais da OpenAI para serviços usados por menores e adicionar aviso adequado à idade, filtros de conteúdo e um jeito de reportar problemas.
4. Melhorar a revisão de conteúdo e oferecer uma forma de reportar perguntas incorretas.

## Arquivos

- `index.html`: conteúdo da página.
- `css/styles.css`: aparência e impressão.
- `js/app.js`: formulário, chamada da API, cópia e interface.
- `api/generate.js`: validação e chamada segura ao OpenRouter.
- `.env.example`: nomes das configurações necessárias, sem segredos.
