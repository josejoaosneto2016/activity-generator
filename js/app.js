const $ = (id) => document.getElementById(id);
let recentActivities = [];
let currentActivityText = '';

const activityLabels = {
  pt: { subject: 'Assunto', year: 'Ano escolar', level: 'Nível', name: 'Nome', date: 'Data', class: 'Turma', answer: 'Resposta', key: 'GABARITO / ORIENTAÇÕES DE RESPOSTA', title: 'ATIVIDADE DE', generated: 'Atividade gerada!', copy: '▣ Copiar atividade', print: 'Imprimir' },
  en: { subject: 'Topic', year: 'Grade', level: 'Level', name: 'Name', date: 'Date', class: 'Class', answer: 'Answer', key: 'ANSWER KEY / GUIDANCE', title: 'ACTIVITY: ', generated: 'Activity generated!', copy: '▣ Copy activity', print: 'Print' },
  es: { subject: 'Tema', year: 'Curso', level: 'Nivel', name: 'Nombre', date: 'Fecha', class: 'Clase', answer: 'Respuesta', key: 'RESPUESTAS / ORIENTACIONES', title: 'ACTIVIDAD DE', generated: '¡Actividad creada!', copy: '▣ Copiar actividad', print: 'Imprimir' }
};
function labelsFor(settings) { return activityLabels[settings.idioma] || activityLabels.pt; }

const profileKey = 'activity-generator-profile';
let activeProfile = null;
let profileAccessVersion = 0;
const planLimits = { standard: 25, plus: 50 };
let activePlan = null;
let administratorAuthorized = false;
function loadProfile() {
  try { return JSON.parse(localStorage.getItem(profileKey) || 'null'); }
  catch { return null; }
}
function showProfile(profile) {
  activeProfile = profile;
  activePlan = null;
  applyWorkspaceTheme(null);
  administratorAuthorized = false;
  $('signup-screen').hidden = Boolean(profile);
  $('plans-screen').hidden = !profile;
  $('activity-app').inert = true;
  if (profile?.name) $('welcome-user').textContent = `Olá, ${profile.name}`;
  recentActivities = profile?.email ? loadRecentActivities(profile.email) : [];
  renderHistory();
}

function applyWorkspaceTheme(plan) {
  const isPlus = plan === 'plus';
  document.body.classList.toggle('workspace-plus', isPlus);
  const logo = $('workspace-logo');
  logo.src = isPlus ? './logo-activity-generator-plus.png' : './logo-activity-generator.png';
  logo.alt = isPlus ? 'Activity Generator+' : 'Activity Generator';
  updateTopicCount();
}

function updateTopicCount() {
  const topic = $('assunto');
  $('topic-count').textContent = `${topic.value.length.toLocaleString('pt-BR')} / ${topic.maxLength.toLocaleString('pt-BR')}`;
}

function historyKey(email) {
  return `activity-generator-history:${email.trim().toLocaleLowerCase('pt-BR')}`;
}

function loadRecentActivities(email) {
  try {
    const items = JSON.parse(localStorage.getItem(historyKey(email)) || '[]');
    return Array.isArray(items) ? items.filter((item) => item?.activity && item?.settings).slice(0, 5) : [];
  } catch { return []; }
}

function saveRecentActivities() {
  const profile = activeProfile;
  if (!profile?.email) return;
  try { localStorage.setItem(historyKey(profile.email), JSON.stringify(recentActivities.slice(0, 5))); }
  catch { showToast('Atividade criada, mas não foi possível salvar a lista neste navegador.'); }
}
function prepareProfileAccess() {
  const saved = loadProfile();
  const hasProfile = Boolean(saved?.name && saved?.email);
  const hasPassword = Boolean(saved?.passwordHash && saved?.passwordSalt);
  $('signup-name-field').hidden = hasProfile;
  $('signup-name').required = !hasProfile;
  $('signup-email').value = saved?.email || '';
  $('signup-password').autocomplete = hasPassword ? 'current-password' : 'new-password';
  $('signup-title').textContent = hasProfile ? 'Acesse seu perfil' : 'Vamos começar?';
  $('signup-description').textContent = hasPassword
    ? 'Digite seu e-mail e senha para continuar.'
    : hasProfile
      ? 'Confirme seu e-mail e defina uma senha para seu perfil.'
      : 'Crie seu perfil para preparar sua primeira atividade.';
  $('signup-submit').textContent = hasProfile ? 'Entrar' : 'Criar perfil';
}

