import{x as st,r as b,a as V,A as U,w as et,j as s,E as nt,L}from"./index-DZmuPBGc.js";import{M as K,b as q,s as F,a as J}from"./matchPositions-BYb0uDYI.js";import{f as at}from"./matchCamera-NY69pUBq.js";import{c as lt}from"./matchStatActions-DFeZHKuS.js";function o(t){const e=Number(t);return Number.isFinite(e)?e:0}function v(t){return t==null||Number.isNaN(Number(t))?null:Math.round(Number(t)*10)/10}function A(t){return o(t.aces)+o(t.serve_in)+o(t.serve_err)}function z(t){const e=o(t.pass_total);return e?v((o(t.pass_hash)+o(t.pass_plus))/e*100):null}function H(t){const e=o(t.pass_total);return e?v(o(t.pass_hash)/e*100):null}function B(t){const e=o(t.attack_attempts);return e?v((o(t.kills)-o(t.attack_err))/e*100):null}function p(t){return t==null?"·":`${t}%`}function c(t){return t==null||t===""||t===0?"·":t}function S(t){const e=o(t);return e>0?`+${e}`:String(e)}function I(t){const e=o(t.block_total);return e||o(t.blocks)+o(t.block_touch)+o(t.block_err)}function O(t){const e=o(t.digs);return e||o(t.dig_plus)+o(t.dig_zero)+o(t.dig_minus)}const W=["points","kills","attack_zero","attack_err","attack_attempts","aces","serve_in","serve_err","blocks","block_touch","block_err","block_total","digs","dig_plus","dig_zero","dig_minus","pass_hash","pass_plus","pass_minus","pass_err","pass_total","set_hash","set_plus","set_minus","set_err","set_total","indiv_err","errors"];function Q(t=[]){const e=Object.fromEntries(W.map(l=>[l,0]));for(const l of t)for(const a of W)e[a]+=o(l[a]);if(e.attack_pct=e.attack_attempts?v(e.kills/e.attack_attempts*100):null,e.digs||(e.digs=e.dig_plus+e.dig_zero+e.dig_minus),e.block_total||(e.block_total=e.blocks+e.block_touch+e.block_err),e.pass_total){const l=e.pass_hash*3+e.pass_plus*2+e.pass_minus;e.pass_avg=v(l/e.pass_total)}else e.pass_avg=null;if(e.set_total){const l=e.set_hash*3+e.set_plus*2+e.set_minus;e.set_avg=v(l/e.set_total)}else e.set_avg=null;return e}function it(t,{sideOut:e,byRotation:l}={}){const a=[],n=e||(t==null?void 0:t.side_out);if(n!=null&&n.side_out_attempts&&a.push({id:"so",label:"Side-out",value:`${n.side_out_won||0}/${n.side_out_attempts||0}`,sub:n.side_out_pct!=null?`${n.side_out_pct}%`:"",tone:n.side_out_pct!=null&&n.side_out_pct>=55?"good":"neutral"}),n!=null&&n.break_attempts&&a.push({id:"bp",label:"Break",value:`${n.break_won||0}/${n.break_attempts||0}`,sub:n.break_pct!=null?`${n.break_pct}%`:"",tone:n.break_pct!=null&&n.break_pct>=40?"good":"neutral"}),n&&((n.points_for||0)>0||(n.points_against||0)>0)){const r=o(n.points_for)-o(n.points_against);a.push({id:"pts",label:"Точки",value:`${n.points_for||0}:${n.points_against||0}`,sub:S(r),tone:r>0?"good":r<0?"bad":"neutral"})}const N=(l||(t==null?void 0:t.by_rotation)||[]).filter(r=>o(r.points_for)+o(r.points_against)>=2);if(N.length){const r=N.reduce((_,x)=>o(x.point_diff)>o(_.point_diff)?x:_);o(r.point_diff)>0&&a.push({id:"rot",label:"Силна ротация",value:`R${r.rotation}`,sub:S(r.point_diff),tone:"good"})}const g=((t==null?void 0:t.athletes)||[]).filter(r=>o(r.points)>0);if(g.length){const r=g.reduce((_,x)=>o(x.points)>o(_.points)?x:_);a.push({id:"mvp",label:"Топ точки",value:`#${r.jersey_number||"·"}`,sub:`${r.points} т.`,tone:"accent"})}const $=o(t==null?void 0:t.opp_errors);return $>0&&a.push({id:"oppErr",label:"Гр. противник",value:String($),sub:o(t==null?void 0:t.opp_points)>0?`атака ${t.opp_points}`:"за нас",tone:"good"}),a}const h=t=>String(t!=null?t:"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");function d(t){return t==null||t===""||t===0?"·":h(t)}function f(t){return t==null?"·":h(`${t}%`)}function ct(t){return t.map(e=>{const l=F(e.athlete_name)||e.athlete_name||"";return`<tr>
        <td class="num">${d(e.jersey_number)}</td>
        <td class="name">${h(l)}</td>
        <td>${h(J(e.position)||"")}</td>
        <td class="num strong">${d(e.points)}</td>
        <td class="num">${d(A(e))}</td>
        <td class="num">${d(e.serve_err)}</td>
        <td class="num">${d(e.aces)}</td>
        <td class="num">${d(e.pass_total)}</td>
        <td class="num">${d(e.pass_err)}</td>
        <td class="num">${f(z(e))}</td>
        <td class="num">${f(H(e))}</td>
        <td class="num">${e.pass_avg!=null?h(e.pass_avg):"·"}</td>
        <td class="num">${d(e.attack_attempts)}</td>
        <td class="num">${d(e.attack_err)}</td>
        <td class="num">${d(e.kills)}</td>
        <td class="num">${f(e.attack_pct)}</td>
        <td class="num">${f(B(e))}</td>
        <td class="num">${d(I(e))}</td>
        <td class="num">${d(e.blocks)}</td>
        <td class="num">${d(e.block_err)}</td>
        <td class="num">${d(O(e))}</td>
        <td class="num">${d(e.dig_plus)}</td>
        <td class="num">${d(e.dig_zero)}</td>
        <td class="num">${d(e.dig_minus)}</td>
        <td class="num">${d(e.set_total)}</td>
        <td class="num">${d(e.set_hash)}</td>
        <td class="num">${d(e.set_plus)}</td>
        <td class="num">${d(e.set_minus)}</td>
        <td class="num">${e.set_avg!=null?h(e.set_avg):"·"}</td>
        <td class="num">${d(e.errors)}</td>
      </tr>`}).join("")}function dt(t){return`<tr class="totals">
    <td colspan="3"><strong>Общо отбор</strong></td>
    <td class="num strong">${d(t.points)}</td>
    <td class="num">${d(A(t))}</td>
    <td class="num">${d(t.serve_err)}</td>
    <td class="num">${d(t.aces)}</td>
    <td class="num">${d(t.pass_total)}</td>
    <td class="num">${d(t.pass_err)}</td>
    <td class="num">${f(z(t))}</td>
    <td class="num">${f(H(t))}</td>
    <td class="num">${t.pass_avg!=null?h(t.pass_avg):"·"}</td>
    <td class="num">${d(t.attack_attempts)}</td>
    <td class="num">${d(t.attack_err)}</td>
    <td class="num">${d(t.kills)}</td>
    <td class="num">${f(t.attack_pct)}</td>
    <td class="num">${f(B(t))}</td>
    <td class="num">${d(I(t))}</td>
    <td class="num">${d(t.blocks)}</td>
    <td class="num">${d(t.block_err)}</td>
    <td class="num">${d(O(t))}</td>
    <td class="num">${d(t.dig_plus)}</td>
    <td class="num">${d(t.dig_zero)}</td>
    <td class="num">${d(t.dig_minus)}</td>
    <td class="num">${d(t.set_total)}</td>
    <td class="num">${d(t.set_hash)}</td>
    <td class="num">${d(t.set_plus)}</td>
    <td class="num">${d(t.set_minus)}</td>
    <td class="num">${t.set_avg!=null?h(t.set_avg):"·"}</td>
    <td class="num">${d(t.errors)}</td>
  </tr>`}function ht(t=[]){return t.length?`<h2>Ротации (diff)</h2><table class="rot"><tr>${t.map(l=>{const a=o(l.point_diff);return`<td class="${a>0?"good":a<0?"bad":""}"><div class="rotLab">R${h(l.rotation)}</div><div class="rotDiff">${h(S(a))}</div><div class="rotPts">${h(l.points_for)}:${h(l.points_against)}</div></td>`}).join("")}</tr></table>`:""}function ot(t=[]){return t.length?`<table class="sets"><tr>${t.map(e=>`<td><strong>G${h(e.set_number)}</strong> ${h(e.our_score)}:${h(e.opp_score)}</td>`).join("")}</tr></table>`:""}function rt({report:t,athletes:e,sideOut:l,byRotation:a,scopeLabel:n="Целият мач"}){var T,k,R;const y=e||(t==null?void 0:t.athletes)||[],N=Q(y),m=l||(t==null?void 0:t.side_out)||{},g=((T=K.find(P=>P.code===((t==null?void 0:t.format)||"bo5")))==null?void 0:T.label)||"3 от 5",$=(t==null?void 0:t.match_won_by)==="us"?"Победа":(t==null?void 0:t.match_won_by)==="opp"?"Загуба":q[t==null?void 0:t.status]||(t==null?void 0:t.status)||"",r=(t==null?void 0:t.team_name)||"Наш отбор",_=(t==null?void 0:t.opponent_name)||"противник",x=new Date().toLocaleDateString("bg-BG",{day:"numeric",month:"long",year:"numeric"}),C=((t==null?void 0:t.insights)||[]).map(P=>`<li>${h(P)}</li>`).join(""),D=`<!DOCTYPE html>
<html lang="bg"><head>
<meta charset="utf-8"/>
<title>Статистика · ${h(r)} vs ${h(_)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #111; font-size: 10px; margin: 0; }
  h1 { font-size: 16px; margin: 0 0 2px; }
  h2 { font-size: 11px; margin: 10px 0 4px; text-transform: uppercase; letter-spacing: 0.04em; }
  .meta { color: #444; margin: 0 0 8px; }
  .score { font-size: 22px; font-weight: 800; margin: 0 0 4px; }
  .kpi { display: flex; gap: 10px; flex-wrap: wrap; margin: 6px 0 10px; }
  .kpi div { border: 1px solid #ccc; padding: 4px 8px; min-width: 90px; }
  .kpi strong { display: block; font-size: 14px; }
  .kpi span { color: #555; font-size: 9px; text-transform: uppercase; }
  table.box { width: 100%; border-collapse: collapse; }
  table.box th, table.box td { border: 1px solid #bbb; padding: 2px 3px; white-space: nowrap; }
  table.box th { background: #eee; font-size: 8px; font-weight: 700; text-align: center; }
  table.box td.num { text-align: right; font-variant-numeric: tabular-nums; }
  table.box td.name { text-align: left; max-width: 110px; overflow: hidden; text-overflow: ellipsis; }
  table.box td.strong { font-weight: 800; }
  table.box tr.totals td { background: #f3f3f3; font-weight: 700; }
  table.box thead tr.grp th { background: #ddd; }
  table.sets td { border: 1px solid #ccc; padding: 3px 8px; }
  table.rot { width: auto; border-collapse: collapse; }
  table.rot td { border: 1px solid #bbb; padding: 4px 10px; text-align: center; min-width: 48px; }
  table.rot td.good { background: #e8f5e9; }
  table.rot td.bad { background: #fce8e6; }
  .rotLab { font-weight: 800; }
  .rotDiff { font-size: 12px; font-weight: 800; }
  .rotPts { color: #555; font-size: 9px; }
  ul.ins { margin: 4px 0 0; padding-left: 16px; columns: 2; column-gap: 18px; }
  ul.ins li { margin: 0 0 2px; break-inside: avoid; }
  .foot { margin-top: 10px; color: #666; font-size: 9px; }
  @media print {
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head><body>
  <h1>${h(r)} vs ${h(_)}</h1>
  <div class="score">${h((k=t==null?void 0:t.sets_won_us)!=null?k:0)} : ${h((R=t==null?void 0:t.sets_won_opp)!=null?R:0)} · ${h($)}</div>
  <p class="meta">${h(g)} · ${h((t==null?void 0:t.system)||"")}
    ${t!=null&&t.match_date?` · ${h(t.match_date)}`:""}
    ${t!=null&&t.venue?` · ${h(t.venue)}`:""}
    · ${h(n)} · ${h(x)}</p>
  ${ot((t==null?void 0:t.sets)||[])}

  <div class="kpi">
    <div><span>Side-out</span><strong>${h(m.side_out_won||0)}/${h(m.side_out_attempts||0)} ${m.side_out_pct!=null?h(`(${m.side_out_pct}%)`):""}</strong></div>
    <div><span>Break-point</span><strong>${h(m.break_won||0)}/${h(m.break_attempts||0)} ${m.break_pct!=null?h(`(${m.break_pct}%)`):""}</strong></div>
    <div><span>Точки</span><strong>${h(m.points_for||0)}:${h(m.points_against||0)} (${h(S(o(m.points_for)-o(m.points_against)))})</strong></div>
    <div><span>Гр. противник</span><strong>${h((t==null?void 0:t.opp_errors)||0)}</strong></div>
    <div><span>Атака противник</span><strong>${h((t==null?void 0:t.opp_points)||0)}</strong></div>
    <div><span>Записи</span><strong>${h((t==null?void 0:t.event_count)||0)}</strong></div>
  </div>

  ${((t==null?void 0:t.insights)||[]).length?`<h2>Изводи</h2><ul class="ins">${C}</ul>`:""}

  <h2>По състезател</h2>
  <table class="box">
    <thead>
      <tr class="grp">
        <th colspan="3"></th>
        <th>Тч</th>
        <th colspan="3">Сервис</th>
        <th colspan="5">Посрещане</th>
        <th colspan="5">Атака</th>
        <th colspan="3">Блок</th>
        <th colspan="4">Защита</th>
        <th colspan="5">Вдигане</th>
        <th>Гр</th>
      </tr>
      <tr>
        <th>#</th><th>Име</th><th>Поз</th>
        <th>Tot</th>
        <th>Tot</th><th>Err</th><th>Ас</th>
        <th>Tot</th><th>Err</th><th>Pos%</th><th>Prf%</th><th>Ср</th>
        <th>Tot</th><th>Err</th><th>Pt</th><th>Pt%</th><th>Eff%</th>
        <th>Tot</th><th>Pt</th><th>Err</th>
        <th>Tot</th><th>+</th><th>0</th><th>−</th>
        <th>Tot</th><th>#</th><th>+</th><th>−</th><th>Ср</th>
        <th>Tot</th>
      </tr>
    </thead>
    <tbody>
      ${ct(y)}
      ${dt(N)}
    </tbody>
  </table>

  ${ht(a||(t==null?void 0:t.by_rotation)||[])}

  <p class="foot">Volley Platform · статистика на мача · при печат изберете „Запази като PDF“.</p>
  <script>window.onload = function () { setTimeout(function () { window.print(); }, 250); };<\/script>
</body></html>`,u=window.open("","_blank","width=1100,height=800");if(!u){alert("Изскачащият прозорец е блокиран. Разрешете pop-ups, за да изтеглите PDF.");return}u.document.open(),u.document.write(D),u.document.close()}function ut({sideOut:t}){return!t||!((t.side_out_attempts||0)+(t.break_attempts||0)+(t.points_for||0)>0)?null:s.jsxs("div",{className:"matchReportSideOut",children:[s.jsxs("div",{className:"matchReportSideOutCard",children:[s.jsx("span",{className:"matchReportSideOutLabel",children:"Side-out"}),s.jsxs("strong",{children:[t.side_out_won||0,"/",t.side_out_attempts||0]}),s.jsx("span",{className:"matchReportSideOutPct",children:p(t.side_out_pct)}),s.jsx("span",{className:"matchReportSideOutHint",children:"точки при посрещане"})]}),s.jsxs("div",{className:"matchReportSideOutCard",children:[s.jsx("span",{className:"matchReportSideOutLabel",children:"Break Point"}),s.jsxs("strong",{children:[t.break_won||0,"/",t.break_attempts||0]}),s.jsx("span",{className:"matchReportSideOutPct",children:p(t.break_pct)}),s.jsx("span",{className:"matchReportSideOutHint",children:"точки при наш сервис"})]}),s.jsxs("div",{className:"matchReportSideOutCard",children:[s.jsx("span",{className:"matchReportSideOutLabel",children:"Точки"}),s.jsxs("strong",{children:[t.points_for||0,":",t.points_against||0]}),s.jsx("span",{className:"matchReportSideOutPct",children:S(o(t.points_for)-o(t.points_against))}),s.jsx("span",{className:"matchReportSideOutHint",children:"за нас : противник"})]})]})}function mt({rows:t}){return t!=null&&t.length?s.jsxs("div",{className:"matchReportRotation",children:[s.jsxs("div",{className:"matchReportSectionHead",children:[s.jsx("h3",{children:"Ротации"}),s.jsx("span",{className:"matchReportSectionHint",children:"разлика точки за/срещу"})]}),s.jsx("div",{className:"matchReportRotStrip",children:t.map(e=>{const l=o(e.point_diff),a=l>0?"is-good":l<0?"is-bad":"";return s.jsxs("div",{className:`matchReportRotCell ${a}`,children:[s.jsxs("span",{className:"matchReportRotLab",children:["R",e.rotation]}),s.jsx("strong",{children:S(l)}),s.jsxs("span",{className:"matchReportRotPts",children:[e.points_for||0,":",e.points_against||0]}),s.jsxs("span",{className:"matchReportRotSo",children:["SO ",p(e.side_out_pct)," · BP ",p(e.break_pct)]})]},e.rotation)})})]}):null}function Y(t,e){const l=F(e)||e||"·";return t?`#${t} ${l}`:l}function pt({rows:t,showSet:e=!0}){return t!=null&&t.length?s.jsxs("details",{className:"matchReportSubs",open:t.length<=12,children:[s.jsxs("summary",{children:["Смени ",s.jsxs("strong",{children:["(",t.length,")"]})]}),s.jsx("ol",{className:"matchReportSubsList",children:t.map(l=>s.jsxs("li",{children:[s.jsxs("span",{className:"matchReportSubsMeta",children:[e?`G${l.set_number} · `:"",l.our_score,":",l.opp_score,l.rotation?` · R${l.rotation}`:""]}),s.jsxs("span",{className:"matchReportSubsSwap",children:[s.jsx("span",{className:"matchReportSubsOut",children:Y(l.out_jersey,l.out_athlete_name)}),s.jsx("span",{className:"matchReportSubsArrow","aria-hidden":!0,children:"→"}),s.jsx("span",{className:"matchReportSubsIn",children:Y(l.in_jersey,l.in_athlete_name)})]})]},l.id||`${l.set_number}-${l.out_athlete_id}-${l.in_athlete_id}-${l.our_score}`))})]}):null}function _t({rows:t}){if(!(t!=null&&t.length))return s.jsx("p",{className:"coachMobileMuted",children:"Няма записи за този изглед."});const e=Q(t),l=(a,n)=>s.jsxs("tr",{children:[s.jsx("td",{children:c(a.jersey_number)}),s.jsx("td",{className:"matchLiveStatTableName",children:F(a.athlete_name)||a.athlete_name}),s.jsx("td",{children:J(a.position)}),s.jsx("td",{className:"matchReportColStrong",children:c(a.points)}),s.jsx("td",{children:c(A(a))}),s.jsx("td",{children:c(a.serve_err)}),s.jsx("td",{children:c(a.aces)}),s.jsx("td",{children:c(a.pass_total)}),s.jsx("td",{children:c(a.pass_err)}),s.jsx("td",{children:p(z(a))}),s.jsx("td",{children:p(H(a))}),s.jsx("td",{children:a.pass_avg!=null?a.pass_avg:"·"}),s.jsx("td",{children:c(a.attack_attempts)}),s.jsx("td",{children:c(a.attack_err)}),s.jsx("td",{children:c(a.kills)}),s.jsx("td",{children:p(a.attack_pct)}),s.jsx("td",{children:p(B(a))}),s.jsx("td",{children:c(I(a))}),s.jsx("td",{children:c(a.blocks)}),s.jsx("td",{children:c(a.block_err)}),s.jsx("td",{children:c(O(a))}),s.jsx("td",{children:c(a.dig_plus)}),s.jsx("td",{children:c(a.dig_zero)}),s.jsx("td",{children:c(a.dig_minus)}),s.jsx("td",{children:c(a.set_total)}),s.jsx("td",{children:c(a.set_hash)}),s.jsx("td",{children:c(a.set_plus)}),s.jsx("td",{children:c(a.set_minus)}),s.jsx("td",{children:a.set_avg!=null?a.set_avg:"·"}),s.jsx("td",{children:c(a.errors)})]},n);return s.jsx("div",{className:"matchReportTableWrap",children:s.jsxs("table",{className:"matchLiveStatTable matchReportTable matchReportBox",children:[s.jsxs("thead",{children:[s.jsxs("tr",{className:"matchReportGroupRow",children:[s.jsx("th",{colSpan:3}),s.jsx("th",{children:"Тч"}),s.jsx("th",{colSpan:3,children:"Сервис"}),s.jsx("th",{colSpan:5,children:"Посрещане"}),s.jsx("th",{colSpan:5,children:"Атака"}),s.jsx("th",{colSpan:3,children:"Блок"}),s.jsx("th",{colSpan:4,children:"Защита"}),s.jsx("th",{colSpan:5,children:"Вдигане"}),s.jsx("th",{children:"Гр"})]}),s.jsxs("tr",{children:[s.jsx("th",{children:"#"}),s.jsx("th",{children:"Име"}),s.jsx("th",{children:"Поз"}),s.jsx("th",{title:"Точки (атака + ас + блок)",children:"Tot"}),s.jsx("th",{title:"Общо сервирания",children:"Tot"}),s.jsx("th",{title:"Грешки сервис",children:"Err"}),s.jsx("th",{title:"Асове",children:"Ас"}),s.jsx("th",{title:"Общо посрещания",children:"Tot"}),s.jsx("th",{title:"Грешки посрещане",children:"Err"}),s.jsx("th",{title:"Позитивно (# + +)",children:"Pos%"}),s.jsx("th",{title:"Перфектно (#)",children:"Prf%"}),s.jsx("th",{title:"Средно посрещане",children:"Ср"}),s.jsx("th",{title:"Опити атака",children:"Tot"}),s.jsx("th",{title:"Грешки атака",children:"Err"}),s.jsx("th",{title:"Точки атака",children:"Pt"}),s.jsx("th",{title:"% точки / опити",children:"Pt%"}),s.jsx("th",{title:"Ефективност (точки − грешки) / опити",children:"Eff%"}),s.jsx("th",{title:"Общо блок (точки + touch + грешки)",children:"Tot"}),s.jsx("th",{title:"Блок точки",children:"Pt"}),s.jsx("th",{title:"Грешки блок",children:"Err"}),s.jsx("th",{title:"Общо защита",children:"Tot"}),s.jsx("th",{title:"Защита +",children:"+"}),s.jsx("th",{title:"Защита 0",children:"0"}),s.jsx("th",{title:"Защита −",children:"−"}),s.jsx("th",{title:"Общо вдигания",children:"Tot"}),s.jsx("th",{title:"Вдигане #",children:"#"}),s.jsx("th",{title:"Вдигане +",children:"+"}),s.jsx("th",{title:"Вдигане −",children:"−"}),s.jsx("th",{title:"Средно вдигане",children:"Ср"}),s.jsx("th",{title:"Общо грешки",children:"Tot"})]})]}),s.jsxs("tbody",{children:[t.map(a=>l(a,a.athlete_id)),s.jsxs("tr",{className:"matchReportTotalsRow",children:[s.jsx("td",{colSpan:3,children:s.jsx("strong",{children:"Общо отбор"})}),s.jsx("td",{className:"matchReportColStrong",children:c(e.points)}),s.jsx("td",{children:c(A(e))}),s.jsx("td",{children:c(e.serve_err)}),s.jsx("td",{children:c(e.aces)}),s.jsx("td",{children:c(e.pass_total)}),s.jsx("td",{children:c(e.pass_err)}),s.jsx("td",{children:p(z(e))}),s.jsx("td",{children:p(H(e))}),s.jsx("td",{children:e.pass_avg!=null?e.pass_avg:"·"}),s.jsx("td",{children:c(e.attack_attempts)}),s.jsx("td",{children:c(e.attack_err)}),s.jsx("td",{children:c(e.kills)}),s.jsx("td",{children:p(e.attack_pct)}),s.jsx("td",{children:p(B(e))}),s.jsx("td",{children:c(I(e))}),s.jsx("td",{children:c(e.blocks)}),s.jsx("td",{children:c(e.block_err)}),s.jsx("td",{children:c(O(e))}),s.jsx("td",{children:c(e.dig_plus)}),s.jsx("td",{children:c(e.dig_zero)}),s.jsx("td",{children:c(e.dig_minus)}),s.jsx("td",{children:c(e.set_total)}),s.jsx("td",{children:c(e.set_hash)}),s.jsx("td",{children:c(e.set_plus)}),s.jsx("td",{children:c(e.set_minus)}),s.jsx("td",{children:e.set_avg!=null?e.set_avg:"·"}),s.jsx("td",{children:c(e.errors)})]})]})]})})}function gt(){const{teamId:t,matchId:e}=st(),l=Number(t),a=Number(e),[n,y]=b.useState(null),[N,m]=b.useState(!0),[g,$]=b.useState(""),[r,_]=b.useState("all"),[x,C]=b.useState([]);b.useEffect(()=>{let i=!0;return(async()=>{var j;try{m(!0),$("");const E=await V.get(U.TEAM_MATCH_REPORT(l,a));if(!i)return;y(E.data);try{const tt=await V.get(U.TEAM_MATCH_CAMERA_REVIEW(l,a));i&&C(((j=tt.data)==null?void 0:j.events)||[])}catch{i&&C([])}}catch(E){if(!i)return;$(et(E,"Неуспешно зареждане на отчета."))}finally{i&&m(!1)}})(),()=>{i=!1}},[l,a]);const D=b.useMemo(()=>{var j;const i=(n==null?void 0:n.format)||"bo5";return((j=K.find(E=>E.code===i))==null?void 0:j.label)||"3 от 5"},[n==null?void 0:n.format]),u=b.useMemo(()=>{if(!n||r==="all")return null;const i=Number(String(r).replace("set:",""));return(n.by_set||[]).find(j=>Number(j.set_number)===i)||null},[n,r]),T=b.useMemo(()=>n?r==="all"?n.athletes||[]:(u==null?void 0:u.athletes)||[]:[],[n,r,u]),k=r==="all"?n==null?void 0:n.side_out:u==null?void 0:u.side_out,R=r==="all"?n==null?void 0:n.by_rotation:u==null?void 0:u.by_rotation,P=r==="all"?n==null?void 0:n.substitutions:u==null?void 0:u.substitutions,X=r==="all"?"Целият мач":`Гейм ${(u==null?void 0:u.set_number)||""}`,M=b.useMemo(()=>{var i,j;return n?r==="all"?n:{...n,athletes:(u==null?void 0:u.athletes)||[],opp_errors:(i=u==null?void 0:u.opp_errors)!=null?i:0,opp_points:(j=u==null?void 0:u.opp_points)!=null?j:0}:null},[n,r,u]),G=b.useMemo(()=>M?it(M,{sideOut:k,byRotation:R}):[],[M,k,R]);if(N)return s.jsx("p",{className:"coachMobileMuted",children:"Зареждане на отчет..."});if(g)return s.jsx(nt,{title:"Грешка",description:g});if(!n)return null;const Z=n.match_won_by==="us"?"Победа":n.match_won_by==="opp"?"Загуба":q[n.status]||n.status,w=n.team_name||"Наш отбор";return s.jsxs("section",{className:"matchReportPage",children:[s.jsxs("div",{className:"matchReportTop",children:[s.jsx(L,{to:`/coach/teams/${l}/matches`,className:"matchLiveBack",children:"← Мачове"}),s.jsxs("div",{className:"matchReportMeta",children:[s.jsx("p",{className:"matchReportBrand",children:"Volley Platform · Tabellino"}),s.jsxs("h2",{children:[w," ",s.jsx("span",{className:"matchReportVs",children:"vs"})," ",n.opponent_name||"противник"]}),s.jsxs("p",{className:"matchReportScoreLine",children:[s.jsxs("strong",{children:[n.sets_won_us,":",n.sets_won_opp]})," ","· ",Z," · ",D," · ",n.system,n.match_date?` · ${n.match_date}`:"",n.venue?` · ${n.venue}`:""]})]}),s.jsxs("div",{className:"matchReportTopActions",children:[s.jsx("button",{type:"button",className:"matchReportLinkBtn matchReportLinkBtn--pdf",onClick:()=>rt({report:M||n,athletes:T,sideOut:k,byRotation:R,scopeLabel:X}),children:"PDF"}),s.jsx(L,{to:`/coach/teams/${l}/matches/${a}`,className:"matchReportLinkBtn",children:"Настройки"}),s.jsx(L,{to:`/coach/teams/${l}/matches/${a}/video`,className:"matchReportLinkBtn",children:"Видео"}),n.status!=="finished"?s.jsx(L,{to:`/coach/teams/${l}/matches/${a}/live`,className:"matchReportLinkBtn matchReportLinkBtn--live",children:"Live"}):null]})]}),(n.sets||[]).length>0?s.jsx("div",{className:"matchLiveSetStrip matchReportSetStrip","aria-label":"Резултат по геймове",children:(n.sets||[]).map(i=>s.jsxs("span",{className:i.status==="finished"?"is-done":"is-live",children:["G",i.set_number," ",i.our_score,":",i.opp_score]},i.set_number))}):null,G.length?s.jsx("div",{className:"matchReportChips","aria-label":"Бързи изводи",children:G.map(i=>s.jsxs("div",{className:`matchReportChip matchReportChip--${i.tone||"neutral"}`,children:[s.jsx("span",{className:"matchReportChipLabel",children:i.label}),s.jsx("strong",{children:i.value}),i.sub?s.jsx("span",{className:"matchReportChipSub",children:i.sub}):null]},i.id))}):null,(n.insights||[]).length?s.jsxs("details",{className:"matchReportInsights",children:[s.jsxs("summary",{children:["Изводи ",s.jsxs("span",{className:"matchReportEventCount",children:["· ",n.event_count||0," записа"]})]}),s.jsx("ul",{children:(n.insights||[]).map(i=>s.jsx("li",{children:i},i))})]}):null,s.jsxs("div",{className:"matchReportTabs",role:"tablist","aria-label":"Филтър по гейм",children:[s.jsx("button",{type:"button",role:"tab",className:r==="all"?"is-active":"","aria-selected":r==="all",onClick:()=>_("all"),children:"Целият мач"}),(n.by_set||[]).map(i=>s.jsxs("button",{type:"button",role:"tab",className:r===`set:${i.set_number}`?"is-active":"","aria-selected":r===`set:${i.set_number}`,onClick:()=>_(`set:${i.set_number}`),children:["Гейм ",i.set_number]},i.set_number))]}),s.jsx(ut,{sideOut:k}),s.jsx(mt,{rows:R}),s.jsxs("div",{className:"matchReportSectionHead",children:[s.jsx("h3",{className:"matchReportPlayersTitle",children:"По състезател"}),s.jsxs("span",{className:"matchReportSectionHint",children:["Блок Tot = Pt + touch + Err · Защита +/0/− · Pos% = # + + · Eff% = (Pt − Err) / Tot",r==="all"&&n.opp_errors?` · Гр. противник: ${n.opp_errors}`:u!=null&&u.opp_errors?` · Гр. противник: ${u.opp_errors}`:""]})]}),s.jsx(_t,{rows:T}),s.jsx(pt,{rows:P||[],showSet:r==="all"}),x.length?s.jsxs("div",{className:"matchReportSectionHead",children:[s.jsx("h3",{className:"matchReportPlayersTitle",children:"Действия с видео"}),s.jsx("span",{className:"matchReportSectionHint",children:"Всяко действие отваря записа няколко секунди преди момента."})]}):null,x.length?s.jsx("ul",{className:"matchCameraReviewList",children:x.map(i=>s.jsx("li",{children:s.jsxs(L,{to:`/coach/teams/${l}/matches/${a}/video?session=${i.camera_session_id||""}&t=${i.video_offset_sec||0}`,children:[at(i.video_offset_sec)," · R",i.rotation," · ",lt[i.action]||i.action," ·"," ",i.our_score,":",i.opp_score]})},i.id))}):null]})}export{gt as default};
