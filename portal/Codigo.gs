/**
 * Portal do cliente — Rafaella Canaan · Strategy Creation
 *
 * Cole este código em um NOVO projeto em https://script.google.com
 * (não use o mesmo projeto do backup) e siga as instruções do sistema.
 *
 * O que ele faz:
 * - Guarda, na pasta "Portal do cliente - Rafaella Canaan" do seu Drive, os dados que o sistema publica para cada cliente.
 * - Cada cliente acessa somente os próprios dados, pelo link pessoal gerado no sistema.
 * - Guarda as artes, fotos e vídeos enviados para aprovação e registra quando o cliente aprova.
 * - Envia lembretes automáticos por e-mail (24 horas depois do envio e 4 horas antes do prazo de 48 horas).
 * - Avisa você por e-mail quando um cliente aprova um item.
 * - Tráfego pago: guarda os criativos dos anúncios e LÊ campanhas e resultados das contas de anúncios
 *   dos clientes na Meta (não cria, não publica e não altera nada nas campanhas).
 * - Relatórios mensais: LÊ os números e as publicações do Instagram dos clientes e, a partir do dia 5,
 *   avisa você por e-mail que os relatórios do mês anterior estão prontos para revisar.
 *
 * Segurança:
 * - A chave de administração é criada na sua conta ao rodar "configurar" e fica só nas propriedades do script
 *   e no navegador onde você usa o sistema. Ela não aparece no código.
 * - Sem a chave, ninguém consegue publicar, enviar arquivos ou excluir nada.
 * - Com o link do cliente, só é possível ver os dados daquele cliente e aprovar os itens dele.
 */
const NOME_PASTA = 'Portal do cliente - Rafaella Canaan';
const NOME_PASTA_ARQUIVOS = 'Arquivos para aprovação';
const NOME_PASTA_CRIATIVOS = 'Criativos de anúncios';
const META_GRAPH = 'https://graph.facebook.com/';
const META_VERSAO_PADRAO = 'v27.0'; // Se a Meta pedir uma versão mais nova, o script passa a usá-la sozinho.
function metaBase_() { return META_GRAPH + (PROPS.getProperty('META_VERSION') || META_VERSAO_PADRAO) + '/'; }
const PORTAL_URL = 'https://rafacanaan.github.io/rafaella-canaan/portal.html';
const FUSO = 'America/Sao_Paulo';
const PRAZO_HORAS = 48;
const MAX_ARQUIVO = 25 * 1024 * 1024;
const PROPS = PropertiesService.getScriptProperties();

/** Rode esta função uma vez (botão "Executar") depois de colar o código. */
function configurar() {
  if (!PROPS.getProperty('ADMIN_KEY')) PROPS.setProperty('ADMIN_KEY', novaChave_(48));
  obterPasta_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'lembretes') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('lembretes').timeBased().everyHours(1).create();
  Logger.log('Tudo pronto. Copie a CHAVE DE ADMINISTRAÇÃO abaixo e cole no sistema (Configurações → Portal do cliente):');
  Logger.log(PROPS.getProperty('ADMIN_KEY'));
}

/** Tráfego pago: rode uma vez depois de atualizar o código, para autorizar a conexão com a Meta. */
function autorizarMeta() {
  try { UrlFetchApp.fetch(metaBase_() + 'me', { muteHttpExceptions: true }); } catch (err) { /* a autorização já foi concedida; uma falha de rede aqui não importa */ }
  Logger.log('Autorização concluída. Agora atualize a implantação (Implantar → Gerenciar implantações → editar → Nova versão).');
}

/** Se a chave vazar, rode esta função para criar outra (depois cole a nova no sistema). */
function trocarChave() {
  PROPS.setProperty('ADMIN_KEY', novaChave_(48));
  Logger.log('Nova chave de administração: ' + PROPS.getProperty('ADMIN_KEY'));
}

function doGet() {
  return resposta_({ ok: true, servico: 'portal-rafaella-canaan' });
}

