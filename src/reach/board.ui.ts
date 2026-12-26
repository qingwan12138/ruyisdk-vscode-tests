// The board follows the existing P3 acceptance report. Both assets are
// embedded with a CSP digest, so the resulting HTML works under file://.
export const styles = `
:root {
  color-scheme: light dark;
  --ink:#112e42; --muted:#486377; --line:#d9e3ea; --border:#b4c7d3;
  --teal:#006f63; --mint:#e1f4ef; --rust:#a0341c; --peach:#ffebe4;
  --gold:#775013; --cream:#fff3d3; --link:#065d82; --soft:#f1f5f8;
  --page:#f4f7fa; --paper:#fff; --hover:#f1faf8;
}
@media(prefers-color-scheme:dark) {
  :root {
    --ink:#e5f0f8; --muted:#adc3d1; --line:#314957; --border:#537084;
    --teal:#82e6ce; --mint:#14493f; --rust:#ffac96; --peach:#532f2b;
    --gold:#ffd48d; --cream:#493a24; --link:#9ed7ff; --soft:#203845;
    --page:#0c1a24; --paper:#132733; --hover:#1b3b43;
  }
}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--page);color:var(--ink);font:15px/1.6 "Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
h1,h2,p,dl,dd{margin:0}
h1{font-size:clamp(24px,2.6vw,31px);letter-spacing:-.02em}
h2{font-size:19px}
p{color:var(--muted);margin-top:6px}
small,#count,.columns,footer{font-size:13px;color:var(--muted)}
code,.run{font:14px/1.5 Consolas,monospace}
a{color:var(--link);text-decoration-thickness:1px;text-underline-offset:4px}
a:hover{text-decoration-thickness:2px}
:focus-visible{outline:3px solid #d68f32;outline-offset:3px}
header{background:#112e42;color:white}
header>div,main{max-width:1250px;margin:auto;padding:0 36px}
header>div{min-height:62px;padding-block:12px}
header b{font-size:18px}
header a{color:#c4fff2;text-decoration:none}
header a:hover{text-decoration:underline}
main{padding-block:27px 50px}
.line,.row,.totals,.pair,.shots{display:flex;align-items:center;flex-wrap:wrap;gap:10px}
.line{justify-content:space-between}
nav.row{gap:18px}
.origin{color:var(--teal);font-weight:600;font-size:14px}
.totals{gap:8px;margin:16px 0 26px}
.totals b{margin-right:6px}
.totals small{margin-left:4px}
.badge{display:inline-block;padding:4px 10px;border-radius:7px;background:var(--soft);color:var(--muted);font-size:13px;font-weight:600;text-align:center}
.passed{background:var(--mint);color:var(--teal)}
.failed,.script{background:var(--peach);color:var(--rust)}
.blocked,.environment{color:var(--gold);background:var(--cream)}
.risks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:14px;margin:12px 0 22px}
article,section,dialog{background:var(--paper);border-radius:14px;border:1px solid var(--line);padding:20px}
article{display:flex;flex-direction:column}
article h2{font-size:17px}
article code{font-size:16px;color:var(--teal)}
article p{margin-top:11px}
.visual{margin-block:10px 15px;font-size:14px}
.visual>small{display:block;margin-top:7px}
.pair{gap:14px;min-height:29px}
.comparison{padding-block:5px}
.comparison+.comparison{border-top:1px solid var(--line)}
.comparison .row,.comparison .line{gap:4px 10px}
.comparison .line small,.reason .blocked{padding-inline:5px;border-radius:4px}
.comparison .row{font-size:13px}
.risks article:only-child .comparison{display:flex;align-items:center;gap:6px 24px;flex-wrap:wrap}
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:3px;margin-bottom:7px}
.steps span{display:grid;text-align:center;background:var(--soft);padding:3px 0;border-radius:5px}
.stale{color:var(--rust)}
.bottom{margin-top:auto;border-top:1px solid var(--line);padding-top:12px;font-size:14px}
.bottom a{text-decoration:none;font-weight:600}
button,select,input{font:inherit;min-height:40px;background:var(--paper);color:var(--ink);border:1px solid var(--border);border-radius:8px;padding:6px 12px}
button,select,summary{cursor:pointer}
button:hover:not(:disabled),select:hover{background:var(--hover);border-color:var(--muted)}
button:disabled{cursor:default;border-style:dashed;color:var(--muted);background:var(--soft)}
button:disabled small{color:var(--gold)}
input::placeholder{color:var(--muted)}
#filters{display:flex;gap:8px;margin:16px 0 12px}
input{flex:1}
.columns,.record>summary{display:grid;grid-template-columns:16px 52px 114px 110px 90px 1fr 78px;gap:10px;align-items:center;padding:12px 6px}
.columns{background:var(--soft);border-radius:8px 8px 0 0;padding-block:9px}
.columns:before{content:""}
.columns span:nth-child(4){text-align:center}
summary{list-style:none}
summary::-webkit-details-marker{display:none}
summary:before{content:"›";display:inline-block;line-height:1;font-size:24px;color:var(--muted);text-align:center}
details[open]>summary:before{transform:rotate(90deg)}
.record{border-top:1px solid var(--line);scroll-margin-block:10px}
.record>summary:hover,.record[open]>summary{background:var(--hover)}
.record:target>summary{box-shadow:inset 3px 0 var(--teal)}
.reason,.version{font-size:14px}
.panel{border-radius:0 0 9px 9px;background:var(--page);padding:16px 20px;margin-bottom:12px}
.panel p{font-size:14px}
.panel>small{display:block;margin-top:8px}
.shots{margin:14px 0;gap:8px}
.shots button{font-size:14px;padding:7px 12px}
.shots small{display:block}
.hashes summary{display:flex;align-items:center;gap:9px;padding:5px 0}
dl{display:grid;grid-template-columns:minmax(170px,1fr) 2fr;gap:5px 15px;margin-top:10px}
dt{color:var(--muted);font-size:14px}
#empty{padding:20px 5px}
footer{padding:26px 0 10px}
footer h2{font-size:16px}
footer code{font-size:13px}
dialog{color:var(--ink);width:min(1440px,97vw);max-width:none;max-height:96dvh;padding:14px;overscroll-behavior:contain}
dialog::backdrop{background:#081723c9}
dialog b{flex:1;font-size:14px}
#canvas{margin-block:10px;max-height:65dvh;overflow:auto;background:#0c1521}
#canvas img{display:block;max-width:100%;max-height:65dvh;margin:auto}
#canvas.full img{max-height:none;max-width:none}
#fingerprint{display:block;margin-top:8px}
@media(max-width:1080px){main,header>div{padding-inline:18px}.risks{gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr))}article{padding:15px}}
@media(max-width:940px){
  .columns{display:none}
  .record>summary{grid-template-columns:16px 56px 1fr 1fr 90px 75px;gap:5px 8px}
  .reason{grid-row:2;grid-column:2/-1}
  #filters{flex-wrap:wrap}
  input{flex-basis:100%}
  select{flex:1}
  .risks{grid-template-columns:1fr}
  .visual:empty{display:none}
}
@media(max-width:620px){
  body{font-size:14px}
  header>div,main{padding-inline:12px}
  header>div{min-height:52px}
  header .row{gap:6px}
  header b{font-size:16px}
  nav.row{font-size:13px;gap:10px}
  main{padding-block:16px 26px}
  main>.line{gap:4px}
  h2{font-size:17px}
  .totals{gap:5px;margin:12px 0 20px}
  .totals b,.totals small{flex-basis:100%;margin:0}
  .badge{padding:4px 7px}
  article,section,.panel{padding:13px 11px}
  .risks{margin-block:9px 16px}
  #filters{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}
  #filters input{grid-column:1/-1}
  select{padding-inline:5px;font-size:13px}
  .record>summary{grid-template-columns:12px 43px 1fr 68px;gap:5px;padding:10px 3px}
  .record .version{grid-row:2;grid-column:2/4;color:var(--muted);font-size:13px}
  .record .role{grid-row:2;grid-column:4;text-align:center}
  .record .reason{grid-row:3}
  .run{font-size:13px}
  .shots{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
  .shots button{padding:6px 3px}
  dl{display:block}
  dd{margin-bottom:10px}
  dialog{padding:10px}
  dialog button{padding-inline:9px}
}
@media print{header,#filters,.shots,dialog,.bottom a{display:none}article,.record{break-inside:avoid}body{background:white;color:black}main{padding:0}}
`;

