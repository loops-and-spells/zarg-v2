
const originals = [{"id":0,"scenario":"S-0018","kind":"feature, medium","title":"Compare versions before asking to merge","finding":"I would want the merge question to offer the competing version options and a marked recommended resolution, so the operator can pick which edits keep. Suggest op: show each version with its diff and mark one as recommended. / The merge question should show both candidate values with who/when so the operator can judge; a provenance-less merge is blind. Suggest op: attach source and timestamp to each option. / Before asking to merge it would help to show the diverging requirements, so the operator merges something seen rather than guessed. A short diff of the stale-versus-current values is the want.","revision":"Show both competing requirement versions with their source, timestamp, and a short diff. Mark a recommended resolution, but let the operator choose before any write."},{"id":1,"scenario":"S-0015","kind":"friction, high","title":"Tie the next question to the chosen topic","finding":"After picking a topic, the question shown and where its options come from are unnamed, so you can't tell if it reuses the what-next options or pulls fresh ones from the topic. The graph op should split this step: query the chosen topic's node, then show its question with options derived from that node. / After picking a topic, the following question with options is shown, but the step does not state how those options relate to the chosen topic or which is recommended. So the choice after it is unclear at the exact point the operator must decide.","revision":"After a topic is selected, show a question derived from that topic and explain which topic it addresses. Keep the recommended option visible."},{"id":2,"scenario":"S-0076","kind":"contradiction, medium","title":"Make long-report sizing unambiguous","finding":"Growing to fit the content and staying within a fixed share conflict once a report is long: fit wants unbounded size, share wants bounded. As written, the outcome cannot satisfy both at once.","revision":"Let a report grow within the available view height. Once it reaches that height, scroll its contents without pushing the next section off screen."},{"id":3,"scenario":"S-0071","kind":"transition, high","title":"Show what happens after an answer is saved","finding":"After the answer is saved, the next step isn't stated: another question, a confirmation, or an reopen. That missing successor is exactly why the choice after it reads as unclear. / The step ends at 'answer saved to graph' but never says which next question/choice follows; the choice after it is undefined. Suggest in op an edge from this settle node to a next ask-question-with-options node generated from the saved answer and discussion message. / The step ends at 'answer saved'; the choice after it is unclear — whether the Driver Agent reads the agenda and asks the next question, or the agenda item closes here. Add op: 'Then the Driver Agent reads the agenda again; then one question with options is shown.'","revision":"After saving an answer, acknowledge the saved result and show the next question or a clear finished state. Do not leave the operator at an unexplained stopping point."},{"id":4,"scenario":"S-0013","kind":"gap, high","title":"Handle a message that cannot shape a question","finding":"There is no failure handling when the message conflicts with agenda or no options fit; the step shows them anyway. It also omits the recommended default that earlier steps had, leaving operator without a safe choice. / No branch handles a message that cannot be weighed against the agenda (vague, contradictory, or unmappable), yet the step still produces one question with options. The agent has no failure path to say the message did not shape anything and to fall back to the prior topic or what-next. / No failure path exists when the message is unusable—off-agenda, contradictory, or empty—yet it still shapes a question. I need a branch that discards it or asks the operator to clarify.","revision":"When a message cannot be connected to the current topic, say why and ask one clarifying question. Preserve the previous topic and any unsent work."},{"id":5,"scenario":"S-0015","kind":"gap, medium","title":"Provide a fallback when a topic has no options","finding":"Nothing links the operator's topic pick to the question source, so a topic with no options leaves the run stuck. Add an op edge that queries the graph for the picked topic's options and defines an empty-topic fallback before the question is shown. / The step lacks what happens if the picked topic cannot become a focus, or if its options/recommended option cannot be derived from it. I would need that fallback/failure handling before proceeding. / The step ends at a question with options shown, but the operator's next choice is unspecified: they could pick an option or type an answer. That makes the choice after it unclear. Suggested graph change: add an op edge/step from “one question with options shown” to “operator answers” or directly to “answer is saved,” so the transition is explicit.","revision":"When the selected topic has no usable options, explain that there is nothing to choose yet and offer a clarifying question or a return to the topic list."}];
let items, selected=0, phase="review";
function reset(){items=originals.map(e=>({...e,decision:null,comment:"",status:"pending",version:1,history:[]}));selected=0;phase="review";render();}
const $=id=>document.getElementById(id);
const editable=e=>e.status==="pending"||e.status==="returned";
const stateLabel=e=>({planning:"✓ Sent to planning",rejected:"× Dismissed",refining:"↻ Refining · waiting for revision",returned:"↩ Revised · needs your review"}[e.status]||{accept:"✓ Accept · draft",reject:"× Reject · draft",refine:"↻ Refine · draft"}[e.decision]||"· Awaiting decision");
function drawList(){
  const list=$("entries");list.replaceChildren();
  items.forEach((e,i)=>{
    const b=document.createElement("button");b.className="entry"+(i===selected?" selected":"");b.dataset.status=e.decision||e.status;b.dataset.index=i;b.setAttribute("aria-current",i===selected?"true":"false");
    const top=document.createElement("span");top.className="entry-top";
    const id=document.createElement("span");id.textContent=e.scenario+" · "+String(i+1).padStart(2,"0");
    const note=document.createElement("span");note.textContent=e.comment||e.history.some(h=>h.comment)?"✎ comment":"";
    top.append(id,note);
    const title=document.createElement("span");title.className="entry-title";title.textContent=e.title;
    const state=document.createElement("span");state.className="entry-state";state.textContent=stateLabel(e);
    b.append(top,title,state);b.onclick=()=>{selected=i;render();};list.append(b);
  });
}
function summary(){
 const draft=items.filter(e=>editable(e)&&(e.decision||e.comment.trim()));
 const counts={accept:0,reject:0,refine:0};
 draft.forEach(e=>{if(e.decision) counts[e.decision]++;});
 const missing=draft.filter(e=>e.decision==="refine"&&!e.comment.trim());
 const pending=items.filter(e=>editable(e)&&!e.decision).length;
 $("counts").textContent=counts.accept+" accept · "+counts.reject+" reject · "+counts.refine+" refine";
 $("list-count").textContent=pending+" awaiting decision";
 $("message").className=missing.length?"error":"";
 $("message").textContent=missing.length?"Add a comment to "+missing.length+" Refine "+(missing.length===1?"entry.":"entries."):draft.length?pending===0?"All reviewed. Submit when you are ready.":pending+" remain pending. Nothing is sent until you submit.":"Select a finding and stage your decision.";
 $("submit").disabled=draft.length===0||missing.length>0;
 $("return").disabled=!items.some(e=>e.status==="refining");
 $("phase").textContent=phase==="review"?"Review draft · nothing sent":phase==="returned"?"Refinement returned · review again":"Review submitted";
}
function render(){
 drawList();const e=items[selected];
 $("meta").textContent=e.scenario+" / "+e.kind;
 $("version").textContent="Revision "+e.version;
 $("title").textContent=e.title;
 $("finding").textContent=e.finding;
 $("editable").hidden=!editable(e);$("settled").hidden=editable(e);
 $("settled").className="settled"+(e.status==="refining"?" refining":"");
 $("settled").textContent=e.status==="planning"?"✓ Approved for planning. Code changes still need a plan.":e.status==="rejected"?"× This finding was dismissed.":e.status==="refining"?"↻ Sent back with your comment. Its revision will return here.":"";
 document.querySelectorAll("[data-decision]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.decision===e.decision)));
 $("comment").removeAttribute("aria-invalid");
 $("comment-help").className="hint";
 $("comment-help").textContent="Comment first, then choose an action to move to the next unresolved finding.";
 $("comment").value=e.comment;
 $("comment-requirement").textContent=e.decision==="refine"?"required for Refine":"optional · required for Refine";
 $("comment").required=e.decision==="refine";
 $("comment").placeholder=e.decision==="refine"?"What should change in the revised finding?":"Add context, or explain what to refine…";
 $("decision-hint").textContent={accept:"Approve this finding for planning. No code is changed.",reject:"Dismiss this finding after you submit your review.",refine:"Send it back with your instruction. Review its revised version here."}[e.decision]||"Each action stages your choice and advances. Nothing is sent yet.";
 $("prior").replaceChildren();
 e.history.slice().reverse().forEach(h=>{
  const d=document.createElement("details");d.className="history";
  const s=document.createElement("summary");s.textContent=h.decision==="refine"?"Revision "+h.version+" · your refinement instruction":"Saved comment";
  const c=document.createElement("p");c.textContent=h.comment||"(No comment)";
  d.append(s,c);
  if(h.finding){const before=document.createElement("p");before.className="muted";before.textContent="Previous finding\n"+h.finding;d.append(before);}
  if(e.status==="returned")d.open=true;
  $("prior").append(d);
 });
 summary();
}
function nextUnresolvedIndex(){
 for(let n=1;n<items.length;n++){
  const i=(selected+n)%items.length;
  if(editable(items[i])&&!items[i].decision)return i;
 }
 return -1;
}
function decide(value){
 const e=items[selected];if(!editable(e))return;
 e.decision=value;
 if(value==="refine"&&!e.comment.trim()){
  render();
  $("comment-help").textContent="Add a comment describing what to refine, then choose Refine.";
  $("comment-help").className="hint error";
  $("comment").setAttribute("aria-invalid","true");
  $("comment").focus();
  return;
 }
 if(value===null){render();return;}
 const next=nextUnresolvedIndex();
 if(next>=0)selected=next;
 render();
 if(next<0)$("submit").focus();
 else document.querySelector(".entry.selected")?.scrollIntoView({block:"nearest"});
}
document.querySelectorAll("[data-decision]").forEach(b=>b.onclick=()=>decide(b.dataset.decision));
$("clear").onclick=()=>decide(null);
$("comment").oninput=()=>{items[selected].comment=$("comment").value;drawList();summary();};
$("submit").onclick=()=>{
 const draft=items.filter(e=>editable(e)&&(e.decision||e.comment.trim()));
 if(!draft.length||draft.some(e=>e.decision==="refine"&&!e.comment.trim()))return;
 const counts={accept:0,reject:0,refine:0};
 draft.forEach(e=>{
  e.history.push({version:e.version,decision:e.decision,comment:e.comment,finding:e.decision==="refine"?e.finding:undefined});
  if(e.decision){counts[e.decision]++;e.status={accept:"planning",reject:"rejected",refine:"refining"}[e.decision];}
  e.decision=null;e.comment="";
 });
 phase="submitted";$("banner").textContent="Submitted: "+counts.accept+" sent to planning · "+counts.reject+" dismissed · "+counts.refine+" refining. Unreviewed findings remain pending.";
 render();window.brainstorm?.choice("review-submitted",{counts});
};
$("return").onclick=()=>{
 let first=-1;
 items.forEach((e,i)=>{if(e.status==="refining"){if(first<0)first=i;e.finding=e.revision;e.version++;e.status="returned";}});
 if(first<0)return;selected=first;phase="returned";
 $("banner").textContent="A revised finding is back. Review what changed alongside your earlier comment. Settled siblings have not reopened.";
 render();window.brainstorm?.choice("refinement-returned");
};
$("example").onclick=()=>{
 reset();items[0].decision="accept";items[1].decision="reject";items[1].comment="Keep the existing question flow; this finding assumes a new source is needed.";
 items[2].decision="refine";items[2].comment="Make this concrete: a long report should scroll inside the view, without pushing other sections off screen.";selected=2;render();
};
$("reset").onclick=()=>{$("banner").textContent="Accept means “prepare a plan”, not “change the code”. Your decisions wait for Submit review.";reset();};
$("next").onclick=()=>{const next=nextUnresolvedIndex();if(next>=0){selected=next;render();}};
document.addEventListener("keydown",e=>{
 if(e.target.matches("textarea,input")||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();selected=(selected+(e.key==="ArrowDown"?1:-1)+items.length)%items.length;render();}
 if(e.key==="a")decide("accept");if(e.key==="x")decide("reject");if(e.key==="r")decide("refine");
 if(e.key==="c"&&editable(items[selected])){e.preventDefault();$("comment").focus();}
});
render = () => {}; reset(); export const app = { reset, decide, items: () => items, selected: () => selected, select: i => {selected=i;} };