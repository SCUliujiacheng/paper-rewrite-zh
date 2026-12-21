import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';

const info = {
  sha256: 'a'.repeat(64),
  blocks: [
    { id:1, text:'Title', reason:'format' },
    { id:2, text:'Trial 5% [1].', reason:'' },
    { id:3, text:'Cell data', reason:'table' },
    { id:4, text:'More data.', reason:'' },
  ],
};
const click = (name:string) => userEvent.click(screen.getByRole('button', { name }));
const set = (label:string,value:string) => fireEvent.change(screen.getByLabelText(label),{target:{value}});
const file = (label:string, name='study.docx', text='body') =>
  fireEvent.change(screen.getByLabelText(label),{target:{files:[new File([text],name)]}});
let failExport: boolean;
let requests: {path:string, data:any}[];
let downloads: Blob[];
beforeEach(()=>{
  Object.defineProperty(navigator, 'locks', { configurable:true, value:{
    request:async (_:string, fn:()=>unknown) => fn(),
  }});
  failExport=false; requests=[]; downloads=[];
  vi.spyOn(window,'confirm').mockReturnValue(true);
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: (b:Blob) => { downloads.push(b);return 'blob:work'; },revokeObjectURL:()=>{},
  }));
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(()=>{});
  vi.stubGlobal('fetch',vi.fn(async (path:string, init?:RequestInit) => {
    const data=JSON.parse(String(init?.body??'null'));
    if(path==='/api/health')return Response.json({model_ready:true});
    requests.push({path,data});
    if(path==='/api/docx/inspect')return Response.json(info);
    if(path==='/api/docx/revise')return failExport ? Response.json({detail:'word_mismatch'},{status:422})
      : Response.json({content:btoa('PKcopy'),findings:[]});
    if(path==='/api/rewrite')return rewrite(data.text);
    if(path==='/api/check')return Response.json({blocked:false,issues:[],requires_review:true});
    return Response.json({detail:'unknown'},{status:404});
  }));
});

afterEach(()=>{
  localStorage.clear();
  Reflect.deleteProperty(navigator,'locks');
});

function rewrite(source:string) {
  return Response.json({source,output:source===info.blocks[1].text?'Trial reached 5% [1].':'Further data.',
    status:'completed',elapsed_seconds:1,model:'synthetic',segments:[],warnings:[],requires_review:true});
}
const generations=()=>requests.filter(r=>r.path==='/api/rewrite').map(r=>r.data.text);
async function selectAll() {
  await userEvent.click(screen.getByText('批量改写'));
  await click('全选可用段落');
}

async function open(){
  render(<App />);
  set('原文','普通模式的稿件');
  await click('Word 原格式');
  file('打开原格式 Word 文件');
  expect(await screen.findByLabelText('修订文字')).toHaveValue(info.blocks[1].text);
}

it('locks tables, keeps text on mode changes and exports just the edited paragraphs',async()=>{
  await open();set('修订文字','修改正文');
  set('选择段落','3');
  expect(screen.getByText('Cell data')).toBeInTheDocument();
  expect(screen.queryByLabelText('修订文字')).not.toBeInTheDocument();
  set('选择段落','4');set('修订文字','另一段');
  await click('模型改写');
  expect(screen.getByLabelText('原文')).toHaveValue('普通模式的稿件');
  await click('Word 原格式');await click('导出原格式副本');
  await waitFor(()=>expect(downloads).toHaveLength(1));
  expect(requests.at(-1)?.data).toMatchObject({sha256:info.sha256,content:btoa('body'),
    edits:[{id:2,text:'修改正文'},{id:4,text:'另一段'}]});
});

it('sends a single selected paragraph for generation and waits for acceptance',async()=>{
  await open(); await click('生成本段建议');
  await screen.findByRole('button',{name:'采用建议'});
  expect(requests.at(-1)?.data.text).toBe(info.blocks[1].text);
  expect(screen.getByLabelText('修订文字')).toHaveValue(info.blocks[1].text);
  await click('采用建议');
  await waitFor(()=>expect(screen.getByLabelText('修订文字')).toHaveValue('Trial reached 5% [1].'));
  expect(downloads).toHaveLength(0);
});

