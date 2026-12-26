// Only constant, offline assets. No report fields enter script or CSS contexts.
export const style = String.raw`
:root{color-scheme:light;--ink:#162f46;--muted:#486379;--line:#d5e2e9;--paper:#fff;--sea:#006c60;--bad:#a03821;--bg:#f2f6f8}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);font:15px/1.63 system-ui,"Microsoft YaHei",sans-serif;color:var(--ink);font-variant-numeric:tabular-nums}
a{color:#00665d;text-decoration-thickness:1px;text-underline-offset:3px}
a:hover{color:#003d45}
.wrap{margin:auto;width:min(calc(100% - 48px),1176px)}
header{background:#102b40;color:#fff;border-top:4px solid #4ed4b5}
.top,.flex,.nav,.pills,.fields{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.top,.flex{justify-content:space-between}
.top{min-height:68px;font-size:14px}
.top a{color:#93ebd6;text-decoration:none}
.top strong{font-size:17px}.top span{color:#b4cbda}
.nav{gap:22px}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(26px,3.1vw,38px);line-height:1.25;letter-spacing:-.025em}
h2{font-size:20px}h3{font-size:16px}
.intro{margin:32px 0 20px}.intro p{margin-top:9px}
p,small,.muted{color:var(--muted)}
small{font-size:13px}
.flag,.badge{border-radius:5px;display:inline-block;padding:3px 8px;font-weight:600;line-height:1.5;font-size:13px;background:#e9f0f6;color:#345871}
.flag{padding:6px 12px;border:1px solid #9ec2d0;background:#fafdff}
.good{background:#e3f4ed;color:var(--sea)}
.bad{background:#ffede6;color:var(--bad)}
.wait{background:#fff1d2;color:#7a5108}
.tiles,.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
.card,section,.record{background:var(--paper);border:1px solid var(--line);border-radius:12px}
.card,section{padding:20px}
.card strong{font-size:34px;display:block;line-height:1.36;color:var(--sea);letter-spacing:-.02em}
.card strong b{font-size:21px;font-weight:500;color:#658196}
.card small{display:block;margin-top:3px}
.card .red{color:var(--bad)}
section{margin:16px 0}
.grid{grid-template-columns:1fr 1fr;gap:24px}
.bar{display:grid;grid-template-columns:54px 1fr 78px;align-items:center;gap:10px;margin-top:11px}
.bar strong{text-align:right}
meter{width:100%;height:16px;accent-color:var(--sea)}
meter::-webkit-meter-bar{border:0;background:#e1ebef;border-radius:3px}
meter::-webkit-meter-optimum-value{background:#0f8879;border-radius:3px}
.note{border-left:3px solid #d69a3a;padding:1px 0 1px 12px;margin-top:12px}
.rules{margin-top:6px;line-height:1.75}
.fields{margin:14px 0;align-items:end;gap:10px}
label{font-size:13px;color:var(--muted);font-weight:600}
input,select,button{font:inherit;font-size:14px;color:var(--ink);background:white;min-height:40px;border:1px solid #abc0cd;border-radius:7px;padding:6px 11px}
input,select{display:block;width:100%;margin-top:3px}
.search{flex:1;min-width:205px}
button{cursor:pointer;background:#f0f6f7;font-weight:600}
button:hover{border-color:var(--sea);color:var(--sea)}
:focus-visible{outline:3px solid #0b8c8c;outline-offset:3px}
.record{margin-top:8px;overflow:hidden;border-radius:8px;scroll-margin-top:1em}
.record:target{border-color:var(--sea)}
summary{cursor:pointer;font-weight:600}
.record summary{display:grid;grid-template-columns:62px minmax(0,1fr) 58px 68px 92px 100px 16px;gap:10px;align-items:center;list-style:none;padding:13px 14px}
summary::-webkit-details-marker{display:none}
.record summary:after{content:"＋";color:var(--sea);align-self:center}
.record[open] summary:after{content:"−"}
.record summary:hover,.record[open] summary{background:#f1f8f8}
.record summary:focus-visible{outline-offset:-4px}
.record summary .badge{text-align:center}
code{font:600 14px ui-monospace,Consolas,monospace;color:var(--sea)}
.inside{padding:14px 16px;border-top:1px solid var(--line);overflow-wrap:anywhere}
.inside p{margin-bottom:6px}
.inside p strong{color:var(--ink)}
table{border-collapse:collapse;width:100%;text-align:left;font-size:14px;margin:9px 0}
th,td{border-bottom:1px solid #e2eaf0;padding:8px;vertical-align:top}
th{color:var(--muted);font-weight:600;background:#f6f9fc}
td a,td .badge{white-space:nowrap}
.scroll{overflow-x:auto}
.scroll table{min-width:670px}
.pills{margin-top:10px}
.pills a{font-size:14px}
.extra{margin-top:16px;border-top:1px solid var(--line);padding-top:12px}
.extra li{margin:.4em 0}
footer{padding:4px 0 32px;color:var(--muted);font-size:13px}
#amount{color:var(--sea);font-weight:600}
[hidden]{display:none!important}
@media(max-width:940px){.tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.grid{grid-template-columns:1fr}.top{padding:14px 0}.record summary{grid-template-columns:52px 1fr 56px 80px 16px}.record summary .phase,.record summary .history{display:none}}
@media(max-width:620px){.wrap{width:calc(100% - 24px)}.intro{margin:22px 0 14px}.tiles{gap:8px}.card,section{padding:12px}.card strong{font-size:27px}.card h3{font-size:14px}.card small{font-size:12px}.nav{gap:13px}.top span{display:none}.search{flex-basis:100%}.fields label:not(.search){width:calc(50% - 6px)}.record summary{padding:11px 9px;grid-template-columns:1fr 1fr 1fr 18px;gap:6px}.record summary .title{grid-column:1/5;grid-row:1}.record summary .risk{grid-column:2}.record summary .scope{grid-column:3}.inside{padding:12px}.grid{gap:14px}.flag{font-size:12px}}
@media print{body{background:white}.fields,.nav{display:none}.record{break-inside:avoid}}
`;
export const controls = String.raw`
const all = Array.from(document.querySelectorAll('.record'));
const find = id => document.getElementById(id);
const group = ['risk','scope','group','result'];
function filter(){
  const q=find('search').value.toLowerCase().trim().split(/\s+/);
  let count = 0;
  for (const row of all) {
    const words = row.textContent.toLowerCase()+' '+row.dataset.related;
    const visible = q.every(w => words.includes(w)) &&
       group.every(k => !find(k).value || row.dataset[k].split(' ').includes(find(k).value));
    row.hidden=!visible;
    if(visible) count++;
  }
  find('amount').textContent=count+' / '+all.length+' 个场景';
  find('empty').hidden=count!==0;
}
function reset(){find('filters').reset();filter()}
find('filters').addEventListener('submit',e=>e.preventDefault());
find('filters').addEventListener('input',filter);
find('filters').addEventListener('change',filter);
find('clear').addEventListener('click',reset);
find('toggle').addEventListener('click',()=>{
 const visible=all.filter(e=>!e.hidden);
 const expand=visible.some(e=>!e.open);
 visible.forEach(e=>e.open=expand);
});
function jump(){
 const id=location.hash.slice(1);
 if(!/^S\d{3}$/.test(id)||!find(id))return;
 reset();find(id).open=true;find(id).scrollIntoView();
}
window.addEventListener('hashchange',jump);
filter();jump();
`;
