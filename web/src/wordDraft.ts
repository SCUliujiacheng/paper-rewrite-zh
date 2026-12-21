import { validText } from './drafts';
import { badText, canSuggest, type Block, type Proposal, type RetainedReason } from './useWordQueue';
import type { Language } from './types';

interface Index { sha256: string; blocks: Block[] }
export interface Edit { id: number; text: string }
const schema = 'paper-rewrite/paragraphs-v1';
const queueSchema = 'paper-rewrite/paragraphs-v2';

export const MAX_WORD_DRAFT = 4 * 1024 * 1024;
const resumeSchema = 'paper-rewrite/paragraphs-v3';
const retainedSchema = 'paper-rewrite/paragraphs-v4';

export function readEdits(file: Index, raw: string) {
  if (new TextEncoder().encode(raw).length > MAX_WORD_DRAFT) throw new Error('draft');
  const data = JSON.parse(raw);
  const next = new Map<number, string>();
  const editable = new Set(file.blocks.filter(b => !b.reason).map(b => b.id));
  const withRetained = data?.format === retainedSchema;
  const resumable = withRetained || data?.format === resumeSchema;
  if (![schema,queueSchema,resumeSchema,retainedSchema].includes(data?.format) || data.sha256 !== file.sha256
    || !Array.isArray(data.edits) || data.edits.length > editable.size) throw new Error('draft');
  for (const edit of data.edits) {
    // A recovery draft can contain a half-written paragraph. The independent
    // Word export gate still rejects blank, multiline and oversize edits.
    if (!edit || !editable.has(edit.id) || next.has(edit.id)
      || (resumable ? !validText(edit.text) : badText(edit.text))) throw new Error('draft');
    next.set(edit.id, edit.text);
  }
  if (!validText(data.terms) || (data.language !== 'en' && data.language !== 'zh')) throw new Error('draft');
  const proposals = new Map<number,Proposal>();
  const queued = new Set<number>();
  if (resumable || data.format===queueSchema) {
    if (!Array.isArray(data.proposals) || !Array.isArray(data.queued)) throw new Error('draft');
    const eligible=new Map(file.blocks.filter(canSuggest).map(b=>[b.id,b.text]));
    for (const item of data.proposals) {
      if (!item || !eligible.has(item.id) || proposals.has(item.id) || badText(item.text)
        || eligible.get(item.id)===item.text) throw new Error('draft');
      // Saved proposals are text only. Never import a file's claim that a check passed.
      proposals.set(item.id,{text:item.text});
    }
    for (const id of data.queued) {
      if (!eligible.has(id) || proposals.has(id) || queued.has(id) || next.has(id)) throw new Error('draft');
      queued.add(id);
    }
    if (withRetained) {
      if (!Array.isArray(data.retained) || !data.retained.length
        || data.retained.length>eligible.size) throw new Error('draft');
      // A failed job can still be queued. A retained paragraph can have a
      // manual edit, but never a second record for a usable suggestion.
      for (const marker of data.retained) {
        if (!marker || !eligible.has(marker.id) || proposals.has(marker.id)
          || !['flagged','failed','unchanged'].includes(marker.reason)
          || Object.keys(marker).length!==2) throw new Error('draft');
        proposals.set(marker.id,{retained:marker.reason});
      }
    }
  }
  const selected = resumable ? data.selected : undefined;
  if (resumable && !file.blocks.some(b=>b.id===selected)) throw new Error('draft');
  if (!resumable && !next.size && !proposals.size && !queued.size) throw new Error('draft');
  return {selected,edits:next,terms:data.terms,language:data.language as Language,proposals,queued:[...queued]};
}

export type WordDraft = ReturnType<typeof readEdits>;
export interface WordSnapshot {
  sha256:string;
  selected:number;
  edits:Edit[];
  proposals:Edit[];
  retained:{id:number;reason:RetainedReason}[];
  queued:number[];
  terms:string;
  language:Language;
}

export function serializeWord(snapshot:WordSnapshot, savedAt?:number) {
  const {sha256,edits,terms,language,proposals,retained,queued,selected}=snapshot;
  // Use the oldest lossless format. Older readers must not silently
  // discard outstanding reviews from a newer file.
  const partial=savedAt!==undefined || edits.some(e=>badText(e.text))
    || !edits.length && !proposals.length && !queued.length;
  const jobs=retained.length ? {format:retainedSchema,proposals,queued,retained,selected,savedAt}
    : partial ? {format:resumeSchema,proposals,queued,selected,savedAt}
    : proposals.length || queued.length ? {format:queueSchema,proposals,queued} : {format:schema};
  const data=JSON.stringify({...jobs,sha256,edits,terms,language});
  if (!validText(terms) || edits.some(e=>!validText(e.text))
    || new TextEncoder().encode(data).length>MAX_WORD_DRAFT) throw new Error('draft');
  return data;
}