function doPost(e) {
  let corpo;
  try { corpo = JSON.parse(e.postData.contents); } catch (err) { return resposta_({ ok: false, erro: 'Pedido inválido.' }); }
  try {
    const acao = String(corpo.action || '');
    if (acao === 'portal') return resposta_(abrirPortal_(corpo.token));
    if (acao === 'aprovar') return resposta_(comTrava_(function () { return aprovar_(corpo.token, corpo.id); }));
    if (acao === 'ajuste') return resposta_(comTrava_(function () { return ajuste_(corpo.token, corpo.id, corpo.texto); }));
    if (!chaveOk_(corpo.key)) return resposta_({ ok: false, erro: 'Chave de administração inválida. Confira em Configurações → Portal do cliente.' });
    switch (acao) {
      case 'teste': return resposta_({ ok: true, conta: Session.getEffectiveUser().getEmail(), emailsHoje: MailApp.getRemainingDailyQuota() });
      case 'publicar': return resposta_(comTrava_(function () { return publicar_(corpo); }));
      case 'desativar': return resposta_(comTrava_(function () { return desativar_(corpo.clientId); }));
      case 'enviarArquivo': return resposta_(enviarArquivo_(corpo));
      case 'usarLink': return resposta_(usarLink_(corpo.url));
      case 'aprovacaoNova': return resposta_(comTrava_(function () { return aprovacaoNova_(corpo.clientId, corpo.item); }));
      case 'aprovacaoExcluir': return resposta_(comTrava_(function () { return aprovacaoExcluir_(corpo.clientId, corpo.id, corpo.apagarArquivo); }));
      case 'aprovacoes': return resposta_(listarAprovacoes_(corpo.clientIds));
      case 'metaSalvarToken': return resposta_(metaSalvarToken_(corpo.token));
      case 'metaDesconectar': PROPS.deleteProperty('META_TOKEN'); return resposta_({ ok: true });
      case 'metaStatus': return resposta_(metaStatus_());
      case 'metaCampanhas': return resposta_(metaCampanhas_(corpo.account));
      case 'metaRelatorio': return resposta_(metaRelatorio_(corpo));
      case 'metaInstagramMes': return resposta_(metaInstagramMes_(corpo));
    }
    return resposta_({ ok: false, erro: 'Ação desconhecida.' });
  } catch (err) {
    return resposta_({ ok: false, erro: String((err && err.message) || err) });
  }
}

/* ---------- Ações do cliente (pelo link pessoal) ---------- */

function abrirPortal_(token) {
  const id = clientePorToken_(token);
  if (!id) return { ok: false, erro: 'Este link é inválido ou foi desativado. Peça um novo link para a Rafaella.' };
  const dados = lerJson_('dados-' + id + '.json');
  if (!dados) return { ok: false, erro: 'O portal ainda está sendo preparado. Tente novamente em alguns minutos.' };
  const itens = (lerJson_('aprovacoes-' + id + '.json') || []).map(itemPublico_);
  return { ok: true, data: dados, aprovacoes: itens };
}

function aprovar_(token, itemId) {
  const id = clientePorToken_(token);
  if (!id) return { ok: false, erro: 'Este link é inválido ou foi desativado.' };
  const nome = 'aprovacoes-' + id + '.json';
  const itens = lerJson_(nome) || [];
  const item = itens.filter(function (x) { return x.id === itemId; })[0];
  if (!item) return { ok: false, erro: 'Item não encontrado. Atualize a página.' };
  if (item.status !== 'Aprovado') {
    item.status = 'Aprovado';
    item.approvedAt = new Date().toISOString();
    gravarJson_(nome, itens);
    try {
      const dados = lerJson_('dados-' + id + '.json') || {};
      const cliente = (dados.client && dados.client.name) || 'Cliente';
      MailApp.sendEmail({
        to: Session.getEffectiveUser().getEmail(),
        subject: 'Aprovado pelo cliente: ' + item.title + ' (' + cliente + ')',
        htmlBody: '<p><b>' + esc_(cliente) + '</b> aprovou <b>' + esc_(item.title) + '</b> em ' +
          Utilities.formatDate(new Date(), FUSO, "dd/MM/yyyy 'às' HH:mm") + '.</p>',
        name: 'Portal do cliente'
      });
    } catch (err) { /* sem cota de e-mail: a aprovação continua registrada */ }
  }
  return { ok: true, item: itemPublico_(item) };
}

function ajuste_(token, itemId, texto) {
  const id = clientePorToken_(token);
  if (!id) return { ok: false, erro: 'Este link é inválido ou foi desativado.' };
  const pedido = String(texto || '').trim().slice(0, 2000);
  if (!pedido) return { ok: false, erro: 'Escreva o que deseja ajustar.' };
  const nome = 'aprovacoes-' + id + '.json';
  const itens = lerJson_(nome) || [];
  const item = itens.filter(function (x) { return x.id === itemId; })[0];
  if (!item) return { ok: false, erro: 'Item não encontrado. Atualize a página.' };
  if (item.status === 'Aprovado') return { ok: false, erro: 'Este conteúdo já foi aprovado.' };
  item.status = 'Ajustes solicitados';
  item.feedback = pedido;
  item.feedbackAt = new Date().toISOString();
  gravarJson_(nome, itens);
  try {
    const dados = lerJson_('dados-' + id + '.json') || {};
    const cliente = (dados.client && dados.client.name) || 'Cliente';
    MailApp.sendEmail({
      to: Session.getEffectiveUser().getEmail(),
      subject: 'Ajuste pedido pelo cliente: ' + item.title + ' (' + cliente + ')',
      htmlBody: '<p><b>' + esc_(cliente) + '</b> pediu ajuste em <b>' + esc_(item.title) + '</b>:</p><p>' + esc_(pedido) + '</p>',
      name: 'Portal do cliente'
    });
  } catch (err) { /* sem cota de e-mail: o pedido continua registrado */ }
  return { ok: true, item: itemPublico_(item) };
}