it('queues only eligible paragraphs, reviews each and exports only accepted work',async()=>{
  await open();await selectAll();
  expect(screen.getAllByRole('checkbox',{name:/选择段落 /})).toHaveLength(2);
  await click('逐段生成');
  await screen.findByText('批次已处理');
  expect(generations()).toEqual(['Trial 5% [1].','More data.']);
  expect(screen.getByRole('button',{name:'导出原格式副本'})).toBeDisabled();
  await click('采用并查看下一条');
  await waitFor(()=>expect(screen.getByLabelText('选择段落')).toHaveValue('4'));
  expect(screen.getByLabelText('修订文字')).toHaveValue('More data.');
  await click('舍弃建议');
  await click('导出原格式副本');
  expect(requests.at(-1)?.data.edits).toEqual([{id:2,text:'Trial reached 5% [1].'}]);
});

it('does not override manual work even when a suggestion arrived before typing',async()=>{
  await open();set('修订文字','Manual');
  await selectAll();await click('逐段生成');
  await screen.findByText('批次已处理');
  expect(generations()).toEqual(['More data.']);
  set('选择段落','4');set('修订文字','Second manual edit');
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await click('采用建议');
  expect(screen.getByLabelText('修订文字')).toHaveValue('Second manual edit');
  await click('导出原格式副本');
  expect(requests.at(-1)?.data.edits).toEqual([{id:2,text:'Manual'},{id:4,text:'Second manual edit'}]);
});

it('runs one request at a time, pauses immediately and ignores a late answer after cancel',async()=>{
  await open();await selectAll();
  let finish:(value:Response)=>void=()=>{};
  const waiting = new Promise<Response>(resolve=>{finish=resolve;});
  vi.mocked(fetch).mockReturnValueOnce(waiting);
  await click('逐段生成');
  const first = vi.mocked(fetch).mock.calls.at(-1)![1]?.signal;
  expect(first?.aborted).toBe(false);
  expect(generations()).toEqual([]);
  await click('暂停');
  expect(first?.aborted).toBe(true);
  vi.mocked(fetch).mockResolvedValueOnce(rewrite(info.blocks[1].text)).mockReturnValueOnce(waiting);
  await click('继续生成');
  await screen.findByRole('button',{name:'采用建议'});
  await click('取消批次');
  finish(rewrite(info.blocks[3].text));
  set('选择段落','4');
  expect(screen.queryByRole('button',{name:'采用建议'})).not.toBeInTheDocument();
  set('选择段落','2');
  expect(screen.getByRole('button',{name:'采用建议'})).toBeInTheDocument();
});

it('saves pending suggestions and unfinished work after a failure, and rechecks restored text',async()=>{
  await open();await selectAll();
  vi.mocked(fetch).mockResolvedValueOnce(rewrite(info.blocks[1].text)).mockRejectedValueOnce(new Error('offline'));
  await click('逐段生成');
  await screen.findByText(/生成中断/);
  await click('保存段落草稿');
  const data=JSON.parse(await downloads[0].text());
  expect(data.edits).toEqual([]);
  expect(data.queued).toEqual([4]);
  expect(data.proposals).toEqual([{id:2,text:'Trial reached 5% [1].'}]);
  await click('关闭文档');
  file('打开原格式 Word 文件');await screen.findByLabelText('修订文字');
  file('打开段落草稿文件','work.json',JSON.stringify(data));
  await screen.findByRole('button',{name:'继续生成'});
  expect(generations()).toEqual([]);
  await click('继续生成');await screen.findByText('批次已处理');
  expect(generations()).toEqual(['More data.']);
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({blocked:true,requires_review:true,
    issues:[{code:'numbers',severity:'error',before:'5%',after:'7%'}]}));
  await click('采用建议');
  await screen.findByText('数字或单位发生变化');
  expect(screen.getByLabelText('修订文字')).toHaveValue(info.blocks[1].text);
  expect(screen.getByRole('button',{name:'导出原格式副本'})).toBeDisabled();
});

