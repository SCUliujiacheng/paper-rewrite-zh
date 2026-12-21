import { useMemo, useState } from 'react';
import type { Copy } from '../i18n';
import type { Audit } from '../types';
import { badText, type Block, type WordQueue } from '../useWordQueue';
import '../styles/word-navigation.css';

type Filter = 'all'|'todo'|'risk'|'unchecked'|'review'|'edited'|'queued'|'retained'|'locked';
type Field = 'source'|'edit'|'proposal'|'locked';
interface Hit { field:Field; text:string; at:number; length:number }
interface Props {
  t:Copy;
  blocks:Block[];
  index:number;
  queue:WordQueue;
  edits:Map<number,string>;
  checks:Map<number,Audit|null>;
  rejected:Map<number,Audit>;
  checkAll:()=>void;
  disabled:boolean;
  choose:(index:number)=>void;
}

const pageSize=5;
const categories:Filter[]=['all','todo','risk','unchecked','review','edited','queued','retained','locked'];

function excerpt({text,at,length}:Hit) {
  const start=Math.max(0,at-28), end=Math.min(text.length,at+length+48);
  return <>{start>0 && '…'}{text.slice(start,at)}
    {length>0 && <mark>{text.slice(at,at+length)}</mark>}
    {text.slice(at+length,end)}{end<text.length && '…'}</>;
}

function revealText(target:HTMLTextAreaElement,hit:Hit) {
  const start=hit.at;
  if (hit.length) target.setSelectionRange(start,start+hit.length);
  // Setting a selection does not scroll a textarea in Chromium. Measure the
  // same wrapped prefix at the actual content width without touching its value.
  if (!start || target.scrollHeight<=target.clientHeight) { target.scrollTop=0; return; }
  const probe=target.cloneNode(false) as HTMLTextAreaElement;
  probe.removeAttribute('id');
  probe.setAttribute('aria-hidden','true');
  probe.tabIndex=-1;
  const style=getComputedStyle(target);
  const width=target.clientWidth+parseFloat(style.borderLeftWidth)+parseFloat(style.borderRightWidth);
  Object.assign(probe.style,{position:'absolute',visibility:'hidden',width:width+'px',
    height:'0',minHeight:'0',overflow:'hidden'});
  probe.value=target.value.slice(0,start+1);
  target.after(probe);
  const line=probe.scrollHeight;
  probe.remove();
  target.scrollTop=line-target.clientHeight/2;
}