/* ---------- Ações de administração (sistema da Rafaella) ---------- */

function publicar_(corpo) {
  const id = limparId_(corpo.clientId);
  const token = String(corpo.token || '');
  if (!/^[A-Za-z0-9]{24,64}$/.test(token)) return { ok: false, erro: 'Link do cliente inválido.' };
  if (!corpo.data || typeof corpo.data !== 'object') return { ok: false, erro: 'Dados inválidos.' };
  if (/^[\w-]{20,}$/.test(String(corpo.scriptId || ''))) PROPS.setProperty('SCRIPT_ID', String(corpo.scriptId));
  gravarJson_('dados-' + id + '.json', corpo.data);
  const antigo = PROPS.getProperty('C_' + id);
  if (antigo && antigo !== token) PROPS.deleteProperty('T_' + antigo);
  PROPS.setProperty('T_' + token, id);
  PROPS.setProperty('C_' + id, token);
  return { ok: true };
}

function desativar_(clientId) {
  const id = limparId_(clientId);
  const token = PROPS.getProperty('C_' + id);
  if (token) PROPS.deleteProperty('T_' + token);
  PROPS.deleteProperty('C_' + id);
  return { ok: true };
}

function enviarArquivo_(corpo) {
  const id = limparId_(corpo.clientId);
  const bytes = Utilities.base64Decode(String(corpo.base64 || ''));
  if (!bytes.length) return { ok: false, erro: 'Arquivo vazio.' };
  if (bytes.length > MAX_ARQUIVO) return { ok: false, erro: 'Arquivo acima de 25 MB. Envie pelo Google Drive e use a opção de link.' };
  const nome = String(corpo.name || 'arquivo').replace(/[\\\/:*?"<>|]/g, '').slice(0, 120) || 'arquivo';
  const pasta = corpo.pasta === 'criativos' ? pastaArquivosCliente_(id, NOME_PASTA_CRIATIVOS, corpo.clientName) : pastaArquivosCliente_(id);
  const arquivo = pasta.createFile(Utilities.newBlob(bytes, String(corpo.mime || 'application/octet-stream'), nome));
  arquivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { ok: true, fileId: arquivo.getId(), mime: arquivo.getMimeType(), name: arquivo.getName() };
}

function usarLink_(url) {
  const texto = String(url || '');
  const m = texto.match(/\/d\/([\w-]{20,})/) || texto.match(/[?&]id=([\w-]{20,})/);
  if (!m) return { ok: false, erro: 'Não reconheci o link. Use o link de um arquivo do Google Drive (não de uma pasta).' };
  let arquivo;
  try { arquivo = DriveApp.getFileById(m[1]); } catch (err) { return { ok: false, erro: 'Não consegui abrir esse arquivo. Confira se ele está no seu Drive.' }; }
  try { arquivo.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {
    return { ok: false, erro: 'Não consegui liberar a visualização desse arquivo. No Drive, compartilhe como “Qualquer pessoa com o link” e tente de novo.' };
  }
  return { ok: true, fileId: arquivo.getId(), mime: arquivo.getMimeType(), name: arquivo.getName() };
}

function aprovacaoNova_(clientId, item) {
  const id = limparId_(clientId);
  if (!item || !item.fileId || !String(item.title || '').trim()) return { ok: false, erro: 'Item incompleto.' };
  const nome = 'aprovacoes-' + id + '.json';
  const itens = lerJson_(nome) || [];
  const agora = new Date();
  const novo = {
    id: limparId_(item.id || novaChave_(12)),
    title: String(item.title).slice(0, 200),
    type: String(item.type || 'Arte').slice(0, 40),
    caption: String(item.caption || '').slice(0, 5000),
    fileId: String(item.fileId),
    mime: String(item.mime || ''),
    uploaded: !!item.uploaded,
    sentAt: agora.toISOString(),
    deadline: new Date(agora.getTime() + PRAZO_HORAS * 3600 * 1000).toISOString(),
    status: 'Pendente'
  };
  itens.push(novo);
  gravarJson_(nome, itens);
  return { ok: true, item: novo };
}

function aprovacaoExcluir_(clientId, itemId, apagarArquivo) {
  const id = limparId_(clientId);
  const nome = 'aprovacoes-' + id + '.json';
  const itens = lerJson_(nome) || [];
  const item = itens.filter(function (x) { return x.id === itemId; })[0];
  if (!item) return { ok: true };
  if (apagarArquivo && item.uploaded) {
    try { DriveApp.getFileById(item.fileId).setTrashed(true); } catch (err) { /* arquivo já removido */ }
  }
  gravarJson_(nome, itens.filter(function (x) { return x.id !== itemId; }));
  return { ok: true };
}

function listarAprovacoes_(clientIds) {
  const saida = {};
  (Array.isArray(clientIds) ? clientIds : []).forEach(function (c) {
    const id = limparId_(c);
    saida[id] = lerJson_('aprovacoes-' + id + '.json') || [];
  });
  return { ok: true, aprovacoes: saida };
}

/* ---------- Tráfego pago: conexão com a Meta (somente leitura nesta versão) ----------
 * O token do usuário do sistema da Meta fica só nas propriedades deste script (META_TOKEN).
 * Ele nunca volta para o navegador. Nesta versão o script apenas LÊ campanhas e resultados:
 * não cria, não publica e não altera nada na conta de anúncios.
 */

function metaSalvarToken_(token) {
  const t = String(token || '').trim();
  if (!/^[A-Za-z0-9_\-|.]{40,600}$/.test(t)) return { ok: false, erro: 'Esse token não parece válido. Copie o token inteiro gerado no Gerenciador de Negócios.' };
  const eu = metaGet_('me', { fields: 'id,name' }, t);
  PROPS.setProperty('META_TOKEN', t);
  return { ok: true, nome: eu.name || '' };
}

function metaStatus_() {
  if (!PROPS.getProperty('META_TOKEN')) return { ok: true, conectado: false };
  const eu = metaGet_('me', { fields: 'id,name' });
  const contas = metaLista_('me/adaccounts', { fields: 'name,account_id,currency,account_status,timezone_name', limit: 200 }, 10);
  // Perfis do Instagram ligados às páginas liberadas para o usuário do sistema (precisa das permissões do Instagram no token).
  const instagram = [];
  let igErro = '';
  try {
    metaLista_('me/accounts', { fields: 'name,instagram_business_account{id,username}', limit: 100 }, 5).forEach(function (p) {
      const ig = p.instagram_business_account;
      if (ig && ig.id) instagram.push({ id: String(ig.id), username: ig.username || '', page: p.name || '' });
    });
  } catch (err) { igErro = String((err && err.message) || err); }
  return {
    ok: true, conectado: true, nome: eu.name || '',
    contas: contas.map(function (c) { return { id: 'act_' + c.account_id, name: c.name, currency: c.currency, status: c.account_status, timezone: c.timezone_name }; }),
    instagram: instagram, igErro: igErro
  };
}

function metaCampanhas_(conta) {
  const act = contaOk_(conta);
  const lista = metaLista_(act + '/campaigns', { fields: 'id,name,objective,status,effective_status,daily_budget,lifetime_budget,start_time,stop_time,created_time', limit: 200 }, 5);
  return { ok: true, campanhas: lista };
}

function metaRelatorio_(corpo) {
  const act = contaOk_(corpo.account);
  const desde = dataOk_(corpo.since), ate = dataOk_(corpo.until);
  if (desde > ate) return { ok: false, erro: 'A data inicial é depois da data final.' };
  const ids = (Array.isArray(corpo.campaignIds) ? corpo.campaignIds : []).map(String).filter(function (x) { return /^\d{5,25}$/.test(x); }).slice(0, 50);
  const dias = Math.round((new Date(ate) - new Date(desde)) / 864e5) + 1;
  const antAte = somaDias_(desde, -1), antDesde = somaDias_(desde, -dias);
  const filtro = ids.length ? JSON.stringify([{ field: 'campaign.id', operator: 'IN', value: ids }]) : '';
  const base = 'spend,impressions,reach,frequency,clicks,inline_link_clicks,inline_link_click_ctr,ctr,cpc,cpm,actions,action_values,cost_per_action_type';
  const pedir = function (nivel, campos, d1, d2) {
    const p = { level: nivel, fields: campos, time_range: JSON.stringify({ since: d1, until: d2 }), limit: 500 };
    if (filtro) p.filtering = filtro;
    return metaLista_(act + '/insights', p, 4);
  };
  const total = pedir('account', base, desde, ate)[0] || null;
  const totalAnterior = pedir('account', base, antDesde, antAte)[0] || null;
  const campanhas = pedir('campaign', 'campaign_id,campaign_name,' + base, desde, ate);
  const anuncios = pedir('ad', 'ad_id,ad_name,adset_name,campaign_id,campaign_name,' + base, desde, ate);
  // Miniaturas dos anúncios que mais gastaram (se falhar, o relatório continua sem elas).
  const top = anuncios.slice().sort(function (a, b) { return Number(b.spend || 0) - Number(a.spend || 0); }).slice(0, 25).map(function (a) { return a.ad_id; });
  const miniaturas = {};
  if (top.length) {
    try {
      const r = metaGet_('', { ids: top.join(','), fields: 'creative{thumbnail_url}' });
      Object.keys(r || {}).forEach(function (k) { if (r[k] && r[k].creative) miniaturas[k] = r[k].creative.thumbnail_url || ''; });
    } catch (err) { /* sem miniaturas */ }
  }
  return { ok: true, since: desde, until: ate, prevSince: antDesde, prevUntil: antAte, total: total, totalAnterior: totalAnterior, campanhas: campanhas, anuncios: anuncios, miniaturas: miniaturas };
}

/* ---------- Instagram: números e publicações do mês (somente leitura) ---------- */

function metaInstagramMes_(corpo) {
  const ig = String(corpo.ig || '');
  if (!/^\d{5,25}$/.test(ig)) return { ok: false, erro: 'Perfil do Instagram inválido. Vincule o perfil do cliente de novo.' };
  const desde = dataOk_(corpo.since), ate = dataOk_(corpo.until);
  if (desde > ate) return { ok: false, erro: 'A data inicial é depois da data final.' };
  let perfil;
  try {
    perfil = metaGet_(ig, { fields: 'username,followers_count,media_count' });
  } catch (err) {
    return { ok: false, erro: 'Não foi possível ler o Instagram. Confira se o perfil está liberado para o usuário do sistema e se o token tem as permissões instagram_basic, instagram_manage_insights, pages_show_list e pages_read_engagement. (' + ((err && err.message) || err) + ')' };
  }
  // A Meta aceita no máximo 30 dias por consulta: o mês é dividido em partes e os valores são somados.
  const partes = [];
  for (let ini = desde; ini <= ate;) {
    let fim = somaDias_(ini, 29);
    if (fim > ate) fim = ate;
    partes.push([ini, fim]);
    ini = somaDias_(fim, 1);
  }
  const metricas = ['reach', 'views', 'total_interactions', 'profile_links_taps', 'shares', 'saves'];
  const totais = {}, falhas = [];
  const lerMetricas = function (lista) {
    const soma = {};
    partes.forEach(function (p) {
      const r = metaGet_(ig + '/insights', { metric: lista.join(','), period: 'day', metric_type: 'total_value', since: unix_(p[0]), until: unix_(somaDias_(p[1], 1)) });
      (r.data || []).forEach(function (d) { soma[d.name] = (soma[d.name] || 0) + Number((d.total_value && d.total_value.value) || 0); });
    });
    return soma;
  };
  try {
    const s = lerMetricas(metricas);
    metricas.forEach(function (m) { if (m in s) totais[m] = s[m]; else falhas.push(m); });
  } catch (err) {
    // Alguma métrica não é aceita pela Meta: lê uma por vez e segue sem as que falharem.
    metricas.forEach(function (m) {
      try { const s = lerMetricas([m]); if (m in s) totais[m] = s[m]; else falhas.push(m); } catch (e) { falhas.push(m); }
    });
  }
  // Publicações do período (feed, carrossel e reels), com os números de cada uma.
  const ini = new Date(desde + 'T00:00:00-03:00').getTime(), fimMs = new Date(somaDias_(ate, 1) + 'T00:00:00-03:00').getTime();
  const posts = [];
  try {
    const midias = metaLista_(ig + '/media', { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,thumbnail_url,media_url,like_count,comments_count', since: unix_(desde), until: unix_(somaDias_(ate, 1)), limit: 50 }, 4)
      .filter(function (m) { const t = new Date(m.timestamp).getTime(); return t >= ini && t < fimMs; })
      .slice(0, 40);
    midias.forEach(function (m) {
      let ins = {};
      const ler = function (lista) {
        const r = metaGet_(m.id + '/insights', { metric: lista });
        (r.data || []).forEach(function (d) { ins[d.name] = Number((d.values && d.values[0] && d.values[0].value) || (d.total_value && d.total_value.value) || 0); });
      };
      try { ler('reach,views,total_interactions,saved,shares'); } catch (err) { try { ler('reach,total_interactions'); } catch (e) { ins = {}; } }
      const tipo = m.media_product_type === 'REELS' ? 'Reels' : m.media_type === 'CAROUSEL_ALBUM' ? 'Carrossel' : m.media_type === 'VIDEO' ? 'Vídeo' : 'Foto';
      posts.push({
        id: m.id, type: tipo, permalink: m.permalink || '', date: Utilities.formatDate(new Date(m.timestamp), FUSO, 'yyyy-MM-dd'),
        caption: String(m.caption || '').slice(0, 160), thumb: (m.media_type === 'VIDEO' ? m.thumbnail_url : m.media_url) || m.thumbnail_url || '',
        likes: Number(m.like_count || 0), comments: Number(m.comments_count || 0),
        reach: ins.reach || 0, views: ins.views || 0, saves: ins.saved || 0, shares: ins.shares || 0,
        interactions: ins.total_interactions || (Number(m.like_count || 0) + Number(m.comments_count || 0))
      });
    });
  } catch (err) { falhas.push('publicações'); }
  return { ok: true, username: perfil.username || '', followers: Number(perfil.followers_count || 0), totais: totais, falhas: falhas, posts: posts, since: desde, until: ate };
}

function unix_(ymd) {
  return Math.floor(new Date(ymd + 'T00:00:00-03:00').getTime() / 1000);
}

function metaGet_(caminho, params, tokenTeste) {
  const token = tokenTeste || PROPS.getProperty('META_TOKEN');
  if (!token) throw new Error('A conexão com a Meta ainda não foi feita. Vá em Tráfego pago → Conexão com a Meta.');
  const query = Object.keys(params || {}).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
  let url = /^https:/.test(caminho) ? caminho : metaBase_() + caminho + (query ? '?' + query : '');
  let ultimoErro = null;
  for (let tentativa = 0; tentativa < 4; tentativa++) {
    let r;
    try {
      r = UrlFetchApp.fetch(url, { method: 'get', headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true });
    } catch (err) {
      // O próprio Google às vezes limita por alguns segundos as conexões com a Meta ("muito tráfego"): espera e tenta de novo.
      ultimoErro = { message: 'O Google limitou a conexão com a Meta por alguns instantes. Tente de novo em 1 minuto.', code: 'google' };
      Utilities.sleep(2000 * (tentativa + 1));
      continue;
    }
    let j = {};
    try { j = JSON.parse(r.getContentText()); } catch (err) { j = {}; }
    if (r.getResponseCode() < 300 && !j.error) return j;
    ultimoErro = j.error || { message: 'Erro ' + r.getResponseCode() };
    // Versão da API desatualizada: a Meta informa a versão atual na mensagem; passa a usá-la e tenta de novo.
    const nova = Number(ultimoErro.code) === 2635 && String(ultimoErro.message || '').match(/v(\d+\.\d+)/);
    if (nova && /^https:\/\/graph\.facebook\.com\//.test(url)) {
      PROPS.setProperty('META_VERSION', 'v' + nova[1]);
      url = url.replace(/^https:\/\/graph\.facebook\.com\/(v\d+\.\d+\/)?/, metaBase_());
      continue;
    }
    const transitorio = ultimoErro.is_transient || [1, 2, 4, 17, 341, 80000, 80004].indexOf(Number(ultimoErro.code)) >= 0 || r.getResponseCode() >= 500;
    if (!transitorio) break;
    Utilities.sleep(1500 * (tentativa + 1));
  }
  throw new Error(metaErro_(ultimoErro));
}

function metaLista_(caminho, params, maxPaginas) {
  let j = metaGet_(caminho, params);
  let itens = (j.data || []).slice();
  let paginas = 1;
  while (j.paging && j.paging.next && paginas < (maxPaginas || 5)) {
    j = metaGet_(j.paging.next, {});
    itens = itens.concat(j.data || []);
    paginas++;
  }
  return itens;
}

function metaErro_(e) {
  const code = Number(e && e.code), msg = String((e && (e.error_user_msg || e.message)) || 'erro desconhecido');
  if (code === 190) return 'O token da Meta é inválido ou expirou. Gere um novo token do usuário do sistema e conecte de novo.';
  if (code === 10 || code === 200 || (code >= 200 && code < 300) || code === 294) return 'A Meta negou o acesso. Confira se o usuário do sistema tem acesso a esta conta de anúncios e se o token foi gerado com as permissões ads_read e business_management. (' + msg + ')';
  if (code === 17 || code === 4 || code === 80000 || code === 80004) return 'A Meta pediu uma pausa por excesso de consultas. Tente novamente em alguns minutos.';
  if (code === 100) return 'A Meta não aceitou o pedido: ' + msg;
  if (e && e.code === 'google') return msg;
  return 'Erro da Meta: ' + msg;
}

function contaOk_(conta) {
  const c = String(conta || '');
  if (!/^act_\d{5,25}$/.test(c)) throw new Error('Conta de anúncios inválida. Vincule a conta do cliente de novo.');
  return c;
}

function dataOk_(d) {
  const s = String(d || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Período inválido.');
  return s;
}

function somaDias_(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------- Lembretes automáticos (rodam de hora em hora) ---------- */

function lembretes() {
  try { avisoRelatorios_(); } catch (err) { /* o aviso não pode atrapalhar os lembretes dos clientes */ }
  const pasta = obterPasta_();
  const arquivos = pasta.getFiles();
  const agora = Date.now();
  while (arquivos.hasNext()) {
    const arq = arquivos.next();
    const m = arq.getName().match(/^aprovacoes-(.+)\.json$/);
    if (!m) continue;
    const id = m[1];
    const token = PROPS.getProperty('C_' + id);
    if (!token) continue;
    const trava = LockService.getScriptLock();
    trava.waitLock(30000);
    try {
      const itens = lerJson_(arq.getName()) || [];
      const avisar = [];
      itens.forEach(function (x) {
        if (x.status === 'Aprovado' || x.status === 'Ajustes solicitados') return;
        const enviado = new Date(x.sentAt).getTime(), prazo = new Date(x.deadline).getTime();
        if (agora >= prazo) return;
        if (!x.lembrete2 && agora >= prazo - 4 * 3600 * 1000) { x.lembrete2 = true; x.lembrete1 = true; avisar.push(x); }
        else if (!x.lembrete1 && agora >= enviado + 24 * 3600 * 1000) { x.lembrete1 = true; avisar.push(x); }
      });
      if (!avisar.length) continue;
      const dados = lerJson_('dados-' + id + '.json') || {};
      const cliente = dados.client || {};
      const email = String(cliente.email || '').trim();
      if (!email || MailApp.getRemainingDailyQuota() < 1) continue;
      const link = PORTAL_URL + '#s=' + encodeURIComponent(idDoScript_()) + '&t=' + token;
      const lista = avisar.map(function (x) {
        return '<li><b>' + esc_(x.title) + '</b> — aprovar até ' + Utilities.formatDate(new Date(x.deadline), FUSO, "dd/MM 'às' HH:mm") + '</li>';
      }).join('');
      MailApp.sendEmail({
        to: email,
        subject: 'Lembrete: você tem ' + (avisar.length > 1 ? avisar.length + ' itens' : '1 item') + ' aguardando aprovação',
        name: 'Rafaella Canaan — Strategy Creation',
        htmlBody: '<div style="font-family:Arial,sans-serif;color:#202D42;max-width:560px">' +
          '<div style="background:#202D42;color:#F8F6F3;padding:22px 26px;letter-spacing:4px;font-size:15px">RAFAELLA CANAAN<br><span style="font-size:10px;letter-spacing:5px;color:#DDD8D2">STRATEGY CREATION</span></div>' +
          '<div style="background:#F8F6F3;padding:24px 26px"><p>Olá' + (cliente.responsible ? ', ' + esc_(String(cliente.responsible).split(' ')[0]) : '') + '!</p>' +
          '<p>Você tem conteúdo aguardando a sua aprovação no portal:</p><ul>' + lista + '</ul>' +
          '<p><a href="' + link + '" style="display:inline-block;background:#202D42;color:#F8F6F3;padding:12px 20px;border-radius:6px;text-decoration:none">Abrir meu portal</a></p>' +
          '<p style="color:#667487;font-size:13px">Quer ajustar algo? É só me chamar no WhatsApp.</p></div></div>'
      });
      gravarJson_(arq.getName(), itens);
    } finally {
      trava.releaseLock();
    }
  }
}

// A partir do dia 5, uma vez por mês: avisa você que os relatórios do mês anterior estão prontos para revisar.
function avisoRelatorios_() {
  const agora = new Date();
  if (Number(Utilities.formatDate(agora, FUSO, 'd')) < 5 || Number(Utilities.formatDate(agora, FUSO, 'H')) < 8) return;
  const mes = Utilities.formatDate(agora, FUSO, 'yyyy-MM');
  if (PROPS.getProperty('AVISO_RELATORIO') === mes) return;
  if (MailApp.getRemainingDailyQuota() < 1) return;
  const p = mes.split('-').map(Number);
  let m = p[1] - 1, a = p[0];
  if (!m) { m = 12; a--; }
  const nome = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'][m - 1] + ' de ' + a;
  MailApp.sendEmail({
    to: Session.getEffectiveUser().getEmail(),
    subject: 'Relatórios de ' + nome + ' prontos para revisar',
    name: 'Sistema Strategy Creation',
    htmlBody: '<div style="font-family:Arial,sans-serif;color:#202D42;max-width:560px"><p>Olá, Rafaella!</p>' +
      '<p>Chegou o dia de montar os relatórios de <b>' + nome + '</b>. Abra o sistema em <b>Relatórios mensais</b>: ' +
      'os rascunhos de cada cliente são montados sozinhos, com entregas, números do Instagram e anúncios.</p>' +
      '<p>Revise, gere a análise da IA e clique em <b>Liberar no portal</b> quando estiver tudo certo. Nada aparece para o cliente antes disso.</p>' +
      '<p><a href="' + PORTAL_URL.replace(/portal\.html$/, '') + '" style="display:inline-block;background:#202D42;color:#F8F6F3;padding:12px 20px;border-radius:6px;text-decoration:none">Abrir o sistema</a></p></div>'
  });
  PROPS.setProperty('AVISO_RELATORIO', mes);
}

/* ---------- Apoio ---------- */

function itemPublico_(x) {
  return { id: x.id, title: x.title, type: x.type, caption: x.caption, fileId: x.fileId, mime: x.mime, sentAt: x.sentAt, deadline: x.deadline, status: x.status, approvedAt: x.approvedAt || '', feedback: x.feedback || '', feedbackAt: x.feedbackAt || '' };
}

function clientePorToken_(token) {
  const t = String(token || '');
  if (!/^[A-Za-z0-9]{24,64}$/.test(t)) return '';
  return PROPS.getProperty('T_' + t) || '';
}

function chaveOk_(chave) {
  const certa = PROPS.getProperty('ADMIN_KEY') || '';
  const dada = String(chave || '');
  if (!certa || dada.length !== certa.length) return false;
  let dif = 0;
  for (let i = 0; i < certa.length; i++) dif |= certa.charCodeAt(i) ^ dada.charCodeAt(i);
  return dif === 0;
}

function comTrava_(fn) {
  const trava = LockService.getScriptLock();
  trava.waitLock(30000);
  try { return fn(); } finally { trava.releaseLock(); }
}

function obterPasta_() {
  const salvo = PROPS.getProperty('PASTA_ID');
  if (salvo) { try { const p = DriveApp.getFolderById(salvo); if (!p.isTrashed()) return p; } catch (err) { /* recria abaixo */ } }
  const busca = DriveApp.getFoldersByName(NOME_PASTA);
  const pasta = busca.hasNext() ? busca.next() : DriveApp.createFolder(NOME_PASTA);
  PROPS.setProperty('PASTA_ID', pasta.getId());
  return pasta;
}

function pastaArquivosCliente_(id, nomePasta, nomeCliente) {
  const raiz = obterPasta_();
  const grupo = nomePasta || NOME_PASTA_ARQUIVOS;
  const b = raiz.getFoldersByName(grupo);
  const arquivos = b.hasNext() ? b.next() : raiz.createFolder(grupo);
  const dados = lerJson_('dados-' + id + '.json') || {};
  const nome = (String(nomeCliente || '') || (dados.client && dados.client.name) || 'Cliente').replace(/[\\\/:*?"<>|]/g, '').slice(0, 80) + ' (' + id.slice(0, 8) + ')';
  const c = arquivos.getFoldersByName(nome);
  return c.hasNext() ? c.next() : arquivos.createFolder(nome);
}

function lerJson_(nome) {
  const b = obterPasta_().getFilesByName(nome);
  if (!b.hasNext()) return null;
  try { return JSON.parse(b.next().getBlob().getDataAsString('UTF-8')); } catch (err) { return null; }
}

function gravarJson_(nome, valor) {
  const pasta = obterPasta_();
  const texto = JSON.stringify(valor);
  const b = pasta.getFilesByName(nome);
  if (b.hasNext()) b.next().setContent(texto);
  else pasta.createFile(nome, texto, 'application/json');
}

function idDoScript_() {
  return PROPS.getProperty('SCRIPT_ID') || '';
}

function limparId_(v) {
  const id = String(v || '').replace(/[^\w-]/g, '').slice(0, 64);
  if (!id) throw new Error('Identificador inválido.');
  return id;
}

function novaChave_(n) {
  const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  while (s.length < n) {
    const hex = Utilities.getUuid().replace(/-/g, '');
    for (let i = 0; i + 1 < hex.length && s.length < n; i += 2) s += letras[parseInt(hex.substr(i, 2), 16) % letras.length];
  }
  return s;
}

function esc_(t) {
  return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

function resposta_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
