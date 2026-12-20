import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';

const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const set = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), {target: {value}});
const upload = (label: string, file: File) => fireEvent.change(screen.getByLabelText(label), {target: {files: [file]}});
const reload = () => window.dispatchEvent(new Event('beforeunload', {cancelable: true}));
const toggle = () => userEvent.click(screen.getByRole('switch', {name:'刷新后恢复'}));
const draft = {
  format: 'paper-rewrite/draft-v1', comparing: false, language: 'en', candidates: 3,
  source: '原稿\n🍎', revision: '旧的对照稿', terms: 'term', output: '手写改稿',
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({model_ready:true, detector_configured:true})));
});
afterEach(() => sessionStorage.clear());

it('keeps text in memory by default, warns on unload and confirms destructive actions', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  render(<App />);
  expect(reload()).toBe(true);
  set('原文', 'unsaved');
  await click('载入示例'); await click('清空');
  upload('导入文本文件', new File(['new'], 'doc.md'));
  await waitFor(() => expect(confirm).toHaveBeenCalledTimes(3));
  expect(screen.getByLabelText('原文')).toHaveValue('unsaved');
  expect(reload()).toBe(false);
  expect(sessionStorage.length).toBe(0);
  expect(localStorage.length).toBe(0);
  confirm.mockReturnValue(true);
  await click('清空');
  expect(reload()).toBe(true);
});

it('restores only after explicit opt-in and forgets the copy on disable or clear', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  let app = render(<App />);
  await click('双稿核对');
  set('原文', '🥝'.repeat(12000));
  set('修订稿', '  修改\n');
  await toggle();
  set('保留原样的术语（每行一个）', '  北京\n');
  expect(sessionStorage.length).toBe(1);
  app.unmount(); app = render(<App />);
  expect(screen.getByLabelText('原文')).toHaveValue('🥝'.repeat(12000));
  expect(screen.getByLabelText('修订稿')).toHaveValue('  修改\n');
  expect(screen.getByLabelText('保留原样的术语（每行一个）')).toHaveValue('  北京\n');
  expect(screen.getByRole('switch')).toBeChecked();
  await toggle();
  expect(sessionStorage.length).toBe(0);
  await toggle(); await click('清空');
  expect(sessionStorage.length).toBe(0);
  expect(screen.getByRole('switch')).not.toBeChecked();
  app.unmount(); render(<App />);
  expect(screen.getByLabelText('原文')).toHaveValue('');
});

it('explains quota failures and preserves the draft and unload prompt', async () => {
  vi.spyOn(Storage.prototype,'setItem').mockImplementation(() => { throw new DOMException('full'); });
  render(<App />);
  set('原文', 'unsaved'); await toggle();
  expect(await screen.findByRole('alert')).toHaveTextContent('恢复副本');
  expect(screen.getByLabelText('原文')).toHaveValue('unsaved');
  expect(reload()).toBe(false);
});

it('round trips the visible and hidden editors without detector consent or derived evidence', async () => {
  const blobs: Blob[] = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b:Blob) => {blobs.push(b); return 'blob:work';}, revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(() => {});
  const app = render(<App />);
  upload('打开工作稿文件',new File([JSON.stringify(draft)], 'example.paper.json'));
  await waitFor(() => expect(screen.getByLabelText('改写稿')).toHaveValue(draft.output));
  expect(screen.getByLabelText('文本语言')).toHaveValue('en');
  expect(screen.getByLabelText('候选数')).toHaveValue('3');
  expect(screen.getByRole('region',{name:'人工修订核对'})).toHaveTextContent('请重新核对');
  await click('双稿核对');
  expect(screen.getByLabelText('修订稿')).toHaveValue(draft.revision);
  await click('模型改写');
  await userEvent.click(screen.getByRole('tab', {name:'检测结果'}));
  await userEvent.click(screen.getByRole('checkbox'));
  await click('保存工作稿');
  const json = await blobs[0].text();
  expect(JSON.parse(json)).toEqual(draft);
  app.unmount(); render(<App />);
  upload('打开工作稿文件',new File([json], 'example.paper.json'));
  await waitFor(() => expect(screen.getByLabelText('原文')).toHaveValue(draft.source));
  await userEvent.click(screen.getByRole('tab', {name:'检测结果'}));
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/health','/api/health']);
});

