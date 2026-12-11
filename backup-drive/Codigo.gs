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
 * - Não permite ler os dados: o endereço só aceita gravar.
 */
const PASTA = 'Backups - Sistema Rafaella Canaan';
const MANTER_DIAS = 60;
const FUSO = 'America/Sao_Paulo';

function doPost(e) {
  const trava = LockService.getScriptLock();
  trava.waitLock(30000);
  try {
    const corpo = JSON.parse(e.postData.contents);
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
  return resposta({ ok: true, servico: 'backup-rafaella-canaan' });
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
