// Serialized compatibility data for digest-bound HTML produced through 0.18.1.
// The renderer uses these bytes only to recover an already stored matching digest.
export const historicalLegacyWorkflowScript = `(()=>{const form=document.getElementById('workflow-form'),input=document.getElementById('applicant-name'),
button=document.getElementById('workflow-submit'),error=document.getElementById('name-error'),done=document.getElementById('apply-done'),idle=document.getElementById('workflow-idle');
const cases=[{"id":"empty","values":[""]},{"id":"whitespace","values":["   "]},{"id":"valid","values":["테스트참가자01"]},{"id":"retry","values":["","테스트참가자01"]}];
let reviewing=false;
const reset=()=>{input.value='';error.hidden=true;done.hidden=true;idle.hidden=false;input.removeAttribute('aria-invalid')};
form.addEventListener('submit',event=>{event.preventDefault();idle.hidden=true;if(input.value.trim()){error.hidden=true;input.removeAttribute('aria-invalid');
done.hidden=false;return}error.hidden=false;done.hidden=true;input.setAttribute('aria-invalid','true');if(!reviewing)input.focus()});
const submit=value=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));button.click()};
addEventListener('message',event=>{const data=event.data;if(event.source!==parent||!data||data.type!=="policy-canvas:verify-prototype"||
typeof data.runId!=='string'||data.runId.length>80)return;const observations=[];
const visible=element=>!element.hidden&&element.getClientRects().length>0;
const saved={value:input.value,invalid:input.getAttribute('aria-invalid'),error:error.hidden,done:done.hidden,idle:idle.hidden};
reviewing=true;
for(const item of cases){reset();item.values.forEach(submit);observations.push({id:item.id,error:visible(error),complete:visible(done)})}
input.value=saved.value;error.hidden=saved.error;done.hidden=saved.done;idle.hidden=saved.idle;
if(saved.invalid===null)input.removeAttribute('aria-invalid');else input.setAttribute('aria-invalid',saved.invalid);
reviewing=false;parent.postMessage({type:"policy-canvas:prototype-verification",runId:data.runId,observations},'*')})})();`;

export const historicalLiveWorkflowScript = `(()=>{const form=document.getElementById('workflow-form'),input=document.getElementById('applicant-name'),
button=document.getElementById('workflow-submit'),error=document.getElementById('name-error'),done=document.getElementById('apply-done'),idle=document.getElementById('workflow-idle');
const cases=[{"id":"empty","values":[""]},{"id":"whitespace","values":["   "]},{"id":"valid","values":["테스트참가자01"]},{"id":"retry","values":["","테스트참가자01"]}];
const channel=new URLSearchParams(location.search).get('channel');let reviewing=false,current='input',seq=0;
const classify=function classifyInput(value) {
    return value === '' ? 'empty' : value.trim() === '' ? 'whitespace' : 'valid';
},nextState=function nextWorkflowState(inputClass) {
    return inputClass === 'valid' ? 'complete' : 'error';
};
const reset=()=>{input.value='';error.hidden=true;done.hidden=true;idle.hidden=false;current='input';input.removeAttribute('aria-invalid')};
form.addEventListener('submit',event=>{event.preventDefault();idle.hidden=true;const inputClass=classify(input.value),from=current;
current=nextState(inputClass);
if(current==='complete'){error.hidden=true;input.removeAttribute('aria-invalid');done.hidden=false}
else{error.hidden=false;done.hidden=true;input.setAttribute('aria-invalid','true');if(!reviewing)input.focus()}
if(!reviewing&&channel)parent.postMessage({type:"policy-canvas:workflow-state",channel,seq:++seq,inputClass,from,to:current},'*')});
const submit=value=>{input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));button.click()};
addEventListener('message',event=>{const data=event.data;if(event.source!==parent||!data||data.type!=="policy-canvas:verify-prototype"||data.channel!==channel||
typeof data.runId!=='string'||data.runId.length>80)return;const observations=[];
const visible=element=>!element.hidden&&element.getClientRects().length>0;
const saved={value:input.value,invalid:input.getAttribute('aria-invalid'),error:error.hidden,done:done.hidden,idle:idle.hidden,current};
reviewing=true;
for(const item of cases){reset();item.values.forEach(submit);observations.push({id:item.id,error:visible(error),complete:visible(done)})}
input.value=saved.value;error.hidden=saved.error;done.hidden=saved.done;idle.hidden=saved.idle;current=saved.current;
if(saved.invalid===null)input.removeAttribute('aria-invalid');else input.setAttribute('aria-invalid',saved.invalid);
reviewing=false;parent.postMessage({type:"policy-canvas:prototype-verification",runId:data.runId,channel,observations},'*')})})();`;