async function derivePasswordHash(password, salt) {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const hash = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, key, 256
  );
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function setPasswordVisibility(input, button, visible) {
  input.type = visible ? 'text' : 'password';
  button.setAttribute('aria-label', visible ? 'Ocultar senha' : 'Mostrar senha');
}

function lockProfile() {
  profileAccessVersion += 1;
  if (restrictedDialog.open) restrictedDialog.close();
  const password = $('signup-password');
  password.value = '';
  setPasswordVisibility(password, $('signup-password-toggle'), false);
  $('signup-error').hidden = true;
  showProfile(null);
  prepareProfileAccess();
}

const restrictedDialog = $('restricted-dialog');
const restrictedForm = $('restricted-form');

function restoreProfileAccess() {
  lockProfile();
  const profile = loadProfile();
  if (profile?.rememberAccess === true && profile.name && profile.email && profile.passwordHash && profile.passwordSalt) {
    showProfile(profile);
  }
}

restoreProfileAccess();

$('restricted-open').addEventListener('click', () => {
  restrictedForm.reset();
  setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
  restrictedForm.hidden = false;
  $('restricted-error').hidden = true;
  $('restricted-success').hidden = true;
  restrictedDialog.showModal();
});

let restrictedRequest;
restrictedDialog.addEventListener('close', () => {
  restrictedRequest?.abort();
  restrictedForm.reset();
  setPasswordVisibility($('restricted-password'), $('restricted-password-toggle'), false);
});

restrictedForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('restricted-submit');
  const error = $('restricted-error');
  error.hidden = true;
  if (location.protocol === 'file:') {
    error.textContent = 'Abra o clone pelo servidor local para acessar a Área Restrita.';
    error.hidden = false;
    return;
  }

  const request = new AbortController();
  restrictedRequest = request;
  submit.disabled = true;
  try {
    const response = await fetch(restrictedForm.action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: $('restricted-email').value,
        password: $('restricted-password').value
      }),
      signal: request.signal
    });
    const result = await response.json();
    if (request.signal.aborted || !restrictedDialog.open || !activeProfile) return;
    if (!response.ok || result.authorized !== true) {
      throw new Error(result.error || 'Não foi possível verificar o acesso.');
    }
    administratorAuthorized = true;
    restrictedForm.reset();
    restrictedForm.hidden = true;
    $('restricted-success').hidden = false;
    $('restricted-success').focus();
  } catch (failure) {
    if (request.signal.aborted) return;
    error.textContent = failure instanceof SyntaxError
      ? 'O servidor da Área Restrita está indisponível.'
      : failure.message;
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

document.querySelectorAll('.plan-whatsapp[data-plan]').forEach((link) => link.addEventListener('click', (event) => {
  if (!activeProfile || !administratorAuthorized) return;
  event.preventDefault();
  activePlan = link.dataset.plan;
  applyWorkspaceTheme(activePlan);
  updateMonthlyUsage();
  $('plans-screen').hidden = true;
  $('activity-app').inert = false;
  $('welcome-user').setAttribute('tabindex', '-1');
  $('welcome-user').focus();
}));

function monthlyUsageKey() {
  const now = new Date();
  const month = `${now.getFullYear()}-${now.getMonth() + 1}`;
  return `activity-generator-usage:${activeProfile.email.trim().toLowerCase()}:${month}`;
}

function readMonthlyUsage(key) {
  return Number(localStorage.getItem(key)) || 0;
}

function updateMonthlyUsage() {
  const used = readMonthlyUsage(monthlyUsageKey());
  const limit = planLimits[activePlan];
  $('monthly-usage').textContent = `${used} de ${limit} atividades usadas neste mês.`;
  const meter = $('monthly-usage-meter');
  meter.max = limit;
  meter.value = Math.min(used, limit);
  meter.hidden = false;
}
window.addEventListener('pagehide', lockProfile);
window.addEventListener('pageshow', (event) => {
  if (event.persisted) restoreProfileAccess();
});
document.querySelectorAll('.password-toggle').forEach((button) => {
  const password = $(button.getAttribute('aria-controls'));
  button.addEventListener('click', () => {
    setPasswordVisibility(password, button, password.type === 'password');
  });
});

$('signup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  if (!form.reportValidity()) return;
  const submit = $('signup-submit');
  const error = $('signup-error');
  if (submit.disabled) return;
  const saved = loadProfile();
  const email = $('signup-email').value.trim();
  const name = saved?.name || $('signup-name').value.trim();
  const password = $('signup-password').value;
  error.hidden = true;
  if (!name || !email || password.length < 8) return;
  if (saved?.email && historyKey(email) !== historyKey(saved.email)) {
    error.textContent = 'Confira o e-mail do seu perfil.';
    error.hidden = false;
    return;
  }
  submit.disabled = true;
  const accessVersion = profileAccessVersion;
  try {
    const hasPassword = Boolean(saved?.passwordHash && saved?.passwordSalt);
    const salt = hasPassword ? Uint8Array.from(saved.passwordSalt) : crypto.getRandomValues(new Uint8Array(16));
    const passwordHash = await derivePasswordHash(password, salt);
    if (accessVersion !== profileAccessVersion) return;
    if (hasPassword && passwordHash !== saved.passwordHash) {
      error.textContent = 'Senha incorreta. Tente novamente.';
      error.hidden = false;
      return;
    }
    if (JSON.stringify(loadProfile()) !== JSON.stringify(saved)) {
      prepareProfileAccess();
      error.textContent = 'O perfil mudou em outra aba. Confira os dados e tente novamente.';
      error.hidden = false;
      return;
    }
    const profile = { name, email: saved?.email || email, passwordHash, passwordSalt: Array.from(salt), rememberAccess: true };
    localStorage.setItem(profileKey, JSON.stringify(profile));
    $('signup-password').value = '';
    showProfile(profile);
    $('plans-title').focus();
  } catch {
    if (accessVersion !== profileAccessVersion) return;
    error.textContent = 'Não foi possível verificar o perfil. Confira as permissões do navegador e tente novamente.';
    error.hidden = false;
  } finally {
    submit.disabled = false;
  }
});