// This function must be closed over browser globals only. All evidence text
// stays in escaped markup and cannot contribute to the embedded program.
export function interactions() {
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T;
  const field = (id: string) => get<HTMLInputElement | HTMLSelectElement>(id);
  const records = [...document.querySelectorAll<HTMLDetailsElement>(".record")];
  const fields = ["case", "status", "role", "term"].map(field);
  function filter() {
    const [id, status, role, term] = fields.map((el) =>
      el.value.trim().toLowerCase(),
    );
    let count = 0;
    for (const row of records) {
      const groups = row.dataset.group!.split(" ");
      row.hidden = !!(
        (id && row.dataset.id!.toLowerCase() !== id) ||
        (status && row.dataset.state !== status) ||
        (role && !groups.includes(role)) ||
        (term && !row.textContent!.toLowerCase().includes(term))
      );
      if (!row.hidden) count++;
    }
    get("count").textContent = "显示 " + count + " / " + records.length + " 条";
    get("empty").hidden = count !== 0;
  }
  function clearFilters() {
    for (const field of fields) field.value = "";
    filter();
  }
  fields.forEach((f) => f.addEventListener("input", filter));
  get("reset").onclick = clearFilters;
  for (const a of document.querySelectorAll<HTMLAnchorElement>("[data-filter]"))
    a.onclick = () => {
      clearFilters();
      field("case").value = a.dataset.filter!;
      filter();
    };
  function locate(hash: string) {
    const row = records.find((r) => "#" + r.id === hash);
    if (!row) return;
    if (row.hidden) clearFilters();
    row.open = true;
    row.scrollIntoView({ block: "start" });
    row.querySelector("summary")!.focus({ preventScroll: true });
  }
  for (const a of document.querySelectorAll<HTMLAnchorElement>("a.jump"))
    a.onclick = () => locate(a.hash);
  window.addEventListener("hashchange", () => locate(location.hash));
  filter();
  locate(location.hash);

  const dialog = document.querySelector("dialog")!;
  const canvas = get("canvas");
  const prev = get<HTMLButtonElement>("prev"),
    next = get<HTMLButtonElement>("next");
  let active: HTMLButtonElement[] = [];
  let at = 0;
  function display(i: number) {
    if (!active[i]) return;
    at = i;
    const button = active[i];
    const hash = button.dataset.picture!;
    get("caption").textContent =
      button.dataset.caption + " · " + (i + 1) + " / " + active.length;
    get("fingerprint").textContent = "SHA-256 " + hash;
    const image = get<HTMLTemplateElement>("img-" + hash)
      .content.querySelector("img")!
      .cloneNode() as HTMLImageElement;
    image.alt = button.dataset.caption!;
    canvas.replaceChildren(image);
    canvas.classList.remove("full");
    get("zoom").textContent = "原始大小";
    prev.disabled = i === 0;
    next.disabled = i + 1 === active.length;
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    "button[data-picture]",
  )) {
    button.onclick = () => {
      active = [
        ...button.parentElement!.querySelectorAll<HTMLButtonElement>(
          "button[data-picture]",
        ),
      ];
      display(active.indexOf(button));
      dialog.showModal();
    };
  }
  prev.onclick = () => display(at - 1);
  next.onclick = () => display(at + 1);
  get("zoom").onclick = () =>
    (get("zoom").textContent = canvas.classList.toggle("full")
      ? "适合窗口"
      : "原始大小");
  get("close").onclick = () => dialog.close();
  dialog.onkeydown = (e) => {
    if (e.key === "ArrowLeft") display(at - 1);
    if (e.key === "ArrowRight") display(at + 1);
  };
}
