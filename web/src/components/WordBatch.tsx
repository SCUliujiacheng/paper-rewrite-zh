import { useRef, useState } from 'react';
import type { Copy } from '../i18n';
import type { WordQueue } from '../useWordQueue';

interface Props {
  t:Copy;
  queue:WordQueue;
  start:()=>void;
  review:(list:'ready'|'retained')=>void;
  disabled:boolean;
}
const pageSize=12;

export function WordBatch({t,queue,start,review,disabled}:Props) {
  const {available,pending,ready,selected,progress,running}=queue;
  const picker=useRef<HTMLDetailsElement>(null);
  const [page,setPage]=useState(0);
  const pages=Math.ceil(available.length/pageSize);
  const current=Math.max(0,Math.min(page,pages-1));
  const shown=available.slice(current*pageSize,(current+1)*pageSize);
  const resume=progress.batch && (progress.phase==='paused' || progress.phase==='failed') && pending.length>0;
  const messages={
    running:t.wordGenerating,paused:t.wordPaused,failed:t.wordFailed,stopped:t.wordStopped,
    complete:t.wordDone,idle:'',
  };
  function toggle(id:number) {
    if (selected.has(id)) queue.pick([...selected].filter(value=>value!==id));
    else queue.pick([...selected,id]);
  }
  return <section className="word-batch" aria-label={t.wordBatch}>
    <details ref={picker}>
      <summary><span>{t.wordBatch}</span><small>{t.wordSelectable} {available.length}</small></summary>
      <p className="word-note">{t.wordBatchHint}</p>
      <div className="word-actions">
        <button disabled={running || !available.length} onClick={()=>queue.pick(available.map(b=>b.id))}>{t.wordAll}</button>
        <button disabled={running || !pending.length} onClick={()=>queue.pick([])}>{t.wordNone}</button>
        {pages>1 && <>
          <button disabled={!current} onClick={()=>setPage(current-1)}>{t.wordPageBack}</button>
          <span>{current+1} / {pages}</span>
          <button disabled={current+1>=pages} onClick={()=>setPage(current+1)}>{t.wordPageNext}</button>
        </>}
      </div>
      <div className="word-pick-list">
        {shown.map(b=><label key={b.id}>
          <input type="checkbox" aria-label={t.wordPick+' '+b.id} checked={selected.has(b.id)}
            disabled={running} onChange={()=>toggle(b.id)}/>
          <strong>#{b.id}</strong><span>{b.text}</span>
        </label>)}
      </div>
    </details>
    <div className="word-actions">
      {!running && <button disabled={disabled || !pending.length}
        onClick={()=>{if(picker.current) picker.current.open=false;start();}}>
        {resume ? t.wordResume : t.wordBegin}
      </button>}
      {running && progress.batch && <button onClick={queue.pause}>{t.wordPause}</button>}
      {(running || resume) && <button onClick={queue.stop}>{progress.batch ? t.wordStop : t.cancel}</button>}
      {pending.length>0 && <span>{t.wordQueued} {pending.length}</span>}
      {ready.length>0 && <button className="word-review-next" onClick={()=>review('ready')}>{t.wordNextReview} · {ready.length}</button>}
      {queue.retained.length>0 && <button onClick={()=>review('retained')}>{t.wordRetained} · {queue.retained.length}</button>}
    </div>
    {progress.phase!=='idle' && (progress.batch || progress.phase!=='complete') &&
      <div className="word-progress" role={progress.phase==='failed' ? 'alert' : 'status'}>
        <strong>{messages[progress.phase]}</strong>
        {progress.batch && <span>{progress.done} / {progress.total}</span>}
        {(running || progress.phase==='failed') && progress.current && <span>{t.paragraph} {progress.current}</span>}
        {progress.batch && <progress max={progress.total} value={progress.done}/>}
      </div>}
    {ready.length>0 && <p className="word-note">{t.wordNotApplied}</p>}
  </section>;
}
