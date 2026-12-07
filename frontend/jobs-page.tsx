import { useEffect, useRef, useState } from 'react';
import type { JobPage, ListedJob } from '../backend/src/print-jobs.ts';

const labels: Record<ListedJob['state'], string> = {
  pending: '排队中',
  printing: '打印中',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
  unconfirmed: '待确认',
};
const dateTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'medium' });
const pageSizes = [10, 20, 50, 100];
const defaultPageSize = 20;

export function JobsPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);
  return (
    <section className="card" aria-labelledby="jobs-heading">
      <h2 id="jobs-heading">打印任务</h2>
      <p className="hint">任务按编号从新到旧排列。取消只适用于排队中的任务，重新运行会创建一条新任务。</p>
      <JobsTable page={page} pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
    </section>
  );
}

function pageItems(current: number, totalPages: number): (number | 'gap')[] {
  const pages = new Set<number>([1, totalPages]);
  for (let page = Math.max(1, current - 2); page <= Math.min(totalPages, current + 2); page++) {
    pages.add(page);
  }
  const sorted = [...pages].sort((a, b) => a - b);
  const items: (number | 'gap')[] = [];
  sorted.forEach((page, index) => {
    if (index > 0 && page - sorted[index - 1] > 1) items.push('gap');
    items.push(page);
  });
  return items;
}

function JobsTable({ page, pageSize, onPageChange, onPageSizeChange }: {
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}) {
  const [data, setData] = useState<JobPage>();
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const runningAction = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (busy) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
        const response = await fetch(`/api/jobs?${query}`, { signal: controller.signal });
        if (!response.ok) throw new Error('无法读取打印任务。');
        const result: JobPage = await response.json();
        if (!controller.signal.aborted) {
          setData(result);
          setLoadError('');
          if (result.page !== page) onPageChange(result.page);
        }
      } catch {
        if (!controller.signal.aborted) setLoadError('无法读取打印任务，正在重试。');
      }
      if (!controller.signal.aborted) timer = setTimeout(refresh, 2000);
    }
    void refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [page, pageSize, busy, onPageChange]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [page, pageSize]);

  async function runAction(job: ListedJob, action: 'retry' | 'cancel') {
    if (runningAction.current) return;
    if (action === 'retry' && (job.state === 'succeeded' || job.state === 'unconfirmed')) {
      const message = job.state === 'succeeded'
        ? `任务 #${job.id} 已打印完成。确认再打印一次？`
        : `任务 #${job.id} 可能已出纸。请核实出纸情况后再确认重新打印。`;
      if (!window.confirm(message)) return;
    }

    runningAction.current = true;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const response = await fetch(`/api/jobs/${job.id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || '操作失败。');
      setNotice(action === 'retry' ? `已创建重跑任务 #${result.id}。` : `已取消任务 #${job.id}。`);
      setData(current => current && ({
        ...current,
        jobs: current.jobs.map(row => row.id !== job.id ? row : action === 'cancel'
          ? { ...row, state: 'cancelled' }
          : { ...row, retriedBy: result.id }),
      }));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : '操作失败。');
    } finally {
      runningAction.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <div role="alert">{(actionError || loadError) && <p className="notice">{actionError || loadError}</p>}</div>
      <div role="status">{notice && <p className="hint">{notice}</p>}</div>
      {!data && !loadError && <p role="status">正在读取打印任务…</p>}
      {data?.jobs.length === 0 && <p>暂无打印任务。</p>}
      {!!data?.jobs.length && (
        <div className="jobs-scroll" tabIndex={0} role="region" aria-labelledby="jobs-heading" ref={scrollRef}>
          <table className="jobs-table" aria-labelledby="jobs-heading">
            <thead><tr>
              <th scope="col">编号</th><th scope="col">弹幕与详情</th><th scope="col">状态</th>
              <th scope="col">入队时间</th><th scope="col">操作</th>
            </tr></thead>
            <tbody>
              {data.jobs.map(job => (
                <tr key={job.id}>
                  <th scope="row">#{job.id}</th>
                  <td className="job-content">
                    <details>
                      <summary title="查看任务详情">{job.content.slice(0, 48) || '查看详情'}{job.content.length > 48 && '…'}</summary>
                      <p className="job-message">{job.content}</p>
                      <dl className="job-details">
                        <div><dt>观众</dt><dd>#{job.viewerNumber} {job.nickname}</dd></div>
                        <div><dt>直播间</dt><dd>{job.roomId}</dd></div>
                        <div><dt>弹幕编号</dt><dd>{job.eventId}</dd></div>
                        <div><dt>入队时间</dt><dd>{job.createdAt
                          ? <time dateTime={job.createdAt}>{dateTime.format(new Date(job.createdAt))}</time>
                          : '—'}</dd></div>
                        {job.retryOf !== null && <div><dt>原任务</dt><dd>#{job.retryOf}</dd></div>}
                      </dl>
                    </details>
                  </td>
                  <td>{labels[job.state]}</td>
                  <td>{job.createdAt ? <time dateTime={job.createdAt}>{dateTime.format(new Date(job.createdAt))}</time> : '—'}</td>
                  <td>
                    {job.state === 'pending' && (
                      <button className="secondary" type="button" disabled={busy}
                        aria-label={`取消任务 #${job.id}`}
                        onClick={() => void runAction(job, 'cancel')}>取消</button>
                    )}
                    {job.retriedBy !== null ? <span>已重跑为 #{job.retriedBy}</span>
                      : job.state !== 'pending' && job.state !== 'printing' && (
                        <button className="secondary" type="button" disabled={busy}
                          aria-label={`重新运行任务 #${job.id}`}
                          onClick={() => void runAction(job, 'retry')}>重新运行</button>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && (
        <nav className="jobs-pagination" aria-label="打印任务分页">
          <p className="jobs-summary">
            共 {data.total} 条 · 第 {data.page} / {data.totalPages} 页
          </p>
          <div className="page-buttons">
            <button type="button" className="secondary" disabled={busy || data.page <= 1}
              onClick={() => onPageChange(data.page - 1)}>上一页</button>
            {pageItems(data.page, data.totalPages).map((item, index) => item === 'gap'
              ? <span className="page-gap" key={`gap-${index}`} aria-hidden="true">…</span>
              : item === data.page
                ? <span className="page-current" key={item} aria-current="page">{item}</span>
                : <button type="button" className="secondary" key={item}
                  aria-label={`第 ${item} 页`} disabled={busy}
                  onClick={() => onPageChange(item)}>{item}</button>)}
            <button type="button" className="secondary" disabled={busy || data.page >= data.totalPages}
              onClick={() => onPageChange(data.page + 1)}>下一页</button>
          </div>
          <label className="page-size">
            每页
            <select value={pageSize} disabled={busy}
              onChange={event => onPageSizeChange(Number(event.target.value))}>
              {pageSizes.map(size => <option key={size} value={size}>{size} 条</option>)}
            </select>
          </label>
        </nav>
      )}
    </>
  );
}