it('stops computation on tab change and discards stale answers when replacing files',async()=>{
  await open();await selectAll();
  vi.mocked(fetch).mockReturnValueOnce(new Promise(()=>{}));
  await click('逐段生成');
  const first = vi.mocked(fetch).mock.calls.at(-1)![1]?.signal;
  await click('双稿核对');
  expect(first?.aborted).toBe(true);
  await click('Word 原格式');
  expect(screen.getByRole('button',{name:'继续生成'})).toBeInTheDocument();
  file('打开原格式 Word 文件','second.docx');
  await screen.findByText('second.docx');
  expect(screen.queryByRole('button',{name:'继续生成'})).not.toBeInTheDocument();
});

it('shows retained originals separately and makes risky results unavailable',async()=>{
  await open();await selectAll();
  const report=await rewrite(info.blocks[1].text).json();
  report.status='unchanged';report.output=report.source;
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(report));
  await click('逐段生成');await screen.findByText('批次已处理');
  expect(screen.getByRole('button',{name:'查看保留原文 · 1'})).toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'采用建议'})).not.toBeInTheDocument();
  await click('查看待核对建议 · 1');
  expect(screen.getByLabelText('选择段落')).toHaveValue('4');
  await click('查看保留原文 · 1');
  expect(screen.getByLabelText('选择段落')).toHaveValue('2');
});

it('keeps manual typing during a slow acceptance check, even if that check finally passes',async()=>{
  await open();await click('生成本段建议');
  await screen.findByRole('button',{name:'采用建议'});
  let resolve:(v:Response)=>void=()=>{};
  vi.mocked(fetch).mockReturnValueOnce(new Promise(r=>{resolve=r;}));
  set('保留原样的术语（每行一个）','Trial');
  await click('采用建议');
  const init=vi.mocked(fetch).mock.calls.at(-1)![1];
  expect(JSON.parse(init?.body as string).protected_terms).toEqual(['Trial']);
  set('修订文字','Manual version');
  expect(init?.signal?.aborted).toBe(true);
  resolve(Response.json({requires_review:true,blocked:false,issues:[]}));
  await click('导出原格式副本');
  expect(requests.at(-1)?.data.edits).toEqual([{id:2,text:'Manual version'}]);
});

it('continues reading legacy drafts and rejects saved jobs for locked or duplicate IDs',async()=>{
  await open();
  const data={format:'paper-rewrite/paragraphs-v1',sha256:info.sha256,language:'zh',terms:'',
    edits:[{id:2,text:'Earlier edit'}]};
  file('打开段落草稿文件','v1.json',JSON.stringify(data));
  await waitFor(()=>expect(screen.getByLabelText('修订文字')).toHaveValue('Earlier edit'));
  for (const queued of [[3],[4,4],[2]]) {
    file('打开段落草稿文件','v2.json',JSON.stringify({...data,format:'paper-rewrite/paragraphs-v2',queued,proposals:[]}));
    expect(await screen.findByRole('alert')).toHaveTextContent('草稿');
    expect(screen.getByLabelText('修订文字')).toHaveValue('Earlier edit');
  }
  expect(generations()).toEqual([]);
});

it('retains work after export errors and rejects a draft from another file',async()=>{
  await open();set('修订文字','本地修改');
  failExport=true;await click('导出原格式副本');
  expect(await screen.findByRole('alert')).toHaveTextContent('原文件');
  expect(screen.getByLabelText('修订文字')).toHaveValue('本地修改');
  expect(downloads).toHaveLength(0);
  await click('保存段落草稿');
  const data=JSON.parse(await downloads[0].text());
  expect(data.sha256).toEqual(info.sha256);
  expect(data.edits).toEqual([{id:2,text:'本地修改'}]);
  expect(data.content).toBeUndefined();
  file('打开段落草稿文件','draft.json',JSON.stringify({...data,sha256:'b'.repeat(64)}));
  expect(await screen.findByRole('alert')).toHaveTextContent('草稿');
  expect(screen.getByLabelText('修订文字')).toHaveValue('本地修改');
  expect(sessionStorage.length).toBe(0);
});

it('explains protected documents and keeps the open document unchanged',async()=>{
  await open();
  set('修订文字','保留');
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({detail:'word_protected'},{status:422}));
  file('打开原格式 Word 文件','read-only.docx');
  expect(await screen.findByRole('alert')).toHaveTextContent('编辑保护');
  expect(screen.getByLabelText('修订文字')).toHaveValue('保留');
});

