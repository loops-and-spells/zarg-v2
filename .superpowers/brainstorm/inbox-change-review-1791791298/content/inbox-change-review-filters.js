const snapshots = [{"id":"T-0cd74c14","title":"Talk with zarg","total":43,"source":"backlog","type":"Feedback","severity":"high","created":1791744712619,"settled":false,"why":"rehearse asks","items":[{"id":0,"scenario":"S-0018","kind":"feature, medium","title":"Compare versions before asking to merge","finding":"I would want the merge question to offer the competing version options and a marked recommended resolution, so the operator can pick which edits keep. Suggest op: show each version with its diff and mark one as recommended. / The merge question should show both candidate values with who/when so the operator can judge; a provenance-less merge is blind. Suggest op: attach source and timestamp to each option. / Before asking to merge it would help to show the diverging requirements, so the operator merges something seen rather than guessed. A short diff of the stale-versus-current values is the want.","revision":"Show both competing requirement versions with their source, timestamp, and a short diff. Mark a recommended resolution, but let the operator choose before any write.","severity":"medium","type":"feature","received":1791744712619},{"id":1,"scenario":"S-0015","kind":"friction, high","title":"Tie the next question to the chosen topic","finding":"After picking a topic, the question shown and where its options come from are unnamed, so you can't tell if it reuses the what-next options or pulls fresh ones from the topic. The graph op should split this step: query the chosen topic's node, then show its question with options derived from that node. / After picking a topic, the following question with options is shown, but the step does not state how those options relate to the chosen topic or which is recommended. So the choice after it is unclear at the exact point the operator must decide.","revision":"After a topic is selected, show a question derived from that topic and explain which topic it addresses. Keep the recommended option visible.","severity":"high","type":"friction","received":1791744772619},{"id":2,"scenario":"S-0076","kind":"contradiction, medium","title":"Make long-report sizing unambiguous","finding":"Growing to fit the content and staying within a fixed share conflict once a report is long: fit wants unbounded size, share wants bounded. As written, the outcome cannot satisfy both at once.","revision":"Let a report grow within the available view height. Once it reaches that height, scroll its contents without pushing the next section off screen.","severity":"medium","type":"contradiction","received":1791744832619},{"id":3,"scenario":"S-0071","kind":"transition, high","title":"Show what happens after an answer is saved","finding":"After the answer is saved, the next step isn't stated: another question, a confirmation, or an reopen. That missing successor is exactly why the choice after it reads as unclear. / The step ends at 'answer saved to graph' but never says which next question/choice follows; the choice after it is undefined. Suggest in op an edge from this settle node to a next ask-question-with-options node generated from the saved answer and discussion message. / The step ends at 'answer saved'; the choice after it is unclear — whether the Driver Agent reads the agenda and asks the next question, or the agenda item closes here. Add op: 'Then the Driver Agent reads the agenda again; then one question with options is shown.'","revision":"After saving an answer, acknowledge the saved result and show the next question or a clear finished state. Do not leave the operator at an unexplained stopping point.","severity":"high","type":"transition","received":1791744892619},{"id":4,"scenario":"S-0013","kind":"gap, high","title":"Handle a message that cannot shape a question","finding":"There is no failure handling when the message conflicts with agenda or no options fit; the step shows them anyway. It also omits the recommended default that earlier steps had, leaving operator without a safe choice. / No branch handles a message that cannot be weighed against the agenda (vague, contradictory, or unmappable), yet the step still produces one question with options. The agent has no failure path to say the message did not shape anything and to fall back to the prior topic or what-next. / No failure path exists when the message is unusable—off-agenda, contradictory, or empty—yet it still shapes a question. I need a branch that discards it or asks the operator to clarify.","revision":"When a message cannot be connected to the current topic, say why and ask one clarifying question. Preserve the previous topic and any unsent work.","severity":"high","type":"gap","received":1791744952619},{"id":5,"scenario":"S-0015","kind":"gap, medium","title":"Provide a fallback when a topic has no options","finding":"Nothing links the operator's topic pick to the question source, so a topic with no options leaves the run stuck. Add an op edge that queries the graph for the picked topic's options and defines an empty-topic fallback before the question is shown. / The step lacks what happens if the picked topic cannot become a focus, or if its options/recommended option cannot be derived from it. I would need that fallback/failure handling before proceeding. / The step ends at a question with options shown, but the operator's next choice is unspecified: they could pick an option or type an answer. That makes the choice after it unclear. Suggested graph change: add an op edge/step from “one question with options shown” to “operator answers” or directly to “answer is saved,” so the transition is explicit.","revision":"When the selected topic has no usable options, explain that there is nothing to choose yet and offer a clarifying question or a return to the topic list.","severity":"medium","type":"gap","received":1791745012619}]},{"id":"T-fff7fdeb","title":"Reconcile","total":40,"source":"backlog","type":"Feedback","severity":"high","created":1791744712619,"settled":false,"why":"rehearse asks","items":[{"id":0,"scenario":"S-0053","kind":"contradiction, high","title":"An obvious worktree conflict should route to merge/rebase or a halt, yet this step runs the verify gate","finding":"An obvious worktree conflict should route to merge/rebase or a halt, yet this step runs the verify gate. The gate checks finished artifacts, so it cannot resolve the overlap that invoked it. / Card worktrees are isolated copies, so a conflict cannot arise inside one; it only appears when worktrees merge. This clashes with \"each changed card in its own worktree.\" / Verifying while card worktrees still conflict contradicts the purpose of the verify gate. The condition should stop implementation and route to resolution, not proceed to verification.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"high","type":"contradiction","received":1791744712619},{"id":1,"scenario":"S-0025","kind":"gap, high","title":"Because the choice after it is unclear, the step has no stated failure path for an operator who cannot answer; I need a fallback","finding":"Because the choice after it is unclear, the step has no stated failure path for an operator who cannot answer; I need a fallback. In op I would add a reopen-agenda, defer, or ask-again branch. / Reading the agenda again cannot generate a question by itself; the reconcile finding must produce it. The step skips how the finding turns into one question with options, which is the missing causal link. / There is no handling for the operator's answer or non-answer: if the chosen option does not reconcile the conflict, nothing says the finding repeats or the loop continues. The step needs an outcome branch after the question is answered.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"high","type":"gap","received":1791744772619},{"id":2,"scenario":"S-0054","kind":"transition, high","title":"The step jumps from \"Implementer works on the changed cards\" to a reconcile finding sitting on the Driver's agenda, without naming the actor or op that puts it there","finding":"The step jumps from \"Implementer works on the changed cards\" to a reconcile finding sitting on the Driver's agenda, without naming the actor or op that puts it there. Add an op: Implementer raises a beyond-fix worktree conflict → Driver agenda shows reconcile finding. / The prior step is “a check fails; then the Implementer Agent works on the changed cards,” a repair loop that says nothing about conflicts arising across worktrees. This step appears from nowhere — the trigger that a conflict exists and who reports it is missing. / Driver Agent appears only at this final step, while prior steps ran on Operator and Implementer. Introducing a new actor at the agenda-display moment reads as an abrupt shift in the journey.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"high","type":"transition","received":1791744832619},{"id":3,"scenario":"S-0052","kind":"contradiction, medium","title":"The commit is ready to land precisely because the verify gate already passed every check in this pass, yet this step runs the gate after the operator commits","finding":"The commit is ready to land precisely because the verify gate already passed every check in this pass, yet this step runs the gate after the operator commits. Checking after committing inverts the gate's role and makes the commit's readiness stale.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"medium","type":"contradiction","received":1791744892619},{"id":4,"scenario":"S-0052","kind":"feature, medium","title":"After the gate runs, the choice is unspecified (landed, held, reverted) and I'd want an explicit accept/reject branch","finding":"After the gate runs, the choice is unspecified (landed, held, reverted) and I'd want an explicit accept/reject branch. I would also delight in letting the operator act mid-pass rather than only approving at the end.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"medium","type":"feature","received":1791744952619},{"id":5,"scenario":"S-0053","kind":"friction, medium","title":"The choice after this step is unclear because the gate's exits (pass, fail, conflict unresolved) are unlabeled","finding":"The choice after this step is unclear because the gate's exits (pass, fail, conflict unresolved) are unlabeled. Each exit needs an explicit destination before the next node reads as uncertain. / \"In an obvious way\" has no criterion: I cannot tell what counts as obvious — same file touched by two cards, a failing build, or something else. / “conflict in an obvious way” has no detection criteria, so the Implementer cannot know when the condition is true. Define it as overlapping edits or merge-conflict markers before this gate can fire.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"medium","type":"friction","received":1791745012619}]},{"id":"T-8d8b64bf","title":"Set up","total":12,"source":"backlog","type":"Feedback","severity":"high","created":1791744712621,"settled":false,"why":"rehearse asks","items":[{"id":0,"scenario":"S-0062","kind":"feature, low","title":"Repeated single-scope asks interrupt every task at runtime; letting the operator pre-approve a scope family, or a rule like 'same target implies same scope', would cut the interruptions","finding":"Repeated single-scope asks interrupt every task at runtime; letting the operator pre-approve a scope family, or a rule like 'same target implies same scope', would cut the interruptions. It would also make the approved-scope list authoritative.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"low","type":"feature","received":1791744712621},{"id":1,"scenario":"S-0062","kind":"gap, medium","title":"The step ends on a grant question, but it does not state what the plugin does if the operator denies that request; a running plugin needs a defined fallback so it does not silently stall or keep probing","finding":"The step ends on a grant question, but it does not state what the plugin does if the operator denies that request; a running plugin needs a defined fallback so it does not silently stall or keep probing. Add branch: deny → plugin continues with its already approved scopes only and reports refusal. / If the operator refuses or asks back, nothing here says how the plugin proceeds, so this step lacks a handled failure branch.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"medium","type":"gap","received":1791744772621},{"id":2,"scenario":"S-0061","kind":"feature, low","title":"I would want a per-scope approve/withhold checklist and a pre-run summary of excluded scopes so the operator can choose clearly.","finding":"I would want a per-scope approve/withhold checklist and a pre-run summary of excluded scopes so the operator can choose clearly.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"low","type":"feature","received":1791744832621},{"id":3,"scenario":"S-0068","kind":"contradiction, medium","title":"If the plugin disables itself and explains in the agenda while running only its approved scopes, its action exceeds the grant; the disable decision should sit with the operator/watchdog rather than the plugin.","finding":"If the plugin disables itself and explains in the agenda while running only its approved scopes, its action exceeds the grant; the disable decision should sit with the operator/watchdog rather than the plugin.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"medium","type":"contradiction","received":1791744892621},{"id":4,"scenario":"S-0068","kind":"feature, low","title":"The agenda's 'why' is worth having: operator-facing transparency on disable; route it through the added watchdog/agenda-write scope so the explanation is genuinely inside declared powers.","finding":"The agenda's 'why' is worth having: operator-facing transparency on disable; route it through the added watchdog/agenda-write scope so the explanation is genuinely inside declared powers.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"low","type":"feature","received":1791744952621},{"id":5,"scenario":"S-0038","kind":"feature, low","title":"You would want each question to carry the agenda item that spawned it, so the answer attaches to the right requirement","finding":"You would want each question to carry the agenda item that spawned it, so the answer attaches to the right requirement. Suggest op edge tagging the question node with its source agenda entry. / I would want option text to name the requirement it answers, so the choice becomes traceable. Suggested graph change in op: add an edge from each option to its recorded requirement, and a fallback edge from empty/invalid choice to re-question.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"low","type":"feature","received":1791745012621}]},{"id":"T-615b94ba","title":"CLI actor","total":3,"source":"backlog","type":"Feedback","severity":"medium","created":1791744712621,"settled":false,"why":"rehearse asks","items":[{"id":0,"scenario":"S-0004","kind":"transition, low","title":"Why a reword is permitted in this repo at all, and who validates propagation timing/scope, is absent","finding":"Why a reword is permitted in this repo at all, and who validates propagation timing/scope, is absent. The step jumps from generic actor-in-repo to a mutation with no authorizing trigger.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"low","type":"transition","received":1791744712621},{"id":1,"scenario":"S-0003","kind":"contradiction, medium","title":"\"Adds\" presupposes an accepted write, while the same step's outcome is refusal, so action and result conflict.","finding":"\"Adds\" presupposes an accepted write, while the same step's outcome is refusal, so action and result conflict.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"medium","type":"contradiction","received":1791744772621},{"id":2,"scenario":"S-0006","kind":"feature, low","title":"Would want a confirmation token/correlation id tying hint, retry, and saved node file so the retry's success is auditable","finding":"Would want a confirmation token/correlation id tying hint, retry, and saved node file so the retry's success is auditable. Fix: emit a retry-id in the saved-file op output.","revision":"Illustrative revision: address the operator’s instruction below while preserving this finding’s scenario.","severity":"low","type":"feature","received":1791744832621}]},{"id":"T-87db215a","title":"Notify the operator when an escalation reaches their agenda?","total":0,"source":"intent","type":"Question","severity":"low","created":1791790343300,"settled":true,"why":"intent I-0001","items":[]}];

const $=id=>document.getElementById(id);
const rank={high:0,medium:1,low:2};
const findingDefaults=()=>({status:"needs",severity:"all",type:"all",search:"",sort:"priority"});
export const state={groups:[],active:null,overview:true,topicFilters:{status:"needs",type:"all",source:"all",search:"",sort:"priority"}};
export const current=()=>state.groups.find(g=>g.id===state.active);
export const editable=e=>e.status==="pending"||e.status==="returned";
export const unresolved=e=>editable(e)&&(!e.decision||(e.decision==="refine"&&!e.comment.trim()));
export const drafted=e=>editable(e)&&!!(e.decision||e.comment.trim());
export function visibleItems(group=current()){
 if(!group)return [];
 const f=group.filters;
 return group.items.filter(e=>{
  const status=f.status==="all"||(f.status==="needs"&&unresolved(e))||(f.status==="draft"&&drafted(e))||(f.status==="refining"&&e.status==="refining")||(f.status==="settled"&&["planning","rejected"].includes(e.status));
  return status&&(f.severity==="all"||e.severity===f.severity)&&(f.type==="all"||e.type===f.type)&&[e.scenario,e.title,e.finding,e.type].join(" ").toLowerCase().includes(f.search.toLowerCase().trim());
 }).sort((a,b)=>{
  const diff=f.sort==="priority"?(rank[a.severity]??3)-(rank[b.severity]??3):f.sort==="scenario"?a.scenario.localeCompare(b.scenario):f.sort==="newest"?b.received-a.received:a.received-b.received;
  return diff||a.id-b.id;
 });
}
export function topicMatchesStatus(g,status){
 if(status==="all")return true;
 if(status==="needs")return g.items.some(editable)||(!g.settled&&!g.items.length);
 if(status==="refining")return g.items.some(e=>e.status==="refining");
 return g.settled||(g.items.length>0&&g.items.every(e=>["planning","rejected"].includes(e.status)));
}
export function visibleTopics(){
 const f=state.topicFilters;
 return state.groups.filter(g=>topicMatchesStatus(g,f.status)&&(f.type==="all"||g.type===f.type)&&(f.source==="all"||g.source===f.source)&&[g.title,g.source].join(" ").toLowerCase().includes(f.search.toLowerCase().trim())).sort((a,b)=>{
  const diff=f.sort==="priority"?(rank[a.severity]??3)-(rank[b.severity]??3):f.sort==="newest"?b.created-a.created:a.created-b.created;
  return diff||a.id.localeCompare(b.id);
 });
}
export function summaryData(group=current()){
 if(!group)return {draft:[],counts:{accept:0,reject:0,refine:0},hidden:0,missing:[],pending:0};
 const draft=group.items.filter(drafted),visible=new Set(visibleItems(group));
 const counts={accept:0,reject:0,refine:0};
 for(const e of draft)if(e.decision)counts[e.decision]++;
 return {draft,counts,hidden:draft.filter(e=>!visible.has(e)).length,missing:draft.filter(e=>e.decision==="refine"&&!e.comment.trim()),pending:group.items.filter(unresolved).length};
}
function element(tag,text,className){
 const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;
}
function stateLabel(e){
 if(e.decision)return {accept:"✓ Accept · draft",reject:"× Reject · draft",refine:"↻ Refine · draft"}[e.decision];
 return {planning:"✓ Sent to planning",rejected:"× Dismissed",refining:"↻ Refining · waiting for revision",returned:"↩ Revised · needs your review"}[e.status]||"· Awaiting decision";
}
function drawOverview(){
 $("inbox-count").textContent=state.groups.filter(g=>topicMatchesStatus(g,"needs")).length;
 const list=$("topics");list.replaceChildren();
 const visible=visibleTopics();
 $("topic-count").textContent=visible.length+" of "+state.groups.length+" topics";
 for(const g of visible){
  const b=element("button",undefined,"topic-row");b.dataset.topic=g.id;
  b.append(element("h3",g.title));
  const meta=element("div",undefined,"topic-meta"),draft=g.items.filter(drafted).length;
  meta.append(element("span",g.type+" · "+g.source),element("span",g.severity+" priority",g.severity==="high"?"urgent":""));
  meta.append(element("span",g.items.length?g.total+" findings · "+g.items.length+" interactive samples":"Answered"));
  if(draft)meta.append(element("span",draft+" staged","topic-draft"));
  if(g.items.some(e=>e.status==="refining"))meta.append(element("span","Refinement pending","urgent"));
  meta.append(element("span",new Date(g.created).toLocaleString()));
  b.append(meta);b.onclick=()=>setTopic(g.id);list.append(b);
 }
}
function drawList(){
 const g=current(),visible=visibleItems(),list=$("entries");list.replaceChildren();
 $("list-count").textContent=visible.length+" of "+g.items.length+" samples";
 if(!visible.length)list.append(element("p","No findings match these filters.","list-note"));
 for(const e of visible){
  const b=element("button",undefined,"entry"+(e.id===g.selected?" selected":""));
  b.dataset.status=e.decision||e.status;b.dataset.index=e.id;b.setAttribute("aria-current",String(e.id===g.selected));
  const top=element("span",undefined,"entry-top");
  top.append(element("span",e.scenario+" · "+e.severity),element("span",e.comment||e.history.some(h=>h.comment)?"✎ comment":""));
  b.append(top,element("span",e.title,"entry-title"),element("span",stateLabel(e),"entry-state"));
  b.onclick=()=>{g.selected=e.id;render();};list.append(b);
 }
}
function summary(){
 const g=current(),s=summaryData();
 $("counts").textContent=s.counts.accept+" accept · "+s.counts.reject+" reject · "+s.counts.refine+" refine";
 $("hidden-drafts").textContent=s.hidden?s.hidden+" staged "+(s.hidden===1?"entry is":"entries are")+" hidden by filters — included in Submit review.":"";
 $("show-drafts").hidden=!s.draft.length;
 $("message").className=s.missing.length?"error":"";
 $("message").textContent=s.missing.length?"Add a comment to "+s.missing.length+" Refine entries before submitting.":s.draft.length?s.pending?s.pending+" sample findings remain pending. Submit sends this topic’s entire draft.":"All sample findings reviewed. Submit when ready.":"Decisions are drafts until you submit.";
 $("submit").disabled=!s.draft.length||!!s.missing.length;
 $("return").disabled=!g?.items.some(e=>e.status==="refining");
 $("phase").textContent=g?.phase==="returned"?"Refinement returned · review again":g?.phase==="submitted"?"Review submitted":"Review draft · nothing sent";
}
function render(){
 $("inbox-overview").hidden=!state.overview;$("item-view").hidden=state.overview;
 drawOverview();
 const g=current();
 $("return").disabled=state.overview||!g?.items.some(e=>e.status==="refining");
 if(state.overview||!g)return;
 $("topic-title").textContent=g.title;
 $("topic-sub").textContent=g.source+" · "+(g.items.length?g.total+" findings in this topic · "+g.items.length+" interactive samples":"answered question · read-only preview");
 $("banner").textContent=g.banner;
 drawList();summary();
 const e=g.items.find(e=>e.id===g.selected&&visibleItems().includes(e));
 $("finding-detail").hidden=!e;$("empty-detail").hidden=!!e;
 if(!e){
  $("empty-title").textContent=g.items.length?"No unresolved finding selected":"Answered question";
  $("empty-copy").textContent=g.items.length?"Choose a row, adjust the filters, or submit your staged decisions. Hidden findings and comments are unchanged.":g.why;
  $("empty-reset").hidden=!g.items.length;
  return;
 }
 $("meta").textContent=e.scenario+" / "+e.type+" · "+e.severity;
 $("version").textContent="Revision "+e.version+" · received "+new Date(e.received).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"})+" (demo)";
 $("title").textContent=e.title;$("finding").textContent=e.finding;
 $("editable").hidden=!editable(e);$("settled").hidden=editable(e);
 $("settled").className="settled"+(e.status==="refining"?" refining":"");
 $("settled").textContent={planning:"✓ Approved for planning. Code changes still need a plan.",rejected:"× This finding was dismissed.",refining:"↻ Sent back with your comment. Its revision will return here."}[e.status]||"";
 document.querySelectorAll("[data-decision]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.decision===e.decision)));
 $("comment").value=e.comment;$("comment").removeAttribute("aria-invalid");
 $("comment-help").className="hint";$("comment-help").textContent="Comment first, then choose an action to move to the next unresolved finding in this view.";
 $("comment-requirement").textContent="optional · required for Refine";
 $("comment").required=e.decision==="refine";
 $("decision-hint").textContent="Stages your choice and advances within the current filters. Nothing is sent yet.";
 $("prior").replaceChildren();
 for(const h of e.history.slice().reverse()){
  const d=element("details",undefined,"history");
  d.append(element("summary",h.decision==="refine"?"Revision "+h.version+" · your refinement instruction":"Saved comment"),element("p",h.comment||"(No comment)"));
  if(h.finding)d.append(element("p","Previous finding\n"+h.finding,"muted"));
  if(e.status==="returned")d.open=true;
  $("prior").append(d);
 }
}
function syncFindingControls(){
 const g=current();
 for(const key of ["search","status","sort","severity"])$("finding-"+key).value=g.filters[key];
 const select=$("finding-type");select.replaceChildren();
 for(const type of ["all",...new Set(g.items.map(e=>e.type))]){const option=element("option",type==="all"?"All types":type);option.value=type;select.append(option);}
 select.value=g.filters.type;
}
export function setTopic(id){
 const g=state.groups.find(g=>g.id===id);if(!g)return;
 state.active=id;state.overview=false;syncFindingControls();
 if(!visibleItems(g).some(e=>e.id===g.selected))g.selected=visibleItems(g)[0]?.id??null;
 render();
}
export function filtersChanged(){
 const g=current();g.selected=visibleItems()[0]?.id??null;render();
}
export function setFindingFilters(patch){
 Object.assign(current().filters,patch);syncFindingControls();filtersChanged();
}
export function decide(value){
 const g=current(),e=g?.items.find(e=>e.id===g.selected);
 if(!e||!editable(e))return;
 if(value==="refine"&&!e.comment.trim()){
  $("comment-help").textContent="Add a comment describing what to refine, then choose Refine.";
  $("comment-help").className="hint error";$("comment").setAttribute("aria-invalid","true");$("comment").focus();return;
 }
 const visible=visibleItems(),position=visible.indexOf(e);
 e.decision=value;
 if(value===null){render();return;}
 let next;
 for(let n=1;n<visible.length;n++){const candidate=visible[(position+n)%visible.length];if(unresolved(candidate)){next=candidate;break;}}
 g.selected=next?.id??null;render();
 if(!next)$("submit").focus();
 else document.querySelector(".entry.selected")?.scrollIntoView({block:"nearest"});
}
export function submit(){
 const g=current(),s=summaryData();
 if(!s.draft.length||s.missing.length)return;
 for(const e of s.draft){
  e.history.push({version:e.version,decision:e.decision,comment:e.comment,finding:e.decision==="refine"?e.finding:undefined});
  if(e.decision)e.status={accept:"planning",reject:"rejected",refine:"refining"}[e.decision];
  e.decision=null;e.comment="";
 }
 g.phase="submitted";g.banner="Submitted: "+s.counts.accept+" sent to planning · "+s.counts.reject+" dismissed · "+s.counts.refine+" refining. Unreviewed findings remain pending.";
 g.selected=visibleItems()[0]?.id??null;render();
}
export function returnRefinement(){
 const g=current();let first;
 for(const e of g.items)if(e.status==="refining"){first??=e;e.finding=e.revision;e.version++;e.status="returned";e.received=Date.now();}
 if(!first)return;
 g.filters=findingDefaults();g.selected=first.id;g.phase="returned";
 g.banner="A revision is back. Showing Needs review / Priority first. Your earlier comment remains attached; settled siblings have not reopened.";
 syncFindingControls();render();
}
export function reset(){
 state.groups=snapshots.map(g=>({...g,items:g.items.map(e=>({...e,decision:null,comment:"",status:"pending",version:1,history:[]})),filters:findingDefaults(),selected:null,phase:"review",banner:"Accept means “prepare a plan”, not “change the code”. Your decisions wait for Submit review."}));
 state.active=null;state.overview=true;state.topicFilters={status:"needs",type:"all",source:"all",search:"",sort:"priority"};
 for(const key of ["status","type","source","search","sort"])$("topic-"+key).value=state.topicFilters[key];
 render();
}
for(const key of ["status","type","source","sort","search"]){
 const input=$("topic-"+key),event=key==="search"?"oninput":"onchange";
 input[event]=()=>{state.topicFilters[key]=input.value;render();};
}
for(const key of ["status","type","severity","sort","search"]){
 const input=$("finding-"+key),event=key==="search"?"oninput":"onchange";
 input[event]=()=>{current().filters[key]=input.value;filtersChanged();};
}
$("go-inbox").onclick=$("back-inbox").onclick=()=>{state.overview=true;render();};
$("clear-topic-filters").onclick=()=>{state.topicFilters={status:"needs",type:"all",source:"all",search:"",sort:"priority"};for(const key of ["status","type","source","search","sort"])$("topic-"+key).value=state.topicFilters[key];render();};
$("clear-finding-filters").onclick=$("empty-reset").onclick=()=>setFindingFilters(findingDefaults());
$("show-drafts").onclick=()=>setFindingFilters({...findingDefaults(),status:"draft"});
document.querySelectorAll("[data-decision]").forEach(b=>b.onclick=()=>decide(b.dataset.decision));
$("clear").onclick=()=>decide(null);
$("comment").oninput=()=>{
 const e=current()?.items.find(e=>e.id===current().selected);if(!e)return;
 e.comment=$("comment").value;
 $("comment").removeAttribute("aria-invalid");$("comment-help").className="hint";
 $("comment-help").textContent="Choose an action when your comment is ready.";
 summary();drawOverview();
};
$("submit").onclick=submit;$("return").onclick=returnRefinement;$("reset").onclick=reset;
$("example").onclick=()=>{
 reset();setTopic(state.groups[0].id);
 const g=current();g.items[0].decision="accept";g.items[1].decision="reject";g.items[1].comment="Keep the existing question flow.";
 g.items[2].decision="refine";g.items[2].comment="Make this concrete: scroll a long report without pushing other sections off screen.";
 g.selected=visibleItems()[0]?.id??null;render();
};
$("next").onclick=()=>{
 const g=current(),visible=visibleItems(),position=visible.findIndex(e=>e.id===g.selected);
 for(let n=1;n<=visible.length;n++){const e=visible[(position+n)%visible.length];if(unresolved(e)){g.selected=e.id;render();return;}}
};
document.addEventListener("keydown",event=>{
 if(state.overview||event.target.matches("textarea,input,select")||event.ctrlKey||event.metaKey||event.altKey)return;
 const g=current(),visible=visibleItems(),position=visible.findIndex(e=>e.id===g.selected);
 if((event.key==="ArrowDown"||event.key==="ArrowUp")&&visible.length){
  event.preventDefault();g.selected=visible[(position+(event.key==="ArrowDown"?1:-1)+visible.length)%visible.length].id;render();return;
 }
 if(event.key==="a")decide("accept");if(event.key==="x")decide("reject");if(event.key==="r")decide("refine");
 const e=g.items.find(e=>e.id===g.selected);
 if(event.key==="c"&&e&&editable(e)){event.preventDefault();$("comment").focus();}
});
reset();
