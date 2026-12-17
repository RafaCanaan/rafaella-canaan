/**
 * Backup automático do sistema Rafaella Canaan — Strategy Creation
 * Cole este código em https://script.google.com (Novo projeto) e implante como "App da Web".
 *
 * O que ele faz:
 * - Recebe os dados enviados pelo sistema e grava na pasta "Backups - Sistema Rafaella Canaan" do seu Drive.
 * - Mantém um arquivo "backup-atual-<aparelho>.json" sempre atualizado.
 * - Mantém uma cópia por dia ("backup-AAAA-MM-DD-<aparelho>.json") dos últimos 60 dias.
 * - Cópias antigas vão para a lixeira do Drive (não são apagadas definitivamente).
 * - Nunca substitui um backup com dados por um backup vazio.
 * - Sincronização entre aparelhos (versão 2): guarda a versão mais recente em "sincronizacao.json"
 *   e entrega essa versão aos seus aparelhos. Cada gravação tem um número de versão; um aparelho
 *   desatualizado não consegue sobrescrever a versão mais nova (evita perder dados).
 * - IMPORTANTE: o endereço /exec passa a dar acesso aos dados. Não compartilhe com ninguém.
 */
const ARQ_SYNC = 'sincronizacao.json';
const PASTA = 'Backups - Sistema Rafaella Canaan';
const MANTER_DIAS = 60;
const FUSO = 'America/Sao_Paulo';

function doPost(e) {
  const trava = LockService.getScriptLock();
  trava.waitLock(30000);
  try {
    const corpo = JSON.parse(e.postData.contents);
    if (corpo && corpo.acao === 'ler') return resposta(ler(corpo));
    if (corpo && corpo.acao === 'sync') return resposta(sincronizar(corpo));
    const dados = corpo && corpo.data;
    if (!dados || !Array.isArray(dados.clients)) return resposta({ ok: false, erro: 'Formato de dados inválido.' });

    const aparelho = String(corpo.device || 'navegador').replace(/[^\wÀ-ÿ \-]/g, '').trim().slice(0, 40) || 'navegador';
    const pasta = obterPasta();
    const conteudo = JSON.stringify(dados);
    const total = contarRegistros(dados);
    const nomeAtual = 'backup-atual-' + aparelho + '.json';

    if (total === 0) {
      const existente = pasta.getFilesByName(nomeAtual);
      if (existente.hasNext()) {
        try {
          if (contarRegistros(JSON.parse(existente.next().getBlob().getDataAsString())) > 0) {
            return resposta({ ok: false, erro: 'Backup vazio ignorado para não apagar o backup anterior.' });
          }
        } catch (err) { /* arquivo anterior ilegível: segue normalmente */ }
      }
    }

    gravar(pasta, nomeAtual, conteudo);
    const dia = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
    gravar(pasta, 'backup-' + dia + '-' + aparelho + '.json', conteudo);
    limparAntigos(pasta);

    return resposta({ ok: true, quando: new Date().toISOString(), registros: total });
  } catch (err) {
    return resposta({ ok: false, erro: String(err && err.message || err) });
  } finally {
    trava.releaseLock();
  }
}

function doGet() {
  return resposta({ ok: true, servico: 'backup-rafaella-canaan', versao: 2 });
}

function lerSync(pasta) {
  const it = pasta.getFilesByName(ARQ_SYNC);
  if (!it.hasNext()) return { rev: 0 };
  try { return JSON.parse(it.next().getBlob().getDataAsString()); } catch (err) { return { rev: 0 }; }
}

function ler(corpo) {
  const atual = lerSync(obterPasta());
  const rev = atual.rev || 0;
  if (Number(corpo.rev || 0) === rev) return { ok: true, rev: rev, igual: true, quando: atual.quando || '', aparelho: atual.aparelho || '' };
  return { ok: true, rev: rev, quando: atual.quando || '', aparelho: atual.aparelho || '', data: atual.data || null, extras: atual.extras || {} };
}

function sincronizar(corpo) {
  const dados = corpo.data;
  if (!dados || !Array.isArray(dados.clients)) return { ok: false, erro: 'Formato de dados inválido.' };
  const aparelho = String(corpo.device || 'navegador').replace(/[^\wÀ-ÿ \-]/g, '').trim().slice(0, 40) || 'navegador';
  const pasta = obterPasta();
  const atual = lerSync(pasta);
  const rev = atual.rev || 0;
  if (!corpo.forcar && Number(corpo.base || 0) !== rev) {
    return { ok: false, conflito: true, rev: rev, quando: atual.quando || '', aparelho: atual.aparelho || '' };
  }
  const total = contarRegistros(dados);
  if (total === 0 && atual.data && contarRegistros(atual.data) > 0) {
    return { ok: false, erro: 'Envio vazio ignorado para não apagar os dados do Drive.' };
  }
  const quando = new Date().toISOString();
  const novo = { rev: rev + 1, quando: quando, aparelho: aparelho, data: dados, extras: corpo.extras || {} };
  gravar(pasta, ARQ_SYNC, JSON.stringify(novo));
  const conteudo = JSON.stringify(dados);
  gravar(pasta, 'backup-atual-' + aparelho + '.json', conteudo);
  const dia = Utilities.formatDate(new Date(), FUSO, 'yyyy-MM-dd');
  gravar(pasta, 'backup-' + dia + '-' + aparelho + '.json', conteudo);
  limparAntigos(pasta);
  return { ok: true, rev: novo.rev, quando: quando, registros: total };
}

function obterPasta() {
  const it = DriveApp.getFoldersByName(PASTA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(PASTA);
}

function gravar(pasta, nome, conteudo) {
  const it = pasta.getFilesByName(nome);
  if (it.hasNext()) it.next().setContent(conteudo);
  else pasta.createFile(nome, conteudo, MimeType.PLAIN_TEXT);
}

function contarRegistros(dados) {
  return Object.keys(dados || {}).reduce(function (s, k) { return s + (Array.isArray(dados[k]) ? dados[k].length : 0); }, 0);
}

function limparAntigos(pasta) {
  const limite = new Date();
  limite.setDate(limite.getDate() - MANTER_DIAS);
  const corte = Utilities.formatDate(limite, FUSO, 'yyyy-MM-dd');
  const arquivos = pasta.getFiles();
  while (arquivos.hasNext()) {
    const f = arquivos.next();
    const m = f.getName().match(/^backup-(\d{4}-\d{2}-\d{2})-/);
    if (m && m[1] < corte) f.setTrashed(true);
  }
}

function resposta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Rode esta função uma vez pelo editor para autorizar o acesso ao Drive. */
function autorizar() {
  obterPasta();
}