it('restores terms and language together with paragraph edits on the same document',async()=>{
  await open();
  set('文本语言','en');
  set('保留原样的术语（每行一个）','Trial'+'\n'+'β');
  set('修订文字','Trial rose to 5% [1].');
  await click('保存段落草稿');
  const saved=await downloads[0].text();
  await click('关闭文档');
  file('打开原格式 Word 文件');
  await screen.findByLabelText('修订文字');
  set('文本语言','zh');
  file('打开段落草稿文件','draft.json',saved);
  await waitFor(()=>expect(screen.getByLabelText('修订文字')).toHaveValue('Trial rose to 5% [1].'));
  expect(screen.getByLabelText('文本语言')).toHaveValue('en');
  await click('导出原格式副本');
  expect(requests.at(-1)?.data.protected_terms).toEqual(['Trial','β']);
});

it('requires an explicit second action when a review finds changes',async()=>{
  await open();set('修订文字','Trial 7% [1].');
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({content:btoa('PKcopy'),findings:[
    {id:2,audit:{blocked:true,requires_review:true,issues:[{code:'numbers',severity:'error',before:'5%',after:'7%'}]}}
  ]}));
  await click('导出原格式副本');
  expect(await screen.findByText('数字或单位发生变化')).toBeInTheDocument();
  expect(downloads).toHaveLength(0);
  set('修订文字','fine [1]');
  expect(screen.queryByRole('button',{name:'确认导出副本'})).not.toBeInTheDocument();
});

const recoveryKey='paper-rewrite.word.v1.'+info.sha256;
const saved=()=>JSON.parse(localStorage.getItem(recoveryKey) ?? 'null');
async function reopen(){
  await click('关闭文档');
  file('打开原格式 Word 文件','renamed.docx');
  await screen.findByLabelText('修订文字');
}

it('does not store by default and only recovers matching work by choice, leaving requests paused',async()=>{
  await open();
  set('文本语言','en'); set('保留原样的术语（每行一个）','Trial');
  await selectAll();
  vi.mocked(fetch).mockResolvedValueOnce(rewrite(info.blocks[1].text)).mockRejectedValueOnce(new Error('offline'));
  await click('逐段生成');
  await screen.findByText(/生成中断/);
  expect(localStorage.length).toBe(0);
  await click('开启本机自动保存');
  await waitFor(()=>expect(saved()?.queued).toEqual([4]));
  expect(saved().proposals).toEqual([{id:2,text:'Trial reached 5% [1].'}]);
  for(const excluded of ['name','content','blocks','consent','report','audit'])expect(saved()).not.toHaveProperty(excluded);
  await reopen();
  expect(screen.queryByRole('button',{name:'采用建议'})).toBeNull();
  await click('恢复并续存');
  expect(screen.getByRole('button',{name:'继续生成'})).toBeInTheDocument();
  expect(screen.getByLabelText('保留原样的术语（每行一个）')).toHaveValue('Trial');
  expect(screen.getByLabelText('文本语言')).toHaveValue('en');
  expect(generations()).toHaveLength(0);
  expect(downloads).toHaveLength(0);
  await click('采用建议');
  await waitFor(()=>expect(saved()?.edits[0]?.text).toEqual('Trial reached 5% [1].'));
  expect(requests.at(-1)?.path).toBe('/api/check');
  expect(saved().proposals).toHaveLength(0);
});

it('recovers an incomplete paragraph in place, blocks export, and supports explicit removal',async()=>{
  await open();
  set('修订文字','Manual');
  await click('开启本机自动保存');
  set('选择段落','4');
  set('修订文字','Not finished\nyet');
  await waitFor(()=>expect(saved()?.edits).toHaveLength(2));
  await reopen();
  await click('恢复并续存');
  expect(screen.getByLabelText('选择段落')).toHaveValue('4');
  expect(screen.getByLabelText('修订文字')).toHaveValue('Not finished\nyet');
  expect(screen.getByRole('button',{name:'导出原格式副本'})).toBeDisabled();
  set('修订文字','Finished');
  await waitFor(()=>expect(saved()?.edits[1].text).toBe('Finished'));
  await click('删除本机草稿');
  await waitFor(()=>expect(saved()).toBeNull());
  expect(screen.getByLabelText('修订文字')).toHaveValue('Finished');
  await click('导出原格式副本');
  expect(requests.at(-1)?.data.edits).toEqual([{id:2,text:'Manual'},{id:4,text:'Finished'}]);
  expect(localStorage.length).toBe(0);
});

