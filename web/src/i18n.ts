import type { Language } from './types';
import edition from '../../src/paper_rewrite/edition.json';

export const strings = {
  zh: {
    mode: '工作模式', modelMode: '模型改写', compareMode: '双稿核对', compareHeading: '核对两份稿件',
    compareIntro: '分别粘贴或导入原文和修订稿，检查数据、引用和措辞的变化。无需安装模型。',
    comparePlaceholder: '粘贴已有修订稿，或导入 TXT / Markdown。', revision: '修订稿',
    importSource: '导入原文', importRevision: '导入修订稿', revisionFile: '导入修订稿文件',
    runCheck: '核对两稿', localCheck: '仅在本机运行规则检查，不调用模型或外部检测服务。',
    emptyComparison: '核对后，改动和提示会按段落显示在这里。', changed: '有改动的段落',
    issueCount: '核对提示', risksOnly: '只看有提示的段落', showAll: '显示全部改动',
    identical: '未发现段落内容变化。', wholeDocument: '全文核对', exportNotice: 'JSON 包含两份稿件的全文。',
    comparisonLimit: '逐段核对按文档顺序匹配，标题、表格等也计入编号。重新排序的段落请手动确认。',
    connectionFailed: '无法连接本机服务，请检查工作台是否在运行。',
    exampleNotice: '示例为虚构文本，不代表真实研究结果。',
    editedByUser: '已由用户修改', recheckDraft: '重新核对', checkingDraft: '正在核对…', manualReviewTitle: '人工修订核对', needsRecheck: '文本已修改，请重新核对。', originalGeneration: '原始生成记录（不适用于人工修订稿）', manualOutputLimit: '人工修订稿最多 12000 字符，超长修改未应用。', manualReviewNote: '以下核对仅对应当前人工修订稿；原始候选记录保留在下方。',
    detectorCompleted: '检测完成',
    brand: '改稿台', title: '修改与核对', subtitle: '先改表达，再逐段核对数据、引用和结论。', localModel: '本地模型', connecting: '连接中', disconnected: '未连接', ready: '已连接', importText: '导入文本', importTextFile: '导入文本文件', example: '载入示例', clear: '清空', textLanguage: '文本语言', candidates: '候选数', source: '原文', output: '改写稿', sourcePlaceholder: '粘贴需要修改的段落，或导入 TXT / Markdown。', outputPlaceholder: '改写结果会显示在这里。', protectedTerms: '保留原样的术语（每行一个）', rewrite: '开始改写', running: '正在改写…', cancel: '取消', cancelled: '请求已取消。', localOnly: '稿件默认只在本机处理。', reviewTitle: '核对记录', contents: '内容检查', detector: '检测结果', emptyAudit: '尚无记录；改写后可逐段查看。', reviewNotice: '自动检查不能证明原意完全一致，请核对后再使用。', notRun: '未检测', detectorNote: '检测分数不能证明作者身份，也不保证改写效果。', consent: '我同意将原文和改写稿发送至外部检测服务；可能产生费用。', runDetector: '运行外部检测', detecting: '正在检测…', detectorUnavailable: '外部检测尚未配置；可以导入已有报告。', importReport: '导入报告 JSON', importReportFile: '导入检测报告文件', importedReport: '用户导入的报告', before: '改写前', after: '改写后', measuredAt: '检测时间', detectorVersion: '检测器版本', rawReport: '原始报告与文本哈希', exportTxt: '导出 TXT', exportJson: '导出 JSON', rewritten: '已改写', retained: '保留原文', skipped: '未改写结构', failed: '改写失败', completed: '改写完成，需人工核对', partial: '部分段落已保留或失败', unchanged: '未产生可用改写，保留原文', reportFailed: '改写未完成', paragraph: '段落', noIssues: '规则检查未发现问题；仍需人工核对。', blocked: '存在内容风险', attempts: '候选记录', sourceDiff: '原文变化', outputDiff: '改写变化', limit: '单篇最多 12000 字符，请缩短后重试。', fileType: '请选择 UTF-8 的 .txt 或 .md 文件。', fileEncoding: '无法读取文件，请确认文件为 UTF-8 编码。', invalidReport: '请选择有效的 JSON 对象报告。', requestFailed: '请求失败，请检查本地服务。', invalidResponse: '本地服务返回了无效报告。', chars: '字符', modelUnavailable: '本地模型未连接，请先启动模型服务。', importSize: '文件过大，请选择不超过 100 KB 的文本。', importReportSize: '报告过大，请选择不超过 1 MB 的 JSON。', paragraphLimit: '每段最多 1000 字符、最多 60 个段落；标题、表格、代码与参考文献不改写。', downloadReview: '导出前请核对事实、数据和引用。', recheck: '刷新连接', processError: '处理失败', elapsed: '耗时', seconds: '秒', auditIssues: '检查问题', noOutput: '尚无改写稿',
  },
  en: {
    mode: 'Mode', modelMode: 'Model rewrite', compareMode: 'Compare drafts', compareHeading: 'Compare two drafts',
    compareIntro: 'Paste or import the source and revision to check changes in data, citations and wording. No model needed.',
    comparePlaceholder: 'Paste an existing revision, or import TXT / Markdown.', revision: 'Revision',
    importSource: 'Import source', importRevision: 'Import revision', revisionFile: 'Import revision file',
    runCheck: 'Check drafts', localCheck: 'Local rules only. No model or external detector is used.',
    emptyComparison: 'Run a check to see changes and findings by paragraph.', changed: 'Changed paragraphs',
    issueCount: 'Findings', risksOnly: 'Only flagged paragraphs', showAll: 'Show all changes',
    identical: 'No paragraph content changed.', wholeDocument: 'Document-wide check', exportNotice: 'JSON includes both drafts in full.',
    comparisonLimit: 'Paragraphs are paired in order, including headings and tables. Check reordered sections manually.',
    connectionFailed: 'Cannot reach the local service. Check that the workbench is running.',
    exampleNotice: 'The example is fictional and does not represent real research findings.',
    editedByUser: 'Edited by user', recheckDraft: 'Recheck', checkingDraft: 'Checking…', manualReviewTitle: 'Manual revision checks', needsRecheck: 'Text changed. Recheck this revision.', originalGeneration: 'Original generation record (does not apply to the manual revision)', manualOutputLimit: 'Manual revisions are limited to 12000 characters. The oversized edit was not applied.', manualReviewNote: 'These checks apply only to the current manual revision. Original candidate records remain below.',
    detectorCompleted: 'Detection completed',
    brand: 'Paper Rewrite', title: 'Rewrite & review', subtitle: 'Refine the wording, then check data, citations and conclusions paragraph by paragraph.', localModel: 'Local model', connecting: 'Connecting', disconnected: 'Not connected', ready: 'Connected', importText: 'Import text', importTextFile: 'Import text file', example: 'Load example', clear: 'Clear', textLanguage: 'Text language', candidates: 'Candidates', source: 'Source', output: 'Rewrite', sourcePlaceholder: 'Paste paragraphs to revise, or import TXT / Markdown.', outputPlaceholder: 'Your rewritten draft will appear here.', protectedTerms: 'Terms to keep verbatim (one per line)', rewrite: 'Start rewriting', running: 'Rewriting…', cancel: 'Cancel', cancelled: 'Request cancelled.', localOnly: 'Drafts are processed locally by default.', reviewTitle: 'Review record', contents: 'Content checks', detector: 'Detector results', emptyAudit: 'No records yet. Rewrite to inspect each paragraph.', reviewNotice: 'Automated checks cannot prove that meaning is unchanged. Review before use.', notRun: 'Not run', detectorNote: 'Detector scores do not establish authorship or guarantee rewriting quality.', consent: 'I consent to sending the source and rewrite to an external detector; charges may apply.', runDetector: 'Run external detector', detecting: 'Detecting…', detectorUnavailable: 'External detection is not configured. You can import an existing report.', importReport: 'Import report JSON', importReportFile: 'Import detector report file', importedReport: 'User-supplied report', before: 'Before rewriting', after: 'After rewriting', measuredAt: 'Measured at', detectorVersion: 'Detector version', rawReport: 'Raw report and text hashes', exportTxt: 'Export TXT', exportJson: 'Export JSON', rewritten: 'Rewritten', retained: 'Source retained', skipped: 'Structure preserved', failed: 'Rewrite failed', completed: 'Rewrite completed; human review required', partial: 'Some paragraphs were retained or failed', unchanged: 'No usable rewrite; source retained', reportFailed: 'Rewrite did not complete', paragraph: 'Paragraph', noIssues: 'No rule violations found. Human review is still required.', blocked: 'Content risks found', attempts: 'Candidate history', sourceDiff: 'Source changes', outputDiff: 'Rewrite changes', limit: 'Maximum 12000 characters per document. Shorten the text and retry.', fileType: 'Choose a UTF-8 .txt or .md file.', fileEncoding: 'Unable to read this file. Confirm that it uses UTF-8.', invalidReport: 'Choose a valid JSON object report.', requestFailed: 'Request failed. Check the local service.', invalidResponse: 'The local service returned an invalid report.', chars: 'characters', modelUnavailable: 'The local model is not connected. Start the model service first.', importSize: 'The file is too large. Choose a text file under 100 KB.', importReportSize: 'The report is too large. Choose a JSON file under 1 MB.', paragraphLimit: 'Up to 1000 characters per paragraph and 60 paragraphs. Headings, tables, code and references are preserved.', downloadReview: 'Check facts, data and citations before exporting.', recheck: 'Refresh connection', processError: 'Processing failed', elapsed: 'Elapsed', seconds: 's', auditIssues: 'Check issues', noOutput: 'No rewrite yet',
  },
} as const;
export type Copy = { [Key in keyof typeof strings.zh]: string };
export function editionLocale(override: unknown, configured: unknown): Language {
  return (override === 'zh' || override === 'en' ? override : configured) === 'en' ? 'en' : 'zh';
}
export const defaultLocale = editionLocale(import.meta.env.VITE_DEFAULT_LOCALE, edition.default_language);
export const examples: Record<Language, string> = {
  zh: '本研究在两个公开数据集上比较了三种检索方法。实验共重复5次，平均准确率为82.4%。这一结果仅适用于当前实验设置，尚不能推广到其他任务。',
  en: 'This study compared three retrieval methods on two public datasets. The experiment was repeated 5 times, with a mean accuracy of 82.4%. This result applies only to the current experimental setting and cannot yet be generalized to other tasks.',
};
