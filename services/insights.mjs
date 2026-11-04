export const numericFields = {
  operatingMonths:[0,1200],teamSize:[0,100000],monthlyRevenue:[0,1e7],fixedCosts:[0,1e7],variableCostPercent:[0,100],currentMarketingSpend:[0,1e7],averageTicket:[0,1e7],currentLeads:[0,1e7],currentConversion:[0,100],projectInvestment:[0,1e7],monthlyProjectCost:[0,1e7],projectLeads:[0,1e5],projectConversion:[0,100],horizon:[1,36]
};
export const businessFields=['region','website','socialProfile','offer','audience','differential','channels','salesProcess','competitors','projectDescription'];
export function collectBusinessData(input){
 const data={};
 for(const key of businessFields){const value=input[key];if(value===undefined||value===null||value===''){data[key]='';continue;}if(typeof value!=='string'||value.length>1500)throw new Error(`Confira o campo ${key}.`);data[key]=value.trim();}
 for(const [key,[min,max]]of Object.entries(numericFields)){const value=input[key];if(value===undefined||value===null||value===''){data[key]=null;continue;}if(!['number','string'].includes(typeof value)||String(value).trim()==='')throw new Error(`Número inválido: ${key}.`);const n=Number(value);if(!Number.isFinite(n)||n<min||n>max||(key==='horizon'&&!Number.isInteger(n)))throw new Error(`Confira o valor de ${key}.`);data[key]=n;}
 return data;
}
const has=(a,keys)=>keys.every(k=>typeof a[k]==='number'&&Number.isFinite(a[k]));
const cents=n=>Math.round(n*100);
export function businessInsights(a){
 const baselineKeys=['monthlyRevenue','fixedCosts','variableCostPercent','currentMarketingSpend'];
 const scenarioKeys=['averageTicket','variableCostPercent','projectInvestment','monthlyProjectCost','projectLeads','projectConversion','horizon'];
 const names={monthlyRevenue:'faturamento mensal',fixedCosts:'custos fixos',variableCostPercent:'percentual de custos variáveis',currentMarketingSpend:'gasto atual com marketing',averageTicket:'ticket médio',projectInvestment:'investimento inicial',monthlyProjectCost:'custo mensal adicional',projectLeads:'novos contatos por mês',projectConversion:'conversão prevista',horizon:'período da simulação'};
 const baseline=has(a,baselineKeys)?{revenueCents:cents(a.monthlyRevenue),variableCostCents:cents(a.monthlyRevenue*a.variableCostPercent/100),fixedCostCents:cents(a.fixedCosts),marketingCents:cents(a.currentMarketingSpend),operatingResultCents:cents(a.monthlyRevenue)-cents(a.monthlyRevenue*a.variableCostPercent/100)-cents(a.fixedCosts)-cents(a.currentMarketingSpend)}:null;
 const data={baseline,scenarios:[],missingBaseline:baselineKeys.filter(k=>!has(a,[k])).map(k=>names[k]),missingScenario:scenarioKeys.filter(k=>!has(a,[k])).map(k=>names[k]),risks:[],opportunities:[],assumptions:[],zeroSalesLossCents:null,breakEvenSales:null,breakEvenLeads:null,horizon:has(a,['horizon'])?a.horizon:null};
 if(baseline&&baseline.operatingResultCents<0)data.risks.push('Os valores informados indicam resultado operacional mensal negativo. Revise custos e margem antes de ampliar o investimento.');
 if(a.variableCostPercent===100)data.risks.push('Com custos variáveis de 100%, cada venda tem contribuição zero para cobrir custos fixos ou o projeto.');
 if(a.presence==='Só redes sociais')data.risks.push('A presença informada depende de redes sociais. Avalie um canal próprio para apresentar a oferta e medir contatos.');
 if(!a.currentLeads&&a.currentLeads!==0)data.risks.push('O volume atual de contatos não foi informado; ainda falta uma base para comparar a aquisição.');
 if(a.currentConversion===0)data.opportunities.push('A conversão atual informada é zero. Investigue oferta, qualidade dos contatos e atendimento antes de aumentar o tráfego.');
 if(a.goal==='Automatizar atendimento')data.opportunities.push('Mapeie tempo de resposta e tarefas repetitivas para escolher um processo de atendimento que possa ser automatizado.');
 if(a.audience)data.opportunities.push('Use o público descrito para validar uma oferta específica e acompanhar a conversão por canal.');
 if(data.missingScenario.length===0){
  const contributionNumerator=cents(a.averageTicket)*(10000-Math.round(a.variableCostPercent*100));
  const totalCost=cents(a.projectInvestment)+cents(a.monthlyProjectCost)*a.horizon;
  data.zeroSalesLossCents=totalCost;data.breakEvenSales=contributionNumerator>0?Math.ceil(totalCost*10000/contributionNumerator):null;
  data.breakEvenLeads=contributionNumerator>0&&a.projectConversion>0?Math.ceil(data.breakEvenSales/(a.projectConversion/100)):null;
  data.scenarios=[['Conservador',.5],['Referência',1],['Expansão',1.5]].map(([name,multiplier])=>{
   const monthlyLeads=a.projectLeads*multiplier,expectedSales=monthlyLeads*a.projectConversion/100*a.horizon;
   const revenueCents=cents(expectedSales*a.averageTicket),contributionCents=cents(expectedSales*a.averageTicket*(1-a.variableCostPercent/100));
   const netResultCents=contributionCents-totalCost;
   return {name,multiplier,monthlyLeads,expectedSales,revenueCents,contributionCents,totalCostCents:totalCost,netResultCents,roiPercent:totalCost>0?netResultCents/totalCost*100:null};
  });
  data.assumptions=[`Período de ${a.horizon} meses. O volume mensal adicional de contatos varia em 50%, 100% e 150% do valor informado. Esses fatores são testes de sensibilidade, não probabilidades.`,`Conversão de ${a.projectConversion}% e ticket de R$ ${a.averageTicket.toFixed(2)} constantes. O percentual de custos variáveis também é mantido.`,`O investimento inicial entra uma vez e o custo mensal adicional entra em todos os meses. O resultado do projeto é incremental e não inclui o faturamento atual.`,`Vendas são valores esperados e podem ser fracionários. Não foram modelados sazonalidade, financiamento, inadimplência, tempo de implantação ou custos que você não informou. Inclua impostos e taxas no percentual variável.`];
 }
 data.risks.push('O orçamento do projeto e as estimativas de contatos precisam ser validados com o consultor antes de contratar.');
 return data;
}