// Keep search and review state separate from the original document, queue and export selection.
export function WordNavigator({t,blocks,index,queue,edits,checks,rejected,checkAll,disabled,choose}:Props) {
  const [input,setInput]=useState('');
  const [filter,setFilter]=useState<Filter>('all');
  const [page,setPage]=useState(0);
  const query=input.trim();
  const active=!!query || filter!=='all';
  const {pending,results}=queue;
  const labels:Record<Filter,string>={
    all:t.wordEverything,todo:t.wordOutstanding,risk:t.wordRisk,unchecked:t.wordUnchecked,review:t.wordReview,
    edited:t.edited,queued:t.wordQueued,retained:t.retained,locked:t.locked,
  };
  const fields:Record<Field,string>={source:t.source,edit:t.wordInput,proposal:t.wordSuggested,locked:t.locked};
  const {counts,rows}=useMemo(()=>{
    const counts:Record<Filter,number>={all:0,todo:0,risk:0,unchecked:0,review:0,edited:0,queued:0,retained:0,locked:0};
    const queued=new Set(pending.map(b=>b.id));
    const rows=blocks.map((block,i)=>{
      const {id}=block;
      const proposal=results.get(id);
      const retained=!!proposal && !proposal.text;
      const edit=edits.get(id);
      const invalid=edit!==undefined && badText(edit);
      const risk=invalid || !!checks.get(id) || rejected.has(id) || (retained &&
        (proposal.report?.status==='failed' || !!proposal.report?.segments.some(s=>
          s.audit.blocked || s.audit.issues.length>0 || s.attempts.some(a=>a.audit?.blocked || a.audit?.issues.length))));
      const unchecked=edit!==undefined && !checks.has(id);
      const status:Record<Filter,boolean>={
        all:true,todo:risk || unchecked || !!proposal || queued.has(id),risk,unchecked,
        edited:edit!==undefined,review:!!proposal?.text,retained,queued:queued.has(id),locked:!!block.reason,
      };
      for (const key of categories) if (status[key]) counts[key]++;
      return {block,i,status,edit,proposal:proposal?.text};
    });
    return {counts,rows};
  },[blocks,pending,results,edits,checks,rejected]);

  const matches=useMemo(()=>{
    if (!active) return [];
    const number=/^#(\d+)$/.exec(query);
    // Literal only. Search each field separately so matches cannot cross paragraph boundaries.
    const pattern=query && !number ? new RegExp(query.replace(/[.*+?^$|[\]{}()\\]/g,'\\$&'),'iu') : null;
    return rows.flatMap(row=>{
      const {block,status,edit,proposal}=row;
      if (!status[filter] || (number && Number(number[1])!==block.id)) return [];
      const fields={source:block.text,edit,proposal,locked:block.text};
      const order:Field[]=block.reason ? ['locked']
        : filter==='review' || (filter==='risk' && rejected.has(block.id)) ? ['proposal','source','edit']
        : filter==='edited' || filter==='unchecked' || filter==='risk' ? ['edit','source','proposal']
        : ['source','edit','proposal'];
      for (const field of order) {
        const text=fields[field];
        if (text===undefined) continue;
        const m=pattern?.exec(text);
        if (!pattern || m) return [{...row,hit:{field,text,at:m?.index??0,length:m?.[0].length??0}}];
      }
      return [];
    });
  },[active,filter,query,rows,rejected]);
  const pages=Math.ceil(matches.length/pageSize);
  const current=Math.min(page,Math.max(0,pages-1));
  function jump(position:number) {
    const {i,hit}=matches[position];
    setPage(Math.floor(position/pageSize));
    choose(i);
    window.requestAnimationFrame(()=>{
      const target=document.getElementById('word-'+hit.field);
      target?.focus({preventScroll:true});
      if (target instanceof HTMLTextAreaElement) revealText(target,hit);
      target?.scrollIntoView?.({block:'center'});
    });
  }
  return <div className="word-navigator">
    <div className="word-search">
      <input type="search" id="word-find" autoComplete="off" spellCheck={false} aria-label={t.wordFind} maxLength={500}
        value={input} placeholder={t.wordQuery} onChange={e=>{setInput(e.target.value);setPage(0);}}
        onKeyDown={e=>{
          if (e.key!=='Enter' || e.nativeEvent.isComposing || !matches.length) return;
          e.preventDefault();
          const previous=matches.findIndex(m=>m.i===index);
          jump(previous===-1 ? (e.shiftKey ? matches.length-1 : 0)
            : (previous+(e.shiftKey ? -1 : 1)+matches.length)%matches.length);
        }}/>
      <button disabled={!edits.size || disabled} onClick={checkAll}>{t.wordCheckAll}</button>
    </div>
    <div className="word-filters">
      {categories.map(key=><button key={key} aria-pressed={filter===key}
        className={key==='risk' && counts.risk?'flagged':''}
        onClick={()=>{setFilter(key);setPage(0);}}>{labels[key]} <b>{counts[key]}</b></button>)}
    </div>
    {edits.size>0 && <p className="word-check-status" role="status">
      {t.wordChecked} {checks.size} / {edits.size} · {t.wordFlagged} {[...checks.values()].filter(Boolean).length}
      <span>{t.wordCheckedHint}</span>
    </p>}
    {active && <div className="word-results">
      <div className="word-hit-nav">
        <strong role="status">{t.wordMatches} {matches.length}</strong>
        {pages>1 && <>
          <button disabled={!current} onClick={()=>setPage(current-1)}>{t.wordEarlierHits}</button>
          <span>{current+1} / {pages}</span>
          <button disabled={current+1===pages} onClick={()=>setPage(current+1)}>{t.wordLaterHits}</button>
        </>}
        <button onClick={()=>{setFilter('all');setInput('');setPage(0);}}>{t.wordReset}</button>
      </div>
      {!matches.length && <p className="word-note">{t.wordNoMatches}</p>}
      {matches.slice(current*pageSize,(current+1)*pageSize).map(({block,i,status,hit},n)=>
        <button className="word-hit" key={block.id} aria-current={i===index?'location':undefined}
          aria-label={t.wordLocate+' '+block.id+' · '+fields[hit.field]+' · '+hit.text.slice(Math.max(hit.at-12,0),hit.at+36)}
          onClick={()=>jump(current*pageSize+n)}>
          <b>#{block.id}</b><span>{excerpt(hit)}</span>
          <small>{[fields[hit.field],...categories.slice(2).filter(k=>status[k]).map(k=>labels[k])]
            .filter((v,i,all)=>all.indexOf(v)===i).join(' · ')}</small>
        </button>)}
      <p className="word-note">{filter==='todo' && t.wordOutstandingNote+' '}{t.wordSearchNote}</p>
    </div>}
  </div>;
}
