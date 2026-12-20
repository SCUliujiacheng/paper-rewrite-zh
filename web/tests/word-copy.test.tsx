import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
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
    if(path==='/api/rewrite')return Response.json({source:data.text,output:'Trial reached 5% [1].',status:'completed',
      elapsed_seconds:1,model:'synthetic',segments:[],warnings:[],requires_review:true});
    return Response.json({detail:'unknown'},{status:404});
  }));
});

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
  expect(screen.getByLabelText('修订文字')).toHaveValue('Trial reached 5% [1].');
  expect(downloads).toHaveLength(0);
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