it('stops autosaving when another tab updates or clears the draft without a storage event',async()=>{
  await open();set('修订文字','First');
  await click('开启本机自动保存');
  await waitFor(()=>expect(saved()?.edits[0].text).toBe('First'));
  const other={...saved(),edits:[{id:2,text:'Other tab'}]};
  localStorage.setItem(recoveryKey, JSON.stringify(other));
  set('修订文字','Unsent local change');
  await screen.findByText(/其他标签页/);
  expect(saved()).toEqual(other);
  expect(screen.getByLabelText('修订文字')).toHaveValue('Unsent local change');
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await click('恢复并续存');
  expect(screen.getByLabelText('修订文字')).toHaveValue('Unsent local change');
  await click('恢复并续存');
  expect(screen.getByLabelText('修订文字')).toHaveValue('Other tab');
  localStorage.removeItem(recoveryKey);
  set('修订文字','Still open');
  await screen.findByText(/其他标签页/);
  expect(saved()).toBeNull();
});

it('does not pretend a stale copy was saved after quota failure or restore an invalid draft',async()=>{
  await open();set('修订文字','Saved');
  await click('开启本机自动保存');
  await waitFor(()=>expect(saved()?.edits[0].text).toBe('Saved'));
  const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('quota');});
  set('修订文字','Not saved');
  await screen.findByText(/自动保存失败/);
  expect(screen.getByLabelText('修订文字')).toHaveValue('Not saved');
  expect(saved().edits[0].text).toBe('Saved');
  spy.mockRestore();
  await click('保存段落草稿');
  expect(JSON.parse(await downloads[0].text()).edits[0].text).toBe('Not saved');
  localStorage.setItem(recoveryKey,JSON.stringify({...saved(),sha256:'c'.repeat(64)}));
  await reopen();
  await screen.findByText(/本机草稿损坏/);
  expect(screen.queryByRole('button',{name:'恢复并续存'})).toBeNull();
  await click('删除本机草稿');
  await waitFor(()=>expect(localStorage.length).toBe(0));
});

it('will not accidentally persist the next document or overwrite work on a stale delete',async()=>{
  await open();set('修订文字','First file');
  await click('开启本机自动保存');
  await waitFor(()=>expect(saved()?.edits[0]?.text).toBe('First file'));
  const other={...saved(),edits:[{id:2,text:'Other tab'}]};
  localStorage.setItem(recoveryKey,JSON.stringify(other));
  await click('删除本机草稿');
  await screen.findByText(/其他标签页/);
  expect(saved()).toEqual(other);
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({...info,sha256:'b'.repeat(64)}));
  file('打开原格式 Word 文件','second.docx');
  await screen.findByText('second.docx');
  expect(screen.queryByRole('button',{name:'恢复并续存'})).toBeNull();
  set('修订文字','Second file');
  await click('保存段落草稿');
  expect(saved()).toEqual(other);
  expect(localStorage.length).toBe(1);
});

it('round trips a partial JSON draft without requiring browser storage or bypassing the export gate',async()=>{
  await open();set('选择段落','4');set('修订文字','');
  await click('保存段落草稿');
  const raw=await downloads[0].text();
  expect(JSON.parse(raw).format).toBe('paper-rewrite/paragraphs-v3');
  await reopen();
  file('打开段落草稿文件','partial.json',raw);
  await waitFor(()=>expect(screen.getByLabelText('修订文字')).toHaveValue(''));
  expect(screen.getByLabelText('选择段落')).toHaveValue('4');
  expect(screen.getByRole('button',{name:'导出原格式副本'})).toBeDisabled();
  expect(localStorage.length).toBe(0);
});

