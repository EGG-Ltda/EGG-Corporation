import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialDiagnosis,analyzeWithAI} from '../services/diagnosis.mjs';
test('análise usa saída estruturada e rejeita resposta incompleta',async()=>{
 const original=globalThis.fetch;const answers={presence:'Site e redes sociais',goal:'Automatizar atendimento'};const d=initialDiagnosis(answers);assert.equal(d.service,'Automação de atendimento');
 try{
  globalThis.fetch=async(_url,options)=>{const b=JSON.parse(options.body);assert.equal(b.store,false);assert.equal(b.text.format.strict,true);assert.equal(JSON.parse(b.input).goal,answers.goal);return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(d)}]}]})};};assert.equal((await analyzeWithAI(answers)).source,'ai');
  globalThis.fetch=async()=>({ok:true,json:async()=>({status:'incomplete'})});await assert.rejects(analyzeWithAI(answers));
 }finally{globalThis.fetch=original;}
});
