
## Catálogo de concursos

O catálogo fica em `back_end/dados/concursos.json`. Para cadastrar outro concurso, acrescente um órgão à lista `orgaos` ou um edital à lista `editais` de um órgão existente. Cada edital tem identificador, ano, número, URL oficial, texto de referência e uma lista de cargos; cada cargo tem um identificador próprio e uma lista de matérias com identificadores, nomes e assuntos oficiais. Os identificadores devem ser únicos dentro do respectivo órgão, edital ou cargo e permanecer estáveis. Consulte o exemplo do INSS e registre as fontes e retificações usadas.

A importação não altera o esquema do banco: ela acrescenta os assuntos selecionados à tabela `materias`, em uma única transação. Para cada matéria, os assuntos que já existem são mantidos; nomes são comparados sem diferença de maiúsculas, acentos ou espaços extras. No resultado, uma matéria é contada como adicionada se pelo menos um assunto foi incluído e como já existente quando todos os seus assuntos já estavam no plano.