it('keeps paused changes separate and allows explicitly replacing a previous local copy',async()=>{
  await open();set('修订文字','One');
  await click('开启本机自动保存');
  await waitFor(()=>expect(saved()?.edits[0].text).toBe('One'));
  await click('暂停自动保存');
  set('修订文字','Two');
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await click('用本页更新草稿');
  expect(saved().edits[0].text).toBe('One');
  await click('用本页更新草稿');
  await waitFor(()=>expect(saved()?.edits[0].text).toBe('Two'));
  await click('关闭文档');
  localStorage.setItem('toolbox-other','untouched');
  await click('清除本机 Word 草稿');
  await waitFor(()=>expect(saved()).toBeNull());
  expect(localStorage.getItem('toolbox-other')).toBe('untouched');
});

it('does not write a delayed snapshot after the document closes',async()=>{
  await open();set('修订文字','First');
  let write:()=>void=()=>{};
  vi.spyOn(navigator.locks,'request').mockImplementationOnce(async(...args:any[])=>{
    write=args[1];
  });
  await click('开启本机自动保存');
  await waitFor(()=>expect(navigator.locks.request).toHaveBeenCalled());
  await click('关闭文档');
  write();
  expect(saved()).toBeNull();
});

const finding={blocked:true,requires_review:true,issues:[{code:'numbers',severity:'error',before:'5%',after:'7%'}]};
const locate=(id:number)=>screen.getByRole('button',{name:new RegExp('^定位段落 '+id+' ·')});

it('finds literal original, revision, proposal and locked-preview text without sending a search',async()=>{
  await open();
  set('修订文字','Local '+'x'.repeat(84)+' [Find.Me]');
  set('选择段落','4');
  await click('生成本段建议');await screen.findByRole('button',{name:'采用建议'});
  const count=requests.length;
  set('查找段落','[find.me]');
  expect(locate(2)).toHaveTextContent('[Find.Me]');
  await userEvent.click(locate(2));
  expect(screen.getByLabelText('选择段落')).toHaveValue('2');
  set('查找段落','FURTHER');
  await userEvent.click(locate(4));
  expect(screen.getByRole('button',{name:'采用建议'})).toBeVisible();
  set('查找段落','#3');
  fireEvent.keyDown(screen.getByLabelText('查找段落'),{key:'Enter'});
  expect(screen.getByLabelText('选择段落')).toHaveValue('3');
  expect(screen.queryByLabelText('修订文字')).toBeNull();
  set('查找段落','Trial');
  expect(locate(2)).toHaveTextContent('Trial');
  await click('已修改 1');
  expect(locate(2)).toBeVisible();
  set('查找段落','Further');
  expect(screen.getByText('没有匹配的段落。')).toBeVisible();
  await click('清除筛选');
  expect(screen.getByLabelText('查找段落')).toHaveValue('');
  expect(requests.length).toBe(count);
  expect(localStorage.length).toBe(0);
});

it('checks edits without downloading, preserves other flags, and expires checks on term changes',async()=>{
  await open();set('修订文字','Trial 7% [1].');
  set('选择段落','4');set('修订文字','Revised data.');
  expect(screen.getByRole('button',{name:'待检查 2'})).toBeVisible();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({content:btoa('PKcopy'),findings:[{id:2,audit:finding}]}));
  await click('核对全部修改');
  await click('有风险 1');
  expect(downloads).toHaveLength(0);
  expect(screen.queryByRole('button',{name:'确认导出副本'})).toBeNull();
  set('修订文字','Revised again.');
  expect(screen.getByRole('button',{name:'待检查 1'})).toBeVisible();
  await userEvent.click(locate(2));
  expect(screen.getByText('数字或单位发生变化')).toBeVisible();
  set('修订文字','Trial reached 5% [1].');
  expect(screen.getByRole('button',{name:'有风险 0'})).toBeVisible();
  await click('核对全部修改');
  await screen.findByRole('button',{name:'待检查 0'});
  expect(downloads).toHaveLength(0);
  fireEvent.change(document.querySelector('#word-terms')!,{target:{value:'Trial'}});
  expect(screen.getByRole('button',{name:'待检查 2'})).toBeVisible();
  await click('导出原格式副本');await waitFor(()=>expect(downloads).toHaveLength(1));
  expect(requests.at(-1)?.data.edits).toHaveLength(2);
});

