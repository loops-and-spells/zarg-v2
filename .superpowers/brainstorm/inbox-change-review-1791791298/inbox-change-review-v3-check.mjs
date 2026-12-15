import assert from 'node:assert/strict';
const html = await Bun.file(`${import.meta.dir}/content/inbox-per-entry-review-v3.html`).text();
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
const elements = new Map();
let focused;
class Element {
  constructor(tag='div', id='') { this.tag=tag;this.id=id;this.dataset={};this.children=[];this.attributes={};this.value='';this.textContent='';this.hidden=false; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children=children; }
  setAttribute(key,value) { this.attributes[key]=value; }
  removeAttribute(key) { delete this.attributes[key]; }
  focus() { focused=this.id; }
  scrollIntoView() {}
}
const actions=['accept','reject','refine'].map(value=>{const e=new Element('button');e.dataset.decision=value;return e;});
globalThis.document={
  getElementById(id) { assert.ok(ids.has(id),`Missing markup for #${id}`);if(!elements.has(id))elements.set(id,new Element('div',id));return elements.get(id); },
  createElement(tag) { return new Element(tag); },
  querySelectorAll(selector) { assert.equal(selector,'[data-decision]');return actions; },
  querySelector() { return null; },
  addEventListener() {},
};
const app=await import('./content/inbox-change-review-filters.js');
const results=[];
function check(name,fn) { fn();results.push(name); }
const visible=()=>app.visibleItems().map(e=>e.id);
const topic=app.state.groups[0].id;
check('Overview defaults to Needs review / Priority first, showing four open topics',()=>{
  assert.equal(app.state.overview,true);assert.equal(app.visibleTopics().length,4);assert.equal(app.state.topicFilters.status,'needs');assert.equal(app.state.topicFilters.sort,'priority');
  assert.deepEqual(app.visibleTopics().map(t=>t.severity),['high','high','high','medium']);
});
check('Overview type, source, status, search and chronological sorts work',()=>{
  Object.assign(app.state.topicFilters,{status:'all',source:'intent',type:'Question'});assert.equal(app.visibleTopics().length,1);
  Object.assign(app.state.topicFilters,{source:'all',type:'all',search:'reconcile'});assert.equal(app.visibleTopics()[0].title,'Reconcile');
  Object.assign(app.state.topicFilters,{search:'',sort:'newest'});assert.equal(app.visibleTopics()[0].source,'intent');
  app.state.topicFilters.sort='oldest';assert.equal(app.visibleTopics().at(-1).source,'intent');app.reset();
});
app.setTopic(topic);
check('Comment appears before actions and default finding order is priority first',()=>{
  assert.ok(html.indexOf('<label class="comment-label"')<html.indexOf('<div class="actions">'));
  assert.deepEqual(visible(),[1,3,4,0,2,5]);assert.equal(app.current().selected,1);
});
check('Comment stays on acted-on entry; action advances in priority order',()=>{
  elements.get('comment').value='Keep this comment attached.';elements.get('comment').oninput();app.decide('accept');
  assert.equal(app.current().selected,3);assert.equal(app.current().items[1].comment,'Keep this comment attached.');
  assert.equal(app.summaryData().hidden,1);assert.equal(app.summaryData().counts.accept,1);
});
check('Refine requires a comment without advancing or staging an invalid decision',()=>{
  app.decide('refine');assert.equal(app.current().selected,3);assert.equal(app.current().items[3].decision,null);assert.equal(focused,'comment');
  elements.get('comment').value='Make the next step explicit.';elements.get('comment').oninput();app.decide('refine');assert.equal(app.current().selected,4);
  app.decide('reject');assert.equal(app.current().selected,0);
});
check('Empty filtered view preserves hidden decisions and exposes recovery',()=>{
  app.setFindingFilters({severity:'high'});assert.deepEqual(visible(),[]);assert.equal(app.current().selected,null);
  assert.equal(elements.get('empty-detail').hidden,false);assert.equal(app.summaryData().hidden,3);assert.equal(elements.get('submit').disabled,false);
  elements.get('show-drafts').onclick();assert.deepEqual(visible(),[1,3,4]);assert.equal(app.summaryData().hidden,0);
});
check('Finding type, severity, search and sort combine correctly',()=>{
  app.setFindingFilters({status:'all',severity:'all',type:'gap',search:'S-0015',sort:'scenario'});assert.deepEqual(visible(),[5]);
  app.setFindingFilters({type:'all',search:'',sort:'newest'});assert.deepEqual(visible(),[5,4,3,2,1,0]);
  app.setFindingFilters({sort:'oldest'});assert.deepEqual(visible(),[0,1,2,3,4,5]);
  app.setFindingFilters({sort:'scenario'});assert.deepEqual(visible(),[4,1,5,0,3,2]);
});
check('Switching topics preserves staged decisions, comments and each topic’s filters',()=>{
  app.setFindingFilters({search:'merge'});app.setTopic(app.state.groups[1].id);app.setTopic(topic);
  assert.equal(app.current().filters.search,'merge');assert.equal(app.current().items[1].comment,'Keep this comment attached.');assert.equal(app.current().items[3].decision,'refine');
});
check('Removing a staged Refine comment blocks submission without changing other entries',()=>{
  app.setFindingFilters({status:'draft',search:''});
  elements.get('entries').children.find(e=>Number(e.dataset.index)===3).onclick();
  elements.get('comment').value='';elements.get('comment').oninput();
  assert.equal(elements.get('submit').disabled,true);assert.equal(app.summaryData().missing.length,1);
  app.submit();assert.equal(app.current().items[1].status,'pending');
  elements.get('comment').value='Make the next step explicit.';elements.get('comment').oninput();
  app.setFindingFilters({status:'all',search:'merge'});
});
check('Submit includes hidden drafts; refinement return does not reopen settled siblings',()=>{
  assert.equal(app.summaryData().hidden,3);app.submit();
  assert.equal(app.current().items[1].status,'planning');assert.equal(app.current().items[4].status,'rejected');assert.equal(app.current().items[3].status,'refining');
  app.setFindingFilters({status:'refining',search:''});assert.deepEqual(visible(),[3]);
  app.setFindingFilters({status:'settled'});assert.deepEqual(visible(),[4,1]);
  app.state.topicFilters.status='refining';assert.equal(app.visibleTopics()[0].id,topic);
  app.state.topicFilters.status='settled';assert.equal(app.visibleTopics().length,1);assert.equal(app.visibleTopics()[0].source,'intent');
  app.returnRefinement();assert.equal(app.current().items[3].status,'returned');assert.equal(app.current().items[3].version,2);assert.equal(app.current().items[3].history[0].comment,'Make the next step explicit.');
  assert.equal(app.current().items[1].status,'planning');assert.equal(app.current().items[4].status,'rejected');assert.equal(app.current().selected,3);assert.equal(app.current().filters.status,'needs');
});
check('Actions follow filtered chronological order and never jump outside the filter',()=>{
  app.reset();app.setTopic(topic);app.setFindingFilters({severity:'medium',sort:'newest'});assert.deepEqual(visible(),[5,2,0]);
  app.decide('accept');assert.equal(app.current().selected,2);app.decide('reject');assert.equal(app.current().selected,0);app.decide('accept');
  assert.equal(app.current().selected,null);assert.equal(focused,'submit');assert.ok(app.current().items.filter(e=>e.severity==='high').every(e=>!e.decision));
});
check('Advancement wraps within the visible sorted subset',()=>{
  app.reset();app.setTopic(topic);app.setFindingFilters({severity:'medium',sort:'oldest'});app.current().selected=5;app.decide('accept');assert.equal(app.current().selected,0);
});
await Bun.write(`${import.meta.dir}/inbox-change-review-v3-checks.json`,JSON.stringify({status:'passed',scope:'Local DOM-double and state tests; not automated Firefox rendering',checks:results},null,2));
console.log(JSON.stringify({status:'passed',checks:results},null,2));
