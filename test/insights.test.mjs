import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectBusinessData,businessInsights} from '../services/insights.mjs';
const sample={monthlyRevenue:20000,fixedCosts:8000,variableCostPercent:40,currentMarketingSpend:1000,averageTicket:200,projectInvestment:3000,monthlyProjectCost:500,projectLeads:100,projectConversion:10,horizon:6};
test('cenários calculam contribuição, exposição e equilíbrio sobre o período',()=>{
 const d=businessInsights(sample);assert.equal(d.baseline.operatingResultCents,300000);assert.equal(d.zeroSalesLossCents,600000);assert.equal(d.breakEvenSales,50);assert.equal(d.breakEvenLeads,500);
 assert.equal(d.scenarios[0].expectedSales,30);assert.equal(d.scenarios[0].netResultCents,-240000);
 assert.equal(d.scenarios[1].expectedSales,60);assert.equal(d.scenarios[1].revenueCents,1200000);assert.equal(d.scenarios[1].contributionCents,720000);assert.equal(d.scenarios[1].netResultCents,120000);
 assert.equal(d.scenarios[2].netResultCents,480000);
});
test('lacunas não viram zero e taxas ou períodos inválidos são rejeitados',()=>{
 const a=collectBusinessData({monthlyRevenue:'',projectInvestment:'0',projectConversion:'',horizon:''});assert.equal(a.monthlyRevenue,null);assert.equal(a.projectInvestment,0);assert.equal(businessInsights(a).baseline,null);assert.equal(businessInsights(a).scenarios.length,0);
 for(const b of [{projectConversion:101},{variableCostPercent:-1},{monthlyRevenue:'abc'},{horizon:1.5},{horizon:0},{projectLeads:100001},{monthlyRevenue:true}])assert.throws(()=>collectBusinessData(b));
});
test('zero conversão e margem zero não geram equilíbrio fictício',()=>{
 const zero=businessInsights({...sample,projectConversion:0});assert.equal(zero.breakEvenLeads,null);assert.equal(zero.scenarios[1].netResultCents,-600000);
 const margin=businessInsights({...sample,variableCostPercent:100});assert.equal(margin.breakEvenSales,null);assert.equal(margin.scenarios[1].netResultCents,-600000);
});
test('precisão de pequenas margens e limites de valores permanecem válidos',()=>{
 const d=businessInsights({...sample,averageTicket:.01,variableCostPercent:90,projectInvestment:.01,monthlyProjectCost:0});assert.equal(d.breakEvenSales,10);
 const max=businessInsights({...sample,averageTicket:1e7,projectLeads:1e5,projectConversion:100,horizon:36});assert.ok(max.scenarios.every(s=>Number.isSafeInteger(s.revenueCents)&&Number.isSafeInteger(s.netResultCents)));
});
