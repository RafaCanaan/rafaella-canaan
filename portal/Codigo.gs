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
 *
 * Segurança:
 * - A chave de administração é criada na sua conta ao rodar "configurar" e fica só nas propriedades do script
 *   e no navegador onde você usa o sistema. Ela não aparece no código.
 * - Sem a chave, ninguém consegue publicar, enviar arquivos ou excluir nada.
 * - Com o link do cliente, só é possível ver os dados daquele cliente e aprovar os itens dele.
 */
const NOME_PASTA = 'Portal do cliente - Rafaella Canaan';
const NOME_PASTA_ARQUIVOS = 'Arquivos para aprovação';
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
  const arquivo = pastaArquivosCliente_(id).createFile(Utilities.newBlob(bytes, String(corpo.mime || 'application/octet-stream'), nome));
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

/* ---------- Lembretes automáticos (rodam de hora em hora) ---------- */

function lembretes() {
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
        if (x.status === 'Aprovado') return;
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

/* ---------- Apoio ---------- */

function itemPublico_(x) {
  return { id: x.id, title: x.title, type: x.type, caption: x.caption, fileId: x.fileId, mime: x.mime, sentAt: x.sentAt, deadline: x.deadline, status: x.status, approvedAt: x.approvedAt || '' };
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

function pastaArquivosCliente_(id) {
  const raiz = obterPasta_();
  const b = raiz.getFoldersByName(NOME_PASTA_ARQUIVOS);
  const arquivos = b.hasNext() ? b.next() : raiz.createFolder(NOME_PASTA_ARQUIVOS);
  const dados = lerJson_('dados-' + id + '.json') || {};
  const nome = ((dados.client && dados.client.name) || 'Cliente').replace(/[\\\/:*?"<>|]/g, '').slice(0, 80) + ' (' + id.slice(0, 8) + ')';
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
