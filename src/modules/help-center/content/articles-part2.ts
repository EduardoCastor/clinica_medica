import { HelpArticle } from '../types';

export const HELP_ARTICLES_PART_2: HelpArticle[] = [
  // =========================================================================
  // 7. SERVIÇOS E PROCEDIMENTOS
  // =========================================================================
  {
    slug: 'gerenciar-servicos-e-especialidades',
    title: 'Como cadastrar especialidades, serviços e procedimentos',
    summary:
      'Organize o catálogo clínico definindo especialidades médicas, duração dos atendimentos, valores e profissionais habilitados.',
    categorySlug: 'servicos-e-procedimentos',
    subcategorySlug: 'catalogo-clinico',
    moduleName: 'Especialidades Médicas / Procedimentos e Serviços',
    status: 'published',
    audience: ['Administradores de clínica', 'Gestores de operação'],
    requiredPermissions: ['Especialidades Médicas e Procedimentos e Serviços (Incluir / Editar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['especialidades', 'serviços', 'procedimentos', 'duração', 'valor', 'vínculo profissional'],
    synonyms: ['cadastrar consulta', 'criar procedimento', 'tempo de consulta', 'preço da consulta', 'nova especialidade'],
    objective:
      'Padronizar os tipos de atendimento oferecidos pela clínica para que a agenda calcule durações e exiba corretamente os profissionais aptos.',
    steps: [
      {
        title: 'Cadastre primeiro as Especialidades Médicas',
        description:
          'Abra "Especialidades Médicas" no menu lateral e registre as áreas de atuação atendidas pela clínica (ex.: Clínica Geral, Cardiologia, Endocrinologia).',
      },
      {
        title: 'Acesse Procedimentos e Serviços',
        description:
          'Inclua cada tipo de atendimento (ex.: Primeira Consulta, Retorno, Avaliação) vinculando à especialidade correspondente.',
      },
      {
        title: 'Defina duração e valor',
        description:
          'Informe o tempo médio do atendimento (usado para calcular os intervalos livres na agenda) e o valor de referência quando aplicável.',
      },
      {
        title: 'Habilite os profissionais e filiais',
        description:
          'Confirme quais profissionais executam cada procedimento e em quais unidades ele está disponível. Se o procedimento estiver sem profissional vinculado, a agenda não conseguirá listar horários para ele.',
      },
    ],
    expectedResult:
      'Os procedimentos e especialidades ficam disponíveis no formulário de agendamento, no site institucional e no faturamento de origem clínica.',
    relatedSlugs: ['cadastrar-profissional-de-saude', 'como-agendar-consulta'],
    media: [
      {
        type: 'image',
        id: 'services-specialties-guide',
        src: '/images/help/servicos/especialidades-e-procedimentos.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        alt: 'Ilustração da tela Procedimentos e Serviços com diagrama de vínculo entre especialidade, duração e profissional habilitado',
        caption: 'Relação entre Especialidades Médicas, duração dos Procedimentos e profissionais habilitados na filial.',
      },
    ],
    order: 1,
  },

  // =========================================================================
  // 8. PAINÉIS E GESTÃO
  // =========================================================================
  {
    slug: 'dashboard-e-painel-de-chamada',
    title: 'Dashboard gerencial e Painel de Chamada (TV / Fila)',
    summary:
      'Acompanhe indicadores do dia no Dashboard e opere a fila de atendimento com tela pública para TV na recepção.',
    categorySlug: 'paineis-e-gestao',
    subcategorySlug: 'indicadores-e-fila',
    moduleName: 'Dashboard / Painel de Chamada',
    status: 'published',
    audience: ['Administradores de clínica', 'Recepção', 'Profissionais de saúde'],
    requiredPermissions: ['Dashboard ou Painel de Chamada (conforme perfil)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['dashboard', 'indicadores', 'analytics', 'painel de chamada', 'tv', 'fila', 'chamar paciente', 'painel-atendimento'],
    synonyms: ['painel tv', 'tela da recepção', 'chamar próximo paciente', 'relatórios gerenciais', 'fila de espera tv'],
    objective:
      'Acompanhar o volume diário de atendimentos no Dashboard e organizar a chamada visual dos pacientes na sala de espera.',
    steps: [
      {
        title: 'Consulte o Dashboard operacional',
        description:
          'Ao entrar em "Dashboard", visualize os atendimentos do período, lista de espera ativa, resumo das filiais e indicadores de atendimento.',
      },
      {
        title: 'Abra o Painel de Chamada para operar a fila',
        description:
          'No menu lateral, clique em "Painel de Chamada". Você pode chamar pacientes, rechamar, iniciar ou concluir o atendimento e consultar o histórico da fila.',
      },
      {
        title: 'Configure e abra a tela pública de TV',
        description:
          'Use as configurações do Painel de Chamada para ajustar a exibição e abrir o link público (/painel-atendimento) no monitor ou Smart TV da recepção.',
      },
    ],
    callouts: [
      {
        variant: 'info',
        title: 'Início e encerramento automático ou manual',
        body: 'O histórico do painel registra a origem das transições de atendimento (manual ou automática), permitindo acompanhar o fluxo real da recepção.',
      },
    ],
    expectedResult:
      'A recepção e os profissionais acompanham a fila em tempo real e a TV da sala de espera exibe o paciente chamado.',
    relatedSlugs: ['como-agendar-consulta', 'navegar-pelo-menu-e-filiais'],
    media: [
      {
        type: 'image',
        id: 'dashboard-attendance-panel-guide',
        src: '/images/help/gestao/dashboard-e-painel-chamada.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração combinando indicadores do Dashboard, prévia da tela pública de TV do Painel de Chamada e controles da fila',
        caption: 'Indicadores do dia, prévia da TV pública (/painel-atendimento) e controles operacionais da fila de espera.',
        annotations: [
          { number: 1, xPercent: 90, yPercent: 17, label: 'Atalho para abrir a tela pública de TV da recepção' },
          { number: 2, xPercent: 90, yPercent: 75, label: 'Controles para chamar, rechamar ou concluir atendimentos da fila' },
        ],
      },
    ],
    order: 1,
  },
  {
    slug: 'modulo-financeiro',
    title: 'Módulo Financeiro: lançamentos, baixas, categorias e origem clínica',
    summary:
      'Controle receitas e despesas da unidade, organize categorias, registre baixas/cancelamentos e fature atendimentos de origem clínica.',
    categorySlug: 'paineis-e-gestao',
    subcategorySlug: 'financeiro-e-comunicacao',
    moduleName: 'Módulo Financeiro',
    status: 'published',
    audience: ['Administradores de clínica', 'Financeiro', 'Recepção autorizada'],
    requiredPermissions: ['Módulo Financeiro (Ver / Incluir / Editar / Administrar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['financeiro', 'receitas', 'despesas', 'baixa', 'cancelamento', 'categorias', 'faturamento clínico', 'caixa'],
    synonyms: ['pagamentos', 'fluxo de caixa', 'lançar pagamento', 'registrar recebimento', 'despesa da clínica'],
    objective:
      'Registrar e acompanhar a movimentação financeira de cada filial vinculada ou não a pacientes e atendimentos clínicos.',
    steps: [
      {
        title: 'Acesse Módulo Financeiro',
        description:
          'Clique em "Módulo Financeiro" no menu lateral. Confira se a filial selecionada corresponde à unidade onde o movimento ocorreu.',
      },
      {
        title: 'Configure as categorias financeiras',
        description:
          'Abra a gestão de categorias para padronizar receitas (consultas, procedimentos, retornos) e despesas (custos fixos, insumos, serviços).',
      },
      {
        title: 'Registre lançamentos avulsos ou de origem clínica',
        description:
          'Use o modal de nova transação para receitas/despesas gerais ou o fluxo de faturamento de origem clínica para vincular diretamente o atendimento/paciente.',
      },
      {
        title: 'Realize baixas ou cancelamentos auditados',
        description:
          'Quando o pagamento for recebido ou quitado, faça a baixa da transação. Caso precise corrigir, utilize o fluxo de cancelamento preservando o registro histórico.',
      },
    ],
    callouts: [
      {
        variant: 'limitation',
        title: 'Sobre emissão de NFSe, boletos e guias TISS',
        body: 'O Módulo Financeiro do NexClin cobre controle interno de receitas, despesas, categorias, baixas, cancelamentos e faturamento de origem clínica. Emissão automática de nota fiscal municipal (NFSe), conciliação bancária por API ou faturamento de convênios no padrão TISS não fazem parte da documentação validada atual.',
      },
    ],
    expectedResult:
      'As movimentações financeiras ficam organizadas por filial, status e categoria para acompanhamento da gestão.',
    relatedSlugs: ['gerenciar-servicos-e-especialidades', 'dashboard-e-painel-de-chamada'],
    media: [
      {
        type: 'image',
        id: 'financial-module-guide',
        src: '/images/help/gestao/modulo-financeiro.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração do Módulo Financeiro com abas Recebimentos, Despesas e Categorias, cartões de resumo e lançamentos fictícios',
        caption: 'Visão de receitas, despesas, categorias e baixas auditadas com nota sobre o escopo validado do módulo.',
        annotations: [
          { number: 1, xPercent: 90, yPercent: 17, label: 'Botão para registrar um novo lançamento financeiro' },
          { number: 2, xPercent: 44, yPercent: 25, label: 'Aba "Categorias" para padronizar receitas e despesas' },
          { number: 3, xPercent: 91, yPercent: 54, label: 'Ação de baixa ou visualização detalhada de cada lançamento' },
        ],
      },
    ],
    order: 1,
  },
  {
    slug: 'central-whatsapp-e-automacoes',
    title: 'Central WhatsApp: configuração Megaapi, disparos e automações',
    summary:
      'Como conectar uma instância Megaapi, configurar webhook de entrada, disparar mensagens e gerenciar gatilhos de lembretes.',
    categorySlug: 'paineis-e-gestao',
    subcategorySlug: 'financeiro-e-comunicacao',
    moduleName: 'Central WhatsApp',
    status: 'published',
    audience: ['Administradores de clínica', 'Recepção', 'Comunicação'],
    requiredPermissions: ['Central WhatsApp (Ver / Editar / Administrar para credenciais Megaapi)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['whatsapp', 'megaapi', 'webhook', 'n8n', 'lembretes', 'automações', 'variáveis', 'confirmação'],
    synonyms: ['enviar mensagem', 'lembrete de consulta', 'configurar whatsapp', 'instância desconectada', 'confirmação automática'],
    objective:
      'Permitir o envio de lembretes e mensagens aos pacientes usando credenciais próprias da instância Megaapi da clínica.',
    prerequisites: [
      'Credenciais ativas da Megaapi: Host (URL), Instance Key e Token.',
      'Permissão de Edição ou Administração em Central WhatsApp para salvar as credenciais.',
    ],
    steps: [
      {
        title: 'Abra Central WhatsApp → Configuração Megaapi',
        description:
          'No menu lateral, clique em "Central WhatsApp" e acesse a aba "Configuração Megaapi".',
      },
      {
        title: 'Informe Host, Instance Key e Token',
        description:
          'Preencha exatamente as credenciais fornecidas pelo seu provedor Megaapi, salve e teste o status da conexão.',
      },
      {
        title: 'Configure modelos e automações',
        description:
          'Crie ou revise os gatilhos de automação usando as tags dinâmicas disponíveis: {{nome_paciente}}, {{nome_clinica}}, {{nome_profissional}}, {{data_consulta}}, {{horario_consulta}} e {{endereco_filial}}.',
      },
      {
        title: 'Acompanhe o histórico de execuções',
        description:
          'Utilize o painel de execuções de automação e o histórico de conversas para validar se as mensagens foram enviadas corretamente.',
      },
    ],
    callouts: [
      {
        variant: 'warning',
        title: 'Dependência externa',
        body: 'Os disparos reais dependem de uma instância Megaapi externa ativa e devidamente configurada. Sem essas credenciais, o sistema exibe o aviso "Megaapi Não Configurado" e não envia mensagens externas reais.',
      },
    ],
    expectedResult:
      'Com a instância conectada, a clínica consegue enviar mensagens e acompanhar lembretes automáticos com variáveis preenchidas.',
    relatedSlugs: ['como-agendar-consulta', 'gerenciar-pacientes'],
    media: [
      {
        type: 'image',
        id: 'whatsapp-megaapi-guide',
        src: '/images/help/gestao/central-whatsapp-megaapi.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        alt: 'Ilustração da Central WhatsApp com configuração Megaapi (Host, Instance Key, Token) e prévia de lembrete com variáveis dinâmicas',
        caption: 'Configuração da instância externa Megaapi e exemplo de mensagem preenchida com as variáveis dinâmicas do NexClin.',
      },
    ],
    order: 2,
  },

  // =========================================================================
  // 9. SITE E PRESENÇA DIGITAL
  // =========================================================================
  {
    slug: 'editar-site-institucional-da-clinica',
    title: 'Como personalizar e publicar o Site Institucional da clínica',
    summary:
      'Edite identidade visual, banner, apresentação, serviços, especialidades, corpo clínico, contato e SEO do site da sua clínica.',
    categorySlug: 'site-e-presenca-digital',
    subcategorySlug: 'editor-do-site',
    moduleName: 'Site Institucional',
    status: 'published',
    audience: ['Administradores de clínica', 'Marketing / Gestão'],
    requiredPermissions: ['Site Institucional (Ver / Editar / Administrar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['site institucional', 'white-label', 'tema', 'cores', 'banner', 'hero', 'seo', 'equipe'],
    synonyms: ['editar site da clínica', 'trocar cores do site', 'logo no site', 'publicar site'],
    objective:
      'Personalizar o site público exclusivo da clínica sem depender de programação e mantendo isolamento total em relação ao site comercial do NexClin.',
    steps: [
      {
        title: 'Abra Site Institucional no menu lateral',
        description:
          'O editor é organizado em seis abas: Identidade & Tema, Banner & Sobre, Serviços & Áreas, Equipe & Contato, Seções & SEO e Subdomínio & Domínio.',
      },
      {
        title: 'Configure cores, logotipo e banner principal',
        description:
          'Em "Identidade & Tema" escolha a paleta visual e cabeçalho. Em "Banner & Sobre" defina texto principal, apresentação e imagem institucional.',
      },
      {
        title: 'Selecione serviços, áreas e corpo clínico exibidos',
        description:
          'Defina quais tratamentos, especialidades e profissionais devem aparecer publicamente para os pacientes.',
      },
      {
        title: 'Revise Seções & SEO e pré-visualize',
        description:
          'Ajuste título e descrição para mecanismos de busca na aba "Seções & SEO" e clique em pré-visualizar antes de publicar.',
      },
    ],
    expectedResult:
      'O site público da clínica fica atualizado com a identidade visual própria, separado do site comercial www.nexclin.com.br e da Central de Ajuda.',
    relatedSlugs: ['configurar-subdominio-e-dominio-proprio'],
    media: [
      {
        type: 'image',
        id: 'clinic-website-editor-guide',
        src: '/images/help/site-clinica/editor-site-institucional.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração do editor visual do Site Institucional da clínica com as seis abas de configuração e prévia ao lado',
        caption: 'Editor white-label organizado em seis abas com pré-visualização da identidade própria da clínica.',
        annotations: [
          { number: 1, xPercent: 26, yPercent: 25, label: 'Seis abas de personalização: Identidade, Banner, Serviços, Equipe, SEO e Domínio' },
          { number: 2, xPercent: 90, yPercent: 17, label: 'Clique em "Pré-visualizar site" antes de publicar alterações' },
        ],
      },
    ],
    order: 1,
  },
  {
    slug: 'configurar-subdominio-e-dominio-proprio',
    title: 'Como configurar subdomínio NexClin ou domínio próprio da clínica',
    summary:
      'Publique o site da sua clínica em {sua-clinica}.nexclin.com.br ou conecte um domínio personalizado com validação DNS.',
    categorySlug: 'site-e-presenca-digital',
    subcategorySlug: 'dominios-e-publicacao',
    moduleName: 'Site Institucional → Subdomínio & Domínio',
    status: 'published',
    audience: ['Administradores de clínica', 'Responsável técnico / TI'],
    requiredPermissions: ['Site Institucional (Editar / Administrar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['domínio próprio', 'subdomínio', 'dns', 'cname', 'txt', 'ssl', 'verificação'],
    synonyms: ['conectar meu domínio', 'colocar site no ar', 'endereço do site', 'subdomínio reservado'],
    objective:
      'Vincular com segurança o endereço web da clínica sem conflitar com domínios reservados da plataforma NexClin.',
    steps: [
      {
        title: 'Acesse Site Institucional → Subdomínio & Domínio',
        description:
          'Dentro do editor do site, clique na última aba "Subdomínio & Domínio".',
      },
      {
        title: 'Configure o subdomínio automático NexClin',
        description:
          'Escolha um slug único (mínimo 3 caracteres, letras minúsculas, números e hífens). Nomes reservados pela plataforma — como www, app, admin, ajuda, api e login — não podem ser usados por clínicas.',
      },
      {
        title: 'Para domínio próprio, adicione o registro DNS indicado',
        description:
          'Na seção "2. Domínio Próprio Personalizado", informe seu domínio (ex.: www.suaclinica.com.br) e crie os registros CNAME/TXT exibidos no painel do seu provedor DNS.',
      },
      {
        title: 'Aguarde a propagação e validação SSL',
        description:
          'Enquanto o domínio não for verificado e ativado, o sistema exibirá uma tela segura de "Site Indisponível" em vez de expor dados de outra clínica.',
      },
    ],
    callouts: [
      {
        variant: 'info',
        title: 'Domínios reservados do ecossistema NexClin',
        body: 'Os endereços www.nexclin.com.br (site comercial), app.nexclin.com.br (aplicação), admin.nexclin.com.br (administração) e ajuda.nexclin.com.br (Central de Ajuda) são reservados exclusivamente para a plataforma.',
      },
    ],
    expectedResult:
      'Após a validação DNS e SSL, o site público da clínica responde diretamente no subdomínio ou domínio personalizado.',
    relatedSlugs: ['editar-site-institucional-da-clinica'],
    media: [
      {
        type: 'image',
        id: 'clinic-subdomain-custom-domain-guide',
        src: '/images/help/site-clinica/subdominio-e-dominio-proprio.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        alt: 'Diagrama comparando subdomínio automático NexClin e domínio próprio com DNS/SSL, além dos domínios reservados da plataforma',
        caption: 'Comparativo entre subdomínio automático e domínio personalizado com a separação dos hosts reservados do ecossistema NexClin.',
      },
    ],
    order: 1,
  },

  // =========================================================================
  // 10. ADMINISTRAÇÃO E SEGURANÇA
  // =========================================================================
  {
    slug: 'cadastrar-usuarios-e-gerenciar-permissoes',
    title: 'Como gerenciar usuários do sistema e permissões por módulo',
    summary:
      'Cadastre contas de login para sua equipe e controle individualmente Visualizar, Consultar, Incluir, Editar, Excluir e Administrar em cada módulo.',
    categorySlug: 'administracao-e-seguranca',
    subcategorySlug: 'equipe-e-permissoes',
    moduleName: 'Equipe & Permissões',
    status: 'published',
    audience: ['Administradores de clínica'],
    requiredPermissions: ['Equipe & Permissões (Administrar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['usuários', 'permissões', 'rbac', 'visualizar', 'consultar', 'incluir', 'editar', 'excluir', 'administrar'],
    synonyms: ['criar usuário', 'liberar acesso', 'bloquear módulo', 'controle de acesso', 'matriz de permissões'],
    objective:
      'Atribuir a cada colaborador exatamente as permissões necessárias para sua rotina sem expor módulos sensíveis.',
    steps: [
      {
        title: 'Abra Equipe & Permissões → Usuários do Sistema',
        description:
          'No menu lateral, clique em "Equipe & Permissões" e selecione "Usuários do Sistema".',
      },
      {
        title: 'Cadastre ou edite o usuário',
        description:
          'Clique em "Cadastrar Novo Usuário do Sistema" (ou em Editar em um usuário existente). Informe nome, e-mail, funções e filiais vinculadas.',
      },
      {
        title: 'Ajuste a matriz de permissões por módulo',
        description:
          'Para cada módulo, defina individualmente as ações permitidas: Visualizar (Ver), Consultar (Cons.), Incluir (Incl.), Editar (Edit.), Excluir (Excl.) e Administrar (Adm.).',
      },
      {
        title: 'Salve e oriente o usuário a atualizar a sessão',
        description:
          'As novas permissões passam a valer para o menu lateral e para as operações do servidor. Se o usuário já estiver logado, peça que recarregue a página.',
      },
    ],
    expectedResult:
      'Cada integrante da equipe visualiza e opera apenas os módulos e ações compatíveis com seu papel na clínica.',
    relatedSlugs: ['acumulo-de-funcoes-e-autogestao-admin', 'isolamento-multi-tenant-e-assinatura'],
    media: [
      {
        type: 'image',
        id: 'users-permissions-matrix-guide',
        src: '/images/help/administracao/equipe-permissoes-e-multipapel.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        pinsBakedIn: true,
        alt: 'Ilustração da matriz de permissões por módulo em Equipe e Permissões com as seis ações independentes e destaque de sigilo do prontuário',
        caption: 'Matriz de permissões com controle granular das seis ações (Ver, Cons., Incl., Edit., Excl., Adm.) por módulo.',
        annotations: [
          { number: 1, xPercent: 38, yPercent: 24, label: 'Selecione a aba "Usuários do Sistema"' },
          { number: 2, xPercent: 73, yPercent: 41, label: 'Marque apenas as ações necessárias por módulo (Ver, Cons., Incl., Edit., Excl., Adm.)' },
          { number: 3, xPercent: 88, yPercent: 84, label: 'Salve para aplicar imediatamente ao menu e às validações do servidor' },
        ],
      },
    ],
    order: 1,
  },
  {
    slug: 'acumulo-de-funcoes-e-autogestao-admin',
    title: 'Acúmulo de funções e autogerenciamento do administrador da clínica',
    summary:
      'Entenda como um mesmo usuário pode acumular papéis (ex.: Administrador + Médico) e como o administrador gerencia suas próprias permissões.',
    categorySlug: 'administracao-e-seguranca',
    subcategorySlug: 'equipe-e-permissoes',
    moduleName: 'Equipe & Permissões / RBAC Multi-Papel',
    status: 'published',
    audience: ['Administradores de clínica', 'Sócios-médicos'],
    requiredPermissions: ['Equipe & Permissões (Administrar)'],
    lastUpdated: '2026-12-29',
    readingMinutes: 5,
    keywords: ['acúmulo de funções', 'múltiplos papéis', 'administrador e médico', 'autogestão', 'prontuário', 'sigilo clínico'],
    synonyms: ['admin também é médico', 'administrador acessar prontuário', 'alterar minhas próprias permissões', 'acumular funções'],
    objective:
      'Permitir que administradores que também atuam no atendimento acumulem funções clínicas e gerenciem suas próprias permissões sem perder a proteção contra escalação indevida.',
    steps: [
      {
        title: 'Abra seu próprio cadastro em Usuários do Sistema',
        description:
          'Em "Equipe & Permissões" → "Usuários do Sistema", localize seu usuário administrador e clique em "Editar".',
      },
      {
        title: 'Selecione todas as funções exercidas',
        description:
          'O NexClin permite acumular múltiplas funções na mesma organização — por exemplo: Administrador + Médico, Administrador + Recepcionista, Administrador + Enfermeiro ou Médico + Coordenador.',
      },
      {
        title: 'Revise as permissões efetivas (união aditiva)',
        description:
          'As permissões são combinadas de forma aditiva entre as funções selecionadas e eventuais overrides explícitos. Para acessar o Prontuário Eletrônico, é necessário possuir função clínica (ex.: Médico) ou permissão explícita no módulo.',
      },
      {
        title: 'Salve com segurança',
        description:
          'O administrador pode editar suas próprias funções e permissões dentro da própria clínica, mas o sistema bloqueia a elevação para Super Admin da plataforma, mantém o isolamento multi-tenant e impede remover o último administrador ativo da organização.',
      },
    ],
    callouts: [
      {
        variant: 'permission',
        title: 'Segurança clínica preservada',
        body: 'Um administrador exclusivamente administrativo NÃO ganha acesso automático ao Prontuário Eletrônico. Ao acumular a função de Médico (ou habilitar explicitamente a permissão clínica), o acesso é liberado conforme o perfil médico e auditado.',
      },
    ],
    expectedResult:
      'O sócio ou gestor que também atende pacientes consegue administrar a clínica e acessar o prontuário com a mesma conta.',
    relatedSlugs: ['cadastrar-usuarios-e-gerenciar-permissoes', 'prontuario-eletronico-evolucao-e-anamnese'],
    media: [
      {
        type: 'image',
        id: 'multi-role-admin-doctor-guide',
        src: '/images/help/administracao/acumulo-funcoes-admin-medico.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        alt: 'Diagrama demonstrando a união aditiva das funções Administrador e Médica em um único usuário com travas de segurança preservadas',
        caption: 'Exemplo de acúmulo de funções (Administrador + Médica) preservando sigilo clínico e travas contra escalação de privilégio.',
      },
    ],
    featured: true,
    order: 2,
  },
  {
    slug: 'isolamento-multi-tenant-e-assinatura',
    title: 'Isolamento de dados por clínica e status da assinatura',
    summary:
      'Como o NexClin separa os dados entre organizações e onde acompanhar o período de teste gratuito ou status da licença.',
    categorySlug: 'administracao-e-seguranca',
    subcategorySlug: 'seguranca-e-assinatura',
    moduleName: 'Segurança Multi-Tenant e Licença',
    status: 'published',
    audience: ['Administradores de clínica', 'Gestores'],
    lastUpdated: '2026-12-29',
    readingMinutes: 3,
    keywords: ['segurança', 'multi-tenant', 'isolamento', 'lgpd', 'assinatura', 'trial', 'licença', 'plano'],
    synonyms: ['meus dados são separados', 'status do plano', 'fim do teste grátis', 'renovar licença'],
    objective:
      'Explicar as garantias básicas de separação entre clínicas e como acompanhar a vigência da assinatura da sua organização.',
    steps: [
      {
        title: 'Compreenda o isolamento entre organizações',
        description:
          'Cada clínica (organização) possui seus próprios usuários, profissionais, pacientes, agendas, prontuários, registros financeiros e site institucional isolados das demais organizações da plataforma.',
      },
      {
        title: 'Acompanhe o período de teste ou assinatura no topo da aplicação',
        description:
          'Quando aplicável, o banner de status da licença exibe os dias restantes do período de teste e permite abrir o resumo de assinatura para consultar as opções de continuidade.',
      },
      {
        title: 'Revise periodicamente os usuários ativos',
        description:
          'Sempre que um colaborador sair da equipe, desative imediatamente seu acesso em Equipe & Permissões → Usuários do Sistema.',
      },
    ],
    expectedResult:
      'A gestão mantém visibilidade sobre a vigência da conta e boas práticas de governança de acessos.',
    relatedSlugs: ['cadastrar-usuarios-e-gerenciar-permissoes'],
    order: 1,
  },

  // =========================================================================
  // 11. SOLUÇÃO DE PROBLEMAS
  // =========================================================================
  {
    slug: 'resolver-sem-horarios-e-profissionais-ocultos',
    title: 'Resolver horários indisponíveis e profissionais ausentes na agenda',
    summary:
      'Lista de verificação prática quando o profissional não aparece na seleção ou exibe "Profissional sem agenda aberta para o período desejado".',
    categorySlug: 'solucao-de-problemas',
    subcategorySlug: 'diagnosticos-frequentes',
    moduleName: 'Agenda e Profissionais',
    status: 'published',
    audience: ['Recepção', 'Administradores de clínica', 'Gestores de agenda'],
    lastUpdated: '2026-12-29',
    readingMinutes: 4,
    keywords: ['sem horários', 'profissional não aparece', 'agenda aberta', 'disponibilidade', 'google calendar', 'erro agenda'],
    synonyms: ['horário do médico não aparece', 'não busca horários', 'médico sumiu da agenda', 'profissional sem agenda aberta'],
    objective:
      'Diagnosticar em poucos minutos as causas mais frequentes de ausência de profissionais ou de horários livres na tela de agendamento.',
    steps: [
      {
        title: 'Verifique a filial selecionada no topo',
        description:
          'Confirme se a unidade ativa corresponde à filial em que o profissional está vinculado e possui expediente configurado.',
      },
      {
        title: 'Confirme se o profissional está ativo e vinculado ao procedimento',
        description:
          'Em "Equipe & Permissões → Profissionais de Saúde", confirme que o status está ativo e que a filial está marcada. Em "Procedimentos e Serviços", confirme o vínculo do profissional com o procedimento selecionado.',
      },
      {
        title: 'Revise os dias e horários de trabalho (expediente)',
        description:
          'No cadastro do profissional, confira se o dia da semana pesquisado possui turno ativo e sem sobreposição de bloqueios ou pausas cobrindo todo o período.',
      },
      {
        title: 'Verifique a integração Google Calendar (se utilizada)',
        description:
          'Em "Clínica & Filiais → Integrações Avançadas", confirme se a conexão Google Agenda está ativa e se a subagenda individual do profissional está sincronizada. Em caso de falha de comunicação, o sistema não exibe horários não confirmados (fail-closed).',
      },
    ],
    expectedResult:
      'Após corrigir o vínculo, expediente ou integração, os profissionais e horários disponíveis voltam a aparecer imediatamente na tela de agendamento.',
    relatedSlugs: ['configurar-expediente-e-agenda-do-profissional', 'configurar-selecao-automatica-e-google-calendar', 'como-agendar-consulta'],
    media: [
      {
        type: 'image',
        id: 'troubleshooting-no-slots-guide',
        src: '/images/help/solucoes-problemas/diagnostico-agenda-sem-horarios.svg',
        width: 1280,
        height: 720,
        isIllustrative: true,
        alt: 'Checklist visual em quatro etapas para diagnosticar profissional ausente ou agenda sem horários disponíveis no NexClin',
        caption: 'Checklist rápido em 4 passos para identificar causas de ausência de profissionais ou horários livres na agenda.',
      },
    ],
    featured: true,
    order: 1,
  },
  {
    slug: 'solucao-problemas-de-acesso-e-permissoes',
    title: 'Resolver erros de login, "Acesso não autorizado" e falta de menu',
    summary:
      'Diagnóstico rápido para dificuldades de entrada, mensagens de permissão insuficiente e ausência de acesso ao prontuário ou financeiro.',
    categorySlug: 'solucao-de-problemas',
    subcategorySlug: 'diagnosticos-frequentes',
    moduleName: 'Autenticação e Permissões',
    status: 'published',
    audience: ['Todos os usuários', 'Administradores de clínica'],
    lastUpdated: '2026-12-29',
    readingMinutes: 3,
    keywords: ['acesso não autorizado', 'erro login', 'módulo sumiu', 'permissão', 'prontuário bloqueado', 'financeiro bloqueado'],
    synonyms: ['não consigo acessar', 'módulo não aparece', 'sem permissão', 'bloqueado'],
    objective:
      'Identificar rapidamente se o impedimento está no endereço acessado, na senha, no status do usuário ou na matriz de permissões.',
    steps: [
      {
        title: 'Confirme o endereço do navegador',
        description:
          'O sistema operacional fica em https://app.nexclin.com.br. Não tente fazer login na Central de Ajuda (ajuda.nexclin.com.br) — ela é pública e não exige login.',
      },
      {
        title: 'Em caso de senha incorreta, faça a recuperação',
        description:
          'Clique em "Esqueci minha senha" na tela de login para gerar um link novo e único.',
      },
      {
        title: 'Se vir "Acesso não autorizado a este módulo"',
        description:
          'Solicite ao administrador da clínica que verifique seu cadastro em Equipe & Permissões → Usuários do Sistema e habilite a ação desejada (Visualizar, Consultar, Incluir, Editar, Excluir ou Administrar).',
      },
      {
        title: 'Para acessar Prontuário Eletrônico como administrador',
        description:
          'Edite seu próprio usuário administrador e acumule a função de Médico (ou conceda explicitamente a permissão clínica correspondente).',
      },
    ],
    expectedResult:
      'O acesso é normalizado com segurança sem necessidade de compartilhar credenciais entre colaboradores.',
    relatedSlugs: ['recuperar-e-redefinir-senha', 'acumulo-de-funcoes-e-autogestao-admin'],
    order: 2,
  },
];
