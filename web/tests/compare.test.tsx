import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import App from '../src/App';

const source = '甲组5次。\n\n乙组7次。';
const revision = '甲组7次。\n\n乙组5次。';
const result = {
  requires_review: true, blocked: true, source_sha256: 'first', output_sha256: 'second',
  scope: 'paragraphs',
  issues: [{ paragraph: 1, code: 'numbers', severity: 'error', before: '{"5次":1}', after: '{"7次":1}' }],
  changes: [
    { paragraph: 1, original: '甲组5次。', output: '甲组7次。' },
    { paragraph: 2, original: '乙组7次。', output: '乙组5次。' },
  ],
};
let calls: { url: string; body: unknown; signal?: AbortSignal | null }[];
let pending: ((value: Response) => void) | undefined;
let delay: boolean;
beforeEach(() => {
  calls = []; pending = undefined; delay = false;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/health') return Response.json({ model_ready: false, detector_configured: true });
    calls.push({ url, body: JSON.parse(String(init?.body)), signal: init?.signal });
    if (delay) return new Promise<Response>(resolve => { pending = resolve; });
    return Response.json(result);
  });
});
const set = (name: string, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));
async function open() {
  render(<App />);
  await click('双稿核对');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: '检测结果' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '核对两稿' })).toBeDisabled();
  set('原文', source);
  set('修订稿', revision);
}
it('compares locally without a model and keeps the two drafts editable', async () => {
  await open();
  set('保留原样的术语（每行一个）', '  甲组\n');
  await click('核对两稿');
  expect(await screen.findByText('数字或单位发生变化')).toBeInTheDocument();
  expect(screen.getByText('5次')).toBeInTheDocument();
  expect(screen.queryByText('{"5次":1}')).not.toBeInTheDocument();
  expect(calls.map(({ url, body }) => ({ url, body }))).toEqual([{
    url: '/api/check', body: { source, candidate: revision, protected_terms: ['甲组'] },
  }]);
  expect(screen.getByText('段落 2')).toBeInTheDocument();
  await click('只看有提示的段落');
  expect(screen.queryByText('段落 2')).not.toBeInTheDocument();
  await click('English');
  expect(screen.getByText('Numbers or units changed')).toBeInTheDocument();
  expect(screen.getByLabelText('Revision')).toHaveValue(revision);
  set('Source', 'new source');
  expect(screen.queryByText('Numbers or units changed')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Revision')).toHaveValue(revision);
});
it('warns on ambiguous alignment without showing guessed paragraph differences', async () => {
  delay = true;
  await open();
  await click('核对两稿');
  await act(async () => { pending?.(Response.json({
    ...result, scope: 'document', changes: [], blocked: false,
    issues: [{ paragraph: null, code: 'paragraph_alignment', severity: 'warning', before: '2', after: '1' }],
  })); });
  expect(screen.getByText('全文核对')).toBeInTheDocument();
  expect(screen.getByText(/段落数量或结构不同/)).toBeInTheDocument();
  expect(screen.queryByText('段落 1')).not.toBeInTheDocument();
});
it('does not publish stale checks or discard the revision when terms change', async () => {
  delay = true;
  await open();
  await click('核对两稿');
  set('保留原样的术语（每行一个）', '甲组');
  await act(async () => { pending?.(Response.json(result)); });
  expect(calls[0].signal?.aborted).toBe(true);
  expect(screen.getByLabelText('修订稿')).toHaveValue(revision);
  expect(screen.queryByText('数字或单位发生变化')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '导出 JSON' })).not.toBeInTheDocument();
});
it('imports either draft, rejects oversized text and explicitly clears both drafts', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  await open();
  fireEvent.change(screen.getByLabelText('导入修订稿文件'), { target: { files: [new File(['new revision'], 'doc.md')] } });
  await waitFor(() => expect(screen.getByLabelText('修订稿')).toHaveValue('new revision'));
  expect(screen.getByLabelText('原文')).toHaveValue(source);
  set('修订稿', '字'.repeat(12001));
  expect(screen.getByRole('alert')).toHaveTextContent('12000');
  expect(screen.getByRole('button', { name: '核对两稿' })).toBeDisabled();
  await click('清空');
  expect(screen.getByLabelText('原文')).toHaveValue('');
  expect(screen.getByLabelText('修订稿')).toHaveValue('');
});
it('exports a current comparison without a synthetic generation record', async () => {
  const blobs: Blob[] = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => { blobs.push(blob); return 'blob:local'; }, revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await open();
  await click('核对两稿');
  await click('导出 JSON');
  const data = JSON.parse(await blobs[0].text());
  expect(data).toEqual({ mode: 'comparison', source, candidate: revision, protected_terms: [], audit: result });
  await click('模型改写');
  expect(screen.getByLabelText('改写稿')).toHaveValue('');
  await click('双稿核对');
  expect(screen.getByLabelText('修订稿')).toHaveValue(revision);
  set('修订稿', 'different');
  expect(screen.queryByRole('button', { name: '导出 JSON' })).not.toBeInTheDocument();
});