function showToast(message) {
  const toast = $('toast');
  toast.textContent = message;
  toast.style.display = 'block';
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => { toast.style.display = 'none'; }, 2800);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function buildActivityText(activity, includeAnswerKey, settings) {
  const labels = labelsFor(settings);
  const lines = [
    `${labels.title} ${settings.materia.toLocaleUpperCase()}`,
    `${labels.subject}: ${settings.assunto}`,
    `${labels.year}: ${settings.ano} | ${labels.level}: ${settings.nivel}`,
    `${labels.name}: ______________________________ ${labels.date}: ____/____/______`,
    ''
  ];
  activity.questoes.forEach((question, index) => {
    lines.push(`${index + 1}. ${question.enunciado}`);
    question.alternativas?.forEach((option, optionIndex) => lines.push(`${String.fromCharCode(65 + optionIndex)}) ${option}`));
    if (!question.alternativas?.length) lines.push(`${labels.answer}: ______________________________________________`, '_________________________________________________________');
    lines.push('');
  });
  if (includeAnswerKey) {
    lines.push(`${labels.key}:`);
    activity.questoes.forEach((question, index) => lines.push(`${index + 1}. ${question.resposta}`));
  }
  return lines.join('\n');
}

function renderActivity(activity, settings) {
  const labels = labelsFor(settings);
  const questions = activity.questoes.map((question, index) => {
    const options = question.alternativas?.map((option, optionIndex) =>
      `<div class="option"><b>${String.fromCharCode(65 + optionIndex)})</b> ${escapeHtml(option)}</div>`
    ).join('') || `<div class="question-answer">${labels.answer}: __________________________________________________</div><div class="question-answer">___________________________________________________________</div>`;
    return `<div class="question"><strong>${index + 1}. ${escapeHtml(question.enunciado)}</strong>${options}</div>`;
  }).join('');
  const answerKey = settings.gabarito === 'sim'
    ? `<div class="answer-key"><b>${labels.key}</b><ol>${activity.questoes.map((question) => `<li>${escapeHtml(question.resposta)}</li>`).join('')}</ol></div>`
    : '';
  $('saida').innerHTML = `
    <div class="result-top"><div><h3>${labels.generated}</h3><p>${escapeHtml(settings.materia)} · ${escapeHtml(settings.ano)} · ${labels.level} ${escapeHtml(settings.nivel.toLowerCase())}</p></div><div class="actions"><button class="copy" id="copiar" type="button">${labels.copy}</button><button class="secondary" id="imprimir" type="button">${labels.print}</button></div></div>
    <div id="conteudoAtividade"><div class="print-brand"><img src="/logo-activity-generator.png" alt="Activity Generator"><span>Crie. Aprenda. Compartilhe.</span></div><div class="worksheet-title"><h2>${labels.title} ${escapeHtml(settings.materia.toLocaleUpperCase())}</h2><div><b>${labels.subject}:</b> ${escapeHtml(settings.assunto)}</div><div class="student-line">${labels.name}: __________________________________________ &nbsp; ${labels.date}: ____/____/______</div><div class="student-line">${labels.class}: __________________________</div></div>${questions}${answerKey}</div>`;
  document.querySelector('.result').hidden = false;
  $('saida').hidden = false;
  $('copiar').addEventListener('click', copyActivity);
  $('imprimir').addEventListener('click', () => window.print());
}