it('keeps failed suggestion checks visible on return and counts overlapping work once',async()=>{
  await open();await click('生成本段建议');await screen.findByRole('button',{name:'采用建议'});
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(finding));
  await click('采用建议');
  await click('有风险 1');
  expect(screen.getByRole('button',{name:'待核对 1'})).toBeVisible();
  expect(screen.getByRole('button',{name:'待处理 1'})).toBeVisible();
  set('选择段落','4');await userEvent.click(locate(2));
  expect(screen.getByRole('button',{name:'采用建议'})).toBeDisabled();
  expect(screen.getByText('数字或单位发生变化')).toBeVisible();
  await click('舍弃建议');
  expect(screen.getByRole('button',{name:'待处理 0'})).toBeVisible();
  expect(screen.getByRole('button',{name:'有风险 0'})).toBeVisible();
});

it('keeps an incomplete edit visible as a risk and rejects stale check responses',async()=>{
  await open();set('修订文字','Trial 7% [1].');
  let finish!:(response:Response)=>void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise<Response>(resolve=>{finish=resolve;}));
  await click('核对全部修改');
  const check=vi.mocked(fetch).mock.calls.at(-1)![1]?.signal;
  set('修订文字','');
  expect(check?.aborted).toBe(true);
  finish(Response.json({content:btoa('PKcopy'),findings:[]}));
  await click('有风险 1');
  expect(locate(2)).toBeVisible();
  expect(screen.getByRole('button',{name:'核对全部修改'})).toBeDisabled();
  set('修订文字','Pending');
  expect(screen.getByRole('button',{name:'待检查 1'})).toBeVisible();
  expect(screen.getByRole('button',{name:'有风险 0'})).toBeVisible();
  expect(downloads).toHaveLength(0);
});

it('includes warnings from earlier withheld attempts and closes retained records without editing',async()=>{
  await open();
  const report=await rewrite(info.blocks[1].text).json();
  report.status='unchanged';report.output=report.source;
  report.segments=[{id:0,original:report.source,output:report.source,status:'retained',
    audit:{blocked:false,requires_review:true,issues:[]},attempts:[{text:'7%',audit:finding}]}];
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(report));
  await click('生成本段建议');
  await click('有风险 1');
  expect(locate(2)).toBeVisible();
  await click('已核对，关闭记录');
  expect(screen.getByRole('button',{name:'待处理 0'})).toBeVisible();
  expect(screen.getByLabelText('修订文字')).toHaveValue(info.blocks[1].text);
  expect(downloads).toHaveLength(0);
});

it('keeps a retained-only Word review recoverable and warns before discarding it',async()=>{
  await open();
  const report=await rewrite(info.blocks[1].text).json();
  report.status='unchanged';report.output=report.source;
  report.segments=[{id:0,original:report.source,output:report.source,status:'retained',
    audit:{blocked:false,requires_review:true,issues:[]},attempts:[{text:'private candidate',audit:finding}]}];
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(report));
  await click('生成本段建议');
  await screen.findByRole('button',{name:'有风险 1'});
  expect(localStorage.length).toBe(0);
  expect(screen.getByRole('button',{name:'保存段落草稿'})).toBeEnabled();
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await click('关闭文档');
  expect(screen.getByRole('button',{name:'查看保留原文 · 1'})).toBeVisible();
  await click('保存段落草稿');
  const text=await downloads[0].text();
  const data=JSON.parse(text);
  expect(data.format).toBe('paper-rewrite/paragraphs-v4');
  expect(data.retained).toEqual([{id:2,reason:'flagged'}]);
  for (const secret of ['private candidate',report.source,'audit','report','attempts']) expect(text).not.toContain(secret);
  await click('开启本机自动保存');
  await waitFor(()=>expect(saved()?.retained).toEqual(data.retained));
  await reopen();
  file('打开段落草稿文件','held.json',text);
  await screen.findByRole('button',{name:'有风险 1'});
  expect(screen.getByText(/上次生成有风险/)).toBeVisible();
  expect(screen.queryByRole('button',{name:'采用建议'})).toBeNull();
  expect(screen.getByRole('button',{name:'导出原格式副本'})).toBeDisabled();
  expect(generations()).toEqual([]);
  await click('已核对，关闭记录');
  expect(screen.getByRole('button',{name:'待处理 0'})).toBeVisible();
  expect(screen.getByLabelText('修订文字')).toHaveValue(info.blocks[1].text);
});

