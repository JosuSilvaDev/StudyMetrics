
## Execução

Instale as dependências com `pip install -r requirements.txt`. O pacote `tzdata` fornece os dados do fuso America/Sao_Paulo em sistemas sem a base IANA, incluindo Windows.

## Conta original e segurança

Antes de disponibilizar o cadastro, crie a conta que receberá os dados antigos. No PowerShell, a partir da pasta do projeto, execute:

```powershell
cd back_end
..\.venv\Scripts\python.exe -m flask --app app criar-conta-original --nome "Seu Nome Completo" --email "seu@email.com"
```

Substitua o nome e o e-mail pelos seus. Informe e confirme uma senha de 8 a 128 caracteres quando solicitada; ela não é exibida. A criação da conta e a associação dos dados antigos ocorrem na mesma transação. Depois, entre com esse e-mail e senha; o cadastro de outras contas estará disponível em `/cadastro`. O comando não substitui uma associação existente. Se já houver uma conta criada que deva receber os dados antigos, use `python -m flask --app app vincular-dados-originais --email "seu@email.com"` e confirme a operação.

Na primeira inicialização com o novo esquema, o aplicativo cria e verifica um backup SQLite em `back_end/database/backups/` antes da migração. Guarde uma cópia do banco e dos backups em local privado e fora do controle de versão. Os registros antigos permanecem sem dono até a associação; cada conta acessa seus próprios dados. Dados anteriores armazenados apenas no navegador são associados à conta original quando ela abre as páginas correspondentes no mesmo navegador e perfil.

A chave de sessão fica em `back_end/instance/session.key` (ou em `STUDYMETRICS_SECRET_KEY`). Senhas são armazenadas como hash e alterações exigem token CSRF. Em implantação HTTPS, configure `STUDYMETRICS_HTTPS=1` para marcar o cookie de sessão como seguro. Em produção, configure também `STUDYMETRICS_ENV=production` e uma chave de sessão privada com pelo menos 32 caracteres; os cookies exigem HTTPS. O arquivo `.env.example` documenta as variáveis, que devem ser configuradas no ambiente, pois ele não é carregado automaticamente.

Para executar localmente, entre em `back_end` e rode `python app.py`.

Em **Meu perfil → Segurança da conta**, é possível alterar a senha e confirmar o e-mail de login. Para enviar o link de confirmação, defina `STUDYMETRICS_PUBLIC_URL`, `STUDYMETRICS_SMTP_HOST`, `STUDYMETRICS_SMTP_PORT` e `STUDYMETRICS_SMTP_FROM` no ambiente do servidor. O SMTP deve aceitar STARTTLS. Se exigir autenticação, defina também `STUDYMETRICS_SMTP_USER` e `STUDYMETRICS_SMTP_PASSWORD`. Reinicie o aplicativo após configurar.

## Painel administrativo

Para conceder permissão a uma conta existente, execute localmente a partir da raiz do projeto:

```powershell
cd back_end
..\.venv\Scripts\python.exe -m flask --app app conceder-administrador --email "seu@email.com"
..\.venv\Scripts\python.exe -m flask --app app run --port 5001
```

Confirme a concessão quando solicitada e entre novamente na conta. Abra `http://127.0.0.1:5001/admin` ou use **Painel administrativo** no menu lateral. A concessão local gera um backup e registra a ação. A área lista metadados das contas. Arquivar uma conta desativa o acesso e preserva os registros de estudo. O teste SMTP está disponível somente quando configurado e envia para o e-mail de login do administrador.

Com SMTP configurado, **Usuários → Detalhes da conta** permite enviar um link de redefinição para usuários ativos com e-mail confirmado. O link dura 30 minutos e pode ser usado uma vez. A alteração invalida as sessões anteriores. A tela de recuperação orienta o usuário a pedir o link à administração.

Na primeira inicialização, a migração registra `administracao_v1` e importa os catálogos padrão de questões e concursos dos arquivos JSON do projeto para tabelas compartilhadas no SQLite. O aplicativo cria um backup verificado em `back_end/database/backups/` antes da alteração. Os arquivos JSON continuam como fonte inicial para novas instalações. Nas instalações existentes, gerencie o catálogo pelas páginas **Questões**, **Matérias** e **Concursos**.

A migração `recuperacao_senha_v1` também roda na inicialização, após o backup. Ela acrescenta somente a tabela de recuperação.

## Catálogo de concursos

Cadastre o órgão, o cargo e o edital em **Concursos** e associe matérias e assuntos do catálogo compartilhado. Preserve as referências do edital e registre retificações quando necessário.

A importação não altera o esquema do banco: ela acrescenta os assuntos selecionados à tabela `materias`, em uma única transação. Para cada matéria, os assuntos que já existem são mantidos; nomes são comparados sem diferença de maiúsculas, acentos ou espaços extras. No resultado, uma matéria é contada como adicionada se pelo menos um assunto foi incluído e como já existente quando todos os seus assuntos já estavam no plano.