it.each(['bad',JSON.stringify({...draft,candidates:10}),JSON.stringify({...draft,consent:true}),
  JSON.stringify({...draft,source:'\ud800'}), JSON.stringify({...draft,format:'unknown'})])(
  'rejects corrupt or unknown work files before replacing text', async json => {
    render(<App />);
    set('原文','keep');
    upload('打开工作稿文件',new File([json], 'test.paper.json'));
    expect(await screen.findByRole('alert')).toHaveTextContent('工作稿');
    expect(screen.getByLabelText('原文')).toHaveValue('keep');
  });

it.each(['', '\u0000bad', '文'.repeat(12001), new Uint8Array([0x80])])(
  'does not replace a draft with empty, damaged or oversized text',async body => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<App />); set('原文','keep');
    upload('导入文本文件', new File([body], 'draft.txt'));
    await screen.findByRole('alert');
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText('原文')).toHaveValue('keep');
  });

it('imports UTF-16LE and BE only with a byte order mark', async () => {
  render(<App />); await click('双稿核对');
  upload('导入文本文件',new File([new Uint8Array([0xff,0xfe,0x2d,0x4e])], 'source.txt'));
  await waitFor(() => expect(screen.getByLabelText('原文')).toHaveValue('中'));
  upload('导入修订稿文件',new File([new Uint8Array([0xfe,0xff,0x4e,0x2d])], 'revision.txt'));
  await waitFor(() => expect(screen.getByLabelText('修订稿')).toHaveValue('中'));
});

it('checks Word import consent, explains unsupported content and protects both drafts', async () => {
  const confirm = vi.spyOn(window,'confirm').mockReturnValue(false);
  const requests = vi.fn(async (url:string) => {
    if (url.endsWith('/health')) return Response.json({model_ready:false});
    return Response.json({detail:'word_complex'},{status:422});
  });
  vi.stubGlobal('fetch',requests);
  render(<App />); await click('双稿核对'); set('原文','我的原稿'); set('修订稿','我的修订稿');
  upload('导入修订稿文件', new File(['test'],'sample.docx'));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Word'));
  expect(requests).toHaveBeenCalledTimes(1);
  confirm.mockReturnValue(true);
  upload('导入修订稿文件', new File(['test'],'sample.docx'));
  expect(await screen.findByRole('alert')).toHaveTextContent('复杂');
  expect(screen.getByLabelText('原文')).toHaveValue('我的原稿');
  expect(screen.getByLabelText('修订稿')).toHaveValue('我的修订稿');
});

it('ignores a late Word conversion when the user makes another edit', async () => {
  vi.spyOn(window,'confirm').mockReturnValue(true);
  let resolve!: (result:Response) => void;
  vi.stubGlobal('fetch',vi.fn(async (url:string) => {
    if (url.endsWith('/health')) return Response.json({model_ready:false});
    return new Promise<Response>(accept => { resolve = accept; });
  }));
  render(<App />); await click('双稿核对');
  upload('导入文本文件', new File(['test'],'sample.docx'));
  await waitFor(() => expect(resolve).toBeDefined());
  set('原文','newer edit');
  resolve(Response.json({text:'old'}));
  await click('English');
  expect(screen.getByLabelText('Source')).toHaveValue('newer edit');
});

it('retains work and avoids a download on Word export failure', async () => {
  const clickFile = vi.spyOn(HTMLAnchorElement.prototype,'click');
  vi.stubGlobal('fetch',vi.fn(async (url:string) => url.endsWith('/health')
    ? Response.json({model_ready:false}) : Response.json({detail:'word_invalid'}, {status:422})));
  render(<App />); await click('双稿核对');
  set('修订稿','my document'); await click('导出 Word');
  expect(await screen.findByRole('alert')).toHaveTextContent('Word');
  expect(screen.getByLabelText('修订稿')).toHaveValue('my document');
  expect(clickFile).not.toHaveBeenCalled();
});
