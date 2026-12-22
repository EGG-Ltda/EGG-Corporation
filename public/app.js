const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=n=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(n/100);
let config={},step=0,currentResult=null,consultant=null,leads=[],stages=[],selectedLead,timer;
const sessionKey='miru-intake-access';
function credentials(){let value;try{value=JSON.parse(sessionStorage.getItem(sessionKey));}catch{}if(!value){value={requestId:crypto.randomUUID(),accessToken:Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('')};sessionStorage.setItem(sessionKey,JSON.stringify(value));}return value;}
async function api(route,{method='GET',body,owner=false,signal}={}){const headers={'Content-Type':'application/json'};if(owner)headers.Authorization='Bearer '+credentials().accessToken;const r=await fetch('/api'+route,{method,headers,signal,body:body?JSON.stringify(body):undefined});const d=await r.json();if(!r.ok){if(r.status===401&&consultant){consultant=null;resetAccountSecrets();$('#admin-dashboard').classList.add('hidden');$('#admin-auth').classList.remove('hidden');}throw new Error(d.error);}return d;}
function toast(s){$('#toast').textContent=s;$('#toast').classList.remove('hidden');clearTimeout(timer);timer=setTimeout(()=>$('#toast').classList.add('hidden'),5000);}
async function busy(button,task){button.disabled=true;try{await task();}catch(e){toast(e.message);}finally{button.disabled=false;}}
function show(name) {
  const publicView = name === 'public' || name === 'intake';
  ['public','intake'].forEach(page => $('#'+page+'-page').classList.toggle('hidden',!publicView));
  ['result','consultant'].forEach(page => $('#'+page+'-page').classList.toggle('hidden',page!==name));
  $('#site-footer').classList.toggle('hidden',!publicView);
  if (name === 'intake') {
    $('#intake-page').scrollIntoView({behavior:'smooth',block:'start'});
  } else {
    window.scrollTo({top:0,behavior:'smooth'});
  }
}
document.body.classList.toggle('dark',localStorage.getItem('miru-theme')==='dark');
$('#theme').onclick=()=>{document.body.classList.toggle('dark');localStorage.setItem('miru-theme',document.body.classList.contains('dark')?'dark':'light');};
const totalSteps=$$('[data-step]').length;
function renderStep(){ $$('[data-step]').forEach(e=>{const active=Number(e.dataset.step)===step;e.classList.toggle('hidden',!active);e.disabled=!active;});$$('[data-step-label]').forEach(e=>e.classList.toggle('current',Number(e.dataset.stepLabel)===step));$('#previous-step').classList.toggle('hidden',step===0);$('#next-step').classList.toggle('hidden',step===totalSteps-1);$('#submit-intake').classList.toggle('hidden',step!==totalSteps-1);$('#step-count').textContent=`Etapa ${step+1} de ${totalSteps}`;$('#form-progress').style.width=((step+1)/totalSteps*100)+'%';$('#intake-error').textContent='';}
function validStep(){for(const el of $(`[data-step="${step}"]`).querySelectorAll('input,select,textarea'))if(!el.reportValidity())return false;return true;}
$$('[data-start]').forEach(b=>b.onclick=()=>{if(currentResult){show('result');return;}show('intake');renderStep();});$('#back-home').onclick=()=>show('public');$('#next-step').onclick=()=>{if(validStep()){step++;renderStep();}};$('#previous-step').onclick=()=>{step--;renderStep();};
$('#intake-form').onsubmit=async e=>{e.preventDefault();if(step<totalSteps-1){$('#next-step').click();return;}if(!validStep())return;const b=e.submitter;b.disabled=true;b.textContent='Salvando e confirmando o envio…';try{const payload={...credentials()};$$('#intake-form input,#intake-form select,#intake-form textarea').forEach(el=>{if(el.name)payload[el.name]=el.type==='checkbox'?el.checked:el.value;});currentResult=await api('/leads',{method:'POST',body:payload});const c=credentials();sessionStorage.setItem(sessionKey,JSON.stringify({...c,id:currentResult.id}));renderResult();show('result');}catch(error){$('#intake-error').textContent=error.message;}finally{b.disabled=false;b.textContent='Enviar diagnóstico';}};
function diagnosisHTML(d){return `<div class="result-grid"><article class="panel diagnosis"><span class="source-tag">${d.source==='ai'?'ANÁLISE COM IA':'LEITURA INICIAL · FORMULÁRIO'}</span><h2>${esc(d.service)}</h2><p>${esc(d.summary)}</p><p><strong>Próximo passo</strong><br>${esc(d.nextStep)}</p></article><article class="panel"><span class="eyebrow">PRIORIDADES PARA A CONVERSA</span><ol class="priorities">${d.priorities.map((p,i)=>`<li><span>0${i+1}</span>${esc(p)}</li>`).join('')}</ol></article></div>${insightsHTML(d.insights)}`;}
const decimal=n=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:2}).format(n);
function insightsHTML(i){if(!i)return '<p class="data-gap">Este diagnóstico foi criado antes da coleta ampliada de dados. Revise os números com o consultor para gerar cenários.</p>';
 const metric=(title,value,note,kind='')=>`<article class="insight-metric"><span>${title}</span><strong class="${kind}">${value}</strong><small>${note}</small></article>`;
 const baseline=i.baseline?`<div class="insight-metrics">${metric('Faturamento mensal informado',money(i.baseline.revenueCents),'Mês típico informado no formulário.')}${metric('Custos mensais considerados',money(i.baseline.variableCostCents+i.baseline.fixedCostCents+i.baseline.marketingCents),'Variáveis + fixos + marketing.')}${metric('Resultado operacional estimado',money(i.baseline.operatingResultCents),'Antes de despesas não informadas e efeitos financeiros.',i.baseline.operatingResultCents>=0?'positive':'negative')}</div>`:`<p class="data-gap">Para estimar o resultado atual, faltam: ${esc(i.missingBaseline.join(', '))}. Campos em branco não são tratados como zero.</p>`;
 const scenarios=i.scenarios.length?`<div class="insight-table-wrap"><table class="insight-table"><caption class="source-label">Resultados incrementais no período de ${i.horizon} meses</caption><thead><tr><th>Cenário</th><th>Contatos/mês</th><th>Vendas esperadas</th><th>Receita adicional</th><th>Custos do projeto</th><th>Ganho / perda</th></tr></thead><tbody>${i.scenarios.map(s=>`<tr><td>${esc(s.name)} (${s.multiplier*100}%)</td><td>${decimal(s.monthlyLeads)}</td><td>${decimal(s.expectedSales)}</td><td>${money(s.revenueCents)}</td><td>${money(s.totalCostCents)}</td><td class="${s.netResultCents>=0?'positive':'negative'}">${money(s.netResultCents)}</td></tr>`).join('')}</tbody></table></div><p class="form-note">Ganho/perda = receita adicional menos custos variáveis das vendas, investimento inicial e custos mensais do projeto. A coluna “custos do projeto” reúne apenas investimento e custos mensais adicionais.</p><div class="insight-metrics">${metric('Exposição se não houver vendas',money(i.zeroSalesLossCents),'Investimento e custos adicionais informados, no período.','negative')}${metric('Vendas para cobrir o projeto',i.breakEvenSales===null?'Sem equilíbrio':decimal(i.breakEvenSales),'Vendas adicionais necessárias em todo o período, com a margem informada.')}${metric('Contatos para cobrir o projeto',i.breakEvenLeads===null?'Não calculável':decimal(i.breakEvenLeads),'Considera a conversão prevista. Revisar com o consultor.')}</div><details><summary class="quiet-link">Ver hipóteses e método de cálculo</summary><ul class="insight-notes">${i.assumptions.map(a=>`<li>${esc(a)}</li>`).join('')}</ul></details>`:`<p class="data-gap">Ainda não há dados suficientes para simular ganho ou perda do projeto. Faltam: ${esc(i.missingScenario.join(', '))}. O consultor pode ajudar a estimar essas hipóteses.</p>`;
 return `<section class="panel insight-section"><div class="insight-heading"><div><span class="eyebrow">EGG INSIGHTS · NÚMEROS COM CONTEXTO</span><h2>O negócio hoje.</h2></div><button class="insight-print" data-print>Imprimir relatório ↗</button></div>${baseline}<div class="insight-heading"><div><h2>O projeto em três cenários.</h2><p>Simulação por hipóteses informadas. Os cenários não são uma previsão de vendas.</p></div></div>${scenarios}<div class="insight-columns"><div><h3>Pontos de atenção</h3><ul>${i.risks.map(r=>`<li>${esc(r)}</li>`).join('')}</ul></div><div><h3>Oportunidades para investigar</h3>${i.opportunities.length?`<ul>${i.opportunities.map(o=>`<li>${esc(o)}</li>`).join('')}</ul>`:'<p>Revise as prioridades do diagnóstico com o consultor para definir as próximas ações.</p>'}</div></div></section>`;
}
document.addEventListener('click',e=>{if(e.target.closest('[data-print]')){document.querySelectorAll('.insight-section details').forEach(d=>d.open=true);window.print();}});
let deliveryTimer;
let deliveryChecks = 0;
function renderDelivery(delivery) {
  clearTimeout(deliveryTimer);
  const status = delivery?.status || 'unavailable';
  $('#delivery-status').dataset.state = status;
  const sent = status === 'sent';
  $('#delivery-title').textContent = sent ? 'Diagnóstico enviado por e-mail' : 'Respostas salvas. Envio ainda não confirmado.';
  $('#delivery-message').textContent = sent
    ? 'O servidor de e-mail confirmou o envio das suas respostas à equipe EGG.'
    : status === 'pending'
      ? 'Suas respostas já estão no painel. Estamos aguardando a confirmação do envio por e-mail.'
      : 'Suas respostas estão no painel, mas o envio por e-mail ainda precisa ser confirmado. Você pode tentar novamente. A equipe pode verificar o envio na área protegida.';
  $('#retry-delivery').classList.toggle('hidden',sent);
  if (status === 'pending' && deliveryChecks < 12) {
    deliveryTimer = setTimeout(async () => {
      if ($('#result-page').classList.contains('hidden')) return;
      deliveryChecks++;
      try {
        const result = await api('/results/'+currentResult.id,{owner:true});
        currentResult.delivery = result.delivery;
        renderDelivery(result.delivery);
      } catch {
        $('#delivery-message').textContent = 'Ainda não foi possível confirmar o envio. Suas respostas foram salvas; tente verificar novamente.';
      }
    },5000);
  }
}
$('#retry-delivery').onclick = () => busy($('#retry-delivery'),async () => {
  clearTimeout(deliveryTimer);
  const result = await api('/results/'+currentResult.id+'/delivery',{method:'POST',body:{},owner:true});
  currentResult.delivery = result.delivery;
  deliveryChecks = 0;
  renderDelivery(result.delivery);
});
function renderResult(){const r=currentResult;renderDelivery(r.delivery);$('#diagnosis-content').innerHTML=diagnosisHTML(r.diagnosis);$('#result-offer').textContent=`Consultoria de ${config.durationMinutes} minutos para discutir seu projeto · ${(config.priceCents?money(config.priceCents):'Valor a combinar')}. O consultor confirma o horário com você.`;$('#request-consultation').classList.toggle('hidden',!!r.consultation);$('#booking-status').textContent=r.consultation?`Consulta: ${r.consultation.status}. Pagamento: ${r.consultation.payment}.`:'O diagnóstico é o primeiro passo. A consultoria de 45 minutos é um serviço separado do desenvolvimento.';$('#checkout').classList.toggle('hidden',!config.checkoutUrl||!r.consultation);if(config.checkoutUrl)$('#checkout').href=config.checkoutUrl;
 const wa=$('#consultant-whatsapp');wa.classList.toggle('hidden',!config.whatsappNumber);if(config.whatsappNumber)wa.href=`https://wa.me/${config.whatsappNumber}?text=${encodeURIComponent(`Olá! Fiz o diagnóstico EGG #${r.id} e gostaria de conversar sobre um site, sistema ou automação para minha empresa.`)}`;$('#contact-status').textContent=config.whatsappNumber?'O WhatsApp abre com uma mensagem pronta. Você decide quando enviar.':'Seu interesse fica registrado para o consultor entrar em contato. O contato direto estará disponível quando o canal for configurado.';}
$('#request-consultation').onclick=()=>busy($('#request-consultation'),async()=>{const d=await api(`/results/${currentResult.id}/consultation`,{method:'POST',body:{},owner:true});currentResult.consultation=d.consultation;renderResult();toast('Consulta solicitada. Aguarde a confirmação do consultor.');});
function renderAdmin(){const count=s=>leads.filter(l=>l.stage===s).length;const stats=[['Oportunidades',leads.length],['Novos contatos',count('Novo')],['Consultas solicitadas',leads.filter(l=>l.consultation).length],['Negócios fechados',count('Fechado')]];$('#admin-stats').innerHTML=stats.map(([name,n])=>`<article class="stat"><span>${name}</span><strong>${String(n).padStart(2,'0')}</strong></article>`).join('');const q=$('#lead-search').value.toLowerCase(),stage=$('#stage-filter').value;const visible=leads.filter(l=>(!stage||l.stage===stage)&&[l.company,l.name,l.email].join(' ').toLowerCase().includes(q));$('#lead-list').innerHTML=visible.map(l=>`<article class="lead-row"><div class="lead-avatar">${esc(l.company[0].toUpperCase())}</div><div class="lead-main"><strong>${esc(l.company)}</strong><small>${esc(l.name)} · ${esc(l.diagnosis.service)}</small></div><span class="lead-stage">${esc(l.stage)}</span><span class="lead-date">${new Date(l.created_at).toLocaleDateString('pt-BR')}</span><button data-lead="${l.id}">Ver diagnóstico ↗</button></article>`).join('')||'<div class="empty"><h3>Uma boa conversa começa por aqui.</h3><p>Os diagnósticos enviados pelo site aparecem neste painel. Nenhum contato encontrado.</p></div>';}
async function refresh(){const d=await api('/leads');leads=d.leads;stages=d.stages;const old=$('#stage-filter').value;$('#stage-filter').innerHTML='<option value="">Todas as etapas</option>'+stages.map(s=>`<option>${esc(s)}</option>`).join('');$('#stage-filter').value=old;renderAdmin();}
async function enterAdmin(){ resetAccountSecrets(); $('#admin-auth').classList.add('hidden');$('#admin-dashboard').classList.remove('hidden');$('#consultant-name').textContent=`Olá, ${consultant.name}. ${roleName(consultant.role)} · EGG`;$('.master-only').forEach(e=>e.classList.toggle('hidden',!isMaster())); $('#notification-form').querySelectorAll('input,button').forEach(el=>el.disabled=!isMaster()); $('#retry-notifications').classList.toggle('hidden',!isMaster());workspace('opportunities');await refresh();}
function setMasterSignup(enabled) {
  const field = $('#master-name input');
  $('#master-name').classList.toggle('hidden', !enabled);
  field.disabled = !enabled;
  field.required = enabled;
  $('#login-identifier-label span').textContent = enabled ? 'E-mail' : 'Usuário ou e-mail';
  $('#login-form [name=email]').type = enabled ? 'email' : 'text';
  const password = $('#login-form [name=password]');
  password.autocomplete = enabled ? 'new-password' : 'current-password';
  password.minLength = enabled ? 10 : 0;
  $('#login-button').textContent = enabled ? 'Criar conta Master →' : 'Entrar no painel →';
}
function showLoginMfa(required) {
  const field = $('#login-mfa');
  field.classList.toggle('hidden',!required);
  field.querySelector('input').disabled = !required;
  field.querySelector('input').required = required;
}
$('#login-form').onsubmit = async e => {
  e.preventDefault();
  const button = e.submitter;
  button.disabled = true;
  try {
    const data = Object.fromEntries(new FormData(e.target));
    if (config.needsSetup) {
      await api('/setup',{method:'POST',body:data});
      e.target.elements.password.value = '';
      $('#login-error').textContent = 'Abra o link enviado ao seu e-mail neste mesmo navegador.';
      return;
    }
    const result = await api('/login',{method:'POST',body:{identifier:data.email,password:data.password,code:data.code}});
    if (result.mfaRequired) {
      showLoginMfa(true);
      $('#login-error').textContent = 'Digite o código do autenticador ou o código de recuperação.';
      e.target.elements.code.focus();
      return;
    }
    consultant = result;
    e.target.reset();
    showLoginMfa(false);
    $('#login-error').textContent = '';
    await enterAdmin();
  } catch (error) {
    $('#login-error').textContent = error.message;
  } finally {
    button.disabled = false;
  }
};
let inviteToken;
$('#activate-team').onsubmit = async e => {
  e.preventDefault();
  e.submitter.disabled = true;
  try {
    await api('/team/activate',{method:'POST',body:{...Object.fromEntries(new FormData(e.target)),invite:inviteToken}});
    inviteToken = null;
    $('#login-button').disabled = false;
    e.target.reset();
    e.target.classList.add('hidden');
    $('#login-form').classList.remove('hidden');
    $('#team-login-help').textContent = 'Entre com seu usuário e senha.';
    $('#login-error').textContent = 'Cadastro concluído. Entre com seu novo usuário.';
  } catch (error) {
    $('#activate-error').textContent = error.message;
  } finally {
    e.submitter.disabled = false;
  }
};
$('#logout').onclick=()=>busy($('#logout'),async()=>{await api('/logout',{method:'POST',body:{}});consultant=null;leads=[];resetAccountSecrets();$('#admin-dashboard').classList.add('hidden');$('#admin-auth').classList.remove('hidden');$('#login-error').textContent='';$('#login-button').textContent='Entrar no painel →';});
$('#refresh').onclick=()=>busy($('#refresh'),refresh);$('#lead-search').oninput=renderAdmin;$('#stage-filter').onchange=renderAdmin;
const isMaster = () => consultant?.role === 'owner';
const roleName = role => role === 'owner' ? 'Master' : 'Equipe';
function workspace(name){if (name === 'account') { const fields = $('#account-password-form').elements; fields.name.value = consultant.name; fields.email.value = consultant.email; fields.username.value = consultant.username || ''; renderMfa(); }['opportunities','team','notifications','account'].forEach(n=>$('#workspace-'+n).classList.toggle('hidden',n!==name));$$('[data-workspace]').forEach(b=>b.classList.toggle('selected',b.dataset.workspace===name));}
$$('[data-workspace]').forEach(b=>b.onclick=()=>busy(b,async()=>{workspace(b.dataset.workspace);if(b.dataset.workspace==='team')await refreshTeam();if(b.dataset.workspace==='notifications')await refreshNotifications();}));
async function refreshTeam(){const d=await api('/team');$('#team-list').innerHTML=d.users.map(u=>`<article class="team-user"><div class="user-identity"><strong>${esc(u.name)} ${u.id===consultant.id?'<span>(você)</span>':''}</strong><small>${esc(u.email)}</small><span class="source-tag">${roleName(u.role)} · ${!u.active?'Desativado':u.pending?'Convite pendente':'Ativo'}</span></div>${!isMaster()||u.role==='owner'||u.id===consultant.id?'<p class="form-note">Acesso protegido. A senha pode ser alterada em Minha conta.</p>':`<form data-team-user="${u.id}"><div class="form-grid"><label>Nova senha (opcional)<input type="password" name="password" minlength="10" maxlength="200" autocomplete="new-password" placeholder="Manter senha atual"></label></div><label class="check-label"><input name="active" type="checkbox"${u.active?' checked':''}><span>Acesso ativo</span></label><button class="button outline">Salvar acesso</button>${u.pending&&u.active?`<button type="button" class="button outline" data-renew-invite="${esc(u.email)}">Gerar novo link</button>`: ''}<small class="field-help">Alterações encerram as sessões atuais desse usuário.</small></form>`}</article>`).join('');}
$('#create-user-form').onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{const {invite}=await api('/team',{method:'POST',body:Object.fromEntries(new FormData(e.target))});e.target.reset();showTeamInvite(invite);await refreshTeam();});};
function showTeamInvite(invite) {
  const link = $('#team-invite-link');
  link.value = new URL('/equipe#convite='+invite,location.origin).href;
  $('#team-invite-result').classList.remove('hidden');
  link.focus();
  link.select();
}
$('#team-list').onclick = e => {
  const button = e.target.closest('[data-renew-invite]');
  if (!button) return;
  busy(button,async () => {
    const {invite} = await api('/team',{method:'POST',body:{email:button.dataset.renewInvite,renew:true}});
    showTeamInvite(invite);
  });
};
$('#team-list').onsubmit=e=>{const f=e.target.closest('[data-team-user]');if(!f)return;e.preventDefault();busy(e.submitter,async()=>{const payload=Object.fromEntries(new FormData(f));payload.active=f.elements.active.checked;await api('/team/'+f.dataset.teamUser,{method:'PATCH',body:payload});await refreshTeam();toast('Acesso atualizado.');});};
async function refreshNotifications(){const d=await api('/notifications');$('#notification-form [name=recipient]').value=d.settings.recipient;$('#notification-form [name=enabled]').checked=!!d.settings.enabled;$('#smtp-status').textContent=d.smtpConfigured?'Servidor de envio configurado. Salve o destino e envie um teste.':'O servidor de envio ainda precisa ser configurado. Você pode salvar o destino; os avisos ficam pendentes até a configuração SMTP na VPS.';const labels={pending:'Pendentes',sent:'Aceitos pelo servidor de e-mail',failed:'Com falha'};$('#notification-counts').textContent=d.counts.map(c=>`${labels[c.status]}: ${c.count}`).join(' · ')||'Nenhum aviso registrado.';$('#notification-history').innerHTML=d.recent.map(n=>`<article class="notification-entry"><strong>Diagnóstico #${n.lead_id}</strong><span class="source-tag">${esc(labels[n.status])}</span><small>${esc(n.recipient)} · ${new Date(n.created_at).toLocaleString('pt-BR')}</small>${n.last_error?`<p class="error">${esc(n.last_error)}</p>`:''}</article>`).join('')||'<p class="form-note">O histórico começa com os novos formulários recebidos após ativar os avisos.</p>';}
$('#notification-form').onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{await api('/notifications',{method:'PUT',body:{recipient:e.target.elements.recipient.value,enabled:e.target.elements.enabled.checked}});await refreshNotifications();toast('Configuração de avisos salva.');});};
$('#test-notification').onclick=()=>busy($('#test-notification'),async()=>{await api('/notifications/test',{method:'POST',body:{}});toast('Teste aceito pelo servidor de e-mail. Confira a caixa de entrada.');});
$('#retry-notifications').onclick=()=>busy($('#retry-notifications'),async()=>{await api('/notifications/retry',{method:'POST',body:{}});await refreshNotifications();toast('Pendências colocadas na fila para nova tentativa.');});
$('#refresh-notifications').onclick=()=>busy($('#refresh-notifications'),refreshNotifications);
let mfaSetup = false;
function resetAccountSecrets() {
  mfaSetup = false;
  $('#mfa-form').reset();
  $('#mfa-secret input').value = '';
  $('#mfa-recovery input').value = '';
  $('#mfa-recovery').classList.add('hidden');
  $('#team-invite-link').value = '';
  $('#team-invite-result').classList.add('hidden');
}
function renderMfa() {
  const enabled = consultant.mfaEnabled;
  $('#mfa-status').textContent = enabled ? 'Autenticador ativo.' : 'Adicione uma segunda etapa de verificação à sua conta.';
  $('#mfa-secret').classList.toggle('hidden',!mfaSetup);
  const needsCode = enabled || mfaSetup;
  $('#mfa-code').classList.toggle('hidden',!needsCode);
  const input = $('#mfa-form').elements.code;
  input.disabled = !needsCode;
  input.required = needsCode;
  $('#mfa-submit').textContent = enabled ? 'Desativar autenticador' : mfaSetup ? 'Confirmar e ativar' : 'Configurar autenticador';
}
$('#mfa-form').onsubmit = e => {
  e.preventDefault();
  busy(e.submitter,async () => {
    const action = consultant.mfaEnabled ? 'disable' : mfaSetup ? 'enable' : 'start';
    const result = await api('/account/mfa',{method:'POST',body:{...Object.fromEntries(new FormData(e.target)),action}});
    if (action === 'start') {
      mfaSetup = true;
      $('#mfa-secret input').value = result.secret;
    } else {
      mfaSetup = false;
      e.target.reset();
      consultant.mfaEnabled = result.mfaEnabled;
      $('#mfa-recovery input').value = result.recoveryCode || '';
      $('#mfa-recovery').classList.toggle('hidden',!result.recoveryCode);
    }
    renderMfa();
  });
};
$('#account-password-form').onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{consultant=await api('/account',{method:'PATCH',body:Object.fromEntries(new FormData(e.target))});e.target.elements.currentPassword.value='';e.target.elements.password.value='';$('#consultant-name').textContent=consultant.name+' · '+roleName(consultant.role)+' · EGG';toast('Conta atualizada.');});};
function openLead(id){const l=leads.find(l=>l.id===id);if(!l)return;selectedLead=id;$('#lead-title').textContent=l.company;const answers={segment:'Segmento',presence:'Presença digital',goal:'Objetivo',budget:'Investimento considerado',urgency:'Quando quer começar',challenge:'Desafio informado',region:'Região atendida',website:'Site',socialProfile:'Perfil comercial',offer:'Oferta',audience:'Público ideal',differential:'Diferencial',channels:'Canais de aquisição',salesProcess:'Processo de venda',competitors:'Concorrentes',projectDescription:'Projeto considerado',operatingMonths:'Meses de operação',teamSize:'Pessoas na equipe',monthlyRevenue:'Faturamento mensal (R$)',fixedCosts:'Custos fixos (R$)',variableCostPercent:'Custos variáveis (%)',currentMarketingSpend:'Marketing atual/mês (R$)',averageTicket:'Ticket médio (R$)',currentLeads:'Contatos atuais/mês',currentConversion:'Conversão atual (%)',projectInvestment:'Investimento inicial (R$)',monthlyProjectCost:'Custo adicional/mês (R$)',projectLeads:'Novos contatos previstos/mês',projectConversion:'Conversão prevista (%)',horizon:'Período do cenário (meses)'};$('#lead-detail').innerHTML=`<div class="detail-meta"><p><strong>Contato</strong>${esc(l.name)}<br>${esc(l.email)}</p><p><strong>WhatsApp informado</strong>${esc(l.phone)}</p></div><div class="detail-actions"><a class="button outline" target="_blank" rel="noopener noreferrer" href="https://wa.me/${l.phone.length<=11?'55'+l.phone:l.phone}?text=${encodeURIComponent(`Olá, ${l.name}! Sou da EGG e gostaria de conversar sobre o diagnóstico da ${l.company}.`)}">Conversar no WhatsApp ↗</a><a class="button outline" href="mailto:${encodeURIComponent(l.email)}">Enviar e-mail ↗</a></div>${diagnosisHTML(l.diagnosis)}<section class="detail-section"><h3>Contexto do negócio</h3><div class="detail-meta">${Object.entries(answers).map(([k,v])=>`<p><strong>${v}</strong>${esc(l.answers[k]===null||l.answers[k]===undefined||l.answers[k]===''?'Não informado':l.answers[k])}</p>`).join('')}</div><p class="source-label">Contato autorizado no formulário. IA: ${l.ai_consent?'autorizada':'não autorizada'}.</p><h3>Perguntas para aprofundar</h3><ul>${l.diagnosis.questions.map(q=>`<li>${esc(q)}</li>`).join('')}</ul></section><form id="lead-form" class="detail-section"><h3>Acompanhamento</h3><label>Etapa<select name="stage">${stages.map(s=>`<option${s===l.stage?' selected':''}>${esc(s)}</option>`).join('')}</select></label><label>Notas do consultor<textarea name="notes" rows="4" maxlength="4000">${esc(l.notes)}</textarea></label><button class="button primary">Salvar acompanhamento →</button></form>${l.consultation?`<form id="consultation-form" class="detail-section"><h3>Consulta solicitada</h3><p>Atualize apenas após combinar o horário e verificar o recebimento no provedor de pagamento.</p><div class="form-grid"><label>Consulta<select name="status">${['Solicitada','Agendada','Concluída','Cancelada'].map(s=>`<option${l.consultation.status===s?' selected':''}>${s}</option>`).join('')}</select></label><label>Pagamento<select name="payment">${['Pendente','Confirmado manualmente','Estornado'].map(s=>`<option${l.consultation.payment===s?' selected':''}>${s}</option>`).join('')}</select></label></div><button class="button outline">Salvar consulta →</button></form>`:'<p>Nenhuma consulta solicitada por este contato.</p>'}`;
 $('#lead-form').onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{await api('/leads/'+id,{method:'PATCH',body:Object.fromEntries(new FormData(e.target))});await refresh();toast('Acompanhamento atualizado.');});};
 if($('#consultation-form'))$('#consultation-form').onsubmit=e=>{e.preventDefault();busy(e.submitter,async()=>{await api('/consultations/'+l.consultation.id,{method:'PATCH',body:Object.fromEntries(new FormData(e.target))});await refresh();toast('Consulta atualizada.');});};if(!$('#lead-dialog').open)$('#lead-dialog').showModal();}