it('restores retained and failed records locally, without replaying failures or duplicating the queue',async()=>{
  await open();await selectAll();
  const retained=await rewrite(info.blocks[1].text).json();
  retained.status='unchanged';retained.output=retained.source;
  const failed=await rewrite(info.blocks[3].text).json();
  failed.status='failed';failed.output=failed.source;
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(retained)).mockResolvedValueOnce(Response.json(failed));
  await click('逐段生成');
  await screen.findByText(/生成中断/);
  await click('开启本机自动保存');
  await waitFor(()=>expect(saved()?.retained).toEqual([{id:2,reason:'unchanged'},{id:4,reason:'failed'}]));
  expect(saved().queued).toEqual([4]);
  await reopen();
  await click('恢复并续存');
  expect(screen.getByRole('button',{name:'待处理 2'})).toBeVisible();
  expect(screen.getByRole('button',{name:'查看保留原文 · 2'})).toBeVisible();
  expect(screen.getByRole('button',{name:'有风险 1'})).toBeVisible();
  expect(generations()).toEqual([]);
  await click('下一处保留原文');
  expect(screen.getByLabelText('选择段落')).toHaveValue('4');
  expect(screen.getByText(/上次生成失败/)).toBeVisible();
  await click('继续生成');
  await screen.findByText('批次已处理');
  expect(generations()).toEqual(['More data.']);
  await waitFor(()=>expect(saved()?.retained).toEqual([{id:2,reason:'unchanged'}]));
  expect(saved().proposals).toEqual([{id:4,text:'Further data.'}]);
  await click('查看保留原文 · 1');
  set('修订文字','Manual');
  await waitFor(()=>expect(saved()?.edits[0]?.text).toBe('Manual'));
  await reopen();await click('恢复并续存');
  expect(screen.getByLabelText('修订文字')).toHaveValue('Manual');
  expect(screen.getByRole('button',{name:'待处理 2'})).toBeVisible();
  await click('已核对，关闭记录');
  await waitFor(()=>expect(saved()?.retained).toBeUndefined());
  expect(screen.getByLabelText('修订文字')).toHaveValue('Manual');
  expect(screen.getByRole('button',{name:'待检查 1'})).toBeVisible();
});

it('rejects forged, duplicate, locked or conflicting retained markers without replacing a revision',async()=>{
  await open();set('修订文字','Manual');
  const data={format:'paper-rewrite/paragraphs-v4',sha256:info.sha256,language:'zh',terms:'',selected:2,
    edits:[],queued:[],proposals:[{id:4,text:'Pending'}]};
  const marker={id:2,reason:'flagged'};
  for (const retained of [undefined,[],[null],[marker,marker],[{...marker,id:3}],[{...marker,id:4}],
    [{...marker,reason:'checked'}],[{...marker,text:'Injected'}]]) {
    file('打开段落草稿文件','bad.json',JSON.stringify({...data,retained}));
    expect(await screen.findByRole('alert')).toHaveTextContent('草稿');
    expect(screen.getByLabelText('修订文字')).toHaveValue('Manual');
  }
  expect(generations()).toEqual([]);
});

it('never trusts duplicate findings as a completed check or a downloadable review',async()=>{
  await open();set('修订文字','Trial 7%.');
  const entry={id:2,audit:finding};
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({content:btoa('PKcopy'),findings:[entry,entry]}));
  await click('核对全部修改');
  expect(await screen.findByRole('alert')).toHaveTextContent('核对失败');
  expect(screen.getByRole('button',{name:'待检查 1'})).toBeVisible();
  expect(screen.queryByRole('button',{name:'确认导出副本'})).toBeNull();
  expect(downloads).toHaveLength(0);
});