async function copyActivity() {
  try {
    await navigator.clipboard.writeText(currentActivityText);
    showToast('Atividade copiada! Agora cole no Word.');
  } catch {
    const textArea = document.createElement('textarea');
    textArea.value = currentActivityText;
    document.body.append(textArea);
    textArea.select();
    document.execCommand('copy');
    textArea.remove();
    showToast('Atividade copiada! Agora cole no Word.');
  }
}

function renderHistory() {
  $('historico').innerHTML = recentActivities.length
    ? recentActivities.map((item, index) => `<button class="history-card" type="button" data-history-index="${index}"><strong>${escapeHtml(item.settings.materia)} · ${escapeHtml(item.settings.assunto)}</strong><span>${escapeHtml(item.settings.ano)} · ${escapeHtml(new Date(item.createdAt).toLocaleString('pt-BR'))}</span><span class="history-open">Abrir atividade →</span></button>`).join('')
    : '<span class="history-empty">Suas atividades recentes aparecerão aqui.</span>';
  $('historico').querySelectorAll('[data-history-index]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = recentActivities[Number(button.dataset.historyIndex)];
      if (!item) return;
      renderActivity(item.activity, item.settings);
      currentActivityText = buildActivityText(item.activity, item.settings.gabarito === 'sim', item.settings);
      document.querySelector('.result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
}

async function generateActivity(event) {
  event.preventDefault();
  if (!activeProfile || !activePlan) return;
  const form = $('formulario');
  if (!form.reportValidity()) return;
  const button = $('gerar');
  if (button.disabled) return;
  const settings = {
    materia: $('materia').value,
    idioma: $('idioma').value,
    ano: $('ano').value,
    nivel: $('nivel').value,
    assunto: $('assunto').value.trim(),
    quantidade: Number($('quantidade').value),
    tipo: $('tipo').value,
    gabarito: $('gabarito').value
  };
  if (!settings.assunto) return;

  button.disabled = true;
  button.textContent = '⏳ Criando questões…';
  try {
    const usageKey = monthlyUsageKey();
    if (readMonthlyUsage(usageKey) >= planLimits[activePlan]) {
      throw new Error('Você atingiu o limite de atividades deste mês para este plano.');
    }
    const response = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings)
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Não foi possível gerar a atividade.');
    localStorage.setItem(usageKey, String(readMonthlyUsage(usageKey) + 1));
    if (!activeProfile || !activePlan) return;
    updateMonthlyUsage();
    renderActivity(payload.atividade, settings);
    currentActivityText = buildActivityText(payload.atividade, settings.gabarito === 'sim', settings);
    recentActivities.unshift({ activity: payload.atividade, settings, createdAt: new Date().toISOString() });
    recentActivities.splice(5);
    saveRecentActivities();
    renderHistory();
    showToast('Atividade criada! Confira as questões antes de usar.');
  } catch (error) {
    showToast(error.message || 'Não foi possível conectar ao servidor. Tente novamente.');
  } finally {
    button.disabled = false;
    button.textContent = '✨ Gerar atividade';
  }
}

$('formulario').addEventListener('submit', generateActivity);
$('assunto').addEventListener('input', updateTopicCount);
$('ir-para-criador').addEventListener('click', () => {
  $('materia').focus();
  $('criador').scrollIntoView({ behavior: 'smooth' });
});
$('limpar').addEventListener('click', () => {
  recentActivities.length = 0;
  saveRecentActivities();
  renderHistory();
  showToast('Lista limpa.');
});