$('#lead-list').onclick=e=>{const b=e.target.closest('[data-lead]');if(b)openLead(Number(b.dataset.lead));};$('#close-lead').onclick=()=>$('#lead-dialog').close();
(async()=>{
const callbackUrl = new URL(location.href);
const authError = callbackUrl.searchParams.has('error') ||
  new URLSearchParams(callbackUrl.hash.slice(1)).has('error');
if (callbackUrl.pathname === '/' && (callbackUrl.searchParams.has('code') || authError)) {
  callbackUrl.pathname = '/equipe';
  history.replaceState(null, '', callbackUrl);
}
const isTeamPage = ['/consultor','/equipe'].includes(location.pathname);
if (isTeamPage) {
  show('consultant');
  $('#login-button').disabled = true;
  $('#login-error').textContent = 'Conectando ao servidor…';
}
try{config=await api('/config', {signal: AbortSignal.timeout(12000)});$('#offer-price').innerHTML=esc((config.priceCents?money(config.priceCents):'Valor a combinar'))+'<span>/ consulta</span>';if(isTeamPage){
setMasterSignup(config.needsSetup && config.masterSignupAvailable);
const pendingInvite = new URLSearchParams(location.hash.slice(1)).get('convite');
if (!config.needsSetup && /^[a-f0-9]{64}$/.test(pendingInvite || '')) {
  inviteToken = pendingInvite;
  history.replaceState(null,'',location.pathname+location.search);
  $('#login-form').classList.add('hidden');
  $('#activate-team').classList.remove('hidden');
  $('#team-login-help').textContent = 'Preencha o e-mail autorizado e escolha seu usuário e sua senha.';
  return;
}
$('#login-button').disabled = false;
$('#login-error').textContent = '';
if(config.needsSetup){
  if (!config.masterSignupAvailable) {
    $('#login-button').disabled = true;
    $('#login-error').textContent = 'O primeiro acesso está aguardando a configuração do e-mail Master.';
  }
  const url = new URL(location.href);
  const code = url.searchParams.get('code');
  if (authError) {
    for (const key of ['error','error_code','error_description']) url.searchParams.delete(key);
    url.hash = '';
    history.replaceState(null,'',url);
    $('#login-error').textContent = 'O link de confirmação expirou ou já foi usado. Solicite outro link pelo formulário.';
  } else if (code) {
    url.searchParams.delete('code');
    history.replaceState(null,'',url);
    try {
      await api('/setup/confirm',{method:'POST',body:{code}});
      config.needsSetup = false;
      setMasterSignup(false);
      $('#login-error').textContent = 'Conta Master criada. Entre com seu e-mail e sua senha.';
    } catch(error) {
      $('#login-error').textContent = error.message;
    }
  }
}try{consultant=await api('/me');await enterAdmin();}catch{}}else{const c=credentials();if(c.id){try{currentResult=await api('/results/'+c.id,{owner:true});renderResult();show('result');}catch{sessionStorage.removeItem(sessionKey);}}}renderStep();}catch(e){
  const message = 'Não foi possível conectar ao servidor. Atualize a página para tentar novamente.';
  if (isTeamPage) {
    $('#login-error').textContent = message;
  } else {
    toast(message);
  }
}})();
