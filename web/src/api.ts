export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal });
  let data: unknown;
  try { data = await response.json(); } catch { throw new Error(`HTTP ${response.status}`); }
  if (!response.ok) {
    const detail = data && typeof data === 'object' && 'detail' in data ? data.detail : `HTTP ${response.status}`;
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
  return data as T;
}

export function readText(file: File, allowUtf16 = false): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('File read failed'));
    reader.onload = () => {
      try {
        const bytes = new Uint8Array(reader.result as ArrayBuffer);
        let encoding = 'utf-8';
        if (allowUtf16 && bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le';
        if (allowUtf16 && bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be';
        resolve(new TextDecoder(encoding, { fatal: true }).decode(bytes));
      }
      catch (error) { reject(error); }
    };
    reader.readAsArrayBuffer(file);
  });
}

export async function wordBytes(file: File, signal: AbortSignal) {
  const content = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('word_invalid'));
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(file);
  });
  signal.throwIfAborted();
  return content;
}

export async function readWord(file: File, signal: AbortSignal) {
  const content = await wordBytes(file, signal);
  const data = await request<{text:string}>('/api/docx/import', {content}, signal);
  return data.text;
}

export async function createWord(text: string, signal: AbortSignal) {
  const data = await request<{content:string}>('/api/docx/export', {text}, signal);
  return wordFile(data.content);
}

export function wordFile(content: string) {
  const bytes = Uint8Array.from(atob(content), c => c.charCodeAt(0));
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('word_invalid');
  return bytes;
}

export function download(content: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
